import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const pageUrl = new URL("../app/page.tsx", import.meta.url);
const migrationUrl = new URL(
  "../supabase/migrations/202608230001_security_audit_hardening.sql",
  import.meta.url,
);
const invitationGuardUrl = new URL(
  "../supabase/migrations/202608230002_invitation_update_guard.sql",
  import.meta.url,
);
const membershipGuardUrl = new URL(
  "../supabase/migrations/202608230003_membership_least_privilege.sql",
  import.meta.url,
);

test("invitation responses cannot change their own role through a direct update", async () => {
  const [page, migration, invitationGuard] = await Promise.all([
    readFile(pageUrl, "utf8"),
    readFile(migrationUrl, "utf8"),
    readFile(invitationGuardUrl, "utf8"),
  ]);

  assert.match(page, /rpc\("decline_trip_invitation"/);
  assert.doesNotMatch(page, /from\("trip_invitations"\)[\s\S]{0,120}\.update\(/);
  assert.match(migration, /security definer[\s\S]*set search_path = ''/i);
  assert.match(migration, /target\.invited_user_id <> auth\.uid\(\)/);
  assert.match(migration, /target\.status <> 'pending'/);
  assert.match(migration, /revoke update on public\.trip_invitations from authenticated/i);
  assert.match(migration, /drop policy if exists "invitees respond to invitations"/i);
  assert.match(invitationGuard, /new\.role := old\.role/);
  assert.match(invitationGuard, /new\.invited_user_id := old\.invited_user_id/);
  assert.match(invitationGuard, /status = 'declined'/);
  assert.match(invitationGuard, /protect_trip_invitation_before_update/);
});

test("browser roles keep least-privilege database grants", async () => {
  const [migration, membershipGuard] = await Promise.all([
    readFile(migrationUrl, "utf8"),
    readFile(membershipGuardUrl, "utf8"),
  ]);

  assert.match(migration, /revoke all privileges on all tables in schema public from anon/i);
  assert.match(migration, /revoke truncate, references, trigger on all tables in schema public from authenticated/i);
  assert.match(migration, /revoke execute on all functions in schema public from public, anon/i);
  assert.match(migration, /alter default privileges[\s\S]*from anon/i);
  assert.match(membershipGuard, /revoke insert, update, delete on public\.trip_members from authenticated/i);
  assert.match(membershipGuard, /grant select on public\.trip_members to authenticated/i);
});

test("private Storage objects are removed while their authorization rows still exist", async () => {
  const page = await readFile(pageUrl, "utf8");

  const bookingDelete = page.match(/async function deleteBooking[\s\S]*?async function sendInvite/)?.[0] || "";
  assert.ok(bookingDelete.indexOf('from("booking-attachments").remove') >= 0);
  assert.ok(bookingDelete.indexOf('from("booking-attachments").remove') < bookingDelete.indexOf('from("bookings").delete'));

  const shoppingDelete = page.match(/async function deleteShoppingItem[\s\S]*?async function deleteShoppingSource/)?.[0] || "";
  assert.ok(shoppingDelete.indexOf('from("shopping-images").remove') >= 0);
  assert.ok(shoppingDelete.indexOf('from("shopping-images").remove') < shoppingDelete.indexOf('from("shopping_items").delete'));
});

test("shopping image failures roll back storage and partial database rows", async () => {
  const page = await readFile(pageUrl, "utf8");
  const save = page.match(/async function saveShoppingItem[\s\S]*?async function markShoppingItemPurchased/)?.[0] || "";

  assert.match(save, /processedImages\.push\(await compressShoppingImage/);
  assert.match(save, /insertedImageIds\.push/);
  assert.match(save, /storageRollback[\s\S]*?createdItem[\s\S]*?from\("shopping_items"\)\.delete/s);
  assert.match(save, /metadataRollback[\s\S]*?from\("shopping_item_images"\)\.delete/s);
  assert.ok(save.indexOf("if (editingItem)") > save.indexOf('from("shopping-images").upload'));
});

test("generated lodging links open a place search, not a prebuilt route", async () => {
  const page = await readFile(pageUrl, "utf8");

  assert.match(page, /maps\/search\/\?api=1&query=/);
  assert.doesNotMatch(page, /maps\/dir\/\?api=1&destination=/);
});

test("mobile navigation and icon-only actions remain accessible", async () => {
  const [page, styles] = await Promise.all([
    readFile(pageUrl, "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(page, /aria-label={`Ver reservas e prazo de cancelamento de \$\{nextDeadline\.title\}`}/);
  assert.match(page, /aria-label="Mais opções de convite \(em desenvolvimento\)"/);
  assert.match(styles, /\.mobile-nav button\s*{[^}]*min-height:\s*44px/s);
  assert.match(styles, /\.financial-kpi-grid\s*{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /@media \(max-width:\s*1050px\)[\s\S]*?\.shopping-item-meta\s*{[^}]*minmax\(0,\s*1fr\)/);
});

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
const tripDeletionUrl = new URL(
  "../supabase/migrations/202609230001_recoverable_trip_deletion.sql",
  import.meta.url,
);
const revokeTripInvitationMigrationUrl = new URL(
  "../supabase/migrations/202609230009_revoke_trip_invitation.sql",
  import.meta.url,
);

test("invitation responses cannot change their own role through a direct update", async () => {
  const [page, collaborationMutations, migration, invitationGuard] = await Promise.all([
    readFile(pageUrl, "utf8"),
    readFile(new URL("../features/collaboration/mutations.ts", import.meta.url), "utf8"),
    readFile(migrationUrl, "utf8"),
    readFile(invitationGuardUrl, "utf8"),
  ]);

  assert.match(page, /respondToTripInvitation\(supabase, id, response\)/);
  assert.match(collaborationMutations, /rpc\(functionName/);
  assert.match(collaborationMutations, /"decline_trip_invitation"/);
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

test("trip Storage cleanup is authorized by a durable manifest after the database cascade", async () => {
  const [bookingMutations, shoppingMutations, tripMutations] = await Promise.all([
    readFile(new URL("../features/bookings/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/shopping/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/mutations.ts", import.meta.url), "utf8"),
  ]);

  const bookingDelete = bookingMutations.match(/export async function deleteBookingWithAttachments[\s\S]*$/)?.[0] || "";
  assert.ok(bookingDelete.indexOf("removeBookingAttachmentFiles(") >= 0);
  assert.ok(bookingDelete.indexOf("removeBookingAttachmentFiles(") < bookingDelete.indexOf('from("bookings").delete'));
  assert.match(bookingMutations, /storage\.from\("booking-attachments"\)\.remove\([\s\S]*?verify_booking_attachment_storage_cleared/);

  const shoppingDelete = shoppingMutations.match(/export async function deleteShoppingItem[\s\S]*/)?.[0] || "";
  assert.ok(shoppingDelete.indexOf("removeShoppingImagePaths(client, paths)") >= 0);
  assert.ok(shoppingDelete.indexOf("removeShoppingImagePaths(client, paths)") < shoppingDelete.indexOf('from("shopping_items")'));
  assert.match(shoppingDelete, /\.delete\(\)[\s\S]*?\.select\("id"\)[\s\S]*?\.maybeSingle\(\)/);
  assert.match(shoppingDelete, /if \(!removal\.data\?\.id\)/);
  const shoppingCleanup = shoppingMutations.match(/async function removeShoppingImagePaths[\s\S]*?(?=export async function saveShoppingItem)/)?.[0] || "";
  assert.match(shoppingCleanup, /storage\.remove\(paths\)/);
  assert.match(shoppingCleanup, /storage\.exists\(path\)/);
  assert.match(shoppingCleanup, /exists\.data === true/);

  const tripDelete = tripMutations.match(/export async function deleteTripWithPrivateFiles[\s\S]*$/)?.[0] || "";
  assert.match(tripDelete, /prepare_trip_deletion/);
  assert.match(tripDelete, /delete_trip_with_prepared_cleanup/);
  assert.match(tripDelete, /finish_trip_deletion_cleanup/);
  assert.match(tripDelete, /resumePendingTripDeletions/);
  assert.match(tripMutations, /storage\.from\(bucket\)\.remove\(paths\)/);
});

test("trip deletion manifests are owner-scoped, durable, and close writes during deletion", async () => {
  const migration = await readFile(tripDeletionUrl, "utf8");
  assert.match(migration, /create table public\.trip_deletion_jobs/);
  assert.match(migration, /alter table public\.trip_deletion_jobs enable row level security/);
  assert.match(migration, /using \(owner_id = auth\.uid\(\)\)/);
  assert.match(migration, /create function public\.prepare_trip_deletion/);
  assert.match(migration, /for update/);
  assert.match(migration, /booking_attachment_paths text\[\]/);
  assert.match(migration, /shopping_image_paths text\[\]/);
  assert.match(migration, /status = 'database_deleted'/);
  assert.match(migration, /and name = any\(jobs\.booking_attachment_paths\)/);
  assert.match(migration, /and name = any\(jobs\.shopping_image_paths\)/);
  assert.match(migration, /trips\.deletion_requested_at is null/);
  assert.match(migration, /revoke delete on public\.trips from public, anon, authenticated/i);
  assert.match(migration, /protect_trip_children_during_delete/);
  assert.match(migration, /for key share/);
});

test("booking attachment lifecycle preserves retry metadata and verifies Storage deletion", async () => {
  const [migration, bookingMutations, bookingData, verificationMigration, cleanupPolicy] = await Promise.all([
    readFile(new URL("../supabase/migrations/202609200002_attachment_lifecycle.sql", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/data.ts", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202609230006_verify_booking_attachment_storage_cleanup.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202609230007_allow_editors_to_cleanup_pending_booking_files.sql", import.meta.url), "utf8"),
  ]);

  assert.match(migration, /lifecycle_status in \('pending_upload', 'ready', 'failed', 'pending_delete'\)/);
  assert.match(migration, /security definer[\s\S]*set search_path = ''/i);
  assert.match(migration, /for update of attachments/i);
  assert.match(migration, /public\.can_edit_trip\(target_trip_id\)/);
  assert.match(migration, /bucket_id = 'booking-attachments'[\s\S]*name = target_path/);
  assert.match(migration, /members download booking files[\s\S]*lifecycle_status = 'ready'/);
  assert.match(migration, /editors upload booking files[\s\S]*lifecycle_status in \('pending_upload', 'failed'\)/);
  assert.match(migration, /attachments\.uploaded_by = auth\.uid\(\)/);
  assert.match(migration, /revoke all on function public\.transition_booking_attachment\(uuid, text\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.transition_booking_attachment\(uuid, text\) to authenticated/i);
  assert.doesNotMatch(migration, /grant update on public\.booking_attachments/i);
  assert.match(verificationMigration, /security definer[\s\S]*set search_path = ''/i);
  assert.match(verificationMigration, /public\.can_edit_trip\(target_trip_id\)/);
  assert.match(verificationMigration, /target_lifecycle_status <> 'pending_delete'/);
  assert.match(verificationMigration, /return not exists[\s\S]*storage\.objects[\s\S]*name = target_storage_path/);
  assert.match(verificationMigration, /revoke all on function public\.verify_booking_attachment_storage_cleared\(uuid\)[\s\S]*?from public, anon, authenticated/i);
  assert.match(verificationMigration, /grant execute on function public\.verify_booking_attachment_storage_cleared\(uuid\)[\s\S]*?to authenticated/i);
  assert.match(cleanupPolicy, /lifecycle_status = 'pending_delete'[\s\S]*public\.can_edit_trip\(bookings\.trip_id\)/);
  assert.doesNotMatch(cleanupPolicy, /lifecycle_status = 'pending_delete'[\s\S]*public\.is_trip_member/);

  const save = bookingMutations.match(/export async function saveBookingAttachment[\s\S]*?(?=export async function removeBookingAttachment)/)?.[0] || "";
  assert.ok(save.indexOf('.insert({ ...expectedAttachment, lifecycle_status: "pending_upload" })') < save.indexOf('.upload(storagePath, file'));
  assert.match(save, /createIdempotently<BookingAttachmentRow>\([\s\S]*?sameIdempotentPayload\(existing, expectedAttachment\)/);
  assert.match(save, /transitionBookingAttachment\(client, attachmentData\.id, "ready"\)/);
  assert.match(bookingData, /\.createSignedUrl\([\s\S]*?options\.expiresIn/);
  assert.match(bookingData, /options\.downloadFileName \? \{ download: options\.downloadFileName \}/);
  const remove = bookingMutations.match(/export async function removeBookingAttachment[\s\S]*?export async function deleteBookingWithAttachments/)?.[0] || "";
  assert.ok(remove.indexOf('markBookingAttachmentPendingDelete(client, attachment.id)') >= 0);
  assert.ok(remove.indexOf('markBookingAttachmentPendingDelete(client, attachment.id)') < remove.indexOf('removeBookingAttachmentFiles(client, [attachment]'));
  assert.ok(remove.indexOf('removeBookingAttachmentFiles(client, [attachment]') < remove.indexOf("const metadataRemoval"));
  const deleteBooking = bookingMutations.match(/export async function deleteBookingWithAttachments[\s\S]*/)?.[0] || "";
  assert.ok(deleteBooking.indexOf("removeBookingAttachmentFiles(") < deleteBooking.indexOf('from("bookings")'));
});

test("the executable authorization matrix is limited to local Supabase", async () => {
  const [integration, runner, packageJson] = await Promise.all([
    readFile(new URL("../tests/integration/rls.mjs", import.meta.url), "utf8"),
    readFile(new URL("../tests/integration/run-local-rls.mjs", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(integration, /localHosts = new Set\(\["localhost", "127\.0\.0\.1", "\[::1\]"\]\)/);
  assert.match(integration, /nenhum ambiente remoto será acessado/);
  assert.match(runner, /node_modules[\s\S]*supabase/);
  assert.match(runner, /execFileSync\(supabaseCli, \["status", "--output", "env"\]/);
  assert.match(runner, /process\.env\.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey/);
  assert.match(runner, /parsedUrl\.protocol !== "http:" \|\| !new Set\(\["localhost", "127\.0\.0\.1", "\[::1\]"\]\)/);
  assert.match(runner, /SUPABASE_TELEMETRY_DISABLED: "1"/);
  for (const role of ["owner", "editor", "viewer", "outsider", "pending"]) {
    assert.match(integration, new RegExp(`createActor\\("${role}"\\)`));
  }
  assert.match(integration, /createSignedUrl/);
  assert.match(integration, /transition_booking_attachment/);
  assert.match(packageJson, /"test:rls": "node tests\/integration\/run-local-rls\.mjs"/);
});

test("shopping image failures roll back storage and partial database rows", async () => {
  const mutations = await readFile(new URL("../features/shopping/mutations.ts", import.meta.url), "utf8");
  const save = mutations.match(/export async function saveShoppingItem[\s\S]*?export async function deleteShoppingItem/)?.[0] || "";

  assert.match(save, /processedImages\.push\(await imageProcessor/);
  assert.match(save, /insertedImageIds\.push/);
  assert.match(save, /removeShoppingImagePaths\(client, possiblyUploadedPaths\)[\s\S]*?createdItem[\s\S]*?client\s*\.from\("shopping_items"\)\s*\.delete\(\)[\s\S]*?\.select\("id"\)[\s\S]*?\.maybeSingle\(\)/s);
  assert.match(save, /metadataRollback[\s\S]*?client\s*\.from\("shopping_item_images"\)\s*\.delete\(\)[\s\S]*?\.select\("id"\)/s);
  assert.ok(save.indexOf("if (editingItem)") > save.indexOf('from("shopping-images").upload'));
  assert.ok(save.indexOf("possiblyUploadedPaths.push(path)") < save.indexOf('from("shopping-images").upload'));
});

test("shopping source save and preferred switch use an atomic, editor-only database boundary", async () => {
  const [page, mutation, migration] = await Promise.all([
    readFile(pageUrl, "utf8"),
    readFile(new URL("../features/shopping/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202609210001_atomic_shopping_source_save.sql", import.meta.url), "utf8"),
  ]);

  assert.match(page, /persistShoppingSource\(supabase, item\.id/);
  assert.doesNotMatch(page, /from\("shopping_item_sources"\)[\s\S]{0,100}\.(?:insert|update)\(/);
  assert.match(page, /persistShoppingList\(supabase, tripId/);
  assert.doesNotMatch(page, /from\("shopping_lists"\)\s*\.insert\(/);
  assert.match(mutation, /rpc\("save_shopping_item_source"/);
  assert.match(migration, /security invoker[\s\S]*set search_path = ''/i);
  assert.match(migration, /public\.can_edit_trip\(target_trip_id\)/);
  assert.match(migration, /from public\.shopping_items[\s\S]*for update/i);
  assert.match(migration, /if wants_preferred then[\s\S]*update public\.shopping_item_sources/i);
  assert.match(migration, /revoke all on function public\.save_shopping_item_source\(uuid, uuid, jsonb\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.save_shopping_item_source\(uuid, uuid, jsonb\) to authenticated/i);
});

test("lodging import uses a guarded, idempotent transaction boundary", async () => {
  const [migration, mutations] = await Promise.all([
    readFile(new URL("../supabase/migrations/202609210002_atomic_lodging_import.sql", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/mutations.ts", import.meta.url), "utf8"),
  ]);

  assert.match(migration, /create or replace function public\.import_lodging_items\(\s*requested_trip_id uuid,\s*requested_items jsonb/s);
  assert.match(migration, /security definer[\s\S]*set search_path = ''/i);
  assert.match(migration, /public\.can_edit_trip\(requested_trip_id\)/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /where imported\.source_booking_id = source_booking_id/);
  assert.match(migration, /grant execute on function public\.import_lodging_items\(uuid, jsonb\) to authenticated/i);
  assert.match(mutations, /rpc\("import_lodging_items"/);
  assert.match(mutations, /missingRpc/);
});

test("lodging source cleanup does not block trip deletion cascades", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202609210005_itinerary_delete_cascade_fix.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /old\.source_booking_id is not null/);
  assert.match(migration, /new\.source_booking_id is null/);
  assert.match(migration, /return new;/);
});

test("generated lodging links open a place search, not a prebuilt route", async () => {
  const page = await readFile(pageUrl, "utf8");

  assert.match(page, /maps\/search\/\?api=1&query=/);
  assert.doesNotMatch(page, /maps\/dir\/\?api=1&destination=/);
});

test("mobile navigation and icon-only actions remain accessible", async () => {
  const [dashboardView, collaborationView, styles] = await Promise.all([
    readFile(new URL("../features/trips/dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/collaboration/view.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  assert.match(dashboardView, /aria-label={`Ver reservas e prazo de cancelamento de \$\{nextDeadline\.title\}`}/);
  assert.match(collaborationView, /aria-label="Mais opções de convite \(em desenvolvimento\)"/);
  assert.match(styles, /\.mobile-nav button\s*{[^}]*min-height:\s*44px/s);
  assert.match(styles, /\.financial-kpi-grid\s*{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /@media \(max-width:\s*1050px\)[\s\S]*?\.shopping-item-meta\s*{[^}]*minmax\(0,\s*1fr\)/);
});

test("trip invitation revocation migration is security definer, locks the invitation row, enforces trip owner, and is idempotent", async () => {
  const [migration, collaborationMutations] = await Promise.all([
    readFile(revokeTripInvitationMigrationUrl, "utf8"),
    readFile(new URL("../features/collaboration/mutations.ts", import.meta.url), "utf8"),
  ]);

  assert.match(migration, /create or replace function public\.revoke_trip_invitation\(requested_invitation_id uuid\)/);
  assert.match(migration, /security definer[\s\S]*set search_path = ''/i);
  assert.match(migration, /for update/);
  assert.match(migration, /owner_id = auth\.uid\(\)/);
  assert.match(migration, /Somente o proprietário da viagem pode revogar convites/);
  assert.match(migration, /target\.status = 'revoked'/);
  assert.match(migration, /target\.status <> 'pending' or target\.expires_at <= now\(\)/);
  assert.match(migration, /set status = 'revoked',\s*responded_at = now\(\)/);
  assert.match(migration, /revoke all on function public\.revoke_trip_invitation\(uuid\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.revoke_trip_invitation\(uuid\) to authenticated/i);
  assert.match(collaborationMutations, /export async function revokeTripInvitation/);
  assert.match(collaborationMutations, /client\.rpc\("revoke_trip_invitation"/);
});

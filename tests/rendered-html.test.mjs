import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Partiu application shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Partiu — Viagens claras\. Custos sob controle\.<\/title>/i);
  assert.match(html, /Organize viagens, reservas, custos, milhas, comprovantes/);
  assert.match(html, /class="auth-loading"/);
  assert.match(html, /Preparando sua próxima rota/);
  assert.doesNotMatch(html, /sb_publishable_|service_role|access_token/i);
});

test("uses the same self-hosted Geist files in development and production", async () => {
  const fontFiles = [
    "geist-ff2310f5.woff2",
    "geist-875ccdd4.woff2",
    "geist-52306abf.woff2",
    "geist-001175b1.woff2",
    "geist-98bbbccb.woff2",
  ];
  const [layout, css, ...fonts] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    ...fontFiles.map((file) =>
      readFile(new URL(`../public/fonts/geist/${file}`, import.meta.url)),
    ),
  ]);

  assert.doesNotMatch(layout, /next\/font\/google/);
  assert.match(css, /--font-geist-sans:\s*"Geist",\s*sans-serif/);
  fontFiles.forEach((file, index) => {
    assert.match(css, new RegExp(`/fonts/geist/${file.replace(".", "\\.")}`));
    assert.ok(fonts[index].byteLength > 0);
  });
});

test("keeps invitation UI inside the collaboration feature with explicit actions", async () => {
  const [page, collaborationView] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/collaboration/view.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /import \{ InvitesView, type InvitationItem \} from "@\/features\/collaboration\/view"/);
  assert.match(page, /<InvitesView\s+openInvite=\{\(\) => openModal\("invite"\)\}/);
  assert.match(page, /revoke=\{revokeInvitation\}/);
  assert.match(page, /invitationTrip\?\.owner_id === authData\.user\?\.id/);
  assert.match(page, /targetInvite\.isOwner !== true/);
  assert.match(collaborationView, /onClick=\{\(\) => void respond\(invitation\.id, "accepted"\)\}/);
  assert.match(collaborationView, /onClick=\{\(\) => void respond\(invitation\.id, "declined"\)\}/);
  assert.match(collaborationView, /onClick=\{openInvite\}/);
});

test("keeps the invitation form in its feature with narrow modal callbacks", async () => {
  const [page, inviteForm] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/collaboration/invite-form.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /import \{ InviteForm \} from "@\/features\/collaboration\/invite-form"/);
  assert.match(page, /<InviteForm\s+trips=\{trips\}\s+draft=\{currentDraft\}\s+onDraftChange=\{updateDraft\}\s+onSubmit=\{submitInvite\}/);
  assert.match(inviteForm, /value=\{draft\.tripId \|\| ""\}/);
  assert.match(inviteForm, /name="permission"/);
  assert.match(inviteForm, /value="viewer"/);
  assert.match(inviteForm, /value="editor"/);
  assert.match(inviteForm, /disabled=\{busy \|\| !trips\.length\}/);
  assert.match(inviteForm, /O acesso só será liberado depois que o usuário aceitar o convite/);
});

test("keeps trip listing in its feature with narrow navigation callbacks", async () => {
  const [page, tripsView] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/view.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /import \{ TripsView \} from "@\/features\/trips\/view"/);
  assert.match(page, /<TripsView\s+trips=\{trips\}\s+createTrip=\{\(\) => openModal\("trip"\)\}\s+editTrip=\{/);
  assert.doesNotMatch(tripsView, /openModal/);
  assert.match(tripsView, /onKeyDown=\{\(event\) =>/);
  assert.match(tripsView, /aria-pressed=\{filter === "upcoming"\}/);
  assert.match(tripsView, /trip\.canEdit &&/);
  assert.match(tripsView, /trip\.isOwner &&/);
  assert.match(tripsView, /event\.stopPropagation\(\)/);
});

test("keeps auth, storage and database security wired", async () => {
  const [
    page,
    authScreens,
    authSession,
    bookingMutations,
    tripMutations,
    tripsView,
    client,
    tripData,
    itineraryData,
    itineraryMutations,
    collaborationData,
    collaborationMutations,
    initialMigration,
    hardeningMigration,
    bookingIntegrityMigration,
    attachmentStorageMigration,
    itineraryMigration,
    tripEditIntegrityMigration,
    lodgingCategoryMigration,
    lodgingItemsMigration,
    integrityInvitesMigration,
    supermarketCategoryMigration,
    itinerary,
    itineraryImportForm,
    formDrafts,
    bookingsModel,
    bookingData,
    bookingRow,
    bookingsView,
    itineraryItemCard,
    dashboardView,
    bookingAttachments,
    tripConfirmDeleteDialog,
  ] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/auth/screens.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/auth/session.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/view.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/supabase.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/data.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/data.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/collaboration/data.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/collaboration/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202607260001_initial_schema.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202607260002_security_hardening.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202607260003_booking_update_integrity.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202607260004_attachment_storage_hardening.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202607280001_itinerary.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608110001_trip_edit_integrity.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608120002_lodging_category.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608120003_lodging_items.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608130001_integrity_invites_and_periods.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608130002_itinerary_supermarket_category.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/itinerary.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/import-form.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/session-form-draft.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/model.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/data.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/row.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/view.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/item-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/attachments.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/confirm-delete-dialog.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /import \{ AuthScreen, PasswordRecoveryScreen \} from "@\/features\/auth\/screens"/);
  assert.match(page, /return <AuthScreen \/>/);
  assert.match(authScreens, /signInWithOAuth/);
  assert.match(authScreens, /signInWithPassword/);
  assert.match(authScreens, /resetPasswordForEmail/);
  assert.match(authScreens, /auth\.resend/);
  assert.match(authScreens, /isAccountAlreadyRegisteredError/);
  assert.match(authScreens, /signupPendingMessage/);
  assert.doesNotMatch(authScreens, /user\.identities/);
  assert.match(page, /startAuthSession\(supabase/);
  assert.match(authSession, /event === "PASSWORD_RECOVERY"/);
  assert.match(tripData, /trip_members\(user_id,role\)/);
  assert.doesNotMatch(page, /Domingo, 26 de julho/);
  assert.doesNotMatch(page, /Olá, Lucas\. Para onde vamos\?/);
  assert.doesNotMatch(page, /aria-label="4 viajantes"/);
  assert.doesNotMatch(page, />AM<\/span>/);
  assert.doesNotMatch(page, />BC<\/span>/);
  assert.match(tripsView, /viewTrip\(trip\.id\)/);
  assert.match(page, /import \{ ReservationCategoryIcon \} from "@\/features\/bookings\/row"/);
  assert.match(dashboardView, /import \{ ReservationRow \} from "@\/features\/bookings\/row"/);
  assert.match(page, /import \{ BookingsView \} from "@\/features\/bookings\/view"/);
  assert.match(page, /import \{ Dashboard \} from "@\/features\/trips\/dashboard"/);
  assert.match(page, /import \{ ConfirmDeleteTripDialog \} from "@\/features\/trips\/confirm-delete-dialog"/);
  assert.match(tripConfirmDeleteDialog, /export function ConfirmDeleteTripDialog\(/);
  assert.match(tripConfirmDeleteDialog, /className="modal-close"[^>]*disabled=\{busy\}/);
  assert.match(page, /from "@\/features\/bookings\/attachments"/);
  assert.match(bookingAttachments, /export function AttachmentCard\(/);
  assert.match(bookingAttachments, /export function AttachmentPreviewDialog\(/);
  assert.doesNotMatch(dashboardView, /<button(?![^>]*\btype="button")/);
  assert.match(bookingRow, /Editar \$\{reservation\.title\}/);
  assert.match(page, /Excluir reserva/);
  assert.match(page, /async function deleteBooking/);
  assert.match(page, /async function saveTrip/);
  assert.match(page, /saveTripRecord as persistTripRecord/);
  assert.match(tripMutations, /\.update\(payload\)\s*\.eq\("id", tripId\)\s*\.eq\("updated_at"/);
  assert.match(page, /openModal\("trip", trip\.id\)/);
  assert.match(page, /Salvar alterações/);
  assert.match(page, /Internet \/ chip/);
  assert.match(page, /tripStatusLabel/);
  assert.match(bookingMutations, /\.from\("bookings"\)\.delete\(\)\.eq\("id", booking\.id\)/);
  assert.match(bookingMutations, /\.update\(payload\)\s*\.eq\("id", bookingId\)\s*\.eq\("updated_at"/);
  assert.match(page, /calculateMilesTotalCents/);
  assert.match(bookingsView, /filterAndSortReservations\(tripReservations,\s*\{[\s\S]*?category:\s*filter,[\s\S]*?payment:\s*paymentFilter,[\s\S]*?search,[\s\S]*?status:\s*statusFilter,[\s\S]*?dateFrom,[\s\S]*?dateTo,/);
  assert.match(bookingsModel, /return sortReservations\(filtered, filters\.sort\)/);
  assert.match(bookingsView, /Data — cronológica/);
  assert.match(bookingsView, /Maior valor/);
  assert.match(page, /FORM_DRAFTS_KEY/);
  assert.match(page, /sessionStorage\.setItem\(/);
  assert.match(page, /FORM_DRAFTS_TTL_MS/);
  assert.match(formDrafts, /sessionStorage\.setItem\(key/);
  assert.match(formDrafts, /encodeURIComponent\(ownerId\)/);
  assert.match(formDrafts, /DRAFT_TTL_MS/);
  assert.doesNotMatch(page, /onMouseDown=\{\(event\) => event\.target === event\.currentTarget/);
  assert.match(page, /createTripInvitation\(supabase, invite\)/);
  assert.match(page, /respondToTripInvitation\(supabase, id, response\)/);
  assert.doesNotMatch(page, /supabase\.rpc\("(?:invite_user_to_trip|accept_trip_invitation|decline_trip_invitation)"/);
  assert.match(collaborationMutations, /rpc\("invite_user_to_trip"/);
  assert.match(collaborationMutations, /"accept_trip_invitation"/);
  assert.match(collaborationMutations, /"decline_trip_invitation"/);
  assert.match(page, /createBookingAttachmentSignedUrl\(supabase, attachment\.storagePath/);
  assert.match(bookingData, /\.from\("booking-attachments"\)/);
  assert.match(tripData, /booking_attachments\(\$\{attachmentFields\.join\("[,]"\)\}\)/);
  assert.match(tripData, /compatibility\.attachmentRequestId/);
  assert.match(tripData, /compatibility\.attachmentLifecycle/);
  assert.match(tripData, /compatibility\.externalUrl/);
  assert.match(page, /\{ id: "itinerary", label: "Roteiro"/);
  assert.match(itineraryData, /\.from\("itinerary_stops"\)/);
  assert.match(itineraryMutations, /\.from\("itinerary_stops"\)/);
  assert.match(itineraryMutations, /\.from\("itinerary_items"\)/);
  assert.match(bookingData, /\.createSignedUrl/);
  assert.match(page, /crypto\.randomUUID\(\)/);
  assert.match(page, /Pronto para enviar ao salvar/);
  assert.match(page, /Confirmar remoção/);
  assert.match(bookingMutations, /export async function removeBookingAttachment[\s\S]*?markBookingAttachmentPendingDelete[\s\S]*?removeBookingAttachmentFiles\(client, \[attachment\][\s\S]*?const metadataRemoval/);
  assert.match(bookingMutations, /verify_booking_attachment_storage_cleared/);
  assert.match(client, /persistSession:\s*true/);
  assert.match(client, /detectSessionInUrl:\s*true/);
  assert.match(initialMigration, /enable row level security/g);
  assert.match(initialMigration, /free_cancellation_until/);
  assert.match(hardeningMigration, /users read own and fellow traveler profiles/);
  assert.match(hardeningMigration, /grant execute on function public\.invite_user_to_trip/);
  assert.match(bookingIntegrityMigration, /create trigger protect_booking_update/);
  assert.match(bookingIntegrityMigration, /new\.created_by := old\.created_by/);
  assert.match(bookingIntegrityMigration, /bookings_non_negative_fees/);
  assert.match(attachmentStorageMigration, /on conflict \(id\) do update set/);
  assert.match(attachmentStorageMigration, /booking_attachments_path_matches_booking/);
  assert.match(attachmentStorageMigration, /split_part\(name, '\/', 2\) = auth\.uid\(\)::text/);
  assert.match(attachmentStorageMigration, /members download booking files/);
  assert.match(itineraryMigration, /alter table public\.itinerary_stops enable row level security/);
  assert.match(itineraryMigration, /alter table public\.itinerary_items enable row level security/);
  assert.match(itineraryMigration, /editors create itinerary stops/);
  assert.match(itineraryMigration, /members read itinerary items/);
  assert.match(itineraryMigration, /source_booking_id uuid references public\.bookings/);
  assert.match(itineraryMigration, /A etapa deve estar dentro do período da viagem/);
  assert.match(lodgingCategoryMigration, /add value if not exists 'lodging'/);
  assert.match(lodgingItemsMigration, /source_booking_id uuid references public\.bookings/);
  assert.match(itineraryMutations, /category: "lodging"/);
  assert.match(itineraryImportForm, /Hospedagens da mesma cidade/);
  assert.match(tripEditIntegrityMigration, /create trigger protect_trip_before_update/);
  assert.match(tripEditIntegrityMigration, /new\.owner_id := old\.owner_id/);
  assert.match(tripEditIntegrityMigration, /etapas do roteiro devem permanecer dentro do período da viagem/i);
  assert.match(integrityInvitesMigration, /new\.email := old\.email/);
  assert.match(integrityInvitesMigration, /expire_stale_trip_invitations/);
  assert.match(integrityInvitesMigration, /from auth\.users u/);
  assert.match(integrityInvitesMigration, /reservas devem permanecer dentro do período da viagem/);
  assert.match(integrityInvitesMigration, /itens do roteiro devem permanecer dentro do período da cidade/);
  assert.match(supermarketCategoryMigration, /add value if not exists 'supermarket'/);
  assert.match(collaborationData, /expire_stale_trip_invitations/);
  assert.match(tripMutations, /prepare_trip_deletion/);
  assert.match(tripMutations, /delete_trip_with_prepared_cleanup/);
  assert.match(tripMutations, /storage\.from\(bucket\)\.remove\(paths\)/);
  assert.match(tripMutations, /finish_trip_deletion_cleanup/);
  assert.match(page, /deleteTripWithPrivateFiles\(/);
  assert.match(itinerary, /Encontramos cidades nas suas hospedagens/);
  assert.match(itinerary, /Importar hospedagens/);
  assert.match(itineraryItemCard, /Ver no mapa/);
  assert.match(itinerary, /Adicionar atividade/);
});

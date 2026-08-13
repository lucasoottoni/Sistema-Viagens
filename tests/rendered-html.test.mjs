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

test("keeps auth, storage and database security wired", async () => {
  const [
    page,
    client,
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
  ] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/supabase.ts", import.meta.url), "utf8"),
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
  ]);

  assert.match(page, /signInWithOAuth/);
  assert.match(page, /signInWithPassword/);
  assert.match(page, /resetPasswordForEmail/);
  assert.match(page, /auth\.resend/);
  assert.match(page, /user\.identities/);
  assert.match(page, /PASSWORD_RECOVERY/);
  assert.match(page, /trip_members\(user_id,role\)/);
  assert.doesNotMatch(page, /Domingo, 26 de julho/);
  assert.doesNotMatch(page, /Olá, Lucas\. Para onde vamos\?/);
  assert.doesNotMatch(page, /aria-label="4 viajantes"/);
  assert.doesNotMatch(page, />AM<\/span>/);
  assert.doesNotMatch(page, />BC<\/span>/);
  assert.match(page, /viewTrip\(trip\.id\)/);
  assert.match(page, /Editar \$\{reservation\.title\}/);
  assert.match(page, /Excluir reserva/);
  assert.match(page, /async function deleteBooking/);
  assert.match(page, /async function saveTrip/);
  assert.match(page, /openModal\("trip", trip\.id\)/);
  assert.match(page, /Salvar alterações/);
  assert.match(page, /Internet \/ chip/);
  assert.match(page, /tripStatusLabel/);
  assert.match(page, /\.from\("bookings"\)\.delete\(\)\.eq\("id", booking\.id\)/);
  assert.match(page, /\.update\(payload\)\s*\.eq\("id", bookingId\)\s*\.eq\("updated_at"/);
  assert.match(page, /calculateMilesTotalCents/);
  assert.match(page, /sortReservations\(filtered, sort\)/);
  assert.match(page, /Data — cronológica/);
  assert.match(page, /Maior valor/);
  assert.match(page, /FORM_DRAFTS_KEY/);
  assert.match(page, /sessionStorage\.setItem\(`\$\{FORM_DRAFTS_KEY\}:\$\{ownerId\}`/);
  assert.match(page, /value=\{currentDraft\.tripId \|\| ""\}/);
  assert.doesNotMatch(page, /onMouseDown=\{\(event\) => event\.target === event\.currentTarget/);
  assert.match(page, /invite_user_to_trip/);
  assert.match(page, /booking-attachments/);
  assert.match(page, /booking_attachments\(id,storage_path,file_name,content_type,size_bytes,created_at\)/);
  assert.match(page, /\{ id: "itinerary", label: "Roteiro"/);
  assert.match(page, /\.from\("itinerary_stops"\)/);
  assert.match(page, /\.from\("itinerary_items"\)/);
  assert.match(page, /createSignedUrl/);
  assert.match(page, /crypto\.randomUUID\(\)/);
  assert.match(page, /Pronto para enviar ao salvar/);
  assert.match(page, /Confirmar remoção/);
  assert.match(page, /\.remove\(\[attachment\.storagePath\]\)/);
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
  assert.match(page, /category: "lodging"/);
  assert.match(itinerary, /Hospedagens da mesma cidade/);
  assert.match(tripEditIntegrityMigration, /create trigger protect_trip_before_update/);
  assert.match(tripEditIntegrityMigration, /new\.owner_id := old\.owner_id/);
  assert.match(tripEditIntegrityMigration, /etapas do roteiro devem permanecer dentro do período da viagem/i);
  assert.match(integrityInvitesMigration, /new\.email := old\.email/);
  assert.match(integrityInvitesMigration, /expire_stale_trip_invitations/);
  assert.match(integrityInvitesMigration, /from auth\.users u/);
  assert.match(integrityInvitesMigration, /reservas devem permanecer dentro do período da viagem/);
  assert.match(integrityInvitesMigration, /itens do roteiro devem permanecer dentro do período da cidade/);
  assert.match(supermarketCategoryMigration, /add value if not exists 'supermarket'/);
  assert.match(page, /expire_stale_trip_invitations/);
  assert.match(page, /booking-attachments"\)\.remove\(bookingPaths\)/);
  assert.match(itinerary, /Encontramos cidades nas suas hospedagens/);
  assert.match(itinerary, /Importar hospedagens/);
  assert.match(itinerary, /Ver no mapa/);
  assert.match(itinerary, /Adicionar atividade/);
});

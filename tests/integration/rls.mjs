import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createIdempotently, sameIdempotentPayload } from "../../lib/idempotent-mutation.ts";

const baseUrl = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!baseUrl || !anonKey || !serviceRoleKey) {
  throw new Error(
    "Defina SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY do ambiente local antes de executar npm run test:rls.",
  );
}

const parsedUrl = new URL(baseUrl);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (parsedUrl.protocol !== "http:" || !localHosts.has(parsedUrl.hostname)) {
  throw new Error("Por segurança, este teste aceita somente uma URL HTTP local (localhost/127.0.0.1/::1); nenhum ambiente remoto será acessado.");
}

const authOptions = {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: false,
  },
};
const admin = createClient(baseUrl, serviceRoleKey, authOptions);
const bytes = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0,
  5, 0, 1, 167, 69, 161, 198, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

function unwrap(result, label) {
  if (result.error) {
    const { code, message } = result.error;
    throw new Error(`${label} falhou${code ? ` (${code})` : ""}: ${message}`);
  }
  return result.data;
}

function userClient(role) {
  return createClient(baseUrl, anonKey, {
    ...authOptions,
    auth: { ...authOptions.auth, storageKey: `partiu-rls-${suffix}-${role}` },
  });
}

async function readTrip(actor, tripId, expected, label) {
  const { data, error } = await actor.client
    .from("trips")
    .select("id")
    .eq("id", tripId);
  assert.equal(error, null, `${label}: a leitura deve ser filtrada por RLS sem erro de API`);
  assert.equal(data?.length ?? 0, expected ? 1 : 0, `${label}: visibilidade inesperada da viagem`);
}

async function readBooking(actor, bookingId, expected, label) {
  const { data, error } = await actor.client
    .from("bookings")
    .select("id")
    .eq("id", bookingId);
  assert.equal(error, null, `${label}: a leitura deve ser filtrada por RLS sem erro de API`);
  assert.equal(data?.length ?? 0, expected ? 1 : 0, `${label}: visibilidade inesperada da reserva`);
}

async function readItineraryRow(actor, table, rowId, expected, label) {
  const { data, error } = await actor.client
    .from(table)
    .select("id")
    .eq("id", rowId);
  assert.equal(error, null, `${label}: a leitura deve ser filtrada por RLS sem erro de API`);
  assert.equal(data?.length ?? 0, expected ? 1 : 0, `${label}: visibilidade inesperada em ${table}`);
}

async function createBooking(actor, tripId, title) {
  const data = unwrap(await actor.client
    .from("bookings")
    .insert({
      trip_id: tripId,
      created_by: actor.id,
      category: "lodging",
      title,
      status: "reserved",
      payment_kind: "cash",
      cash_amount_cents: 1000,
      fees_cents: 0,
    })
    .select("id")
    .single(), `criação de reserva (${title})`);
  return data.id;
}

async function rejectedWrite(result, label) {
  assert.ok(result.error || result.data == null || (Array.isArray(result.data) && result.data.length === 0), label);
}

function assertAnonymousDenied(result, label) {
  if (!result.error && (result.data == null || (Array.isArray(result.data) && result.data.length === 0))) return;
  const status = Number(result.error?.status ?? result.error?.statusCode);
  const code = result.error?.code;
  const message = result.error?.message || "";
  assert.ok(
    result.error && (
      status === 401
      || status === 403
      || code === "42501"
      || /permission denied|not authorized|invalid api key/i.test(message)
    ),
    `${label}: a role anon não deve obter dados nem sucesso de autorização`,
  );
}

function assertAnonymousStorageDenied(result, label) {
  const status = Number(result.error?.status ?? result.error?.statusCode);
  const hasData = result.data != null && !(Array.isArray(result.data) && result.data.length === 0);
  assert.ok(
    !hasData && result.error && status >= 400 && status < 500,
    `${label}: a role anon não deve baixar o objeto privado (status ${status || "desconhecido"})`,
  );
}

async function storageObjectExists(path) {
  const [bookingId, userId, fileName] = path.split("/");
  const files = unwrap(await admin.storage.from("booking-attachments").list(`${bookingId}/${userId}`, {
    limit: 100,
    search: fileName,
  }), "consulta de limpeza do Storage");
  return files.some((file) => file.name === fileName);
}

async function storageObjectExistsInFolder(bucket, folder, fileName) {
  const files = unwrap(await admin.storage.from(bucket).list(folder, {
    limit: 100,
    search: fileName,
  }), `consulta de limpeza do Storage (${bucket})`);
  return files.some((file) => file.name === fileName);
}

const suffix = randomUUID();
const createdUsers = [];
const trackedStoragePaths = new Set();
const trackedShoppingImagePaths = new Set();
let tripId = "";
let deletionTripId = "";
let fixtureBookingId = "";
let fixtureItineraryStopId = "";
let fixtureItineraryItemId = "";
let invitationId = "";
let passed = 0;

function checkpoint(label) {
  passed++;
  console.log(`✓ ${label}`);
}

async function createActor(role) {
  const email = `partiu-rls-${role}-${suffix}@example.test`;
  const password = `QA-${randomUUID()}-xA9!`;
  const created = unwrap(await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `RLS ${role}` },
  }), `criação do usuário sintético ${role}`);
  createdUsers.push(created.user.id);

  const client = userClient(role);
  const signedIn = unwrap(await client.auth.signInWithPassword({ email, password }), `login do usuário sintético ${role}`);
  if (!signedIn.session || signedIn.session.user.id !== created.user.id) {
    throw new Error(`Login local inconsistente para o papel sintético ${role}; sessão ausente ou usuário divergente.`);
  }
  const profile = unwrap(await client.from("profiles").select("id").eq("id", created.user.id).maybeSingle(), `RLS do perfil do usuário sintético ${role}`);
  if (profile?.id !== created.user.id) {
    throw new Error(`A sessão autenticada do papel sintético ${role} não está sendo reconhecida pela RLS de profiles.`);
  }
  return { id: created.user.id, client, role };
}

async function authenticatedClientWithFetch(actor, customFetch) {
  const session = unwrap(await actor.client.auth.getSession(), `sessão para simulação de falha (${actor.role})`).session;
  assert.ok(session, `o usuário sintético ${actor.role} deve ter uma sessão para a simulação`);
  const client = createClient(baseUrl, anonKey, {
    ...authOptions,
    auth: { ...authOptions.auth, storageKey: `partiu-rls-${suffix}-${actor.role}-fault` },
    global: { fetch: customFetch },
  });
  unwrap(await client.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  }), `restauração da sessão para simulação de falha (${actor.role})`);
  return client;
}

function makeFaultyFetch({ pathFragment, method, afterCommit }) {
  let triggered = false;
  const fetchWithFault = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const requestMethod = String(init?.method || input?.method || "GET").toUpperCase();
    if (triggered || requestMethod !== method || !url.pathname.includes(pathFragment)) {
      return fetch(input, init);
    }

    triggered = true;
    if (!afterCommit) throw new TypeError("Falha de rede simulada antes do commit");
    const response = await fetch(input, init);
    if (!response.ok) return response;
    await response.arrayBuffer();
    throw new TypeError("Resposta de sucesso descartada após o commit");
  };
  return { fetch: fetchWithFault, wasTriggered: () => triggered };
}

function bookingPayload(actor, targetTripId, title, requestId) {
  return {
    trip_id: targetTripId,
    created_by: actor.id,
    category: "other",
    title,
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 9900,
    fees_cents: 0,
    client_request_id: requestId,
  };
}

function createBookingIdempotently(client, actor, payload) {
  return createIdempotently(
    () => client.from("bookings").insert(payload).select("*").single(),
    () => actor.client
      .from("bookings")
      .select("*")
      .eq("created_by", actor.id)
      .eq("client_request_id", payload.client_request_id)
      .maybeSingle(),
    (existing) => sameIdempotentPayload(existing, payload),
  );
}

async function addAttachment(actor, status, id = randomUUID(), mutationClient = admin) {
  const path = `${fixtureBookingId}/${actor.id}/${id}.png`;
  trackedStoragePaths.add(path);
  const metadata = {
    booking_id: fixtureBookingId,
    uploaded_by: actor.id,
    storage_path: path,
    file_name: `qa-${id}.png`,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    client_request_id: id,
  };
  const payload = { ...metadata, lifecycle_status: status };
  const data = mutationClient === admin
    ? unwrap(await admin.from("booking_attachments").insert(payload).select("id").single(), `criação do comprovante sintético ${status}`)
    : await createIdempotently(
      () => mutationClient.from("booking_attachments").insert(payload).select("*").single(),
      () => actor.client
        .from("booking_attachments")
        .select("*")
        .eq("booking_id", fixtureBookingId)
        .eq("client_request_id", id)
        .maybeSingle(),
      (existing) => sameIdempotentPayload(existing, metadata),
    );
  return { id: data.id, path, requestId: id, fileName: `qa-${id}.png` };
}

async function cleanUp() {
  const errors = [];
  if (fixtureBookingId) {
    const attachments = await admin.from("booking_attachments").select("storage_path").eq("booking_id", fixtureBookingId);
    if (attachments.error) errors.push(`listar comprovantes de QA: ${attachments.error.message}`);
    else for (const item of attachments.data || []) trackedStoragePaths.add(item.storage_path);
  }

  const existingPaths = [];
  for (const path of trackedStoragePaths) {
    if (await storageObjectExists(path)) existingPaths.push(path);
  }
  if (existingPaths.length) {
    const removal = await admin.storage.from("booking-attachments").remove(existingPaths);
    if (removal.error) errors.push(`remover objetos de QA: ${removal.error.message}`);
  }
  if (trackedShoppingImagePaths.size) {
    const removal = await admin.storage.from("shopping-images").remove([...trackedShoppingImagePaths]);
    if (removal.error) errors.push(`remover imagens de compras de QA: ${removal.error.message}`);
  }

  if (deletionTripId) {
    const removal = await admin.from("trip_deletion_jobs").delete().eq("trip_id", deletionTripId);
    if (removal.error) errors.push(`remover manifesto de exclusão de QA: ${removal.error.message}`);
    const tripRemoval = await admin.from("trips").delete().eq("id", deletionTripId);
    if (tripRemoval.error) errors.push(`remover viagem de exclusão de QA: ${tripRemoval.error.message}`);
  }

  if (tripId) {
    const removal = await admin.from("trips").delete().eq("id", tripId);
    if (removal.error) errors.push(`remover viagem de QA: ${removal.error.message}`);
  }

  for (const id of createdUsers.reverse()) {
    const removal = await admin.auth.admin.deleteUser(id);
    if (removal.error) errors.push(`remover usuário sintético: ${removal.error.message}`);
  }

  if (errors.length) throw new Error(`Falha na limpeza local dos dados sintéticos: ${errors.join("; ")}`);
}

async function run() {
  const owner = await createActor("owner");
  const editor = await createActor("editor");
  const viewer = await createActor("viewer");
  const outsider = await createActor("outsider");
  const pending = await createActor("pending");
  const raceRecipient = await createActor("race-recipient");
  const anonymous = {
    id: "",
    role: "anonymous",
    client: createClient(baseUrl, anonKey, authOptions),
  };
  const ownerSession = unwrap(await owner.client.auth.getSession(), "verificação da sessão do proprietário");
  assert.equal(ownerSession.session?.user.id, owner.id, "a sessão do proprietário deve continuar isolada após criar outras contas");
  const ownerProfile = unwrap(await owner.client.from("profiles").select("id").eq("id", owner.id).maybeSingle(), "verificação final de RLS do proprietário");
  assert.equal(ownerProfile?.id, owner.id, "o proprietário deve continuar reconhecido pela RLS após criar outras contas");

  const tripTitle = `RLS QA ${suffix}`;
  unwrap(await owner.client.from("trips").insert({
    owner_id: owner.id,
    title: tripTitle,
    destination: "Ambiente local sintético",
    starts_on: "2030-01-01",
    ends_on: "2030-01-05",
    status: "planning",
  }), "criação da viagem de QA");
  const trip = unwrap(await owner.client.from("trips").select("id").eq("owner_id", owner.id).eq("title", tripTitle).single(), "leitura da viagem após o gatilho de membership");
  tripId = trip.id;

  unwrap(await admin.from("trip_members").insert([
    { trip_id: tripId, user_id: editor.id, role: "editor" },
    { trip_id: tripId, user_id: viewer.id, role: "viewer" },
  ]), "criação dos papéis sintéticos");

  const invitation = unwrap(await admin.from("trip_invitations").insert({
    trip_id: tripId,
    invited_by: owner.id,
    invited_user_id: pending.id,
    invited_email: `partiu-rls-pending-${suffix}@example.test`,
    role: "viewer",
    status: "pending",
  }).select("id").single(), "criação do convite sintético pendente");
  invitationId = invitation.id;

  const booking = unwrap(await admin.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "lodging",
    title: "Hospedagem sintética para RLS",
    status: "reserved",
    payment_kind: "cash",
    cash_amount_cents: 1000,
    fees_cents: 0,
    payment_status: "paid",
    refunded_amount_cents: 0,
    disbursed_amount_cents: 1000,
  }).select("id,payment_status,refunded_amount_cents,disbursed_amount_cents").single(), "criação da reserva sintética");
  assert.equal(booking.payment_status, "paid");
  assert.equal(booking.refunded_amount_cents, 0);
  assert.equal(booking.disbursed_amount_cents, 1000);
  const unknownCostBooking = unwrap(await admin.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "other",
    title: "Reserva sintética sem custo informado",
    status: "planned",
    payment_kind: "cash",
    cost_status: "unknown",
  }).select("id,cost_status,cash_amount_cents").single(), "criação da reserva sem custo");
  assert.equal(unknownCostBooking.cost_status, "unknown");
  assert.equal(unknownCostBooking.cash_amount_cents, null);
  fixtureBookingId = booking.id;
  const secondLodgingBooking = unwrap(await admin.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "lodging",
    title: "Segunda hospedagem sintética",
    status: "reserved",
    payment_kind: "cash",
    cash_amount_cents: 2000,
    fees_cents: 0,
  }).select("id").single(), "criação da segunda hospedagem sintética");
  const expandingLodgingBooking = unwrap(await admin.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "lodging",
    title: "Hospedagem que expande período sintética",
    status: "reserved",
    payment_kind: "cash",
    cash_amount_cents: 3000,
    fees_cents: 0,
  }).select("id").single(), "criação da hospedagem sintética com período ampliado");

  const invalidPaymentStatus = await owner.client.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "other",
    title: "Reserva com status financeiro inválido",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 100,
    payment_status: "settled",
  }).select("id").maybeSingle();
  assert.ok(invalidPaymentStatus.error, "status financeiro fora do domínio deve ser recusado");

  const invalidRefund = await owner.client.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "other",
    title: "Reserva com reembolso negativo",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 100,
    refunded_amount_cents: -1,
  }).select("id").maybeSingle();
  assert.ok(invalidRefund.error, "reembolso negativo deve ser recusado");

  const invalidDisbursement = await owner.client.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "other",
    title: "Reserva com desembolso negativo",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 100,
    disbursed_amount_cents: -1,
  }).select("id").maybeSingle();
  assert.ok(invalidDisbursement.error, "desembolso negativo deve ser recusado");

  const invalidUnknownCost = await owner.client.from("bookings").insert({
    trip_id: tripId,
    created_by: owner.id,
    category: "other",
    title: "Reserva marcada sem custo mas com valor",
    status: "planned",
    payment_kind: "cash",
    cost_status: "unknown",
    cash_amount_cents: 100,
  }).select("id").maybeSingle();
  assert.ok(invalidUnknownCost.error, "custo desconhecido não deve aceitar um valor parcial de dinheiro");

  const itineraryStop = unwrap(await owner.client.from("itinerary_stops").insert({
    trip_id: tripId,
    created_by: owner.id,
    city_name: "Cidade de QA",
    region: "Região sintética",
    country: "Brasil",
    starts_on: "2030-01-02",
    ends_on: "2030-01-04",
  }).select("id").single(), "criação da etapa sintética do roteiro");
  fixtureItineraryStopId = itineraryStop.id;
  const itineraryItem = unwrap(await owner.client.from("itinerary_items").insert({
    stop_id: fixtureItineraryStopId,
    created_by: owner.id,
    category: "attraction",
    title: "Atividade sintética de QA",
    planned_on: "2030-01-02",
    duration_minutes: 90,
    travel_minutes: 30,
    priority: "high",
    location_precision: "exact",
    location_source: "Google Maps",
    map_url: "https://maps.google.com/?q=Atividade+de+QA",
    status: "planned",
  }).select("id").single(), "criação da atividade sintética do roteiro");
  fixtureItineraryItemId = itineraryItem.id;
  const planningMetadata = unwrap(await owner.client.from("itinerary_items")
    .select("duration_minutes,travel_minutes,priority,location_precision,location_source")
    .eq("id", fixtureItineraryItemId)
    .single(), "leitura dos metadados de planejamento");
  assert.equal(planningMetadata.duration_minutes, 90);
  assert.equal(planningMetadata.travel_minutes, 30);
  assert.equal(planningMetadata.priority, "high");
  assert.equal(planningMetadata.location_precision, "exact");
  assert.equal(planningMetadata.location_source, "Google Maps");
  const invalidPlanningMetadata = await owner.client.from("itinerary_items").insert({
    stop_id: fixtureItineraryStopId,
    created_by: owner.id,
    category: "attraction",
    title: "Atividade com duração inválida",
    planned_on: "2030-01-02",
    duration_minutes: 2,
  }).select("id").maybeSingle();
  assert.ok(invalidPlanningMetadata.error, "a duração fora do limite deve ser recusada pelo banco");
  const invalidLocationMetadata = await owner.client.from("itinerary_items").insert({
    stop_id: fixtureItineraryStopId,
    created_by: owner.id,
    category: "attraction",
    title: "Atividade com localização inválida",
    planned_on: "2030-01-02",
    location_precision: "unknown",
  }).select("id").maybeSingle();
  assert.ok(invalidLocationMetadata.error, "a precisão de localização inválida deve ser recusada pelo banco");
  const exactWithoutMap = await owner.client.from("itinerary_items").insert({
    stop_id: fixtureItineraryStopId,
    created_by: owner.id,
    category: "attraction",
    title: "Atividade verificada sem mapa",
    planned_on: "2030-01-02",
    location_precision: "exact",
  }).select("id").maybeSingle();
  assert.ok(exactWithoutMap.error, "localização exata sem mapa deve ser recusada pelo banco");

  const lodgingImportPayload = (sourceBookingId, title, startsOn = "2030-01-02", endsOn = "2030-01-03") => [{
    cityName: "Cidade de QA",
    region: "Região sintética",
    country: "Brasil",
    startsOn,
    endsOn,
    notes: "Importação transacional de QA",
    sourceBookingId,
    lodgingName: title,
    lodgingType: "Hotel",
    lodgingAddress: "Rua da validação, 1",
    lodgingMapUrl: "https://www.google.com/maps/search/?api=1&query=Rua+da+validacao+1",
    checkInTime: "15:00",
    checkOutTime: "11:00",
  }];
  const importedLodging = unwrap(await owner.client.rpc("import_lodging_items", {
    requested_trip_id: tripId,
    requested_items: lodgingImportPayload(booking.id, "Hospedagem importada 1"),
  }), "importação transacional da primeira hospedagem");
  assert.equal(importedLodging, 1, "a primeira hospedagem deve virar um item");
  const repeatedImport = unwrap(await owner.client.rpc("import_lodging_items", {
    requested_trip_id: tripId,
    requested_items: lodgingImportPayload(booking.id, "Tentativa duplicada"),
  }), "repetição idempotente da importação");
  assert.equal(repeatedImport, 0, "a mesma reserva não deve gerar item duplicado");
  const secondImport = unwrap(await editor.client.rpc("import_lodging_items", {
    requested_trip_id: tripId,
    requested_items: lodgingImportPayload(secondLodgingBooking.id, "Hospedagem importada 2"),
  }), "importação da segunda hospedagem na mesma cidade");
  assert.equal(secondImport, 1, "duas hospedagens da mesma cidade devem ser itens independentes");
  const expandedImport = unwrap(await owner.client.rpc("import_lodging_items", {
    requested_trip_id: tripId,
    requested_items: lodgingImportPayload(
      expandingLodgingBooking.id,
      "Hospedagem que amplia a etapa",
      "2030-01-01",
      "2030-01-04",
    ),
  }), "importação de hospedagem que expande as datas da etapa");
  assert.equal(expandedImport, 1, "a hospedagem fora do intervalo atual deve ser importada");
  const expandedItem = unwrap(await owner.client.from("itinerary_items")
    .select("stop_id,planned_on,ends_on")
    .eq("source_booking_id", expandingLodgingBooking.id)
    .single(), "leitura do item de hospedagem com período expandido");
  assert.deepEqual(
    { planned_on: expandedItem.planned_on, ends_on: expandedItem.ends_on },
    { planned_on: "2030-01-01", ends_on: "2030-01-04" },
  );
  const expandedStop = unwrap(await owner.client.from("itinerary_stops")
    .select("starts_on,ends_on")
    .eq("id", expandedItem.stop_id)
    .single(), "verificação da expansão das datas da etapa");
  assert.deepEqual(expandedStop, { starts_on: "2030-01-01", ends_on: "2030-01-04" });
  const importedItems = unwrap(await owner.client.from("itinerary_items")
    .select("id,source_booking_id")
    .in("source_booking_id", [booking.id, secondLodgingBooking.id, expandingLodgingBooking.id]), "leitura dos itens importados");
  assert.equal(importedItems.length, 3, "cada hospedagem deve manter seu próprio item");
  for (const actor of [viewer, outsider, pending]) {
    const rejectedImport = await actor.client.rpc("import_lodging_items", {
      requested_trip_id: tripId,
      requested_items: lodgingImportPayload(randomUUID(), `Tentativa negada ${actor.role}`),
    });
    assert.ok(rejectedImport.error, `${actor.role} não pode importar hospedagens`);
  }
  checkpoint("importação atômica de hospedagens: idempotência, múltiplos itens e autorização");

  const beforeCommitKey = randomUUID();
  const beforeCommitFault = makeFaultyFetch({
    pathFragment: "/rest/v1/bookings",
    method: "POST",
    afterCommit: false,
  });
  const beforeCommitClient = await authenticatedClientWithFetch(owner, beforeCommitFault.fetch);
  const beforeCommitPayload = bookingPayload(owner, tripId, "Reserva após timeout pré-commit", beforeCommitKey);
  await assert.rejects(createBookingIdempotently(beforeCommitClient, owner, beforeCommitPayload));
  assert.equal(beforeCommitFault.wasTriggered(), true, "a falha deve ocorrer antes de enviar a gravação");
  const afterTimeout = await createBookingIdempotently(owner.client, owner, beforeCommitPayload);
  const afterTimeoutRows = unwrap(await owner.client
    .from("bookings")
    .select("id")
    .eq("created_by", owner.id)
    .eq("client_request_id", beforeCommitKey), "contagem após retry pré-commit");
  assert.equal(afterTimeoutRows.length, 1);
  assert.ok(afterTimeout.id);

  const afterCommitKey = randomUUID();
  const afterCommitFault = makeFaultyFetch({
    pathFragment: "/rest/v1/bookings",
    method: "POST",
    afterCommit: true,
  });
  const afterCommitClient = await authenticatedClientWithFetch(owner, afterCommitFault.fetch);
  const afterCommitPayload = bookingPayload(owner, tripId, "Reserva recuperada após resposta perdida", afterCommitKey);
  const afterCommit = await createBookingIdempotently(afterCommitClient, owner, afterCommitPayload);
  assert.equal(afterCommitFault.wasTriggered(), true, "o servidor deve confirmar a gravação antes da resposta ser descartada");
  const afterCommitRows = unwrap(await owner.client
    .from("bookings")
    .select("id")
    .eq("created_by", owner.id)
    .eq("client_request_id", afterCommitKey), "contagem após resposta perdida pós-commit");
  assert.equal(afterCommitRows.length, 1, "a recuperação após commit não deve criar duplicata");
  assert.equal(afterCommitRows[0].id, afterCommit.id);
  checkpoint("criação idempotente recuperada após falha pré-commit e resposta perdida pós-commit");

  for (const [actor, expected] of [[owner, true], [editor, true], [viewer, true], [outsider, false], [pending, false]]) {
    await readTrip(actor, tripId, expected, `${actor.role} → viagem`);
    await readBooking(actor, fixtureBookingId, expected, `${actor.role} → reserva`);
    await readItineraryRow(actor, "itinerary_stops", fixtureItineraryStopId, expected, `${actor.role} → etapa do roteiro`);
    await readItineraryRow(actor, "itinerary_items", fixtureItineraryItemId, expected, `${actor.role} → atividade do roteiro`);
  }
  checkpoint("leitura isolada de viagem, reserva e roteiro; convite pendente sem acesso");

  for (const table of [
    "profiles",
    "trips",
    "trip_members",
    "trip_invitations",
    "bookings",
    "booking_attachments",
    "itinerary_stops",
    "itinerary_items",
    "shopping_lists",
    "shopping_items",
    "shopping_item_sources",
    "shopping_item_images",
  ]) {
    assertAnonymousDenied(
      await anonymous.client.from(table).select("*").limit(1),
      `anonymous → ${table}`,
    );
  }
  assertAnonymousDenied(
    await anonymous.client.rpc("accept_trip_invitation", { requested_invitation_id: invitationId }),
    "anonymous → accept_trip_invitation",
  );
  checkpoint("role anon não lê tabelas privadas nem executa RPC de colaboração");

  const shoppingList = unwrap(await owner.client.from("shopping_lists").insert({
    trip_id: tripId,
    created_by: owner.id,
    title: `Lista RLS ${suffix}`,
  }).select("id").single(), "criação da lista de compras sintética");
  const shoppingItem = unwrap(await owner.client.from("shopping_items").insert({
    list_id: shoppingList.id,
    created_by: owner.id,
    title: "Item para validar opção preferida",
  }).select("id").single(), "criação do item de compras sintético");
  const shoppingImagePath = `${tripId}/${shoppingItem.id}/${owner.id}/${randomUUID()}.png`;
  trackedShoppingImagePaths.add(shoppingImagePath);
  const imageWithoutMetadata = await owner.client.storage.from("shopping-images").upload(shoppingImagePath, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  assert.ok(imageWithoutMetadata.error, "upload de imagem sem metadados prévios deve ser negado");
  unwrap(await owner.client.from("shopping_item_images").insert({
    item_id: shoppingItem.id,
    storage_path: shoppingImagePath,
    file_name: "qa-shopping.png",
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    width: 1,
    height: 1,
    is_primary: true,
  }).select("id").single(), "metadados da imagem privada de compras");
  unwrap(await owner.client.storage.from("shopping-images").upload(shoppingImagePath, bytes, {
    contentType: "image/png",
    upsert: false,
  }), "upload da imagem privada de compras pelo proprietário");
  const absentShoppingImagePath = `${tripId}/${shoppingItem.id}/${owner.id}/${randomUUID()}.absent.webp`;
  const absentShoppingImageRemoval = unwrap(
    await owner.client.storage.from("shopping-images").remove([absentShoppingImagePath]),
    "remoção idempotente de caminho de imagem já ausente",
  );
  assert.deepEqual(absentShoppingImageRemoval, [], "remover um objeto já ausente é um sucesso sem objeto removido");
  const memberShoppingImage = unwrap(await viewer.client.storage.from("shopping-images").download(shoppingImagePath), "download da imagem de compras por membro da viagem");
  assert.ok(memberShoppingImage, "membro da viagem deve baixar a imagem privada de compras");
  assertAnonymousStorageDenied(
    await anonymous.client.storage.from("shopping-images").download(shoppingImagePath),
    "anonymous → imagem privada de compras",
  );
  const outsiderShoppingImage = await outsider.client.storage.from("shopping-images").download(shoppingImagePath);
  assert.ok(outsiderShoppingImage.error, "usuário externo não recebe imagem privada de compras");
  checkpoint("Storage de compras privado: membros autorizados, anon e usuários externos negados");

  const sourceA = unwrap(await owner.client.from("shopping_item_sources").insert({
    item_id: shoppingItem.id,
    source_type: "physical",
    is_preferred: true,
    store_name: "Opção A",
  }).select("id").single(), "criação da primeira opção de compra");
  const sourceB = unwrap(await owner.client.from("shopping_item_sources").insert({
    item_id: shoppingItem.id,
    source_type: "physical",
    store_name: "Opção B",
  }).select("id").single(), "criação da segunda opção de compra");

  async function assertPreferred(expectedId, label) {
    const sources = unwrap(await admin.from("shopping_item_sources")
      .select("id,is_preferred")
      .eq("item_id", shoppingItem.id), `leitura administrativa das opções (${label})`);
    assert.equal(sources.filter((source) => source.is_preferred).length, 1, `${label}: deve haver uma única opção preferida`);
    assert.equal(sources.find((source) => source.is_preferred)?.id, expectedId, `${label}: opção preferida inesperada`);
  }

  const ownerSwitch = unwrap(await owner.client.rpc("save_shopping_item_source", {
    p_item_id: shoppingItem.id,
    p_source_id: sourceB.id,
    p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Opção B atualizada", currency: "USD", buffer_days: 2 },
  }), "troca atômica de opção preferida pelo proprietário");
  assert.equal(ownerSwitch.id, sourceB.id);
  await assertPreferred(sourceB.id, "proprietário");

  unwrap(await editor.client.rpc("save_shopping_item_source", {
    p_item_id: shoppingItem.id,
    p_source_id: sourceA.id,
    p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Opção A atualizada", currency: "BRL", buffer_days: 2 },
  }), "troca atômica de opção preferida pelo editor");
  await assertPreferred(sourceA.id, "editor");

  const missingSource = await owner.client.rpc("save_shopping_item_source", {
    p_item_id: shoppingItem.id,
    p_source_id: randomUUID(),
    p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Fonte inexistente", currency: "BRL", buffer_days: 2 },
  });
  assert.ok(missingSource.error, "a função deve rejeitar uma opção inexistente");
  await assertPreferred(sourceA.id, "rollback da opção inexistente");

  const viewerSwitch = await viewer.client.rpc("save_shopping_item_source", {
    p_item_id: shoppingItem.id,
    p_source_id: sourceB.id,
    p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Tentativa do viewer", currency: "BRL", buffer_days: 2 },
  });
  assert.ok(viewerSwitch.error, "viewer não pode chamar a mutação de opções de compra");
  await assertPreferred(sourceA.id, "após tentativa do viewer");

  const outsiderSwitch = await outsider.client.rpc("save_shopping_item_source", {
    p_item_id: shoppingItem.id,
    p_source_id: sourceB.id,
    p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Tentativa externa", currency: "BRL", buffer_days: 2 },
  });
  assert.ok(outsiderSwitch.error, "usuário externo não pode chamar a mutação de opções de compra");
  await assertPreferred(sourceA.id, "após tentativa de usuário externo");

  const concurrentSwitches = await Promise.all([
    owner.client.rpc("save_shopping_item_source", {
      p_item_id: shoppingItem.id,
      p_source_id: sourceA.id,
      p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Opção A em concorrência", currency: "BRL", buffer_days: 2 },
    }),
    editor.client.rpc("save_shopping_item_source", {
      p_item_id: shoppingItem.id,
      p_source_id: sourceB.id,
      p_source_payload: { source_type: "physical", is_preferred: true, store_name: "Opção B em concorrência", currency: "USD", buffer_days: 2 },
    }),
  ]);
  for (const result of concurrentSwitches) assert.equal(result.error, null, "trocas concorrentes devem serializar sem violar a unicidade");
  const afterConcurrentSwitches = unwrap(await admin.from("shopping_item_sources")
    .select("id,is_preferred")
    .eq("item_id", shoppingItem.id), "leitura após troca concorrente de opções");
  const preferredAfterRace = afterConcurrentSwitches.filter((source) => source.is_preferred);
  assert.equal(preferredAfterRace.length, 1, "trocas simultâneas devem preservar exatamente uma opção preferida");
  assert.ok([sourceA.id, sourceB.id].includes(preferredAfterRace[0].id));
  checkpoint("opções preferidas são trocadas atomicamente, com rollback e autorização de editor");

  for (const actor of [owner, editor]) {
    const title = `Reserva permitida ${actor.role} ${randomUUID()}`;
    const id = await createBooking(actor, tripId, title);
    unwrap(await actor.client.from("bookings").update({ title: `${title} atualizada` }).eq("id", id).select("id").single(), `edição permitida ${actor.role}`);
    const removable = unwrap(await actor.client.from("bookings").insert({
      trip_id: tripId,
      created_by: actor.id,
      category: "other",
      title: `Reserva removível ${actor.role} ${randomUUID()}`,
      status: "planned",
      payment_kind: "cash",
      cash_amount_cents: 0,
      fees_cents: 0,
    }).select("id").single(), `criação para exclusão ${actor.role}`);
    unwrap(await actor.client.from("bookings").delete().eq("id", removable.id).select("id").single(), `exclusão permitida ${actor.role}`);
  }

  for (const actor of [viewer, outsider, pending]) {
    const title = `Reserva proibida ${actor.role} ${randomUUID()}`;
    await rejectedWrite(await actor.client.from("bookings").insert({
      trip_id: tripId,
      created_by: actor.id,
      category: "lodging",
      title,
      status: "reserved",
      payment_kind: "cash",
      cash_amount_cents: 1000,
      fees_cents: 0,
    }).select("id").maybeSingle(), `${actor.role} não pode criar reserva`);
    await rejectedWrite(await actor.client.from("bookings").update({ title: `Alterada por ${actor.role}` }).eq("id", fixtureBookingId).select("id").maybeSingle(), `${actor.role} não pode editar reserva`);
    await rejectedWrite(await actor.client.from("bookings").delete().eq("id", fixtureBookingId).select("id").maybeSingle(), `${actor.role} não pode excluir reserva`);
  }
  checkpoint("criação, edição e exclusão: editor permitido, viewer/externo negados");

  for (const actor of [owner, editor]) {
    const suffix = randomUUID();
    const stop = unwrap(await actor.client.from("itinerary_stops").insert({
      trip_id: tripId,
      created_by: actor.id,
      city_name: `Etapa ${actor.role} ${suffix}`,
      starts_on: "2030-01-02",
      ends_on: "2030-01-03",
    }).select("id").single(), `criação de etapa permitida (${actor.role})`);
    unwrap(await actor.client.from("itinerary_stops").update({ city_name: `Etapa editada ${actor.role} ${suffix}` }).eq("id", stop.id).select("id").single(), `edição de etapa permitida (${actor.role})`);
    unwrap(await actor.client.from("itinerary_stops").delete().eq("id", stop.id).select("id").single(), `exclusão de etapa permitida (${actor.role})`);

    const item = unwrap(await actor.client.from("itinerary_items").insert({
      stop_id: fixtureItineraryStopId,
      created_by: actor.id,
      category: "attraction",
      title: `Atividade ${actor.role} ${suffix}`,
      planned_on: "2030-01-03",
    }).select("id").single(), `criação de atividade permitida (${actor.role})`);
    unwrap(await actor.client.from("itinerary_items").update({ title: `Atividade editada ${actor.role} ${suffix}` }).eq("id", item.id).select("id").single(), `edição de atividade permitida (${actor.role})`);
    unwrap(await actor.client.from("itinerary_items").delete().eq("id", item.id).select("id").single(), `exclusão de atividade permitida (${actor.role})`);
  }

  for (const actor of [viewer, outsider, pending]) {
    const suffix = randomUUID();
    await rejectedWrite(await actor.client.from("itinerary_stops").insert({
      trip_id: tripId,
      created_by: actor.id,
      city_name: `Etapa negada ${actor.role} ${suffix}`,
      starts_on: "2030-01-02",
      ends_on: "2030-01-03",
    }).select("id").maybeSingle(), `${actor.role} não pode criar etapa do roteiro`);
    await rejectedWrite(await actor.client.from("itinerary_stops").update({ city_name: `Alterada ${actor.role}` }).eq("id", fixtureItineraryStopId).select("id").maybeSingle(), `${actor.role} não pode editar etapa do roteiro`);
    await rejectedWrite(await actor.client.from("itinerary_stops").delete().eq("id", fixtureItineraryStopId).select("id").maybeSingle(), `${actor.role} não pode excluir etapa do roteiro`);
    await rejectedWrite(await actor.client.from("itinerary_items").insert({
      stop_id: fixtureItineraryStopId,
      created_by: actor.id,
      category: "attraction",
      title: `Atividade negada ${actor.role} ${suffix}`,
      planned_on: "2030-01-03",
    }).select("id").maybeSingle(), `${actor.role} não pode criar atividade do roteiro`);
    await rejectedWrite(await actor.client.from("itinerary_items").update({ title: `Alterada ${actor.role}` }).eq("id", fixtureItineraryItemId).select("id").maybeSingle(), `${actor.role} não pode editar atividade do roteiro`);
    await rejectedWrite(await actor.client.from("itinerary_items").delete().eq("id", fixtureItineraryItemId).select("id").maybeSingle(), `${actor.role} não pode excluir atividade do roteiro`);
  }
  checkpoint("roteiro: owner/editor podem gravar; viewer, externo e convite pendente não podem");

  const originalVersion = unwrap(await owner.client
    .from("bookings")
    .select("updated_at")
    .eq("id", fixtureBookingId)
    .single(), "versão da reserva antes da edição concorrente");
  unwrap(await editor.client
    .from("bookings")
    .update({ title: "Alteração mais recente do editor" })
    .eq("id", fixtureBookingId)
    .eq("updated_at", originalVersion.updated_at)
    .select("id")
    .single(), "primeira edição concorrente do editor");
  const staleEdit = await owner.client
    .from("bookings")
    .update({ title: "Tentativa antiga do proprietário" })
    .eq("id", fixtureBookingId)
    .eq("updated_at", originalVersion.updated_at)
    .select("id")
    .maybeSingle();
  assert.equal(staleEdit.error, null, "a gravação obsoleta deve resultar em zero linhas, sem erro do banco");
  assert.equal(staleEdit.data, null, "o formulário antigo não deve substituir a versão recente");
  const preserved = unwrap(await owner.client.from("bookings").select("title").eq("id", fixtureBookingId).single(), "verificação da edição concorrente");
  assert.equal(preserved.title, "Alteração mais recente do editor");
  checkpoint("edição concorrente mantém a versão mais recente e recusa o formulário obsoleto");

  await rejectedWrite(await owner.client.from("trip_members").insert({ trip_id: tripId, user_id: outsider.id, role: "owner" }).select("user_id").maybeSingle(), "o proprietário não pode elevar diretamente o papel por REST");
  await rejectedWrite(await pending.client.from("trip_invitations").update({ role: "editor", status: "accepted" }).eq("id", invitationId).select("id").maybeSingle(), "o convite não pode ser elevado diretamente por REST");
  const wrongAcceptance = await outsider.client.rpc("accept_trip_invitation", { requested_invitation_id: invitationId });
  assert.ok(wrongAcceptance.error, "usuário diferente do destinatário não pode aceitar o convite");
  assert.equal(unwrap(await admin.from("trip_members").select("user_id").eq("trip_id", tripId).eq("user_id", outsider.id).maybeSingle(), "verificação do papel do usuário externo"), null);

  // Matriz de revogação de convites:
  const revokeTarget = unwrap(await admin.from("trip_invitations").insert({
    trip_id: tripId,
    invited_by: owner.id,
    invited_user_id: pending.id,
    invited_email: `partiu-rls-revoke-${suffix}@example.test`,
    role: "viewer",
    status: "pending",
  }).select("id").single(), "criação de convite para teste de revogação");

  // 1. Editor, viewer, convidado (pending) e usuário externo não podem revogar convite
  const editorRevoke = await editor.client.rpc("revoke_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.ok(editorRevoke.error, "editor não pode revogar convite");
  const viewerRevoke = await viewer.client.rpc("revoke_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.ok(viewerRevoke.error, "viewer não pode revogar convite");
  const pendingRevoke = await pending.client.rpc("revoke_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.ok(pendingRevoke.error, "convidado não pode revogar convite");
  const outsiderRevoke = await outsider.client.rpc("revoke_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.ok(outsiderRevoke.error, "usuário externo não pode revogar convite");

  const stillPending = unwrap(await admin.from("trip_invitations").select("status").eq("id", revokeTarget.id).single(), "verificação de status inalterado");
  assert.equal(stillPending.status, "pending");

  // 2. Owner pode revogar convite pendente com sucesso
  const ownerRevoke = await owner.client.rpc("revoke_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.equal(ownerRevoke.error, null, "proprietário deve conseguir revogar convite pendente");

  const revokedRow = unwrap(await admin.from("trip_invitations").select("status,responded_at").eq("id", revokeTarget.id).single(), "verificação do convite revogado");
  assert.equal(revokedRow.status, "revoked");
  assert.ok(revokedRow.responded_at, "responded_at deve ser gravado ao revogar");

  // 3. Chamada repetida pelo proprietário após revogação é idempotente
  const ownerRepeatRevoke = await owner.client.rpc("revoke_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.equal(ownerRepeatRevoke.error, null, "chamada repetida pelo proprietário deve ser idempotente");

  // 4. Corrida com aceite: convite já revogado não pode ser aceito, mantendo estado terminal e sem membro adicionado
  const acceptOnRevoked = await pending.client.rpc("accept_trip_invitation", { requested_invitation_id: revokeTarget.id });
  assert.ok(acceptOnRevoked.error, "convite revogado não pode ser aceito");
  const afterAcceptAttempt = unwrap(await admin.from("trip_invitations").select("status").eq("id", revokeTarget.id).single(), "status após tentativa de aceite em convite revogado");
  assert.equal(afterAcceptAttempt.status, "revoked", "status terminal revogado não deve ser sobrescrito por aceite");

  // 5. Corrida inversa: convite aceito não pode ser revogado e não é reescrito
  const acceptedTarget = unwrap(await admin.from("trip_invitations").insert({
    trip_id: tripId,
    invited_by: owner.id,
    invited_user_id: outsider.id,
    invited_email: `partiu-rls-accepted-terminal-${suffix}@example.test`,
    role: "viewer",
    status: "pending",
  }).select("id").single(), "criação de convite para teste de aceite prévio");

  const acceptSuccess = await outsider.client.rpc("accept_trip_invitation", { requested_invitation_id: acceptedTarget.id });
  assert.equal(acceptSuccess.error, null, "aceite prévio deve suceder");

  const revokeOnAccepted = await owner.client.rpc("revoke_trip_invitation", { requested_invitation_id: acceptedTarget.id });
  assert.ok(revokeOnAccepted.error, "convite já aceito não pode ser revogado");
  const afterRevokeOnAccepted = unwrap(await admin.from("trip_invitations").select("status").eq("id", acceptedTarget.id).single(), "verificação de convite aceito não reescrito");
  assert.equal(afterRevokeOnAccepted.status, "accepted", "convite aceito terminal não deve ser reescrito para revoked");
  unwrap(await admin.from("trip_members").delete().eq("trip_id", tripId).eq("user_id", outsider.id), "limpeza do membro sintético outsider");

  // 6. Convite recusado ou expirado não pode ser revogado
  const declinedTarget = unwrap(await admin.from("trip_invitations").insert({
    trip_id: tripId,
    invited_by: owner.id,
    invited_user_id: pending.id,
    invited_email: `partiu-rls-declined-${suffix}@example.test`,
    role: "viewer",
    status: "declined",
    responded_at: new Date().toISOString(),
  }).select("id").single(), "criação de convite recusado");

  const revokeOnDeclined = await owner.client.rpc("revoke_trip_invitation", { requested_invitation_id: declinedTarget.id });
  assert.ok(revokeOnDeclined.error, "convite recusado não pode ser revogado");
  const afterRevokeOnDeclined = unwrap(await admin.from("trip_invitations").select("status").eq("id", declinedTarget.id).single(), "verificação de convite recusado não reescrito");
  assert.equal(afterRevokeOnDeclined.status, "declined");

  const expiredTarget = unwrap(await admin.from("trip_invitations").insert({
    trip_id: tripId,
    invited_by: owner.id,
    invited_user_id: pending.id,
    invited_email: `partiu-rls-expired-${suffix}@example.test`,
    role: "viewer",
    status: "expired",
    expires_at: new Date(Date.now() - 3600000).toISOString(),
    responded_at: new Date().toISOString(),
  }).select("id").single(), "criação de convite expirado");

  const revokeOnExpired = await owner.client.rpc("revoke_trip_invitation", { requested_invitation_id: expiredTarget.id });
  assert.ok(revokeOnExpired.error, "convite expirado não pode ser revogado");
  const afterRevokeOnExpired = unwrap(await admin.from("trip_invitations").select("status").eq("id", expiredTarget.id).single(), "verificação de convite expirado");
  assert.equal(afterRevokeOnExpired.status, "expired");

  // 7. Corrida real entre aceite e revogação: o lock SQL deve permitir apenas um estado terminal.
  const concurrentTarget = unwrap(await admin.from("trip_invitations").insert({
    trip_id: tripId,
    invited_by: owner.id,
    invited_user_id: raceRecipient.id,
    invited_email: `partiu-rls-concurrent-${suffix}@example.test`,
    role: "viewer",
    status: "pending",
  }).select("id").single(), "criação de convite para corrida concorrente");

  const [concurrentRevoke, concurrentAccept] = await Promise.all([
    owner.client.rpc("revoke_trip_invitation", { requested_invitation_id: concurrentTarget.id }),
    raceRecipient.client.rpc("accept_trip_invitation", { requested_invitation_id: concurrentTarget.id }),
  ]);
  const concurrentFinal = unwrap(
    await admin.from("trip_invitations").select("status").eq("id", concurrentTarget.id).single(),
    "leitura do estado final após corrida de aceite e revogação",
  );
  const raceMembership = unwrap(
    await admin.from("trip_members").select("user_id").eq("trip_id", tripId).eq("user_id", raceRecipient.id).maybeSingle(),
    "verificação de membership após corrida de aceite e revogação",
  );

  if (concurrentFinal.status === "accepted") {
    assert.equal(concurrentAccept.error, null, "se o aceite vencer a corrida, ele deve concluir com sucesso");
    assert.ok(concurrentRevoke.error, "a revogação deve recusar um convite já aceito");
    assert.equal(raceMembership?.user_id, raceRecipient.id, "o aceite vencedor deve criar o membership");
  } else {
    assert.equal(concurrentFinal.status, "revoked", "a corrida deve terminar somente em accepted ou revoked");
    assert.equal(concurrentRevoke.error, null, "se a revogação vencer a corrida, ela deve concluir com sucesso");
    assert.ok(concurrentAccept.error, "o aceite deve recusar convite revogado");
    assert.equal(raceMembership, null, "um convite revogado não deve criar membership");
  }
  unwrap(await admin.from("trip_members").delete().eq("trip_id", tripId).eq("user_id", raceRecipient.id), "limpeza do membership sintético da corrida");

  checkpoint("papéis e convites protegidos contra elevação e corrida concorrente via REST/RPC");

  const metadataBeforeCommitKey = randomUUID();
  const metadataBeforeCommitFault = makeFaultyFetch({
    pathFragment: "/rest/v1/booking_attachments",
    method: "POST",
    afterCommit: false,
  });
  const metadataBeforeCommitClient = await authenticatedClientWithFetch(owner, metadataBeforeCommitFault.fetch);
  await assert.rejects(addAttachment(owner, "pending_upload", metadataBeforeCommitKey, metadataBeforeCommitClient));
  assert.equal(metadataBeforeCommitFault.wasTriggered(), true);
  const noMetadataBeforeRetry = unwrap(await owner.client
    .from("booking_attachments")
    .select("id")
    .eq("booking_id", fixtureBookingId)
    .eq("client_request_id", metadataBeforeCommitKey)
    .maybeSingle(), "verificação da falha de metadados pré-commit");
  assert.equal(noMetadataBeforeRetry, null, "a falha anterior ao commit não deve deixar metadados órfãos");
  const retriedMetadata = await addAttachment(owner, "pending_upload", metadataBeforeCommitKey, owner.client);
  assert.ok(retriedMetadata.id);

  const metadataAfterCommitKey = randomUUID();
  const metadataAfterCommitFault = makeFaultyFetch({
    pathFragment: "/rest/v1/booking_attachments",
    method: "POST",
    afterCommit: true,
  });
  const metadataAfterCommitClient = await authenticatedClientWithFetch(owner, metadataAfterCommitFault.fetch);
  const ownerAttachment = await addAttachment(owner, "pending_upload", metadataAfterCommitKey, metadataAfterCommitClient);
  assert.equal(metadataAfterCommitFault.wasTriggered(), true, "metadados devem ser recuperados após resposta perdida pós-commit");
  const recoveredMetadataRows = unwrap(await owner.client
    .from("booking_attachments")
    .select("id")
    .eq("booking_id", fixtureBookingId)
    .eq("client_request_id", metadataAfterCommitKey), "contagem de metadados após resposta perdida");
  assert.equal(recoveredMetadataRows.length, 1);
  checkpoint("metadados do anexo recuperáveis após falha antes/depois do commit");

  const duplicateAttachment = await owner.client.from("booking_attachments").insert({
    booking_id: fixtureBookingId,
    uploaded_by: owner.id,
    storage_path: ownerAttachment.path,
    file_name: ownerAttachment.fileName,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    client_request_id: ownerAttachment.requestId,
    lifecycle_status: "pending_upload",
  }).select("id").maybeSingle();
  assert.equal(duplicateAttachment.error?.code, "23505", "a chave idempotente do comprovante deve rejeitar metadados duplicados");
  const originalAttachment = unwrap(await owner.client.from("booking_attachments")
    .select("id")
    .eq("booking_id", fixtureBookingId)
    .eq("client_request_id", ownerAttachment.requestId)
    .maybeSingle(), "recuperação dos metadados do comprovante após duplicata");
  assert.equal(originalAttachment?.id, ownerAttachment.id);

  const storageResponseFault = makeFaultyFetch({
    pathFragment: "/storage/v1/object/booking-attachments/",
    method: "POST",
    afterCommit: true,
  });
  const interruptedStorageClient = await authenticatedClientWithFetch(owner, storageResponseFault.fetch);
  const interruptedUpload = await interruptedStorageClient.storage.from("booking-attachments").upload(ownerAttachment.path, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  assert.ok(interruptedUpload.error, "o cliente deve observar a perda simulada da resposta do upload");
  assert.equal(storageResponseFault.wasTriggered(), true, "o arquivo deve ter sido gravado antes de a resposta ser descartada");
  assert.equal(unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: ownerAttachment.id,
    requested_status: "failed",
  }), "registro da resposta perdida do comprovante"), "failed");
  assert.equal(unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: ownerAttachment.id,
    requested_status: "pending_upload",
  }), "retomada do envio do comprovante"), "pending_upload");
  const duplicateUpload = await owner.client.storage.from("booking-attachments").upload(ownerAttachment.path, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  const duplicateStatus = Number(duplicateUpload.error?.statusCode ?? duplicateUpload.error?.status);
  assert.ok(
    duplicateUpload.error && (duplicateStatus === 409 || /already exists|resourcealreadyexists|duplicate/i.test(duplicateUpload.error.message)),
    "o retry do objeto já gravado deve ser reconhecido como conflito idempotente",
  );
  assert.equal(unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: ownerAttachment.id,
    requested_status: "ready",
  }), "confirmação após retry do proprietário"), "ready");

  const viewerUrl = unwrap(await viewer.client.storage.from("booking-attachments").createSignedUrl(ownerAttachment.path, 60), "URL assinada do visualizador membro");
  assert.ok(viewerUrl.signedUrl);
  assertAnonymousStorageDenied(
    await anonymous.client.storage.from("booking-attachments").download(ownerAttachment.path),
    "anonymous → comprovante privado",
  );
  const outsiderUrl = await outsider.client.storage.from("booking-attachments").createSignedUrl(ownerAttachment.path, 60);
  assert.ok(outsiderUrl.error, "usuário externo não recebe URL assinada");
  const pendingUrl = await pending.client.storage.from("booking-attachments").createSignedUrl(ownerAttachment.path, 60);
  assert.ok(pendingUrl.error, "destinatário ainda pendente não recebe URL assinada");

  const viewerPending = await addAttachment(viewer, "pending_upload");
  const viewerTransition = await viewer.client.rpc("transition_booking_attachment", {
    requested_attachment_id: viewerPending.id,
    requested_status: "ready",
  });
  assert.ok(viewerTransition.error, "visualizador não pode alterar estado do comprovante");
  const viewerUpload = await viewer.client.storage.from("booking-attachments").upload(viewerPending.path, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  assert.ok(viewerUpload.error, "visualizador não pode enviar comprovante");
  await rejectedWrite(await viewer.client.from("booking_attachments").delete().eq("id", ownerAttachment.id).select("id").maybeSingle(), "visualizador não pode excluir metadados de comprovante");
  assert.equal(unwrap(await admin.from("booking_attachments").select("id").eq("id", ownerAttachment.id).maybeSingle(), "comprovação de que o anexo do proprietário foi preservado")?.id, ownerAttachment.id);

  const editorAttachment = await addAttachment(editor, "pending_upload");
  unwrap(await editor.client.storage.from("booking-attachments").upload(editorAttachment.path, bytes, {
    contentType: "image/png",
    upsert: false,
  }), "upload autorizado do editor");
  assert.equal(unwrap(await editor.client.rpc("transition_booking_attachment", {
    requested_attachment_id: editorAttachment.id,
    requested_status: "ready",
  }), "confirmação ready do editor"), "ready");

  const externalUpload = await outsider.client.storage.from("booking-attachments").upload(
    `${fixtureBookingId}/${outsider.id}/${randomUUID()}.png`, bytes, { contentType: "image/png", upsert: false },
  );
  assert.ok(externalUpload.error, "usuário externo não pode enviar comprovante");
  const unregisteredBookingPath = `${fixtureBookingId}/${owner.id}/${randomUUID()}.png`;
  trackedStoragePaths.add(unregisteredBookingPath);
  const unregisteredBookingUpload = await owner.client.storage.from("booking-attachments").upload(
    unregisteredBookingPath, bytes, { contentType: "image/png", upsert: false },
  );
  assert.ok(unregisteredBookingUpload.error, "owner não pode enviar arquivo sem metadados pendentes associados");
  assert.equal(await storageObjectExists(unregisteredBookingPath), false,
    "upload de comprovante sem metadados não pode criar objeto órfão");
  await viewer.client.storage.from("booking-attachments").remove([editorAttachment.path]);
  assert.equal(await storageObjectExists(editorAttachment.path), true, "o arquivo deve continuar presente após tentativa de remoção pelo visualizador");
  checkpoint("Storage privado: upload, URL assinada, transição e exclusão protegidos");

  unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: ownerAttachment.id,
    requested_status: "pending_delete",
  }), "marcação de remoção do proprietário");
  const hiddenDuringDelete = await viewer.client.storage.from("booking-attachments").createSignedUrl(ownerAttachment.path, 60);
  assert.ok(hiddenDuringDelete.error, "anexo pending_delete não deve gerar URL assinada");

  assert.equal(unwrap(await owner.client.rpc("verify_booking_attachment_storage_cleared", {
    requested_attachment_id: ownerAttachment.id,
  }), "verificação do objeto pelo proprietário"), false, "o proprietário deve saber que o objeto ainda existe");
  assert.equal(unwrap(await editor.client.rpc("verify_booking_attachment_storage_cleared", {
    requested_attachment_id: ownerAttachment.id,
  }), "verificação do objeto pelo editor"), false, "o editor deve poder retomar a exclusão autorizada");
  for (const actor of [viewer, outsider, pending, anonymous]) {
    assertAnonymousDenied(
      await actor.client.rpc("verify_booking_attachment_storage_cleared", {
        requested_attachment_id: ownerAttachment.id,
      }),
      `${actor.role} → verificação de comprovante`,
    );
  }
  const cleanupProbe = await addAttachment(owner, "pending_upload");
  unwrap(await owner.client.storage.from("booking-attachments").upload(cleanupProbe.path, bytes, {
    contentType: "image/png",
    upsert: false,
  }), "upload do comprovante para validar a limpeza individual");
  unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: cleanupProbe.id,
    requested_status: "ready",
  }), "publicação do comprovante de validação como ready");
  unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: cleanupProbe.id,
    requested_status: "pending_delete",
  }), "preparação do comprovante de validação para remoção");
  const removedProbe = unwrap(await owner.client.storage.from("booking-attachments").remove([cleanupProbe.path]), "remoção do objeto de teste");
  assert.deepEqual((removedProbe || []).map((file) => file.name), [cleanupProbe.path]);
  assert.equal(unwrap(await owner.client.rpc("verify_booking_attachment_storage_cleared", {
    requested_attachment_id: cleanupProbe.id,
  }), "confirmação de remoção pelo banco"), true, "a exclusão só pode prosseguir após o objeto desaparecer");
  checkpoint("confirmação de exclusão de comprovante por RPC restrito a proprietário/editor");

  const accepted = await pending.client.rpc("accept_trip_invitation", { requested_invitation_id: invitationId });
  unwrap(accepted, "aceitação do convite pendente");
  await readTrip(pending, tripId, true, "viewer após aceitar convite");
  await readBooking(pending, fixtureBookingId, true, "viewer após aceitar convite → reserva");
  await rejectedWrite(await pending.client.from("bookings").insert({
    trip_id: tripId,
    created_by: pending.id,
    category: "lodging",
    title: `Tentativa após aceitar ${randomUUID()}`,
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 0,
    fees_cents: 0,
  }).select("id").maybeSingle(), "viewer que aceitou convite continua sem poder gravar");
  checkpoint("aceitação libera leitura sem elevar viewer a editor");

  for (const [actor, attachment] of [[owner, ownerAttachment], [editor, editorAttachment]]) {
    if (actor === owner) {
      const removalFault = makeFaultyFetch({
        pathFragment: "/storage/v1/object/booking-attachments",
        method: "DELETE",
        afterCommit: false,
      });
      const interruptedRemovalClient = await authenticatedClientWithFetch(owner, removalFault.fetch);
      const interruptedRemoval = await interruptedRemovalClient.storage.from("booking-attachments").remove([attachment.path]);
      assert.ok(interruptedRemoval.error, "a falha simulada deve impedir a remoção do comprovante");
      assert.equal(removalFault.wasTriggered(), true);
      assert.equal(await storageObjectExists(attachment.path), true, "o arquivo deve permanecer recuperável após falha de remoção");
      const pendingDeleteMetadata = unwrap(await admin.from("booking_attachments")
        .select("lifecycle_status")
        .eq("id", attachment.id)
        .single(), "estado do anexo após falha de remoção");
      assert.equal(pendingDeleteMetadata.lifecycle_status, "pending_delete");
    }
    unwrap(await actor.client.storage.from("booking-attachments").remove([attachment.path]), `remoção autorizada no Storage (${actor.role})`);
    const deleted = await actor.client.from("booking_attachments").delete().eq("id", attachment.id).select("id").single();
    unwrap(deleted, `remoção autorizada dos metadados (${actor.role})`);
  }
  checkpoint("falha de remoção preserva autorização e permite concluir a exclusão no retry");

  const deletionTripTitle = `Trip delete QA ${suffix}`;
  unwrap(await owner.client.from("trips").insert({
    owner_id: owner.id,
    title: deletionTripTitle,
    destination: "Ambiente local sintético — exclusão recuperável",
    starts_on: "2030-02-01",
    ends_on: "2030-02-05",
    status: "planning",
  }), "criação da viagem sintética para exclusão recuperável");
  const deletionTrip = unwrap(await owner.client.from("trips")
    .select("id,title,updated_at")
    .eq("owner_id", owner.id)
    .eq("title", deletionTripTitle)
    .single(), "leitura da viagem sintética para exclusão recuperável");
  deletionTripId = deletionTrip.id;
  unwrap(await admin.from("trip_members").insert({
    trip_id: deletionTripId,
    user_id: editor.id,
    role: "editor",
  }), "vínculo do editor à viagem de exclusão sintética");

  const ownerEdit = unwrap(await owner.client.from("trips")
    .update({ title: `${deletionTripTitle} — alteração do proprietário` })
    .eq("id", deletionTripId)
    .eq("updated_at", deletionTrip.updated_at)
    .select("id,updated_at")
    .single(), "primeira edição com versão capturada");
  assert.notEqual(ownerEdit.updated_at, deletionTrip.updated_at,
    "a gravação confirmada precisa avançar a versão do registro");

  const staleEditorEdit = await editor.client.from("trips")
    .update({ title: `${deletionTripTitle} — gravação obsoleta do editor` })
    .eq("id", deletionTripId)
    .eq("updated_at", deletionTrip.updated_at)
    .select("id,updated_at")
    .single();
  assert.equal(staleEditorEdit.error?.code, "PGRST116",
    "a segunda aba com versão antiga deve receber conflito, não sucesso vazio");
  const afterConflict = unwrap(await owner.client.from("trips")
    .select("title")
    .eq("id", deletionTripId)
    .single(), "confirmação da primeira edição após conflito");
  assert.equal(afterConflict.title, `${deletionTripTitle} — alteração do proprietário`,
    "a edição concorrente não pode sobrescrever o valor confirmado");
  checkpoint("duas sessões com a mesma versão: a segunda edição obsoleta é rejeitada sem sobrescrever a primeira");

  const deletionBooking = unwrap(await owner.client.from("bookings").insert({
    trip_id: deletionTripId,
    created_by: owner.id,
    category: "lodging",
    title: "Comprovante para exclusão recuperável",
    status: "reserved",
    payment_kind: "cash",
    cash_amount_cents: 1000,
    fees_cents: 0,
  }).select("id").single(), "criação da reserva da viagem de exclusão sintética");
  const crossTripSource = await owner.client.rpc("import_lodging_items", {
    requested_trip_id: tripId,
    requested_items: lodgingImportPayload(deletionBooking.id, "Origem de outra viagem"),
  });
  assert.match(
    crossTripSource.error?.message ?? "",
    /A reserva de origem não é uma hospedagem desta viagem/,
    "até um proprietário/editor deve ser impedido de importar uma reserva pertencente a outra viagem",
  );
  const nonLodgingSource = await owner.client.rpc("import_lodging_items", {
    requested_trip_id: tripId,
    requested_items: lodgingImportPayload(unknownCostBooking.id, "Origem sem categoria de hospedagem"),
  });
  assert.match(
    nonLodgingSource.error?.message ?? "",
    /A reserva de origem não é uma hospedagem desta viagem/,
    "até um proprietário/editor deve ser impedido de importar uma reserva que não seja hospedagem",
  );
  const invalidSourceItems = unwrap(await owner.client.from("itinerary_items")
    .select("id")
    .in("source_booking_id", [deletionBooking.id, unknownCostBooking.id]), "verificação de rollback para fontes inválidas");
  assert.equal(invalidSourceItems.length, 0, "fontes inválidas não podem criar itens de roteiro");
  const deletionBookingPath = `${deletionBooking.id}/${owner.id}/${randomUUID()}.png`;
  const deletionBookingFileName = deletionBookingPath.split("/").at(-1);
  const deletionPendingBookingPath = `${deletionBooking.id}/${owner.id}/${randomUUID()}.png`;
  const deletionPendingBookingFileName = deletionPendingBookingPath.split("/").at(-1);
  const expectedDeletionBookingPaths = [deletionBookingPath, deletionPendingBookingPath].sort();
  trackedStoragePaths.add(deletionBookingPath);
  trackedStoragePaths.add(deletionPendingBookingPath);
  const deletionBookingAttachment = unwrap(await owner.client.from("booking_attachments").insert({
    booking_id: deletionBooking.id,
    uploaded_by: owner.id,
    storage_path: deletionBookingPath,
    file_name: deletionBookingFileName,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    client_request_id: randomUUID(),
    lifecycle_status: "pending_upload",
  }).select("id").single(), "metadados do comprovante da viagem de exclusão sintética");
  unwrap(await owner.client.storage.from("booking-attachments").upload(deletionBookingPath, bytes, {
    contentType: "image/png",
    upsert: false,
  }), "upload do comprovante da viagem de exclusão sintética");
  unwrap(await owner.client.rpc("transition_booking_attachment", {
    requested_attachment_id: deletionBookingAttachment.id,
    requested_status: "ready",
  }), "confirmação do comprovante da viagem de exclusão sintética");
  unwrap(await owner.client.from("booking_attachments").insert({
    booking_id: deletionBooking.id,
    uploaded_by: owner.id,
    storage_path: deletionPendingBookingPath,
    file_name: deletionPendingBookingFileName,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    client_request_id: randomUUID(),
    lifecycle_status: "pending_upload",
  }).select("id").single(), "metadados do comprovante pendente da viagem de exclusão sintética");

  const deletionList = unwrap(await owner.client.from("shopping_lists").insert({
    trip_id: deletionTripId,
    created_by: owner.id,
    title: `Lista da viagem de exclusão ${suffix}`,
  }).select("id").single(), "criação da lista da viagem de exclusão sintética");
  const deletionItem = unwrap(await owner.client.from("shopping_items").insert({
    list_id: deletionList.id,
    created_by: owner.id,
    title: "Imagem para exclusão recuperável",
  }).select("id").single(), "criação do item da viagem de exclusão sintética");
  const deletionShoppingPath = `${deletionTripId}/${deletionItem.id}/${owner.id}/${randomUUID()}.png`;
  const deletionShoppingFileName = deletionShoppingPath.split("/").at(-1);
  const deletionPendingImagePath = `${deletionTripId}/${deletionItem.id}/${owner.id}/${randomUUID()}.png`;
  const deletionPendingImageFileName = deletionPendingImagePath.split("/").at(-1);
  const expectedDeletionImagePaths = [deletionShoppingPath, deletionPendingImagePath].sort();
  trackedShoppingImagePaths.add(deletionShoppingPath);
  unwrap(await owner.client.from("shopping_item_images").insert({
    item_id: deletionItem.id,
    storage_path: deletionShoppingPath,
    file_name: deletionShoppingFileName,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    width: 1,
    height: 1,
    is_primary: true,
  }).select("id").single(), "metadados da imagem da viagem de exclusão sintética");
  unwrap(await owner.client.from("shopping_item_images").insert({
    item_id: deletionItem.id,
    storage_path: deletionPendingImagePath,
    file_name: deletionPendingImageFileName,
    content_type: "image/png",
    size_bytes: bytes.byteLength,
    width: 1,
    height: 1,
    is_primary: false,
  }).select("id").single(), "metadados da imagem ainda não enviada da viagem de exclusão sintética");
  unwrap(await owner.client.storage.from("shopping-images").upload(deletionShoppingPath, bytes, {
    contentType: "image/png",
    upsert: false,
  }), "upload da imagem da viagem de exclusão sintética");

  const editorPrepare = await editor.client.rpc("prepare_trip_deletion", {
    requested_trip_id: deletionTripId,
  });
  assert.ok(editorPrepare.error, "editor não pode preparar a exclusão da viagem");

  const preparedRows = unwrap(await owner.client.rpc("prepare_trip_deletion", {
    requested_trip_id: deletionTripId,
  }), "preparação do manifesto de exclusão recuperável");
  const preparedJob = Array.isArray(preparedRows) ? preparedRows[0] : preparedRows;
  assert.equal(preparedJob.trip_id, deletionTripId);
  assert.equal(preparedJob.owner_id, owner.id);
  assert.equal(preparedJob.status, "prepared");
  assert.deepEqual(preparedJob.booking_attachment_paths, expectedDeletionBookingPaths);
  assert.deepEqual(preparedJob.shopping_image_paths, expectedDeletionImagePaths);

  const bookingUploadAfterDeletionPrepared = await owner.client.storage.from("booking-attachments").upload(deletionPendingBookingPath, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  assert.ok(bookingUploadAfterDeletionPrepared.error,
    "upload de comprovante iniciado após preparar a exclusão deve ser negado");
  assert.equal(await storageObjectExists(deletionPendingBookingPath), false,
    "upload negado durante a exclusão não pode criar comprovante órfão");
  checkpoint("upload de comprovante pendente é negado após preparar a exclusão, sem arquivo órfão");

  const uploadAfterDeletionPrepared = await owner.client.storage.from("shopping-images").upload(deletionPendingImagePath, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  assert.ok(uploadAfterDeletionPrepared.error, "upload deve ser negado depois de preparar a exclusão, mesmo com metadados pré-existentes");
  assert.equal(
    await storageObjectExistsInFolder("shopping-images", `${deletionTripId}/${deletionItem.id}/${owner.id}`, deletionPendingImageFileName),
    false,
    "upload negado durante a exclusão não pode criar um objeto no Storage",
  );

  const ownerJob = unwrap(await owner.client.from("trip_deletion_jobs")
    .select("trip_id,status")
    .eq("trip_id", deletionTripId)
    .maybeSingle(), "leitura do manifesto pelo proprietário");
  assert.deepEqual(ownerJob, { trip_id: deletionTripId, status: "prepared" });
  const editorJob = unwrap(await editor.client.from("trip_deletion_jobs")
    .select("trip_id,status")
    .eq("trip_id", deletionTripId)
    .maybeSingle(), "isolamento do manifesto para o editor");
  assert.equal(editorJob, null, "editor não pode ler manifesto de exclusão");

  const prematureFinish = await owner.client.rpc("finish_trip_deletion_cleanup", {
    requested_trip_id: deletionTripId,
  });
  assert.ok(prematureFinish.error, "o manifesto preparado não pode ser removido antes da cascata e limpeza");
  await rejectedWrite(await owner.client.from("trips").delete().eq("id", deletionTripId).select("id").maybeSingle(), "exclusão direta de viagem deve ser bloqueada");
  await rejectedWrite(await owner.client.from("bookings").insert({
    trip_id: deletionTripId,
    created_by: owner.id,
    category: "other",
    title: "Gravação após preparação de exclusão",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 0,
    fees_cents: 0,
  }).select("id").maybeSingle(), "owner não pode criar reserva após preparação de exclusão");
  await rejectedWrite(await editor.client.from("bookings").insert({
    trip_id: deletionTripId,
    created_by: editor.id,
    category: "other",
    title: "Gravação de editor após preparação de exclusão",
    status: "planned",
    payment_kind: "cash",
    cash_amount_cents: 0,
    fees_cents: 0,
  }).select("id").maybeSingle(), "editor não pode criar reserva após preparação de exclusão");
  assert.ok((await editor.client.rpc("delete_trip_with_prepared_cleanup", {
    requested_trip_id: deletionTripId,
  })).error, "editor não pode consumir o manifesto do proprietário");

  const deletedTripId = unwrap(await owner.client.rpc("delete_trip_with_prepared_cleanup", {
    requested_trip_id: deletionTripId,
  }), "cascata da viagem preparada");
  assert.equal(deletedTripId, deletionTripId);
  const removedTrip = unwrap(await owner.client.from("trips").select("id").eq("id", deletionTripId).maybeSingle(), "verificação da cascata local");
  assert.equal(removedTrip, null, "a viagem deve ser removida pela RPC após preparar o manifesto");
  const durableJob = unwrap(await owner.client.from("trip_deletion_jobs")
    .select("trip_id,owner_id,booking_attachment_paths,shopping_image_paths,status")
    .eq("trip_id", deletionTripId)
    .maybeSingle(), "leitura do manifesto durável após a cascata");
  assert.deepEqual(durableJob, {
    trip_id: deletionTripId,
    owner_id: owner.id,
    booking_attachment_paths: expectedDeletionBookingPaths,
    shopping_image_paths: expectedDeletionImagePaths,
    status: "database_deleted",
  });
  const finishWithPrivateFiles = await owner.client.rpc("finish_trip_deletion_cleanup", {
    requested_trip_id: deletionTripId,
  });
  assert.match(
    finishWithPrivateFiles.error?.message ?? "",
    /Ainda existem arquivos privados/,
    "o banco deve preservar o manifesto enquanto qualquer objeto privado ainda existir",
  );
  const outsiderManifestBookingFiles = unwrap(await outsider.client.storage.from("booking-attachments")
    .list(`${deletionBooking.id}/${owner.id}`, { limit: 100, search: deletionBookingFileName }),
  "isolamento externo dos comprovantes ainda no manifesto");
  assert.equal(outsiderManifestBookingFiles.some((file) => file.name === deletionBookingFileName), false,
    "o acesso temporário de limpeza do manifesto não deve expor arquivos a outro usuário");
  const outsiderManifestBookingUrl = await outsider.client.storage.from("booking-attachments")
    .createSignedUrl(deletionBookingPath, 60);
  assert.ok(outsiderManifestBookingUrl.error,
    "outro usuário não pode gerar URL assinada durante a limpeza recuperável");

  const replayedPrepareRows = unwrap(await owner.client.rpc("prepare_trip_deletion", {
    requested_trip_id: deletionTripId,
  }), "recuperação do manifesto após resposta perdida");
  const replayedJob = Array.isArray(replayedPrepareRows) ? replayedPrepareRows[0] : replayedPrepareRows;
  assert.equal(replayedJob.status, "database_deleted");
  assert.equal(unwrap(await owner.client.rpc("delete_trip_with_prepared_cleanup", {
    requested_trip_id: deletionTripId,
  }), "repetição idempotente da cascata"), deletionTripId);

  await outsider.client.storage.from("booking-attachments").remove([deletionBookingPath]);
  assert.equal(
    await storageObjectExistsInFolder("booking-attachments", `${deletionBooking.id}/${owner.id}`, deletionBookingFileName),
    true,
    "remoção do comprovante por usuário externo não pode afetar o objeto, mesmo que Storage retorne sucesso vazio",
  );
  await outsider.client.storage.from("shopping-images").remove([deletionShoppingPath]);
  assert.equal(
    await storageObjectExistsInFolder("shopping-images", `${deletionTripId}/${deletionItem.id}/${owner.id}`, deletionShoppingFileName),
    true,
    "remoção da imagem por usuário externo não pode afetar o objeto, mesmo que Storage retorne sucesso vazio",
  );

  const removedBookingFiles = unwrap(await owner.client.storage.from("booking-attachments").remove([deletionBookingPath]), "limpeza autorizada do comprovante após cascata");
  assert.deepEqual(
    (removedBookingFiles ?? []).map((file) => file.name),
    [deletionBookingPath],
    "owner autorizado deve efetivamente remover o objeto do manifesto (resposta vazia não basta)",
  );
  assert.equal(await storageObjectExistsInFolder("booking-attachments", `${deletionBooking.id}/${owner.id}`, deletionBookingFileName), false);
  const finishAfterPartialCleanup = await owner.client.rpc("finish_trip_deletion_cleanup", {
    requested_trip_id: deletionTripId,
  });
  assert.match(
    finishAfterPartialCleanup.error?.message ?? "",
    /Ainda existem arquivos privados/,
    "remover apenas um bucket não deve apagar o manifesto enquanto restar arquivo no outro",
  );
  const retainedPartialManifest = unwrap(await owner.client.from("trip_deletion_jobs")
    .select("trip_id,status")
    .eq("trip_id", deletionTripId)
    .maybeSingle(), "manifesto preservado após limpeza parcial entre buckets");
  assert.deepEqual(retainedPartialManifest, {
    trip_id: deletionTripId,
    status: "database_deleted",
  });

  const removedShoppingFiles = unwrap(await owner.client.storage.from("shopping-images").remove([deletionShoppingPath]), "limpeza autorizada da imagem após cascata");
  assert.deepEqual(
    (removedShoppingFiles ?? []).map((file) => file.name),
    [deletionShoppingPath],
    "owner autorizado deve efetivamente remover a imagem do manifesto",
  );
  assert.equal(await storageObjectExistsInFolder("booking-attachments", `${deletionBooking.id}/${owner.id}`, deletionBookingFileName), false);
  assert.equal(await storageObjectExistsInFolder("shopping-images", `${deletionTripId}/${deletionItem.id}/${owner.id}`, deletionShoppingFileName), false);
  unwrap(await owner.client.rpc("finish_trip_deletion_cleanup", {
    requested_trip_id: deletionTripId,
  }), "finalização do manifesto após limpeza do Storage");
  assert.equal(unwrap(await owner.client.from("trip_deletion_jobs")
    .select("trip_id")
    .eq("trip_id", deletionTripId)
    .maybeSingle(), "verificação da remoção do manifesto"), null);
  checkpoint("exclusão de viagem: manifesto autoritativo, owner-only e cleanup recuperável no Storage");
  console.log(`Matriz local Supabase RLS/Storage concluída: ${passed} grupos de verificações passaram.`);
}

try {
  await run();
} finally {
  await cleanUp();
}

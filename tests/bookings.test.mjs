import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteBookingWithAttachments,
  removeBookingAttachment,
  saveBookingAttachment,
  saveBookingRecord,
} from "../features/bookings/mutations.ts";
import { createBookingAttachmentSignedUrl } from "../features/bookings/data.ts";
import {
  formatBookingMoney,
  mapBookingRowToReservationItem,
} from "../features/bookings/model.ts";

function createBookingClient({ databaseResults = [], rpcResults = [], storageResults = {} } = {}) {
  const calls = [];
  const db = [...databaseResults];
  const rpc = [...rpcResults];

  function nextDatabaseResult() {
    return db.shift() || { data: null, error: null };
  }

  const client = {
    from(table) {
      let operation = "read";
      const query = {
        select(columns) { calls.push(["select", table, columns]); return query; },
        insert(payload) { operation = "insert"; calls.push(["insert", table, payload]); return query; },
        update(payload) { operation = "update"; calls.push(["update", table, payload]); return query; },
        delete() { operation = "delete"; calls.push(["delete", table]); return query; },
        eq(column, value) { calls.push(["eq", table, column, value]); return query; },
        single() { calls.push(["single", table, operation]); return Promise.resolve(nextDatabaseResult()); },
        maybeSingle() { calls.push(["maybeSingle", table, operation]); return Promise.resolve(nextDatabaseResult()); },
        then(resolve, reject) { return Promise.resolve(nextDatabaseResult()).then(resolve, reject); },
      };
      return query;
    },
    rpc(name, args) {
      calls.push(["rpc", name, args]);
      return Promise.resolve(rpc.shift() || { data: true, error: null });
    },
    storage: {
      from(bucket) {
        return {
          async upload(path, file, options) {
            calls.push(["upload", bucket, path, file, options]);
            if (typeof storageResults.upload === "function") {
              return storageResults.upload({ bucket, path, file, options });
            }
            return storageResults.upload || { data: { path }, error: null };
          },
          async remove(paths) {
            calls.push(["storage-remove", bucket, paths]);
            return storageResults.remove || { data: paths, error: null };
          },
          async createSignedUrl(path, expiresIn, options) {
            calls.push(["signed-url", bucket, path, expiresIn, options]);
            return storageResults.signedUrl || { data: { signedUrl: `https://signed.test/${path}` }, error: null };
          },
        };
      },
    },
  };
  return { client, calls };
}

function bookingDraft(overrides = {}) {
  return {
    tripId: "trip-1",
    category: "flight",
    title: "Voo de ida",
    startsAt: "2026-11-02T12:00:00",
    endsAt: null,
    status: "paid",
    paymentKind: "miles",
    costStatus: "known",
    cashAmountCents: null,
    milesAmount: 160000,
    mileThousandCostCents: 1250,
    feesCents: 60000,
    paymentStatus: "paid",
    refundedAmountCents: null,
    disbursedAmountCents: null,
    freeCancellationUntil: null,
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: null,
    cancellationPolicy: null,
    notes: null,
    ...overrides,
  };
}

test("booking create persists retry key and recovers a response lost after commit", async () => {
  const requestId = "booking-request-1";
  const expected = {
    trip_id: "trip-1",
    category: "flight",
    title: "Voo de ida",
    starts_at: "2026-11-02T12:00:00",
    ends_at: null,
    status: "paid",
    payment_kind: "miles",
    cost_status: "known",
    cash_amount_cents: null,
    miles_amount: 160000,
    mile_thousand_cost_cents: 1250,
    fees_cents: 60000,
    payment_status: "paid",
    refunded_amount_cents: null,
    disbursed_amount_cents: null,
    free_cancellation_until: null,
    external_url: null,
    provider: null,
    confirmation_code: null,
    cancellation_policy: null,
    notes: null,
    created_by: "user-1",
    client_request_id: requestId,
  };
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: { code: "network", message: "connection ended after commit" } },
      { data: { id: "booking-1", ...expected }, error: null },
    ],
  });

  const saved = await saveBookingRecord(client, bookingDraft(), "user-1", undefined, undefined, requestId);

  assert.deepEqual(saved, { id: "booking-1", updatedAt: null });
  assert.deepEqual(calls.find((call) => call[0] === "insert")[2], expected);
  assert.ok(calls.some((call) => call[0] === "eq" && call[2] === "client_request_id" && call[3] === requestId));
});

test("booking edits require the captured version and update it optimistically", async () => {
  const noVersion = createBookingClient();
  await assert.rejects(
    saveBookingRecord(noVersion.client, bookingDraft(), "user-1", "booking-1"),
    /conferir a versão/i,
  );
  assert.equal(noVersion.calls.length, 0);

  const { client, calls } = createBookingClient({
    databaseResults: [{ data: { id: "booking-1", updated_at: "2026-09-21T10:00:00Z" }, error: null }],
  });
  const saved = await saveBookingRecord(client, bookingDraft(), "user-1", "booking-1", "2026-09-20T10:00:00Z");
  assert.deepEqual(saved, { id: "booking-1", updatedAt: "2026-09-21T10:00:00Z" });
  assert.ok(calls.some((call) => call[0] === "eq" && call[2] === "updated_at" && call[3] === "2026-09-20T10:00:00Z"));
});

test("booking edit surfaces a stale-version conflict without legacy retry or draft loss", async () => {
  const draft = bookingDraft({ title: "Voo editado no rascunho" });
  const conflict = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" };
  const { client, calls } = createBookingClient({
    databaseResults: [{ data: null, error: conflict }],
  });

  await assert.rejects(
    saveBookingRecord(client, draft, "user-1", "booking-1", "2026-09-20T10:00:00Z"),
    (error) => error === conflict,
  );

  const updates = calls.filter((call) => call[0] === "update" && call[1] === "bookings");
  assert.equal(updates.length, 1);
  assert.ok(calls.some((call) => call[0] === "eq" && call[1] === "bookings" && call[2] === "updated_at" && call[3] === "2026-09-20T10:00:00Z"));
  assert.equal(calls.some((call) => call[0] === "insert"), false);
  assert.equal(draft.title, "Voo editado no rascunho");
});

test("booking create keeps compatibility with a schema before financial semantics", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: { code: "PGRST204", message: "Could not find the 'payment_status' column in the schema cache" } },
      { data: { id: "booking-legacy", ...bookingDraft() }, error: null },
    ],
  });
  const saved = await saveBookingRecord(client, bookingDraft(), "user-1", undefined, undefined, "legacy-request");
  assert.deepEqual(saved, { id: "booking-legacy", updatedAt: null });
  const inserts = calls.filter((call) => call[0] === "insert" && call[1] === "bookings");
  assert.equal(inserts.length, 2);
  assert.equal(inserts[0][2].payment_status, "paid");
  assert.equal(inserts[1][2].payment_status, undefined);
  assert.equal(inserts[1][2].refunded_amount_cents, undefined);
  assert.equal(inserts[1][2].disbursed_amount_cents, undefined);
  assert.equal(inserts[1][2].cost_status, undefined);
  assert.equal(inserts[1][2].confirmation_code, undefined);
  assert.equal(inserts[1][2].cancellation_policy, undefined);
  assert.equal(inserts[1][2].notes, undefined);
});

test("booking create falls back when optional reservation details are absent", async () => {
  const draft = bookingDraft({
    externalUrlLabel: "Hotel Plaza",
    confirmationCode: "ABC123",
    cancellationPolicy: "Integral até 30/10",
    notes: "Check-in às 15h",
  });
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: { code: "PGRST204", message: "Could not find the 'confirmation_code' column in the schema cache" } },
      { data: { id: "booking-legacy-details", ...draft }, error: null },
    ],
  });
  await saveBookingRecord(client, draft, "user-1", undefined, undefined, "legacy-details-request");
  const inserts = calls.filter((call) => call[0] === "insert" && call[1] === "bookings");
  assert.equal(inserts.length, 2);
  assert.equal(inserts[0][2].confirmation_code, "ABC123");
  assert.equal(inserts[1][2].confirmation_code, undefined);
  assert.equal(inserts[1][2].cancellation_policy, undefined);
  assert.equal(inserts[1][2].notes, undefined);
});

test("booking create can persist an explicit unknown cost without zeroing it", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [{ data: { id: "booking-unknown" }, error: null }],
  });
  const saved = await saveBookingRecord(client, bookingDraft({
    costStatus: "unknown",
    cashAmountCents: null,
    milesAmount: null,
    mileThousandCostCents: null,
    feesCents: 0,
  }), "user-1", undefined, undefined, "unknown-cost-request");
  assert.deepEqual(saved, { id: "booking-unknown", updatedAt: null });
  const insert = calls.find((call) => call[0] === "insert" && call[1] === "bookings");
  assert.equal(insert[2].cost_status, "unknown");
  assert.equal(insert[2].cash_amount_cents, null);
  assert.equal(insert[2].miles_amount, null);
});

test("attachment metadata creation recovers a committed row when the insert response is lost", async () => {
  const requestId = "attachment-metadata-lost-response";
  const attachment = {
    id: "attachment-metadata-recovered",
    client_request_id: requestId,
    booking_id: "booking-1",
    uploaded_by: "user-1",
    storage_path: `booking-1/user-1/${requestId}.pdf`,
    file_name: "voucher.pdf",
    content_type: "application/pdf",
    size_bytes: 128,
    lifecycle_status: "pending_upload",
  };
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: null },
      { data: null, error: { code: "network", message: "connection ended after metadata commit" } },
      { data: attachment, error: null },
    ],
  });

  const result = await saveBookingAttachment(client, {
    bookingId: "booking-1",
    userId: "user-1",
    file: { name: "voucher.pdf", type: "application/pdf", size: 128 },
    clientRequestId: requestId,
  });

  assert.deepEqual(result, { status: "ready" });
  const inserts = calls.filter((call) => call[0] === "insert" && call[1] === "booking_attachments");
  const lookups = calls.filter((call) => (
    call[0] === "eq" && call[1] === "booking_attachments" && call[2] === "client_request_id"
  ));
  const uploads = calls.filter((call) => call[0] === "upload");
  const transitions = calls.filter((call) => call[0] === "rpc").map((call) => call[2].requested_status);

  assert.equal(inserts.length, 1, "a lost response must recover rather than insert another metadata row");
  assert.equal(inserts[0][2].client_request_id, requestId);
  assert.deepEqual(lookups.map((call) => call[3]), [requestId, requestId]);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0][2], attachment.storage_path);
  assert.deepEqual(transitions, ["ready"]);
});

test("attachment metadata is persisted before upload and a successful upload transitions to ready", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: null },
      {
        data: {
          id: "attachment-1",
          client_request_id: "attachment-request-1",
          uploaded_by: "user-1",
          storage_path: "booking-1/user-1/attachment-request-1.pdf",
          file_name: "voucher.pdf",
          content_type: "application/pdf",
          size_bytes: 128,
          lifecycle_status: "pending_upload",
        },
        error: null,
      },
    ],
  });
  const result = await saveBookingAttachment(client, {
    bookingId: "booking-1",
    userId: "user-1",
    file: { name: "voucher.pdf", type: "application/pdf", size: 128 },
    clientRequestId: "attachment-request-1",
  });

  assert.deepEqual(result, { status: "ready" });
  const insertIndex = calls.findIndex((call) => call[0] === "insert" && call[1] === "booking_attachments");
  const uploadIndex = calls.findIndex((call) => call[0] === "upload");
  const readyIndex = calls.findIndex((call) => call[0] === "rpc" && call[2].requested_status === "ready");
  assert.ok(insertIndex >= 0 && insertIndex < uploadIndex && uploadIndex < readyIndex);
  assert.equal(calls[insertIndex][2].lifecycle_status, "pending_upload");
});

test("an attachment upload failure remains retryable instead of pretending to be saved", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: null },
      {
        data: {
          id: "attachment-1",
          client_request_id: "attachment-request-1",
          uploaded_by: "user-1",
          storage_path: "booking-1/user-1/attachment-request-1.pdf",
          file_name: "voucher.pdf",
          content_type: "application/pdf",
          size_bytes: 128,
          lifecycle_status: "pending_upload",
        },
        error: null,
      },
    ],
    storageResults: { upload: { data: null, error: { status: 503, message: "storage unavailable" } } },
  });
  const result = await saveBookingAttachment(client, {
    bookingId: "booking-1",
    userId: "user-1",
    file: { name: "voucher.pdf", type: "application/pdf", size: 128 },
    clientRequestId: "attachment-request-1",
  });

  assert.equal(result.status, "pending");
  assert.match(result.message, /envio do comprovante ficou pendente/i);
  assert.deepEqual(calls.filter((call) => call[0] === "rpc").map((call) => call[2].requested_status), ["failed"]);
});

test("a rejected attachment upload marks its durable request as retryable", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: null },
      {
        data: {
          id: "attachment-1",
          client_request_id: "attachment-request-timeout",
          uploaded_by: "user-1",
          storage_path: "booking-1/user-1/attachment-request-timeout.pdf",
          file_name: "voucher.pdf",
          content_type: "application/pdf",
          size_bytes: 128,
          lifecycle_status: "pending_upload",
        },
        error: null,
      },
    ],
    storageResults: {
      upload() {
        throw new TypeError("request timed out after sending");
      },
    },
  });

  const result = await saveBookingAttachment(client, {
    bookingId: "booking-1",
    userId: "user-1",
    file: { name: "voucher.pdf", type: "application/pdf", size: 128 },
    clientRequestId: "attachment-request-timeout",
  });

  assert.equal(result.status, "pending");
  assert.match(result.message, /envio do comprovante ficou pendente/i);
  assert.equal(calls.filter((call) => call[0] === "insert" && call[1] === "booking_attachments").length, 1);
  assert.deepEqual(calls.filter((call) => call[0] === "rpc").map((call) => call[2].requested_status), ["failed"]);
});

test("attachment retry recovers an object committed before the Storage response was lost", async () => {
  const requestId = "attachment-request-lost-response";
  const attachment = {
    id: "attachment-retry-1",
    client_request_id: requestId,
    uploaded_by: "user-1",
    storage_path: `booking-1/user-1/${requestId}.pdf`,
    file_name: "voucher.pdf",
    content_type: "application/pdf",
    size_bytes: 128,
  };
  const file = { name: "voucher.pdf", type: "application/pdf", size: 128 };
  const storageObjects = new Map();
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: null, error: null },
      { data: { ...attachment, lifecycle_status: "pending_upload" }, error: null },
      { data: { ...attachment, lifecycle_status: "failed" }, error: null },
    ],
    storageResults: {
      upload({ path, file: uploadedFile }) {
        if (storageObjects.has(path)) {
          return { data: null, error: { status: 409, message: "The resource already exists" } };
        }

        // Model Storage committing the object even though the first response is lost.
        storageObjects.set(path, uploadedFile);
        return { data: null, error: { status: 503, message: "response lost after Storage commit" } };
      },
    },
  });

  const firstAttempt = await saveBookingAttachment(client, {
    bookingId: "booking-1",
    userId: "user-1",
    file,
    clientRequestId: requestId,
  });
  assert.equal(firstAttempt.status, "pending");
  assert.equal(storageObjects.size, 1);
  assert.equal(storageObjects.get(attachment.storage_path), file);

  const retry = await saveBookingAttachment(client, {
    bookingId: "booking-1",
    userId: "user-1",
    file,
    clientRequestId: requestId,
  });
  assert.deepEqual(retry, { status: "ready" });

  const metadataInserts = calls.filter((call) => call[0] === "insert" && call[1] === "booking_attachments");
  const uploadCalls = calls.filter((call) => call[0] === "upload");
  const requestIdLookups = calls.filter((call) => (
    call[0] === "eq" && call[1] === "booking_attachments" && call[2] === "client_request_id"
  ));
  const transitions = calls.filter((call) => call[0] === "rpc").map((call) => call[2].requested_status);

  assert.equal(metadataInserts.length, 1, "the retry reuses the original attachment metadata");
  assert.equal(metadataInserts[0][2].client_request_id, requestId);
  assert.equal(metadataInserts[0][2].storage_path, attachment.storage_path);
  assert.equal(uploadCalls.length, 2);
  assert.deepEqual(uploadCalls.map((call) => call[2]), [attachment.storage_path, attachment.storage_path]);
  assert.ok(uploadCalls.every((call) => call[3] === file && call[4].upsert === false));
  assert.deepEqual(requestIdLookups.map((call) => call[3]), [requestId, requestId]);
  assert.deepEqual(transitions, ["failed", "pending_upload", "ready"]);
  assert.equal(storageObjects.size, 1, "the existing object is not overwritten or duplicated");
  assert.equal(storageObjects.get(attachment.storage_path), file);
});

test("removing an attachment marks it first and tolerates an already-missing object", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [
      { data: { id: "attachment-1", lifecycle_status: "ready" }, error: null },
      { data: { id: "attachment-1" }, error: null },
    ],
    storageResults: { remove: { data: null, error: { status: 404, message: "object not found" } } },
  });

  await removeBookingAttachment(client, { id: "attachment-1", storagePath: "booking-1/user-1/voucher.pdf" });

  const pendingIndex = calls.findIndex((call) => call[0] === "rpc" && call[2].requested_status === "pending_delete");
  const storageIndex = calls.findIndex((call) => call[0] === "storage-remove");
  const metadataIndex = calls.findIndex((call) => call[0] === "delete" && call[1] === "booking_attachments");
  assert.ok(pendingIndex >= 0 && pendingIndex < storageIndex && storageIndex < metadataIndex);
});

test("booking delete preserves its row if private Storage cleanup fails", async () => {
  const { client, calls } = createBookingClient({
    databaseResults: [{ data: { id: "attachment-1", lifecycle_status: "ready" }, error: null }],
    rpcResults: [
      { data: "pending_delete", error: null },
      { data: false, error: null },
    ],
    storageResults: { remove: { data: null, error: { status: 503, message: "storage unavailable" } } },
  });

  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: "booking-1",
      attachments: [{ id: "attachment-1", storagePath: "booking-1/user-1/voucher.pdf" }],
    }),
    /exclusão ficou pendente/i,
  );
  assert.equal(calls.some((call) => call[0] === "delete" && call[1] === "bookings"), false);
  assert.equal(calls.some((call) => call[0] === "rpc" && call[2].requested_status === "pending_delete"), true);
});

test("signed attachment URLs are short-lived and downloads carry the chosen file name", async () => {
  const { client, calls } = createBookingClient();
  const preview = await createBookingAttachmentSignedUrl(client, "booking-1/private.pdf", { expiresIn: 300 });
  const download = await createBookingAttachmentSignedUrl(client, "booking-1/private.pdf", {
    expiresIn: 60,
    downloadFileName: "reserva.pdf",
  });

  assert.equal(preview, "https://signed.test/booking-1/private.pdf");
  assert.equal(download, preview);
  assert.deepEqual(calls.filter((call) => call[0] === "signed-url").map((call) => [call[3], call[4]]), [
    [300, undefined],
    [60, { download: "reserva.pdf" }],
  ]);
});

function sampleTripRow(overrides = {}) {
  return {
    id: "trip-1",
    owner_id: "owner-1",
    title: "Viagem Teste",
    destination: "Santiago",
    description: null,
    starts_on: "2026-11-02",
    ends_on: "2026-11-20",
    status: "planning",
    budget_cents: 1000000,
    updated_at: "2026-09-22T12:00:00Z",
    trip_members: [],
    bookings: [],
    ...overrides,
  };
}

function sampleBookingRow(overrides = {}) {
  return {
    id: "booking-1",
    trip_id: "trip-1",
    category: "flight",
    title: "Voo SP - Santiago",
    provider: "LATAM",
    starts_at: "2026-11-02T10:00:00",
    ends_at: "2026-11-02T18:00:00",
    status: "reserved",
    payment_kind: "cash",
    cost_status: "known",
    cash_amount_cents: 260000,
    miles_amount: null,
    mile_thousand_cost_cents: null,
    fees_cents: null,
    payment_status: "paid",
    refunded_amount_cents: null,
    disbursed_amount_cents: 260000,
    free_cancellation_until: null,
    external_url: null,
    confirmation_code: null,
    cancellation_policy: null,
    notes: null,
    updated_at: "2026-09-22T13:00:00Z",
    booking_attachments: [],
    ...overrides,
  };
}

test("formatBookingMoney formats integers in reais without forcing ,00 and preserves cents with 2 digits without rounding", () => {
  // 1. Integer in reais (cents % 100 === 0)
  assert.match(formatBookingMoney(260000), /R\$[\s\u00a0]*2\.600$/);
  assert.doesNotMatch(formatBookingMoney(260000), /2\.600,00/);

  // 2. Value zero
  assert.match(formatBookingMoney(0), /R\$[\s\u00a0]*0$/);
  assert.doesNotMatch(formatBookingMoney(0), /0,00/);

  // 3. Value with 50 cents (260050 cents -> "R$ 2.600,50")
  assert.match(formatBookingMoney(260050), /R\$[\s\u00a0]*2\.600,50$/);
  assert.doesNotMatch(formatBookingMoney(260050), /2\.601/);

  // 4. Value with 5 cents (260005 cents -> "R$ 2.600,05")
  assert.match(formatBookingMoney(260005), /R\$[\s\u00a0]*2\.600,05$/);
  assert.doesNotMatch(formatBookingMoney(260005), /2\.600,5$/);
  assert.doesNotMatch(formatBookingMoney(260005), /2\.601/);

  // 5. Small cents (1 cent -> R$ 0,01; 99 cents -> R$ 0,99)
  assert.match(formatBookingMoney(1), /R\$[\s\u00a0]*0,01$/);
  assert.match(formatBookingMoney(99), /R\$[\s\u00a0]*0,99$/);

  // 6. Unknown / invalid inputs
  assert.equal(formatBookingMoney(null), null);
  assert.equal(formatBookingMoney(undefined), null);
  assert.equal(formatBookingMoney(Number.NaN), null);
  assert.equal(formatBookingMoney(Number.POSITIVE_INFINITY), null);
});

test("mapBookingRowToReservationItem preserves exact monetary precision: integer, cents, zero, and unknown", () => {
  const trip = sampleTripRow();

  // 1. Integer in reais (260000 cents -> "R$ 2.600")
  const intItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({ cash_amount_cents: 260000 }),
    "owner-1",
    false,
  );
  assert.equal(intItem.valueCents, 260000);
  assert.match(intItem.value, /R\$[\s\u00a0]*2\.600$/);
  assert.doesNotMatch(intItem.value, /2\.600,00/);

  // 2. Value with 50 cents (260050 cents -> "R$ 2.600,50")
  const cents50Item = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({ cash_amount_cents: 260050 }),
    "owner-1",
    false,
  );
  assert.equal(cents50Item.valueCents, 260050);
  assert.match(cents50Item.value, /R\$[\s\u00a0]*2\.600,50$/);
  assert.doesNotMatch(cents50Item.value, /2\.601/);

  // 3. Value with 5 cents (260005 cents -> "R$ 2.600,05")
  const cents05Item = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({ cash_amount_cents: 260005 }),
    "owner-1",
    false,
  );
  assert.equal(cents05Item.valueCents, 260005);
  assert.match(cents05Item.value, /R\$[\s\u00a0]*2\.600,05$/);
  assert.doesNotMatch(cents05Item.value, /2\.600,5$/);
  assert.doesNotMatch(cents05Item.value, /2\.601/);

  // 4. Value zero (0 cents -> "R$ 0")
  const zeroItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({ cash_amount_cents: 0 }),
    "owner-1",
    false,
  );
  assert.equal(zeroItem.valueCents, 0);
  assert.match(zeroItem.value, /R\$[\s\u00a0]*0$/);
  assert.doesNotMatch(zeroItem.value, /0,00/);

  // 5. Unknown cost
  const unknownItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({
      cost_status: "unknown",
      cash_amount_cents: null,
      disbursed_amount_cents: null,
    }),
    "owner-1",
    false,
  );
  assert.equal(unknownItem.valueCents, null);
  assert.equal(unknownItem.value, "Valor não informado");
  assert.equal(unknownItem.costStatus, "unknown");
  assert.equal(unknownItem.costKnown, false);
  assert.match(unknownItem.paymentDetail, /Custo não informado/);
  assert.doesNotMatch(unknownItem.value, /0/);
});

test("mapBookingRowToReservationItem applies exact precision to paymentDetail (miles fees, disbursement, refund) and retained cost", () => {
  const trip = sampleTripRow();

  // Miles fees with cents (60050 cents)
  const milesFeesCentsItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({
      payment_kind: "miles",
      miles_amount: 160000,
      mile_thousand_cost_cents: 1250,
      fees_cents: 60050,
      disbursed_amount_cents: 60050,
    }),
    "owner-1",
    false,
  );
  assert.match(milesFeesCentsItem.paymentDetail, /\+\s*R\$[\s\u00a0]*600,50\s*em taxas/);
  assert.match(milesFeesCentsItem.paymentDetail, /Desembolso\s*R\$[\s\u00a0]*600,50/);

  // Miles fees integer (60000 cents)
  const milesFeesIntItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({
      payment_kind: "miles",
      miles_amount: 160000,
      mile_thousand_cost_cents: 1250,
      fees_cents: 60000,
      disbursed_amount_cents: 60000,
    }),
    "owner-1",
    false,
  );
  assert.match(milesFeesIntItem.paymentDetail, /\+\s*R\$[\s\u00a0]*600\s*em taxas/);
  assert.doesNotMatch(milesFeesIntItem.paymentDetail, /600,00/);
  assert.match(milesFeesIntItem.paymentDetail, /Desembolso\s*R\$[\s\u00a0]*600(?!\d|,)/);

  // Partial refund with cents and retained net cost with cents
  const refundCentsItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({
      cash_amount_cents: 100050,
      refunded_amount_cents: 65000,
      disbursed_amount_cents: 100050,
    }),
    "owner-1",
    false,
  );
  assert.equal(refundCentsItem.retainedCostCents, 35050);
  assert.match(refundCentsItem.paymentDetail, /Reembolsado\s*R\$[\s\u00a0]*650(?!\d|,)/);
  assert.doesNotMatch(refundCentsItem.paymentDetail, /650,00/);

  // Refund with cents (65050 cents)
  const refundFractionItem = mapBookingRowToReservationItem(
    trip,
    sampleBookingRow({
      cash_amount_cents: 100050,
      refunded_amount_cents: 65050,
      disbursed_amount_cents: 100050,
    }),
    "owner-1",
    false,
  );
  assert.equal(refundFractionItem.retainedCostCents, 35000);
  assert.match(refundFractionItem.paymentDetail, /Reembolsado\s*R\$[\s\u00a0]*650,50/);
});

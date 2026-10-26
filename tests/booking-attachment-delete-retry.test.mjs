import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteBookingWithAttachments,
  markBookingAttachmentPendingDelete,
  removeBookingAttachment,
} from "../features/bookings/mutations.ts";

function createBookingDeleteClient({
  bookings = [],
  attachments = [],
  storageObjects = [],
  storageRemoveError = null,
  storageRemoveThrows = null,
  storageRemoveSilentlyDenied = false,
  storageMissingRepresentation = "empty",
  bookingDeleteError = null,
  bookingDeleteThrows = null,
  attachmentDeleteError = null,
  bookingDeleteSilentlyDenied = false,
  attachmentDeleteSilentlyDenied = false,
  verificationError = null,
  bookingSelectError = null,
  bookingSelectThrows = null,
  bookingSelectRlsFiltered = false,
} = {}) {
  const calls = [];
  const state = {
    bookings: new Map(bookings.map((b) => [b.id, structuredClone(b)])),
    attachments: new Map(attachments.map((a) => [a.id, structuredClone(a)])),
    storageObjects: new Set(storageObjects),
    storageRemoveError,
    storageRemoveThrows,
    storageRemoveSilentlyDenied,
    storageMissingRepresentation,
    bookingDeleteError,
    bookingDeleteThrows,
    attachmentDeleteError,
    bookingDeleteSilentlyDenied,
    attachmentDeleteSilentlyDenied,
    verificationError,
    bookingSelectError,
    bookingSelectThrows,
    bookingSelectRlsFiltered,
  };

  const client = {
    from(table) {
      calls.push(["from", table]);
      let operation = "select";
      let selectColumns = "*";
      const filters = [];

      const query = {
        select(columns = "*") {
          selectColumns = columns;
          calls.push(["select", table, columns]);
          return query;
        },
        delete() {
          operation = "delete";
          calls.push(["delete", table]);
          return query;
        },
        eq(column, value) {
          filters.push([column, value]);
          calls.push(["eq", table, column, value]);
          return query;
        },
        async maybeSingle() {
          calls.push(["maybeSingle", table, operation]);
          return execute();
        },
        async single() {
          calls.push(["single", table, operation]);
          return execute();
        },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        },
      };

      async function execute() {
        if (table === "bookings") {
          if (operation === "delete") {
            if (state.bookingDeleteThrows) {
              const thrown = typeof state.bookingDeleteThrows === "function"
                ? state.bookingDeleteThrows(filters)
                : state.bookingDeleteThrows;
              if (thrown) throw thrown;
            }
            if (state.bookingDeleteError) {
              return { data: null, error: state.bookingDeleteError };
            }
            if (state.bookingDeleteSilentlyDenied) {
              return { data: null, error: null };
            }
            let targetBooking = null;
            for (const booking of state.bookings.values()) {
              if (filters.every(([col, val]) => booking[col] === val)) {
                targetBooking = booking;
                break;
              }
            }
            if (targetBooking) {
              state.bookings.delete(targetBooking.id);
              // Postgres schema: booking_attachments.booking_id REFERENCES bookings(id) ON DELETE CASCADE
              for (const [attId, att] of state.attachments.entries()) {
                if (att.booking_id === targetBooking.id) {
                  state.attachments.delete(attId);
                }
              }
              return { data: { id: targetBooking.id }, error: null };
            }
            return { data: null, error: null };
          }

          if (operation === "select") {
            if (state.bookingSelectThrows) {
              const thrown = typeof state.bookingSelectThrows === "function"
                ? state.bookingSelectThrows(filters)
                : state.bookingSelectThrows;
              if (thrown) throw thrown;
            }
            if (state.bookingSelectError) {
              return { data: null, error: state.bookingSelectError };
            }
            if (state.bookingSelectRlsFiltered) {
              return { data: null, error: null };
            }
            for (const booking of state.bookings.values()) {
              if (filters.every(([col, val]) => booking[col] === val)) {
                return { data: structuredClone(booking), error: null };
              }
            }
            return { data: null, error: null };
          }
        }

        if (table === "booking_attachments") {
          if (operation === "select") {
            for (const att of state.attachments.values()) {
              if (filters.every(([col, val]) => att[col] === val)) {
                return { data: structuredClone(att), error: null };
              }
            }
            return { data: null, error: null };
          }
          if (operation === "delete") {
            if (state.attachmentDeleteError) {
              return { data: null, error: state.attachmentDeleteError };
            }
            if (state.attachmentDeleteSilentlyDenied) {
              return { data: null, error: null };
            }
            const deleted = [];
            for (const [attId, att] of state.attachments.entries()) {
              if (filters.every(([col, val]) => att[col] === val)) {
                state.attachments.delete(attId);
                deleted.push(att);
              }
            }
            return { data: deleted[0] ? structuredClone(deleted[0]) : null, error: null };
          }
        }

        return { data: null, error: new Error(`Unhandled table ${table} operation ${operation}`) };
      }

      return query;
    },

    async rpc(name, parameters) {
      calls.push(["rpc", name, parameters]);
      if (name === "transition_booking_attachment") {
        const attId = parameters.requested_attachment_id;
        const requestedStatus = parameters.requested_status;
        const att = state.attachments.get(attId);
        if (!att) {
          return { data: null, error: new Error("Comprovante não encontrado") };
        }
        att.lifecycle_status = requestedStatus;
        return { data: requestedStatus, error: null };
      }
      if (name === "verify_booking_attachment_storage_cleared") {
        if (state.verificationError) return { data: null, error: state.verificationError };
        const attachment = state.attachments.get(parameters.requested_attachment_id);
        return {
          data: Boolean(attachment && !state.storageObjects.has(attachment.storage_path)),
          error: null,
        };
      }
      return { data: null, error: new Error(`Unhandled rpc ${name}`) };
    },

    storage: {
      from(bucket) {
        calls.push(["bucket", bucket]);
        return {
          async remove(paths) {
            calls.push(["storage-remove", bucket, paths]);
            if (state.storageRemoveThrows) {
              const thrown = typeof state.storageRemoveThrows === "function"
                ? state.storageRemoveThrows(paths)
                : state.storageRemoveThrows;
              if (thrown) throw thrown;
            }

            if (state.storageRemoveError) {
              const error = typeof state.storageRemoveError === "function"
                ? state.storageRemoveError(paths)
                : state.storageRemoveError;
              if (error) {
                return { data: null, error };
              }
            }

            if (state.storageRemoveSilentlyDenied) {
              return { data: [], error: null };
            }

            const removed = [];
            let anyMissing = false;
            for (const path of paths) {
              if (state.storageObjects.has(path)) {
                state.storageObjects.delete(path);
                removed.push({ name: path });
              } else {
                anyMissing = true;
              }
            }

            if (state.storageMissingRepresentation === "404" && anyMissing) {
              return { data: null, error: { status: 404, message: "object not found" } };
            }

            return { data: removed, error: null };
          },
        };
      },
    },
  };

  return { client, calls, state };
}

test("scenario 1: Storage removal fails after metadata transitions to pending_delete; attachments and booking remain, both paths attempted, no booking DELETE occurs", async () => {
  const bookingId = "booking-1";
  const path1 = "booking-1/user-1/voucher.pdf";
  const path2 = "booking-1/user-1/ticket.png";

  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-1" }],
    attachments: [
      { id: "att-1", booking_id: bookingId, storage_path: path1, lifecycle_status: "ready" },
      { id: "att-2", booking_id: bookingId, storage_path: path2, lifecycle_status: "ready" },
    ],
    storageObjects: [path1, path2],
    storageRemoveError: { status: 503, message: "Storage unavailable" },
  });

  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: bookingId,
      attachments: [
        { id: "att-1", storagePath: path1 },
        { id: "att-2", storagePath: path2 },
      ],
    }),
    /exclusão ficou pendente: os comprovantes foram marcados para remoção e poderão ser retomados\. A reserva foi preservada\./,
  );

  const callsDuringDelete = calls.slice();

  // Assert both attachments and booking remain in database
  assert.equal(state.bookings.has(bookingId), true, "booking must remain in state");
  assert.equal(state.attachments.has("att-1"), true, "attachment 1 must remain in state");
  assert.equal(state.attachments.has("att-2"), true, "attachment 2 must remain in state");

  // Assert metadata transitioned to pending_delete
  assert.equal(state.attachments.get("att-1").lifecycle_status, "pending_delete");
  assert.equal(state.attachments.get("att-2").lifecycle_status, "pending_delete");

  // Assert database query verification
  const bookingQuery = await client.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  assert.deepEqual(bookingQuery.data, { id: bookingId, trip_id: "trip-1" });
  const att1Query = await client.from("booking_attachments").select("id,lifecycle_status").eq("id", "att-1").maybeSingle();
  assert.equal(att1Query.data.lifecycle_status, "pending_delete");
  const att2Query = await client.from("booking_attachments").select("id,lifecycle_status").eq("id", "att-2").maybeSingle();
  assert.equal(att2Query.data.lifecycle_status, "pending_delete");

  // Assert both paths were attempted in storage remove call
  const storageRemoveCalls = callsDuringDelete.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageRemoveCalls, [["storage-remove", "booking-attachments", [path1, path2]]]);

  // Assert no booking DELETE occurred
  const bookingDeleteCalls = callsDuringDelete.filter((c) => c[0] === "delete" && c[1] === "bookings");
  assert.equal(bookingDeleteCalls.length, 0, "No booking DELETE call must occur when Storage removal fails");

  // Assert exact sequence of calls during execution
  assert.deepEqual(callsDuringDelete, [
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-1"],
    ["maybeSingle", "booking_attachments", "select"],
    ["rpc", "transition_booking_attachment", { requested_attachment_id: "att-1", requested_status: "pending_delete" }],
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-2"],
    ["maybeSingle", "booking_attachments", "select"],
    ["rpc", "transition_booking_attachment", { requested_attachment_id: "att-2", requested_status: "pending_delete" }],
    ["bucket", "booking-attachments"],
    ["storage-remove", "booking-attachments", [path1, path2]],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-1" }],
  ]);
});

test("silent Storage RLS denial preserves pending attachment metadata and booking", async () => {
  const bookingId = "booking-silent-denial";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-1" }],
    attachments: [{ id: "att-silent", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" }],
    storageObjects: [path],
    storageRemoveSilentlyDenied: true,
  });

  await assert.rejects(
    deleteBookingWithAttachments(client, { id: bookingId, attachments: [{ id: "att-silent", storagePath: path }] }),
    /A exclusão ficou pendente: os comprovantes foram marcados para remoção e poderão ser retomados\./,
  );

  assert.equal(state.storageObjects.has(path), true, "the RLS-filtered object must remain present");
  assert.equal(state.attachments.get("att-silent").lifecycle_status, "pending_delete");
  assert.equal(state.bookings.has(bookingId), true, "the booking must not be deleted while the object remains");
  assert.equal(calls.some((call) => call[0] === "delete" && call[1] === "bookings"), false);
});

test("single attachment removal also preserves metadata after silent Storage denial", async () => {
  const bookingId = "booking-single-silent-denial";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-1" }],
    attachments: [{ id: "att-single", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" }],
    storageObjects: [path],
    storageRemoveSilentlyDenied: true,
  });

  await assert.rejects(
    removeBookingAttachment(client, { id: "att-single", storagePath: path }),
    /A remoção ficou pendente e pode ser retomada/,
  );

  assert.equal(state.storageObjects.has(path), true);
  assert.equal(state.attachments.get("att-single").lifecycle_status, "pending_delete");
});

test("scenario 2a: retry after partial Storage removal with already-missing paths represented as successful empty removal completes booking and metadata deletion", async () => {
  const bookingId = "booking-2a";
  const path1 = "booking-2a/user-1/voucher.pdf";
  const path2 = "booking-2a/user-1/ticket.png";

  // State after partial removal:
  // path1 was already removed during a previous attempt, path2 still present in storage.
  // Both attachments are already in pending_delete in database.
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-2" }],
    attachments: [
      { id: "att-1", booking_id: bookingId, storage_path: path1, lifecycle_status: "pending_delete" },
      { id: "att-2", booking_id: bookingId, storage_path: path2, lifecycle_status: "pending_delete" },
    ],
    storageObjects: [path2], // path1 already missing
    storageMissingRepresentation: "empty", // returns { data: [{ name: path2 }], error: null }
  });

  await deleteBookingWithAttachments(client, {
    id: bookingId,
    attachments: [
      { id: "att-1", storagePath: path1 },
      { id: "att-2", storagePath: path2 },
    ],
  });

  const callsDuringDelete = calls.slice();

  // Assert transition RPC was NOT called on retry (attachments were already pending_delete)
  const transitionCalls = callsDuringDelete.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.equal(transitionCalls.length, 0, "No transition RPC should be called when attachments are already pending_delete");

  // Assert storage remove was called with both paths
  const storageRemoveCalls = callsDuringDelete.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageRemoveCalls, [["storage-remove", "booking-attachments", [path1, path2]]]);

  // Assert booking DELETE occurred
  const bookingDeleteCalls = callsDuringDelete.filter((c) => c[0] === "delete" && c[1] === "bookings");
  assert.equal(bookingDeleteCalls.length, 1, "Booking DELETE must occur");

  // Assert booking and metadata deletion complete
  assert.equal(state.bookings.has(bookingId), false, "booking must be removed from state");
  assert.equal(state.attachments.has("att-1"), false, "attachment 1 must be deleted (cascaded)");
  assert.equal(state.attachments.has("att-2"), false, "attachment 2 must be deleted (cascaded)");
  assert.equal(state.storageObjects.has(path2), false, "path2 must be removed from storage");

  // Verification via client queries
  const bookingCheck = await client.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  assert.equal(bookingCheck.data, null, "booking must not exist in database");
  const att1Check = await client.from("booking_attachments").select("id").eq("id", "att-1").maybeSingle();
  assert.equal(att1Check.data, null, "attachment 1 must not exist in database");
  const att2Check = await client.from("booking_attachments").select("id").eq("id", "att-2").maybeSingle();
  assert.equal(att2Check.data, null, "attachment 2 must not exist in database");

  // Exact call sequence during deletion
  assert.deepEqual(callsDuringDelete, [
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-1"],
    ["maybeSingle", "booking_attachments", "select"],
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-2"],
    ["maybeSingle", "booking_attachments", "select"],
    ["bucket", "booking-attachments"],
    ["storage-remove", "booking-attachments", [path1, path2]],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-1" }],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-2" }],
    ["from", "bookings"],
    ["delete", "bookings"],
    ["eq", "bookings", "id", bookingId],
    ["select", "bookings", "id"],
    ["maybeSingle", "bookings", "delete"],
  ]);
});

test("scenario 2b: retry after partial Storage removal with already-missing paths represented as a 404 completes booking and metadata deletion", async () => {
  const bookingId = "booking-2b";
  const path1 = "booking-2b/user-1/voucher.pdf";
  const path2 = "booking-2b/user-1/ticket.png";

  // Both paths missing from storage, Storage returns 404 for missing paths
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-2" }],
    attachments: [
      { id: "att-1", booking_id: bookingId, storage_path: path1, lifecycle_status: "pending_delete" },
      { id: "att-2", booking_id: bookingId, storage_path: path2, lifecycle_status: "pending_delete" },
    ],
    storageObjects: [], // both already removed
    storageMissingRepresentation: "404", // returns { data: null, error: { status: 404, message: "object not found" } }
  });

  await deleteBookingWithAttachments(client, {
    id: bookingId,
    attachments: [
      { id: "att-1", storagePath: path1 },
      { id: "att-2", storagePath: path2 },
    ],
  });

  const callsDuringDelete = calls.slice();

  // A 404 is accepted only after the database confirms that every object is absent.
  const transitionCalls = callsDuringDelete.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.equal(transitionCalls.length, 0);

  const storageRemoveCalls = callsDuringDelete.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageRemoveCalls, [["storage-remove", "booking-attachments", [path1, path2]]]);

  const bookingDeleteCalls = callsDuringDelete.filter((c) => c[0] === "delete" && c[1] === "bookings");
  assert.equal(bookingDeleteCalls.length, 1);

  // Assert booking and metadata deletion complete
  assert.equal(state.bookings.has(bookingId), false);
  assert.equal(state.attachments.has("att-1"), false);
  assert.equal(state.attachments.has("att-2"), false);

  const bookingCheck = await client.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  assert.equal(bookingCheck.data, null);
  const att1Check = await client.from("booking_attachments").select("id").eq("id", "att-1").maybeSingle();
  assert.equal(att1Check.data, null);
  const att2Check = await client.from("booking_attachments").select("id").eq("id", "att-2").maybeSingle();
  assert.equal(att2Check.data, null);

  assert.deepEqual(callsDuringDelete, [
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-1"],
    ["maybeSingle", "booking_attachments", "select"],
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-2"],
    ["maybeSingle", "booking_attachments", "select"],
    ["bucket", "booking-attachments"],
    ["storage-remove", "booking-attachments", [path1, path2]],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-1" }],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-2" }],
    ["from", "bookings"],
    ["delete", "bookings"],
    ["eq", "bookings", "id", bookingId],
    ["select", "bookings", "id"],
    ["maybeSingle", "bookings", "delete"],
  ]);
});

test("scenario 3: Storage succeeds but booking DELETE fails; explicit database error propagates immediately without additional query, pending metadata and booking remain, and retry succeeds without requiring the missing objects again", async () => {
  const bookingId = "booking-3";
  const path1 = "booking-3/user-1/voucher.pdf";
  const path2 = "booking-3/user-1/ticket.png";

  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-3" }],
    attachments: [
      { id: "att-1", booking_id: bookingId, storage_path: path1, lifecycle_status: "ready" },
      { id: "att-2", booking_id: bookingId, storage_path: path2, lifecycle_status: "ready" },
    ],
    storageObjects: [path1, path2],
    bookingDeleteError: new Error("network partition: database unavailable during booking DELETE"),
  });

  const bookingPayload = {
    id: bookingId,
    attachments: [
      { id: "att-1", storagePath: path1 },
      { id: "att-2", storagePath: path2 },
    ],
  };

  // --- ATTEMPT 1: Storage succeeds, booking DELETE fails ---
  await assert.rejects(
    deleteBookingWithAttachments(client, bookingPayload),
    /network partition: database unavailable during booking DELETE/,
  );

  const attempt1Calls = calls.slice();

  // Assert pending metadata and booking remain
  assert.equal(state.bookings.has(bookingId), true, "booking must remain after failed booking DELETE");
  assert.equal(state.attachments.has("att-1"), true, "attachment 1 must remain");
  assert.equal(state.attachments.has("att-2"), true, "attachment 2 must remain");
  assert.equal(state.attachments.get("att-1").lifecycle_status, "pending_delete");
  assert.equal(state.attachments.get("att-2").lifecycle_status, "pending_delete");

  // Query verification for attempt 1
  const bookingCheck1 = await client.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  assert.equal(bookingCheck1.data.id, bookingId);
  const att1Check1 = await client.from("booking_attachments").select("id,lifecycle_status").eq("id", "att-1").maybeSingle();
  assert.equal(att1Check1.data.lifecycle_status, "pending_delete");
  const att2Check1 = await client.from("booking_attachments").select("id,lifecycle_status").eq("id", "att-2").maybeSingle();
  assert.equal(att2Check1.data.lifecycle_status, "pending_delete");

  // Assert Storage objects were removed during attempt 1
  assert.equal(state.storageObjects.has(path1), false, "path1 must be removed from storage in attempt 1");
  assert.equal(state.storageObjects.has(path2), false, "path2 must be removed from storage in attempt 1");

  // Assert exact calls in attempt 1: explicit database DELETE error propagates immediately without additional bookings query
  assert.deepEqual(attempt1Calls, [
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-1"],
    ["maybeSingle", "booking_attachments", "select"],
    ["rpc", "transition_booking_attachment", { requested_attachment_id: "att-1", requested_status: "pending_delete" }],
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-2"],
    ["maybeSingle", "booking_attachments", "select"],
    ["rpc", "transition_booking_attachment", { requested_attachment_id: "att-2", requested_status: "pending_delete" }],
    ["bucket", "booking-attachments"],
    ["storage-remove", "booking-attachments", [path1, path2]],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-1" }],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-2" }],
    ["from", "bookings"],
    ["delete", "bookings"],
    ["eq", "bookings", "id", bookingId],
    ["select", "bookings", "id"],
    ["maybeSingle", "bookings", "delete"],
  ]);
  const bookingsCallsInAttempt1 = attempt1Calls.filter((c) => c[0] === "from" && c[1] === "bookings");
  assert.equal(bookingsCallsInAttempt1.length, 1, "explicit database error must propagate immediately without any additional query on bookings");

  // --- ATTEMPT 2 (RETRY): Storage objects already missing, booking DELETE now succeeds ---
  state.bookingDeleteError = null;
  const callsBeforeRetry = calls.length;

  await deleteBookingWithAttachments(client, bookingPayload);

  const retryCalls = calls.slice(callsBeforeRetry);

  // Assert transition RPC was NOT called on retry
  const retryTransitionCalls = retryCalls.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.equal(retryTransitionCalls.length, 0, "No transition calls on retry since attachments are already pending_delete");
  assert.equal(retryCalls.filter((c) => c[0] === "rpc" && c[1] === "verify_booking_attachment_storage_cleared").length, 2);

  // Assert Storage remove was attempted without requiring missing objects
  const retryStorageCalls = retryCalls.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(retryStorageCalls, [["storage-remove", "booking-attachments", [path1, path2]]]);

  // Assert booking DELETE was called and succeeded
  const retryDeleteCalls = retryCalls.filter((c) => c[0] === "delete" && c[1] === "bookings");
  assert.equal(retryDeleteCalls.length, 1);

  // Assert final states: booking and metadata deletion complete
  assert.equal(state.bookings.has(bookingId), false, "booking must be deleted after retry");
  assert.equal(state.attachments.has("att-1"), false, "attachment 1 must be deleted after retry");
  assert.equal(state.attachments.has("att-2"), false, "attachment 2 must be deleted after retry");

  const bookingFinal = await client.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  assert.equal(bookingFinal.data, null);
  const att1Final = await client.from("booking_attachments").select("id").eq("id", "att-1").maybeSingle();
  assert.equal(att1Final.data, null);
  const att2Final = await client.from("booking_attachments").select("id").eq("id", "att-2").maybeSingle();
  assert.equal(att2Final.data, null);

  // Assert exact calls during retry
  assert.deepEqual(retryCalls, [
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-1"],
    ["maybeSingle", "booking_attachments", "select"],
    ["from", "booking_attachments"],
    ["select", "booking_attachments", "id,lifecycle_status"],
    ["eq", "booking_attachments", "id", "att-2"],
    ["maybeSingle", "booking_attachments", "select"],
    ["bucket", "booking-attachments"],
    ["storage-remove", "booking-attachments", [path1, path2]],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-1" }],
    ["rpc", "verify_booking_attachment_storage_cleared", { requested_attachment_id: "att-2" }],
    ["from", "bookings"],
    ["delete", "bookings"],
    ["eq", "bookings", "id", bookingId],
    ["select", "bookings", "id"],
    ["maybeSingle", "bookings", "delete"],
  ]);
});

test("scenario 3b: Storage succeeds but booking DELETE fails; retry tolerates 404 for already-missing objects without requiring them again", async () => {
  const bookingId = "booking-3b";
  const path1 = "booking-3b/user-1/voucher.pdf";
  const path2 = "booking-3b/user-1/ticket.png";

  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-3" }],
    attachments: [
      { id: "att-1", booking_id: bookingId, storage_path: path1, lifecycle_status: "ready" },
      { id: "att-2", booking_id: bookingId, storage_path: path2, lifecycle_status: "ready" },
    ],
    storageObjects: [path1, path2],
    bookingDeleteError: new Error("connection reset by peer during booking DELETE"),
    storageMissingRepresentation: "404",
  });

  const bookingPayload = {
    id: bookingId,
    attachments: [
      { id: "att-1", storagePath: path1 },
      { id: "att-2", storagePath: path2 },
    ],
  };

  // Attempt 1: storage succeeds (removes objects), booking delete fails
  await assert.rejects(
    deleteBookingWithAttachments(client, bookingPayload),
    /connection reset by peer during booking DELETE/,
  );

  assert.equal(state.bookings.has(bookingId), true);
  assert.equal(state.attachments.get("att-1").lifecycle_status, "pending_delete");
  assert.equal(state.attachments.get("att-2").lifecycle_status, "pending_delete");
  assert.equal(state.storageObjects.has(path1), false);
  assert.equal(state.storageObjects.has(path2), false);

  // Attempt 2 (Retry): storage returns 404 for missing objects, booking delete succeeds
  state.bookingDeleteError = null;
  const callsBeforeRetry = calls.length;

  await deleteBookingWithAttachments(client, bookingPayload);

  const retryCalls = calls.slice(callsBeforeRetry);
  assert.equal(retryCalls.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment").length, 0);
  assert.equal(retryCalls.filter((c) => c[0] === "rpc" && c[1] === "verify_booking_attachment_storage_cleared").length, 2);
  assert.deepEqual(retryCalls.filter((c) => c[0] === "storage-remove"), [
    ["storage-remove", "booking-attachments", [path1, path2]],
  ]);
  assert.equal(retryCalls.filter((c) => c[0] === "delete" && c[1] === "bookings").length, 1);

  assert.equal(state.bookings.has(bookingId), false);
  assert.equal(state.attachments.has("att-1"), false);
  assert.equal(state.attachments.has("att-2"), false);

  const bookingFinal = await client.from("bookings").select("id").eq("id", bookingId).maybeSingle();
  assert.equal(bookingFinal.data, null);
  const att1Final = await client.from("booking_attachments").select("id").eq("id", "att-1").maybeSingle();
  assert.equal(att1Final.data, null);
  const att2Final = await client.from("booking_attachments").select("id").eq("id", "att-2").maybeSingle();
  assert.equal(att2Final.data, null);
});

test("scenario 4: deleteBookingWithAttachments handles booking without attachments directly", async () => {
  const bookingId = "booking-no-att";
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-no-att" }],
    attachments: [],
  });

  await deleteBookingWithAttachments(client, { id: bookingId, attachments: [] });

  assert.equal(state.bookings.has(bookingId), false);
  const deleteCalls = calls.filter((c) => c[0] === "delete" && c[1] === "bookings");
  assert.equal(deleteCalls.length, 1);
  const storageCalls = calls.filter((c) => c[0] === "storage-remove");
  assert.equal(storageCalls.length, 0);
  const rpcCalls = calls.filter((c) => c[0] === "rpc");
  assert.equal(rpcCalls.length, 0);
});

test("scenario 5: single attachment retry succeeds when storage was cleared on first attempt but metadata delete failed", async () => {
  const bookingId = "booking-single-retry";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-single" }],
    attachments: [
      { id: "att-single-1", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    attachmentDeleteError: new Error("temporary database lock during attachment DELETE"),
  });

  // Attempt 1: Storage succeeds, but metadata delete fails
  await assert.rejects(
    removeBookingAttachment(client, { id: "att-single-1", storagePath: path }),
    /temporary database lock during attachment DELETE/,
  );

  assert.equal(state.storageObjects.has(path), false, "Storage file was removed on attempt 1");
  assert.equal(state.attachments.has("att-single-1"), true, "Attachment remains because metadata delete failed");
  assert.equal(state.attachments.get("att-single-1").lifecycle_status, "pending_delete");

  // Attempt 2 (Retry): Storage already removed, metadata delete now succeeds
  state.attachmentDeleteError = null;
  const callsBeforeRetry = calls.length;

  await removeBookingAttachment(client, { id: "att-single-1", storagePath: path });

  const retryCalls = calls.slice(callsBeforeRetry);
  assert.equal(retryCalls.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment").length, 0);
  assert.equal(retryCalls.filter((c) => c[0] === "rpc" && c[1] === "verify_booking_attachment_storage_cleared").length, 1);
  assert.equal(state.attachments.has("att-single-1"), false, "Attachment metadata must be deleted after retry");
});

test("scenario 6: deleteBookingWithAttachments recovers when storage removal throws network error but objects were actually cleared", async () => {
  const bookingId = "booking-thrown-net";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-net" }],
    attachments: [
      { id: "att-net-1", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    storageRemoveThrows: (paths) => {
      // Simulate storage receiving request, deleting object, but socket resetting before response
      for (const p of paths) state.storageObjects.delete(p);
      throw new TypeError("fetch failed: socket connection reset after commit");
    },
  });

  await deleteBookingWithAttachments(client, {
    id: bookingId,
    attachments: [{ id: "att-net-1", storagePath: path }],
  });

  assert.equal(state.bookings.has(bookingId), false, "Booking must be deleted successfully");
  assert.equal(state.attachments.has("att-net-1"), false, "Attachment must be deleted");
  assert.equal(state.storageObjects.has(path), false, "Storage object was removed");
});

test("scenario 7: storage verification failure halts deletion and preserves booking and metadata", async () => {
  const bookingId = "booking-verif-fail";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-vf" }],
    attachments: [
      { id: "att-vf-1", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    verificationError: new Error("RPC verify unavailable"),
  });

  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: bookingId,
      attachments: [{ id: "att-vf-1", storagePath: path }],
    }),
    /A exclusão ficou pendente: os comprovantes foram marcados para remoção e poderão ser retomados\. A reserva foi preservada\./,
  );

  assert.equal(state.bookings.has(bookingId), true, "Booking must be preserved");
  assert.equal(state.attachments.has("att-vf-1"), true, "Attachment must be preserved");
  assert.equal(state.attachments.get("att-vf-1").lifecycle_status, "pending_delete");
});

test("scenario 8: single attachment retry tolerates Storage 404 for already-cleared file without throwing false error", async () => {
  const bookingId = "booking-single-404";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-404" }],
    attachments: [
      { id: "att-single-404", booking_id: bookingId, storage_path: path, lifecycle_status: "pending_delete" },
    ],
    storageObjects: [], // File was already deleted in previous attempt
    storageMissingRepresentation: "404", // Storage returns 404 for missing paths
  });

  await removeBookingAttachment(client, { id: "att-single-404", storagePath: path });

  // Transition RPC should NOT have been called because attachment was already pending_delete
  const transitionCalls = calls.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.equal(transitionCalls.length, 0);

  // Storage verification confirmed cleared
  const verifyCalls = calls.filter((c) => c[0] === "rpc" && c[1] === "verify_booking_attachment_storage_cleared");
  assert.equal(verifyCalls.length, 1);

  // Attachment metadata must be deleted
  assert.equal(state.attachments.has("att-single-404"), false);
  const check = await client.from("booking_attachments").select("id").eq("id", "att-single-404").maybeSingle();
  assert.equal(check.data, null);
});

test("scenario 9: removeBookingAttachment recovers when storage removal throws network error but object was actually cleared", async () => {
  const bookingId = "booking-single-net-throw";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-net" }],
    attachments: [
      { id: "att-single-net", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    storageRemoveThrows: (paths) => {
      // Simulate socket reset after server-side deletion committed
      for (const p of paths) state.storageObjects.delete(p);
      throw new TypeError("fetch failed: socket connection reset after commit");
    },
  });

  await removeBookingAttachment(client, { id: "att-single-net", storagePath: path });

  assert.equal(state.storageObjects.has(path), false, "Storage file must be cleared");
  assert.equal(state.attachments.has("att-single-net"), false, "Attachment metadata must be deleted");
});

test("scenario 10: single attachment removal preserves metadata in pending_delete when database DELETE is silently denied by RLS", async () => {
  const bookingId = "booking-db-denied";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-rls" }],
    attachments: [
      { id: "att-db-denied", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    attachmentDeleteSilentlyDenied: true,
  });

  await assert.rejects(
    removeBookingAttachment(client, { id: "att-db-denied", storagePath: path }),
    /O Storage foi removido, mas o vínculo ainda existe\. Atualize a reserva e tente novamente\./,
  );

  assert.equal(state.storageObjects.has(path), false, "Storage file was removed");
  assert.equal(state.attachments.has("att-db-denied"), true, "Attachment metadata must be preserved");
  assert.equal(state.attachments.get("att-db-denied").lifecycle_status, "pending_delete");
});

test("scenario 11: deleteBookingWithAttachments preserves booking when database DELETE is silently denied by RLS", async () => {
  const bookingId = "booking-bk-db-denied";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-bk-rls" }],
    attachments: [
      { id: "att-bk-denied", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    bookingDeleteSilentlyDenied: true,
  });

  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: bookingId,
      attachments: [{ id: "att-bk-denied", storagePath: path }],
    }),
    /A reserva não foi excluída; ela ainda existe\. Atualize a tela antes de tentar novamente\./,
  );

  assert.equal(state.storageObjects.has(path), false, "Storage file was removed");
  assert.equal(state.bookings.has(bookingId), true, "Booking must remain in state");
  assert.equal(state.attachments.get("att-bk-denied").lifecycle_status, "pending_delete");
});

test("silent DELETE and SELECT filtered by RLS are inconclusive, never reported as successful deletion", async () => {
  const bookingId = "booking-bk-rls-hidden";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const { client, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-bk-rls-hidden" }],
    attachments: [
      { id: "att-bk-rls-hidden", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    bookingDeleteSilentlyDenied: true,
    bookingSelectRlsFiltered: true,
  });

  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: bookingId,
      attachments: [{ id: "att-bk-rls-hidden", storagePath: path }],
    }),
    /Não foi possível confirmar a exclusão da reserva; a leitura pode ter sido filtrada por permissões\./,
  );

  assert.equal(state.bookings.has(bookingId), true, "hidden booking must not be reported as deleted");
  assert.equal(state.attachments.get("att-bk-rls-hidden").lifecycle_status, "pending_delete");
  assert.equal(state.storageObjects.has(path), false, "the private file cleanup remains retryable");
});

test("scenario 12: removeBookingAttachment cleanly removes an orphan attachment left in pending_upload when no file exists in storage", async () => {
  const bookingId = "booking-orphan-upload";
  const path = `${bookingId}/user-1/abandoned-upload.pdf`;
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-orphan" }],
    attachments: [
      { id: "att-orphan-1", booking_id: bookingId, storage_path: path, lifecycle_status: "pending_upload" },
    ],
    storageObjects: [], // Upload never reached storage
    storageMissingRepresentation: "404",
  });

  await removeBookingAttachment(client, { id: "att-orphan-1", storagePath: path });

  // Must transition pending_upload -> pending_delete
  const transitionCalls = calls.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.deepEqual(transitionCalls, [
    ["rpc", "transition_booking_attachment", { requested_attachment_id: "att-orphan-1", requested_status: "pending_delete" }],
  ]);

  // Storage verification confirms object is absent
  const verifyCalls = calls.filter((c) => c[0] === "rpc" && c[1] === "verify_booking_attachment_storage_cleared");
  assert.equal(verifyCalls.length, 1);

  // Metadata deleted
  assert.equal(state.attachments.has("att-orphan-1"), false);
  const check = await client.from("booking_attachments").select("id").eq("id", "att-orphan-1").maybeSingle();
  assert.equal(check.data, null);
});

test("scenario 13: removeBookingAttachment cleans up an attachment in failed lifecycle status and clears lingering storage file", async () => {
  const bookingId = "booking-failed-cleanup";
  const path = `${bookingId}/user-1/partial-voucher.pdf`;
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-failed" }],
    attachments: [
      { id: "att-failed-1", booking_id: bookingId, storage_path: path, lifecycle_status: "failed" },
    ],
    storageObjects: [path], // Lingering storage object from failed upload attempt
  });

  await removeBookingAttachment(client, { id: "att-failed-1", storagePath: path });

  // Must transition failed -> pending_delete
  const transitionCalls = calls.filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.deepEqual(transitionCalls, [
    ["rpc", "transition_booking_attachment", { requested_attachment_id: "att-failed-1", requested_status: "pending_delete" }],
  ]);

  // Lingering file removed from storage and metadata deleted
  assert.equal(state.storageObjects.has(path), false, "Lingering storage file must be removed");
  assert.equal(state.attachments.has("att-failed-1"), false, "Attachment metadata must be deleted");
});

test("scenario 14: markBookingAttachmentPendingDelete is idempotent and handles already pending_delete or non-existent attachments", async () => {
  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: "booking-idem", trip_id: "trip-idem" }],
    attachments: [
      { id: "att-idem-1", booking_id: "booking-idem", storage_path: "p1", lifecycle_status: "pending_upload" },
      { id: "att-idem-2", booking_id: "booking-idem", storage_path: "p2", lifecycle_status: "pending_delete" },
    ],
  });

  // 1. First call on pending_upload: transitions to pending_delete
  await markBookingAttachmentPendingDelete(client, "att-idem-1");
  assert.equal(state.attachments.get("att-idem-1").lifecycle_status, "pending_delete");
  const callsAfterFirst = calls.length;

  // 2. Second call on att-idem-1 (now pending_delete): idempotent, skips RPC
  await markBookingAttachmentPendingDelete(client, "att-idem-1");
  const secondCallRpc = calls.slice(callsAfterFirst).filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.equal(secondCallRpc.length, 0, "Redundant transition must not be invoked");

  // 3. Call on already pending_delete attachment: skips RPC
  const callsBeforeAtt2 = calls.length;
  await markBookingAttachmentPendingDelete(client, "att-idem-2");
  const att2Rpc = calls.slice(callsBeforeAtt2).filter((c) => c[0] === "rpc" && c[1] === "transition_booking_attachment");
  assert.equal(att2Rpc.length, 0, "No RPC call for already pending_delete attachment");

  // 4. Call on non-existent attachment: returns cleanly without error
  await markBookingAttachmentPendingDelete(client, "non-existent-attachment-uuid");
});

test("scenario 15: deleteBookingWithAttachments fails closed when an already-absent booking could be hidden by RLS", async () => {
  const bookingId = "booking-already-deleted";
  const { client, state } = createBookingDeleteClient({
    bookings: [], // Could have been deleted already, or hidden by RLS
    attachments: [],
  });

  // A zero-row DELETE followed by a zero-row SELECT cannot prove deletion under RLS.
  await assert.rejects(
    deleteBookingWithAttachments(client, { id: bookingId, attachments: [] }),
    /Não foi possível confirmar a exclusão da reserva/,
  );

  assert.equal(state.bookings.has(bookingId), false);
});

test("scenario 16: timeout before commit preserves booking and pending metadata and rethrows original timeout error", async () => {
  const bookingId = "booking-16-timeout-precommit";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const timeoutError = new TypeError("fetch failed: connect ETIMEDOUT before database commit");

  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-16" }],
    attachments: [
      { id: "att-16", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    bookingDeleteThrows: timeoutError,
  });

  // DELETE throws timeout before commit; verification query finds booking still in DB
  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: bookingId,
      attachments: [{ id: "att-16", storagePath: path }],
    }),
    (err) => err === timeoutError,
  );

  // Assert pending metadata and booking remain preserved in state
  assert.equal(state.bookings.has(bookingId), true, "booking must remain in state when timeout occurs before commit");
  assert.equal(state.attachments.has("att-16"), true, "attachment must remain in state");
  assert.equal(state.attachments.get("att-16").lifecycle_status, "pending_delete");
  assert.equal(state.storageObjects.has(path), false, "storage object was removed in attempt");

  // Assert calls included verification query
  const verificationCalls = calls.filter((c) => c[0] === "maybeSingle" && c[1] === "bookings" && c[2] === "select");
  assert.equal(verificationCalls.length, 1, "must verify if booking still exists after timeout");
});

test("scenario 17: read filtered by RLS (data:null, error:null) after transport failure on DELETE fails closed and does not resolve with success", async () => {
  const bookingId = "booking-17-rls-filtered";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const timeoutError = new TypeError("fetch failed: connect ETIMEDOUT during booking DELETE");

  const { client, calls, state } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-17" }],
    attachments: [
      { id: "att-17", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    bookingDeleteThrows: timeoutError,
    // Simulate RLS filtering the verification SELECT (data: null, error: null) while the row still exists in DB
    bookingSelectRlsFiltered: true,
  });

  // Must fail-closed: lack of rows on SELECT cannot be trusted as confirmation under RLS
  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: bookingId,
      attachments: [{ id: "att-17", storagePath: path }],
    }),
    (err) => err === timeoutError,
  );

  // Assert pending metadata and booking remain preserved
  assert.equal(state.bookings.has(bookingId), true, "booking must remain in state");
  assert.equal(state.attachments.has("att-17"), true, "attachment metadata must remain");
  assert.equal(state.attachments.get("att-17").lifecycle_status, "pending_delete");

  // Verify verification SELECT was executed
  const verifCall = calls.filter((c) => c[0] === "maybeSingle" && c[1] === "bookings" && c[2] === "select");
  assert.equal(verifCall.length, 1, "verification query must have been attempted");
});

test("scenario 18: failure or error during verification query after delete timeout is not treated as success and propagates error", async () => {
  const bookingId = "booking-18-verif-error";
  const path = `${bookingId}/user-1/voucher.pdf`;
  const verifError = new Error("network partition during verification select");

  // Subtest 1: verification query returns error object
  const { client: client1, state: state1 } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-18" }],
    attachments: [
      { id: "att-18", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    bookingDeleteThrows: new TypeError("fetch failed: connect ETIMEDOUT"),
    bookingSelectError: verifError,
  });

  await assert.rejects(
    deleteBookingWithAttachments(client1, {
      id: bookingId,
      attachments: [{ id: "att-18", storagePath: path }],
    }),
    /network partition during verification select/,
  );
  assert.equal(state1.bookings.has(bookingId), true, "booking must remain preserved");

  // Subtest 2: verification query throws network exception
  const verifThrows = new TypeError("fetch failed: socket closed during verification select");
  const { client: client2, state: state2 } = createBookingDeleteClient({
    bookings: [{ id: bookingId, trip_id: "trip-18" }],
    attachments: [
      { id: "att-18", booking_id: bookingId, storage_path: path, lifecycle_status: "ready" },
    ],
    storageObjects: [path],
    bookingDeleteThrows: new TypeError("fetch failed: connect ETIMEDOUT"),
    bookingSelectThrows: verifThrows,
  });

  await assert.rejects(
    deleteBookingWithAttachments(client2, {
      id: bookingId,
      attachments: [{ id: "att-18", storagePath: path }],
    }),
    /socket closed during verification select/,
  );
  assert.equal(state2.bookings.has(bookingId), true, "booking must remain preserved");
});

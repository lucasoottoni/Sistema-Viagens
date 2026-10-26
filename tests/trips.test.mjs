import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteTripWithPrivateFiles,
  resumePendingTripDeletions,
  saveTripRecord,
} from "../features/trips/mutations.ts";

function createTripDeleteClient({
  bookingError = null,
  shoppingError = null,
  deleteError = null,
  deleteErrorAfterCommit = false,
  finishError = null,
  job = {
    trip_id: "trip-1",
    owner_id: "owner-1",
    booking_attachment_paths: ["booking/file-1.pdf"],
    shopping_image_paths: ["shopping/image-1.webp", "shopping/image-2.webp"],
    status: "prepared",
  },
} = {}) {
  const calls = [];
  const state = { bookingError, shoppingError, deleteError, deleteErrorAfterCommit, finishError, job: job ? structuredClone(job) : null };
  const client = {
    storage: {
      from(bucket) {
        calls.push(["bucket", bucket]);
        return {
          async remove(paths) {
            calls.push(["storage-remove", bucket, paths]);
            const error = bucket === "booking-attachments" ? state.bookingError : state.shoppingError;
            return { data: error ? null : paths, error };
          },
        };
      },
    },
    async rpc(name, parameters) {
      calls.push(["rpc", name, parameters]);
      if (name === "prepare_trip_deletion") return { data: state.job ? [structuredClone(state.job)] : null, error: state.job ? null : new Error("no job") };
      if (name === "delete_trip_with_prepared_cleanup") {
        if (state.deleteErrorAfterCommit) {
          state.job.status = "database_deleted";
          return { data: null, error: state.deleteError || new Error("response lost after commit") };
        }
        if (state.deleteError) return { data: null, error: state.deleteError };
        state.job.status = "database_deleted";
        return { data: parameters.requested_trip_id, error: null };
      }
      if (name === "finish_trip_deletion_cleanup") {
        if (state.finishError) return { data: null, error: state.finishError };
        state.job = null;
        return { data: true, error: null };
      }
      return { data: null, error: new Error(`unexpected RPC ${name}`) };
    },
    from(table) {
      const query = {
        delete() { calls.push(["delete", table]); return query; },
        eq(column, value) { calls.push(["eq", table, column, value]); return query; },
        select(columns) { calls.push(["select", table, columns]); return query; },
        maybeSingle() {
          calls.push(["maybeSingle", table]);
          return Promise.resolve({ data: state.job ? structuredClone(state.job) : null, error: null });
        },
        order(column, options) {
          calls.push(["order", table, column, options]);
          return Promise.resolve({ data: state.job ? [structuredClone(state.job)] : [], error: null });
        },
      };
      calls.push(["from", table]);
      return query;
    },
  };
  return {
    client,
    calls,
    state,
    setBookingError(error) { state.bookingError = error; },
    setShoppingError(error) { state.shoppingError = error; },
    setFinishError(error) { state.finishError = error; },
  };
}

function createTripClient(databaseResults) {
  const calls = [];
  const results = [...databaseResults];
  const client = {
    from(table) {
      let operation = "select";
      const query = {
        select(columns) { calls.push(["select", table, columns]); return query; },
        insert(payload) { operation = "insert"; calls.push(["insert", table, payload]); return query; },
        update(payload) { operation = "update"; calls.push(["update", table, payload]); return query; },
        eq(column, value) { calls.push(["eq", table, column, value]); return query; },
        single() { calls.push(["single", table, operation]); return Promise.resolve(results.shift() || { data: null, error: null }); },
        maybeSingle() { calls.push(["maybeSingle", table, operation]); return Promise.resolve(results.shift() || { data: null, error: null }); },
      };
      return query;
    },
  };
  return { client, calls };
}

function tripDraft(overrides = {}) {
  return {
    title: "EUA/Chile 2026",
    destination: "Texas e Chile",
    description: "",
    startsOn: "2026-11-02",
    endsOn: "2026-11-20",
    status: "planning",
    budgetCents: 2500000,
    ...overrides,
  };
}

test("trip create recovers a committed request with a lost response", async () => {
  const expected = {
    title: "EUA/Chile 2026",
    destination: "Texas e Chile",
    description: null,
    starts_on: "2026-11-02",
    ends_on: "2026-11-20",
    budget_cents: 2500000,
    status: "planning",
    owner_id: "user-1",
    client_request_id: "trip-request-1",
  };
  const { client, calls } = createTripClient([
    { data: null, error: { code: "network", message: "response lost after commit" } },
    { data: { id: "trip-1", ...expected }, error: null },
  ]);

  const saved = await saveTripRecord(client, tripDraft(), "user-1", undefined, undefined, "trip-request-1");

  assert.deepEqual(saved, { id: "trip-1" });
  assert.deepEqual(calls.find((call) => call[0] === "insert")[2], expected);
  assert.ok(calls.some((call) => call[0] === "eq" && call[2] === "client_request_id" && call[3] === "trip-request-1"));
});

test("a reused trip request key with changed content is reported as a conflict", async () => {
  const existing = {
    id: "trip-1",
    title: "Outra viagem",
    destination: "Texas e Chile",
    description: null,
    starts_on: "2026-11-02",
    ends_on: "2026-11-20",
    budget_cents: 2500000,
    status: "planning",
    owner_id: "user-1",
    client_request_id: "trip-request-1",
  };
  const { client } = createTripClient([
    { data: null, error: { code: "23505", message: "duplicate request key" } },
    { data: existing, error: null },
  ]);

  await assert.rejects(
    saveTripRecord(client, tripDraft(), "user-1", undefined, undefined, "trip-request-1"),
    /salva com outros dados/i,
  );
});

test("trip edits require the captured timestamp and filter the update by it", async () => {
  const noVersion = createTripClient([]);
  await assert.rejects(
    saveTripRecord(noVersion.client, tripDraft(), "user-1", "trip-1"),
    /conferir a versão/i,
  );
  assert.equal(noVersion.calls.length, 0);

  const { client, calls } = createTripClient([{ data: { id: "trip-1" }, error: null }]);
  const saved = await saveTripRecord(client, tripDraft(), "user-1", "trip-1", "2026-09-20T15:00:00Z");
  assert.deepEqual(saved, { id: "trip-1" });
  assert.ok(calls.some((call) => call[0] === "eq" && call[2] === "updated_at" && call[3] === "2026-09-20T15:00:00Z"));
});

test("trip edit surfaces a stale-version conflict without retrying or changing the draft", async () => {
  const draft = tripDraft({ title: "Título editado no rascunho" });
  const conflict = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" };
  const { client, calls } = createTripClient([{ data: null, error: conflict }]);

  await assert.rejects(
    saveTripRecord(client, draft, "user-1", "trip-1", "2026-09-20T15:00:00Z"),
    (error) => error === conflict,
  );

  assert.equal(calls.filter((call) => call[0] === "update").length, 1);
  assert.equal(calls.some((call) => call[0] === "insert"), false);
  assert.ok(calls.some((call) => call[0] === "eq" && call[2] === "updated_at" && call[3] === "2026-09-20T15:00:00Z"));
  assert.equal(draft.title, "Título editado no rascunho");
});

test("trip deletion uses a persisted manifest and removes files after the database cascade", async () => {
  const { client, calls } = createTripDeleteClient();
  const result = await deleteTripWithPrivateFiles(client, "trip-1");

  assert.deepEqual(result, { id: "trip-1", cleanupPending: false });
  assert.deepEqual(calls.filter((call) => call[0] === "storage-remove"), [
    ["storage-remove", "booking-attachments", ["booking/file-1.pdf"]],
    ["storage-remove", "shopping-images", ["shopping/image-1.webp", "shopping/image-2.webp"]],
  ]);
  const prepare = calls.findIndex((call) => call[0] === "rpc" && call[1] === "prepare_trip_deletion");
  const databaseDelete = calls.findIndex((call) => call[0] === "rpc" && call[1] === "delete_trip_with_prepared_cleanup");
  const firstStorageRemoval = calls.findIndex((call) => call[0] === "storage-remove");
  const finish = calls.findIndex((call) => call[0] === "rpc" && call[1] === "finish_trip_deletion_cleanup");
  assert.ok(prepare < databaseDelete && databaseDelete < firstStorageRemoval && firstStorageRemoval < finish);
});

test("database delete failure preserves private files and the prepared manifest", async () => {
  const setup = createTripDeleteClient({ deleteError: new Error("database unavailable") });
  await assert.rejects(deleteTripWithPrivateFiles(setup.client, "trip-1"), /viagem foi preservada/i);
  assert.equal(setup.state.job.status, "prepared");
  assert.equal(setup.calls.some((call) => call[0] === "storage-remove"), false);
});

test("lost database-delete response is recovered from its committed manifest", async () => {
  const setup = createTripDeleteClient({ deleteErrorAfterCommit: true });
  const result = await deleteTripWithPrivateFiles(setup.client, "trip-1");
  assert.deepEqual(result, { id: "trip-1", cleanupPending: false });
  assert.equal(setup.calls.some((call) => call[0] === "storage-remove"), true);
  assert.equal(setup.state.job, null);
});

test("partial Storage cleanup is durably retryable after the trip has been deleted", async () => {
  const setup = createTripDeleteClient({ bookingError: new Error("partial storage failure") });
  const first = await deleteTripWithPrivateFiles(setup.client, "trip-1");
  assert.deepEqual(first, { id: "trip-1", cleanupPending: true });
  assert.equal(setup.state.job.status, "database_deleted");
  assert.equal(setup.calls.filter((call) => call[0] === "storage-remove").length, 2, "the other bucket should also be attempted");

  setup.setBookingError(null);
  const resumed = await resumePendingTripDeletions(setup.client, "owner-1");
  assert.deepEqual(resumed, { completedTripIds: ["trip-1"], deletedTripIds: ["trip-1"], pendingTripIds: [] });
  assert.equal(setup.state.job, null);
  assert.equal(setup.calls.filter((call) => call[0] === "storage-remove").length, 4, "retry repeats both removals using the saved manifest");
});

test("trip cleanup keeps a retryable manifest when finalizing the job fails", async () => {
  const setup = createTripDeleteClient({ finishError: new Error("database response lost") });
  const first = await deleteTripWithPrivateFiles(setup.client, "trip-1");
  assert.deepEqual(first, { id: "trip-1", cleanupPending: true });
  assert.equal(setup.state.job.status, "database_deleted");
  setup.setFinishError(null);
  const resumed = await resumePendingTripDeletions(setup.client, "owner-1");
  assert.deepEqual(resumed.completedTripIds, ["trip-1"]);
  assert.equal(setup.state.job, null);
});

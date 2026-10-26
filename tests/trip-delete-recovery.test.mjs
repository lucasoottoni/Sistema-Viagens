import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteTripWithPrivateFiles,
  resumePendingTripDeletions,
  resumeTripDeletionCleanup,
} from "../features/trips/mutations.ts";

function createTripDeleteRecoveryClient({
  job = null,
  deleteError = null,
  deleteErrorAfterCommit = false,
  bookingError = null,
  shoppingError = null,
  finishError = null,
  storageDataByBucket = {},
} = {}) {
  const calls = [];
  const state = {
    job: job ? structuredClone(job) : null,
    deleteError,
    deleteErrorAfterCommit,
    bookingError,
    shoppingError,
    finishError,
    storageDataByBucket,
  };

  const client = {
    storage: {
      from(bucket) {
        calls.push(["bucket", bucket]);
        return {
          async remove(paths) {
            calls.push(["storage-remove", bucket, paths]);
            const error = bucket === "booking-attachments" ? state.bookingError : state.shoppingError;
            if (error) {
              return { data: null, error };
            }
            // Supabase Storage client contract:
            // Tolerates already-removed or missing objects without returning an error.
            const customData = state.storageDataByBucket[bucket];
            const data = customData !== undefined ? customData : paths.map((path) => ({ name: path }));
            return { data, error: null };
          },
        };
      },
    },
    async rpc(name, parameters) {
      calls.push(["rpc", name, parameters]);
      if (name === "prepare_trip_deletion") {
        if (!state.job) {
          return { data: null, error: new Error("Viagem inexistente ou sem permissão para exclusão") };
        }
        return { data: [structuredClone(state.job)], error: null };
      }
      if (name === "delete_trip_with_prepared_cleanup") {
        if (state.deleteErrorAfterCommit) {
          // The database transaction commits, updating job status to database_deleted,
          // but the network response is lost before reaching the caller.
          if (state.job) {
            state.job.status = "database_deleted";
          }
          return {
            data: null,
            error: state.deleteError || new Error("network timeout: response lost after commit"),
          };
        }
        if (state.deleteError) {
          return { data: null, error: state.deleteError };
        }
        if (state.job) {
          state.job.status = "database_deleted";
        }
        return { data: parameters.requested_trip_id, error: null };
      }
      if (name === "finish_trip_deletion_cleanup") {
        if (state.finishError) {
          return { data: null, error: state.finishError };
        }
        state.job = null;
        return { data: true, error: null };
      }
      return { data: null, error: new Error(`unexpected RPC ${name}`) };
    },
    from(table) {
      calls.push(["from", table]);
      const filters = [];
      const query = {
        select(columns) {
          calls.push(["select", table, columns]);
          return query;
        },
        eq(column, value) {
          filters.push([column, value]);
          calls.push(["eq", table, column, value]);
          return query;
        },
        maybeSingle() {
          calls.push(["maybeSingle", table]);
          if (!state.job) {
            return Promise.resolve({ data: null, error: null });
          }
          const matches = filters.every(([col, val]) => state.job[col] === val);
          return Promise.resolve({
            data: matches ? structuredClone(state.job) : null,
            error: null,
          });
        },
        order(column, options) {
          calls.push(["order", table, column, options]);
          if (!state.job) {
            return Promise.resolve({ data: [], error: null });
          }
          const matches = filters.every(([col, val]) => state.job[col] === val);
          return Promise.resolve({
            data: matches ? [structuredClone(state.job)] : [],
            error: null,
          });
        },
      };
      return query;
    },
  };

  return { client, calls, state };
}

test("scenario 1: delete_trip_with_prepared_cleanup commits but its response is lost; rereading the manifest sees database_deleted, Storage cleanup runs, finish RPC succeeds, and the helper reports complete", async () => {
  const tripId = "trip-rec-1";
  const ownerId = "owner-rec-1";
  const bookingPaths = [
    "bookings/trip-rec-1/receipt.pdf",
    "bookings/trip-rec-1/ticket.png",
  ];
  const shoppingPaths = [
    "shopping/trip-rec-1/item-1.jpg",
    "shopping/trip-rec-1/item-2.webp",
  ];

  const job = {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: bookingPaths,
    shopping_image_paths: shoppingPaths,
    status: "prepared",
  };

  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
    deleteErrorAfterCommit: true,
    deleteError: new Error("network timeout: response lost after commit"),
  });

  const result = await deleteTripWithPrivateFiles(client, tripId);

  // Helper reports complete
  assert.deepEqual(result, { id: tripId, cleanupPending: false });

  // Assert exact RPC calls, parameters, and invocation sequence
  const rpcCalls = calls.filter((c) => c[0] === "rpc");
  assert.deepEqual(rpcCalls, [
    ["rpc", "prepare_trip_deletion", { requested_trip_id: tripId }],
    ["rpc", "delete_trip_with_prepared_cleanup", { requested_trip_id: tripId }],
    ["rpc", "finish_trip_deletion_cleanup", { requested_trip_id: tripId }],
  ]);

  // Assert exact bucket and object paths attempted during Storage cleanup
  const storageCalls = calls.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageCalls, [
    ["storage-remove", "booking-attachments", bookingPaths],
    ["storage-remove", "shopping-images", shoppingPaths],
  ]);

  // Verify lifecycle order: prepare -> delete RPC -> reread manifest -> storage cleanup -> finish RPC
  const prepareIdx = calls.findIndex((c) => c[0] === "rpc" && c[1] === "prepare_trip_deletion");
  const deleteRpcIdx = calls.findIndex((c) => c[0] === "rpc" && c[1] === "delete_trip_with_prepared_cleanup");
  const maybeSingleIdx = calls.findIndex((c) => c[0] === "maybeSingle" && c[1] === "trip_deletion_jobs");
  const firstStorageIdx = calls.findIndex((c) => c[0] === "storage-remove");
  const finishIdx = calls.findIndex((c) => c[0] === "rpc" && c[1] === "finish_trip_deletion_cleanup");

  assert.ok(prepareIdx < deleteRpcIdx, "prepare RPC must precede delete RPC");
  assert.ok(deleteRpcIdx < maybeSingleIdx, "delete RPC must precede rereading manifest");
  assert.ok(maybeSingleIdx < firstStorageIdx, "rereading manifest seeing database_deleted must precede Storage cleanup");
  assert.ok(firstStorageIdx < finishIdx, "Storage cleanup must precede finish RPC");

  // Assert exact final job state: removed from state and database table
  assert.equal(state.job, null, "in-memory job state must be null after finish");
  const queriedJob = await client
    .from("trip_deletion_jobs")
    .select("trip_id,owner_id,booking_attachment_paths,shopping_image_paths,status")
    .eq("trip_id", tripId)
    .maybeSingle();
  assert.equal(queriedJob.data, null, "final trip deletion job must be deleted from trip_deletion_jobs table");
});

test("scenario 2: one Storage bucket cleanup fails while both buckets are attempted, helper reports cleanupPending, and job is retained/not finished", async () => {
  const tripId = "trip-rec-2";
  const ownerId = "owner-rec-2";
  const bookingPaths = ["bookings/trip-rec-2/hotel-voucher.pdf"];
  const shoppingPaths = [
    "shopping/trip-rec-2/camera.jpg",
    "shopping/trip-rec-2/lens.webp",
  ];

  const job = {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: bookingPaths,
    shopping_image_paths: shoppingPaths,
    status: "prepared",
  };

  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
    bookingError: new Error("Storage service 503: booking-attachments temporarily unavailable"),
    shoppingError: null,
  });

  const result = await deleteTripWithPrivateFiles(client, tripId);

  // Helper reports cleanupPending
  assert.deepEqual(result, { id: tripId, cleanupPending: true });

  // Assert exact RPC calls: prepare and delete run; finish RPC is NOT called
  const rpcCalls = calls.filter((c) => c[0] === "rpc");
  assert.deepEqual(rpcCalls, [
    ["rpc", "prepare_trip_deletion", { requested_trip_id: tripId }],
    ["rpc", "delete_trip_with_prepared_cleanup", { requested_trip_id: tripId }],
  ]);
  assert.equal(
    calls.some((c) => c[0] === "rpc" && c[1] === "finish_trip_deletion_cleanup"),
    false,
    "finish_trip_deletion_cleanup RPC must NOT be called when a bucket cleanup fails",
  );

  // Assert exact bucket and object paths: BOTH buckets are attempted despite the first failing
  const storageCalls = calls.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageCalls, [
    ["storage-remove", "booking-attachments", bookingPaths],
    ["storage-remove", "shopping-images", shoppingPaths],
  ]);

  // Assert exact final job state: job is retained with database_deleted status
  assert.notEqual(state.job, null, "job must be retained in state");
  assert.deepEqual(state.job, {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: bookingPaths,
    shopping_image_paths: shoppingPaths,
    status: "database_deleted",
  });

  const queriedJob = await client
    .from("trip_deletion_jobs")
    .select("trip_id,owner_id,booking_attachment_paths,shopping_image_paths,status")
    .eq("trip_id", tripId)
    .maybeSingle();
  assert.deepEqual(queriedJob.data, {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: bookingPaths,
    shopping_image_paths: shoppingPaths,
    status: "database_deleted",
  }, "final job state in database table must remain persisted with status database_deleted");
});

test("trip deletion retries an already-missing Storage object on 404 and relies on the database manifest check", async () => {
  const tripId = "trip-rec-missing-object";
  const job = {
    trip_id: tripId,
    owner_id: "owner-rec-missing-object",
    booking_attachment_paths: ["booking/deleted-on-prior-attempt.pdf"],
    shopping_image_paths: [],
    status: "prepared",
  };
  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
    bookingError: { status: 404, statusCode: "404", message: "Object not found" },
  });

  const result = await deleteTripWithPrivateFiles(client, tripId);

  assert.deepEqual(result, { id: tripId, cleanupPending: false });
  assert.ok(calls.some((call) => call[0] === "rpc" && call[1] === "finish_trip_deletion_cleanup"));
  assert.equal(state.job, null, "the manifest is discarded only after the database confirms no objects remain");
});

test("trip deletion keeps the manifest when Storage returns 404 but database verification still finds an object", async () => {
  const tripId = "trip-rec-404-object-remains";
  const job = {
    trip_id: tripId,
    owner_id: "owner-rec-404-object-remains",
    booking_attachment_paths: ["booking/object-still-present.pdf"],
    shopping_image_paths: [],
    status: "prepared",
  };
  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
    bookingError: { status: 404, statusCode: "404", message: "Object not found" },
    finishError: new Error("Ainda existem arquivos privados; o manifesto foi preservado para nova tentativa"),
  });

  const result = await deleteTripWithPrivateFiles(client, tripId);

  assert.deepEqual(result, { id: tripId, cleanupPending: true });
  assert.ok(calls.some((call) => call[0] === "rpc" && call[1] === "finish_trip_deletion_cleanup"));
  assert.equal(state.job.status, "database_deleted", "a failed database verification must retain recovery state");
});

test("scenario 3: resumePendingTripDeletions retries the persisted job, tolerates already-removed/missing objects as represented by the client contract, calls finish, and reports completion", async () => {
  const tripId = "trip-rec-3";
  const ownerId = "owner-rec-3";
  const bookingPaths = ["bookings/trip-rec-3/car-rental.pdf"];
  const shoppingPaths = [
    "shopping/trip-rec-3/gift.png",
    "shopping/trip-rec-3/jacket.webp",
  ];

  // The job was retained from an earlier partial deletion attempt in database_deleted status
  const job = {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: bookingPaths,
    shopping_image_paths: shoppingPaths,
    status: "database_deleted",
  };

  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
    storageDataByBucket: {
      // Supabase Storage client contract: missing/already-removed files resolve without error
      // (e.g. empty array or only objects that physically existed)
      "booking-attachments": [{ name: "bookings/trip-rec-3/car-rental.pdf" }],
      "shopping-images": [], // already removed on prior attempt; empty data, no error
    },
  });

  const resumed = await resumePendingTripDeletions(client, ownerId);

  // Helper reports completion
  assert.deepEqual(resumed, {
    completedTripIds: [tripId],
    deletedTripIds: [tripId],
    pendingTripIds: [],
  });

  // Assert exact RPC calls: only finish RPC is called; prepare and delete are NOT called
  const rpcCalls = calls.filter((c) => c[0] === "rpc");
  assert.deepEqual(rpcCalls, [
    ["rpc", "finish_trip_deletion_cleanup", { requested_trip_id: tripId }],
  ]);
  assert.equal(
    calls.some((c) => c[0] === "rpc" && c[1] === "prepare_trip_deletion"),
    false,
    "prepare_trip_deletion must not be called when resuming",
  );
  assert.equal(
    calls.some((c) => c[0] === "rpc" && c[1] === "delete_trip_with_prepared_cleanup"),
    false,
    "delete_trip_with_prepared_cleanup must not be called when job is already database_deleted",
  );

  // Assert exact bucket and object paths attempted during retry
  const storageCalls = calls.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageCalls, [
    ["storage-remove", "booking-attachments", bookingPaths],
    ["storage-remove", "shopping-images", shoppingPaths],
  ]);

  // Assert exact final job state: removed from state and database table
  assert.equal(state.job, null, "job must be removed from state after finish");
  const queriedJob = await client
    .from("trip_deletion_jobs")
    .select("trip_id,owner_id,booking_attachment_paths,shopping_image_paths,status")
    .eq("trip_id", tripId)
    .maybeSingle();
  assert.equal(queriedJob.data, null, "persisted job must be deleted from trip_deletion_jobs table");
});

test("scenario 4: explicit resume in the current session targets a specific pending trip deletion, retries cleanup without prepare/delete RPCs, and completes the job", async () => {
  const tripId = "trip-rec-4";
  const ownerId = "owner-rec-4";
  const bookingPaths = ["bookings/trip-rec-4/voucher.pdf"];
  const shoppingPaths = ["shopping/trip-rec-4/photo.jpg"];

  const job = {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: bookingPaths,
    shopping_image_paths: shoppingPaths,
    status: "database_deleted",
  };

  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
  });

  // Explicitly resume by tripId still in the current session
  const resumed = await resumePendingTripDeletions(client, ownerId, tripId);

  assert.deepEqual(resumed, {
    completedTripIds: [tripId],
    deletedTripIds: [tripId],
    pendingTripIds: [],
  });

  // Assert query filtered by both owner_id and trip_id
  assert.ok(
    calls.some((c) => c[0] === "eq" && c[1] === "trip_deletion_jobs" && c[2] === "trip_id" && c[3] === tripId),
    "must filter query by trip_id when resuming a specific trip",
  );

  // Assert Storage removal ran for both buckets
  const storageCalls = calls.filter((c) => c[0] === "storage-remove");
  assert.deepEqual(storageCalls, [
    ["storage-remove", "booking-attachments", bookingPaths],
    ["storage-remove", "shopping-images", shoppingPaths],
  ]);

  // Assert finish RPC was called and job removed
  const rpcCalls = calls.filter((c) => c[0] === "rpc");
  assert.deepEqual(rpcCalls, [
    ["rpc", "finish_trip_deletion_cleanup", { requested_trip_id: tripId }],
  ]);
  assert.equal(state.job, null);

  // Also test resumeTripDeletionCleanup alias helper
  const state2 = {
    job: {
      trip_id: "trip-rec-4b",
      owner_id: ownerId,
      booking_attachment_paths: [],
      shopping_image_paths: [],
      status: "database_deleted",
    },
  };
  const { client: client2 } = createTripDeleteRecoveryClient({ job: state2.job });
  const resultAlias = await resumeTripDeletionCleanup(client2, ownerId, "trip-rec-4b");
  assert.deepEqual(resultAlias, {
    completedTripIds: ["trip-rec-4b"],
    deletedTripIds: ["trip-rec-4b"],
    pendingTripIds: [],
  });
});

test("scenario 5: explicit resume for an unmatched tripId leaves other jobs untouched and reports empty", async () => {
  const tripId = "trip-rec-5";
  const ownerId = "owner-rec-5";

  const job = {
    trip_id: tripId,
    owner_id: ownerId,
    booking_attachment_paths: ["bookings/trip-rec-5/file.pdf"],
    shopping_image_paths: [],
    status: "database_deleted",
  };

  const { client, calls, state } = createTripDeleteRecoveryClient({
    job,
  });

  // Query for a different tripId
  const resumed = await resumePendingTripDeletions(client, ownerId, "other-trip-id");

  assert.deepEqual(resumed, {
    completedTripIds: [],
    deletedTripIds: [],
    pendingTripIds: [],
  });

  // Job should remain untouched in state
  assert.notEqual(state.job, null);
  // Storage removal should not have been called
  assert.equal(calls.some((c) => c[0] === "storage-remove"), false);
  // finish RPC should not have been called
  assert.equal(calls.some((c) => c[0] === "rpc" && c[1] === "finish_trip_deletion_cleanup"), false);
});

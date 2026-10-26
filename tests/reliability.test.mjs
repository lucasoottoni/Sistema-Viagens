import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { authErrorMessage, isAccountAlreadyRegisteredError } from "../lib/auth-errors.ts";
import { startAuthSession } from "../features/auth/session.ts";
import { createTimeoutFetch } from "../lib/fetch-timeout.ts";
import {
  createIdempotently,
  isNoRowsError,
  isUniqueViolation,
  sameIdempotentPayload,
  updateIdempotently,
} from "../lib/idempotent-mutation.ts";
import { saveTripRecord } from "../features/trips/mutations.ts";
import {
  deleteBookingWithAttachments,
  saveBookingRecord,
} from "../features/bookings/mutations.ts";
import {
  abortTripDataRequests,
  beginTripDataRequest,
  isTripDataRequestCurrent,
  mergeTripDataForTrips,
  normalizeTripIds,
  shouldLoadTripData,
} from "../lib/trip-data-scope.ts";
import { fetchItineraryStops } from "../features/itinerary/data.ts";
import {
  deleteItineraryItem,
  deleteItineraryStop,
  importLodgingItems,
  saveItineraryItem,
  saveItineraryStop,
} from "../features/itinerary/mutations.ts";
import {
  createShoppingImageUrlMap,
  fetchShoppingLists,
} from "../features/shopping/data.ts";
import {
  deleteShoppingItem as removeShoppingItem,
  saveShoppingItem as persistShoppingItem,
} from "../features/shopping/mutations.ts";
import { fetchTripInvitations } from "../features/collaboration/data.ts";
import {
  createTripInvitation,
  respondToTripInvitation,
  revokeTripInvitation,
} from "../features/collaboration/mutations.ts";
import { fetchTripsWithBookings } from "../features/trips/data.ts";

function createQueryClient(results = [{ data: [], error: null }]) {
  const calls = [];
  const resultQueue = Array.isArray(results) ? results : [results];
  let selectedQueryCount = 0;
  let activeResult = resultQueue[0];
  const query = {
    select(columns) {
      calls.push(["select", columns]);
      activeResult = resultQueue[Math.min(selectedQueryCount, resultQueue.length - 1)];
      selectedQueryCount++;
      return query;
    },
    in(column, values) { calls.push(["in", column, values]); return query; },
    abortSignal(signal) { calls.push(["abortSignal", signal]); return query; },
    order(column, options) { calls.push(["order", column, options]); return query; },
    then(resolve, reject) { return Promise.resolve(activeResult).then(resolve, reject); },
  };
  return {
    calls,
    client: {
      from(table) { calls.push(["from", table]); return query; },
      storage: {
        from(bucket) {
          calls.push(["bucket", bucket]);
          return {
            async createSignedUrl(path, expiresIn) {
              calls.push(["signed-url", path, expiresIn]);
              return { data: { signedUrl: `https://signed.test/${path}` } };
            },
          };
        },
      },
    },
  };
}

function createMutationClient(
  result = { data: null, error: null },
  deleteResult = { data: { id: "deleted-row" }, error: null },
) {
  const calls = [];
  const client = {
    from(table) {
      calls.push(["from", table]);
      const query = {
        update(payload) { calls.push(["update", payload]); return query; },
        insert(payload) { calls.push(["insert", payload]); return query; },
        delete() { calls.push(["delete"]); return query; },
        eq(column, value) { calls.push(["eq", column, value]); return query; },
        select(columns) { calls.push(["select", columns]); return query; },
        single() { calls.push(["single"]); return query; },
        maybeSingle() { calls.push(["maybeSingle"]); return Promise.resolve(deleteResult); },
        then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
      };
      return query;
    },
  };
  return { calls, client };
}

function createSequentialItemMutationClient(results) {
  const calls = [];
  let resultIndex = 0;
  return {
    calls,
    client: {
      from(table) {
        calls.push(["from", table]);
        const result = results[Math.min(resultIndex, results.length - 1)];
        resultIndex += 1;
        const query = {
          insert(payload) { calls.push(["insert", payload]); return query; },
          update(payload) { calls.push(["update", payload]); return query; },
          eq(column, value) { calls.push(["eq", column, value]); return query; },
          select(columns) { calls.push(["select", columns]); return query; },
          single() { calls.push(["single"]); return query; },
          then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
        };
        return query;
      },
    },
  };
}

function createRpcMutationClient(results) {
  const calls = [];
  const queue = [...results];
  return {
    calls,
    client: {
      rpc(name, payload) {
        calls.push([name, payload]);
        return Promise.resolve(queue.shift() || { data: null, error: null });
      },
    },
  };
}

function createItineraryImportClient(results) {
  const calls = [];
  let resultIndex = 0;
  const client = {
    from(table) {
      calls.push(["from", table]);
      const result = results[resultIndex++] || { data: null, error: null };
      const query = {
        select(columns) { calls.push(["select", table, columns]); return query; },
        not(column, operator, value) { calls.push(["not", table, column, operator, value]); return query; },
        insert(payload) { calls.push(["insert", table, payload]); return query; },
        update(payload) { calls.push(["update", table, payload]); return query; },
        eq(column, value) { calls.push(["eq", table, column, value]); return query; },
        single() { calls.push(["single", table]); return Promise.resolve(result); },
        then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
      };
      return query;
    },
  };
  return { calls, client };
}

function createShoppingMutationClient(databaseResults, storageResults = {}) {
  const calls = [];
  const client = {
    from(table) {
      calls.push(["from", table]);
      const result = databaseResults.shift() || { data: null, error: null };
      const query = {
        insert(payload) { calls.push(["insert", table, payload]); return query; },
        update(payload) { calls.push(["update", table, payload]); return query; },
        delete() { calls.push(["delete", table]); return query; },
        eq(column, value) { calls.push(["eq", table, column, value]); return query; },
        in(column, values) { calls.push(["in", table, column, values]); return query; },
        select(columns) { calls.push(["select", table, columns]); return query; },
        single() { calls.push(["single", table]); return query; },
        maybeSingle() { calls.push(["maybeSingle", table]); return Promise.resolve(result); },
        then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
      };
      return query;
    },
    storage: {
      from(bucket) {
        calls.push(["storage", bucket]);
        return {
          async upload(path, file, options) {
            calls.push(["upload", path, file, options]);
            return typeof storageResults.upload === "function"
              ? storageResults.upload(path, file, options)
              : storageResults.upload || { data: { path }, error: null };
          },
          async remove(paths) {
            calls.push(["storage-remove", paths]);
            return typeof storageResults.remove === "function"
              ? storageResults.remove(paths)
              : storageResults.remove || { data: paths, error: null };
          },
          async exists(path) {
            calls.push(["storage-exists", path]);
            return typeof storageResults.exists === "function"
              ? storageResults.exists(path)
              : storageResults.exists || { data: false, error: { status: 404 } };
          },
        };
      },
    },
  };
  return { calls, client };
}

test("trip-scoped refresh loads only its domain and preserves unrelated trips", async () => {
  const resources = ["core", "itinerary", "shopping", "invitations"];
  assert.deepEqual(resources.filter((resource) => shouldLoadTripData("all", resource)), resources);
  assert.deepEqual(resources.filter((resource) => shouldLoadTripData("core", resource)), ["core"]);
  assert.deepEqual(resources.filter((resource) => shouldLoadTripData("itinerary", resource)), ["itinerary"]);
  assert.deepEqual(resources.filter((resource) => shouldLoadTripData("shopping", resource)), ["shopping"]);
  assert.deepEqual(resources.filter((resource) => shouldLoadTripData("invitations", resource)), ["invitations"]);

  const counters = { core: 0, itinerary: 0, shopping: 0, invitations: 0 };
  const itineraryRequest = beginTripDataRequest("itinerary", counters);
  const shoppingRequest = beginTripDataRequest("shopping", counters);
  assert.equal(isTripDataRequestCurrent(itineraryRequest, "itinerary", counters), true);
  assert.equal(isTripDataRequestCurrent(shoppingRequest, "shopping", counters), true);
  const newerItineraryRequest = beginTripDataRequest("itinerary", counters);
  assert.equal(isTripDataRequestCurrent(itineraryRequest, "itinerary", counters), false);
  assert.equal(isTripDataRequestCurrent(shoppingRequest, "shopping", counters), true);
  assert.equal(isTripDataRequestCurrent(newerItineraryRequest, "itinerary", counters), true);
  const fullRequest = beginTripDataRequest("all", counters);
  assert.equal(isTripDataRequestCurrent(newerItineraryRequest, "itinerary", counters), false);
  assert.equal(isTripDataRequestCurrent(fullRequest, "core", counters), true);

  assert.deepEqual(normalizeTripIds(["trip-a", "trip-a", "", "trip-b"]), ["trip-a", "trip-b"]);
  assert.equal(normalizeTripIds([]), null);

  const current = [
    { tripId: "trip-a", id: "old-a" },
    { tripId: "trip-b", id: "keep-b" },
  ];
  assert.deepEqual(
    mergeTripDataForTrips(current, [{ tripId: "trip-a", id: "new-a" }], ["trip-a"], (row) => row.tripId),
    [{ tripId: "trip-b", id: "keep-b" }, { tripId: "trip-a", id: "new-a" }],
  );
  assert.deepEqual(
    mergeTripDataForTrips(current, [], ["trip-a"], (row) => row.tripId),
    [{ tripId: "trip-b", id: "keep-b" }],
  );
});

test("superseding a refresh aborts only matching resources, while a full refresh aborts all", () => {
  const controllers = Object.fromEntries(
    ["core", "itinerary", "shopping", "invitations"].map((resource) => [resource, new AbortController()]),
  );
  const signals = Object.fromEntries(
    Object.entries(controllers).map(([resource, controller]) => [resource, controller.signal]),
  );

  abortTripDataRequests("shopping", controllers);
  assert.equal(signals.shopping.aborted, true);
  assert.equal(signals.core.aborted, false);
  assert.equal(signals.itinerary.aborted, false);
  assert.equal(signals.invitations.aborted, false);
  assert.equal(controllers.shopping, undefined);

  abortTripDataRequests("all", controllers);
  assert.equal(signals.core.aborted, true);
  assert.equal(signals.itinerary.aborted, true);
  assert.equal(signals.invitations.aborted, true);
  assert.deepEqual(controllers, {});
});

test("itinerary and shopping save paths request their own scoped reloads", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /shouldLoadTripData\(scope, "core"\)/);
  assert.match(page, /shouldLoadTripData\(scope, "itinerary"\)/);
  assert.match(page, /shouldLoadTripData\(scope, "shopping"\)/);
  assert.match(page, /isTripDataRequestCurrent\(request, resource, dataLoadSequenceRef\.current\)/);
  assert.match(page, /loadTrips\(session\.user\.id, "itinerary", \[stop\.tripId\]\)/);
  assert.match(page, /loadTrips\(session\.user\.id, "shopping", \[list\.tripId\]\)/);
  assert.match(page, /persistItineraryStop\(supabase, draft, session\.user\.id, stopId, updatedAt\)/);
  assert.match(page, /persistItineraryItem\(supabase, draft, session\.user\.id, itemId, updatedAt\)/);
  assert.match(page, /if \(refreshed\) setNotice\(stopId \?/);
  assert.match(page, /if \(refreshed\) setNotice\(itemId \?/);
});

test("core and invitation mutations refresh only the affected resource scope", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /abortTripDataRequests\(scope, dataAbortControllersRef\.current\)/);
  assert.match(page, /abortTripDataRequests\("all", dataAbortControllersRef\.current\)/);
  assert.match(page, /fetchTripsWithBookings\(supabase, tripIds, requestSignal\("core"\)\)/);
  assert.match(page, /fetchItineraryStops\(supabase, tripIds, requestSignal\("itinerary"\)\)/);
  assert.match(page, /fetchShoppingLists\(supabase, tripIds, requestSignal\("shopping"\)\)/);
  assert.match(page, /requestSignal\("invitations"\)/);
  assert.match(page, /fetchTripsWithBookings\(supabase, tripIds, requestSignal\("core"\)\)/);
  assert.match(page, /loadTrips\(session\.user\.id, "core", \[savedTrip\.id\]\)/);
  assert.match(page, /loadTrips\(session\.user\.id, "core", \[booking\.tripId\]\)/);
  assert.match(page, /loadTrips\(session\.user\.id, "invitations"\)/);
  assert.match(page, /response === "accepted" \? "all" : "invitations"/);
  assert.match(page, /mergeTripDataForTrips\(\s*previous,\s*refreshedReservationItems,\s*tripIds,/);
  assert.match(page, /mergeTripDataForTrips\(\s*previous,\s*refreshedWithStableAccent,\s*tripIds,/);
});

test("feature query adapters filter by trip and create temporary shopping-image URLs", async () => {
  const trips = createQueryClient();
  const tripReadController = new AbortController();
  await fetchTripsWithBookings(trips.client, ["trip-3"], tripReadController.signal);
  assert.deepEqual(trips.calls.filter(([name]) => ["from", "in", "order"].includes(name)), [
    ["from", "trips"],
    ["in", "id", ["trip-3"]],
    ["order", "starts_on", { ascending: true }],
  ]);
  assert.ok(trips.calls.some(([name, signal]) => name === "abortSignal" && signal === tripReadController.signal));

  const allTrips = createQueryClient();
  await fetchTripsWithBookings(allTrips.client);
  assert.equal(allTrips.calls.some(([name]) => name === "in"), false);

  const itinerary = createQueryClient();
  const itineraryReadController = new AbortController();
  await fetchItineraryStops(itinerary.client, ["trip-1"], itineraryReadController.signal);
  assert.deepEqual(itinerary.calls.filter(([name]) => ["from", "in", "order"].includes(name)), [
    ["from", "itinerary_stops"],
    ["in", "trip_id", ["trip-1"]],
    ["order", "starts_on", { ascending: true }],
    ["order", "position", { ascending: true }],
  ]);
  assert.ok(itinerary.calls.some(([name, signal]) => name === "abortSignal" && signal === itineraryReadController.signal));

  const legacyItinerary = createQueryClient([
    { data: null, error: { message: "column duration_minutes does not exist" } },
    { data: [], error: null },
  ]);
  await fetchItineraryStops(legacyItinerary.client, ["trip-legacy"]);
  const itinerarySelects = legacyItinerary.calls.filter(([name]) => name === "select").map(([, value]) => value);
  assert.equal(itinerarySelects.length, 2);
  assert.match(itinerarySelects[0], /duration_minutes/);
  assert.doesNotMatch(itinerarySelects[1], /duration_minutes/);

  const legacyLocation = createQueryClient([
    { data: null, error: { message: "column location_precision does not exist" } },
    { data: [], error: null },
  ]);
  await fetchItineraryStops(legacyLocation.client, ["trip-location-legacy"]);
  const locationSelects = legacyLocation.calls.filter(([name]) => name === "select").map(([, value]) => value);
  assert.equal(locationSelects.length, 2);
  assert.match(locationSelects[0], /location_precision/);
  assert.doesNotMatch(locationSelects[1], /location_precision/);

  const shopping = createQueryClient();
  const shoppingReadController = new AbortController();
  await fetchShoppingLists(shopping.client, ["trip-2"], shoppingReadController.signal);
  assert.deepEqual(shopping.calls.filter(([name]) => ["from", "in", "order"].includes(name)), [
    ["from", "shopping_lists"],
    ["in", "trip_id", ["trip-2"]],
    ["order", "position", { ascending: true }],
  ]);
  assert.ok(shopping.calls.some(([name, signal]) => name === "abortSignal" && signal === shoppingReadController.signal));

  const signed = await createShoppingImageUrlMap(shopping.client, [
    { id: "image-1", storage_path: "user/trip/item/photo.jpg" },
  ], shoppingReadController.signal);
  assert.equal(signed.get("image-1"), "https://signed.test/user/trip/item/photo.jpg");
  assert.ok(shopping.calls.some(([name, bucket]) => name === "bucket" && bucket === "shopping-images"));

  const pendingImageController = new AbortController();
  const pendingImageClient = {
    storage: { from: () => ({ createSignedUrl: () => new Promise(() => {}) }) },
  };
  const pendingImageUrls = createShoppingImageUrlMap(
    pendingImageClient,
    [{ id: "image-pending", storage_path: "user/trip/item/pending.jpg" }],
    pendingImageController.signal,
  );
  pendingImageController.abort();
  const cancelledImageUrls = await Promise.race([
    pendingImageUrls,
    new Promise((resolve) => setTimeout(() => resolve("still waiting"), 100)),
  ]);
  assert.ok(cancelledImageUrls instanceof Map, "aborting should stop waiting for a Storage URL even if its request cannot be cancelled");
  assert.equal(cancelledImageUrls.size, 0);
});

test("trip query preserves compatibility fallback and collaboration expires invites before loading", async () => {
  const trips = createQueryClient([
    { data: null, error: { message: "column external_url does not exist" } },
    { data: [{ id: "trip-1" }], error: null },
  ]);
  const tripResult = await fetchTripsWithBookings(trips.client);
  const tripSelects = trips.calls.filter(([name]) => name === "select").map(([, value]) => value);
  assert.equal(tripResult.data[0].id, "trip-1");
  assert.equal(tripSelects.length, 2);
  assert.match(tripSelects[0], /external_url/);
  assert.doesNotMatch(tripSelects[1], /external_url/);

  const invitations = createQueryClient();
  const invitationReadController = new AbortController();
  invitations.client.rpc = async (name) => {
    invitations.calls.push(["rpc", name]);
    return { error: null };
  };
  invitations.client.auth = {
    async getUser() {
      invitations.calls.push(["get-user"]);
      return { data: { user: { id: "user-1" } }, error: null };
    },
  };
  await fetchTripInvitations(invitations.client, invitationReadController.signal);
  assert.ok(invitations.calls.findIndex(([name]) => name === "rpc")
    < invitations.calls.findIndex(([name, table]) => name === "from" && table === "trip_invitations"));
  assert.ok(invitations.calls.some(([name]) => name === "get-user"));
  assert.ok(invitations.calls.some(([name, signal]) => name === "abortSignal" && signal === invitationReadController.signal));
});

test("collaboration invitation mutations use protected RPCs and surface failures", async () => {
  const rpc = createRpcMutationClient([
    { data: "invitation-id", error: null },
    { data: null, error: null },
    { data: null, error: null },
  ]);
  await createTripInvitation(rpc.client, {
    tripId: "trip-id",
    email: "guest@example.test",
    role: "viewer",
  });
  await respondToTripInvitation(rpc.client, "invitation-id", "accepted");
  await respondToTripInvitation(rpc.client, "invitation-id", "declined");
  await revokeTripInvitation(rpc.client, "invitation-id");
  assert.deepEqual(rpc.calls, [
    ["invite_user_to_trip", {
      requested_trip_id: "trip-id",
      requested_email: "guest@example.test",
      requested_role: "viewer",
    }],
    ["accept_trip_invitation", { requested_invitation_id: "invitation-id" }],
    ["decline_trip_invitation", { requested_invitation_id: "invitation-id" }],
    ["revoke_trip_invitation", { requested_invitation_id: "invitation-id" }],
  ]);

  const expired = createRpcMutationClient([
    { data: null, error: { code: "P0001", message: "Convite inválido ou expirado" } },
  ]);
  await assert.rejects(
    respondToTripInvitation(expired.client, "expired-id", "accepted"),
    (error) => error?.message === "Convite inválido ou expirado",
  );

  const nonOwner = createRpcMutationClient([
    { data: null, error: { code: "P0001", message: "Somente o proprietário da viagem pode revogar convites" } },
  ]);
  await assert.rejects(
    revokeTripInvitation(nonOwner.client, "invitation-id"),
    (error) => error?.message === "Somente o proprietário da viagem pode revogar convites",
  );
});

test("revokeTripInvitation adapter handles success, error surfaces, and lost response/idempotent retry", async () => {
  // 1. Success case
  const successRpc = createRpcMutationClient([{ data: null, error: null }]);
  await revokeTripInvitation(successRpc.client, "inv-success-1");
  assert.deepEqual(successRpc.calls, [
    ["revoke_trip_invitation", { requested_invitation_id: "inv-success-1" }],
  ]);

  // 2. Error cases (unauthorized, invalid status, or not found)
  const failureRpc = createRpcMutationClient([
    { data: null, error: { code: "P0001", message: "Somente o proprietário da viagem pode revogar convites" } },
  ]);
  await assert.rejects(
    revokeTripInvitation(failureRpc.client, "inv-err-1"),
    (error) => error?.message === "Somente o proprietário da viagem pode revogar convites",
  );

  const statusErrorRpc = createRpcMutationClient([
    { data: null, error: { code: "P0001", message: "Não é possível revogar um convite com status accepted" } },
  ]);
  await assert.rejects(
    revokeTripInvitation(statusErrorRpc.client, "inv-err-2"),
    (error) => error?.message === "Não é possível revogar um convite com status accepted",
  );

  // 3. Lost response / idempotent retry:
  // First attempt triggers server mutation but client network drops before receiving response;
  // Second attempt with the exact same invitation ID succeeds idempotently.
  const networkDropThenIdempotentRpc = createRpcMutationClient([
    { data: null, error: new Error("Network timeout: response lost after commit") },
    { data: null, error: null },
  ]);

  await assert.rejects(
    revokeTripInvitation(networkDropThenIdempotentRpc.client, "inv-retry-1"),
    (error) => error?.message?.includes("Network timeout"),
  );

  // Retry completes successfully without error
  await revokeTripInvitation(networkDropThenIdempotentRpc.client, "inv-retry-1");

  assert.deepEqual(networkDropThenIdempotentRpc.calls, [
    ["revoke_trip_invitation", { requested_invitation_id: "inv-retry-1" }],
    ["revoke_trip_invitation", { requested_invitation_id: "inv-retry-1" }],
  ]);
});

test("itinerary mutation adapters preserve optimistic versions and field normalization", async () => {
  const stopDraft = {
    tripId: "trip-1",
    cityName: "Austin",
    region: "Texas",
    country: "United States",
    startsOn: "2026-11-03",
    endsOn: "2026-11-04",
    notes: "",
    sourceBookingId: null,
    position: 0,
  };
  const stopUpdate = createMutationClient({ data: { id: "stop-1" }, error: null });
  await saveItineraryStop(stopUpdate.client, stopDraft, "user-1", "stop-1", "old-version");
  assert.deepEqual(stopUpdate.calls[1], ["update", {
    trip_id: "trip-1",
    city_name: "Austin",
    region: "Texas",
    country: "United States",
    starts_on: "2026-11-03",
    ends_on: "2026-11-04",
    notes: null,
    source_booking_id: null,
    position: 0,
  }]);
  assert.deepEqual(stopUpdate.calls.filter(([name]) => name === "eq"), [
    ["eq", "id", "stop-1"],
    ["eq", "updated_at", "old-version"],
  ]);

  const itemDraft = {
    stopId: "stop-1",
    category: "restaurant",
    title: "Dinner",
    plannedOn: "",
    plannedTime: "19:00",
    endsOn: "",
    endsTime: "20:00",
    sourceBookingId: null,
    locationName: "",
    address: "",
    mapUrl: "",
    locationPrecision: "unverified",
    locationSource: "",
    externalUrl: "",
    details: "",
    status: "planned",
    durationMinutes: 90,
    travelMinutes: 30,
    priority: "high",
    position: 0,
  };
  const itemCreate = createMutationClient();
  await saveItineraryItem(itemCreate.client, itemDraft, "user-1");
  const itemPayload = itemCreate.calls.find(([name]) => name === "insert")[1];
  assert.equal(itemPayload.created_by, "user-1");
  assert.equal(itemPayload.planned_on, null);
  assert.equal(itemPayload.planned_time, null);
  assert.equal(itemPayload.ends_on, null);
  assert.equal(itemPayload.ends_time, null);
  assert.equal(itemPayload.map_url, null);
  assert.equal(itemPayload.location_precision, "unverified");
  assert.equal(itemPayload.location_source, null);
  assert.equal(itemPayload.duration_minutes, 90);
  assert.equal(itemPayload.travel_minutes, 30);
  assert.equal(itemPayload.priority, "high");

  const legacyPlanning = createSequentialItemMutationClient([
    { data: null, error: { message: "column duration_minutes does not exist" } },
    { data: { id: "item-legacy" }, error: null },
  ]);
  await saveItineraryItem(legacyPlanning.client, itemDraft, "user-1");
  const itemInserts = legacyPlanning.calls.filter(([name]) => name === "insert").map(([, payload]) => payload);
  assert.equal(itemInserts.length, 2);
  assert.equal(itemInserts[0].duration_minutes, 90);
  assert.equal(itemInserts[1].duration_minutes, undefined);
  assert.equal(itemInserts[1].priority, undefined);

  const legacyLocation = createSequentialItemMutationClient([
    { data: null, error: { message: "column location_precision does not exist" } },
    { data: { id: "item-location-legacy" }, error: null },
  ]);
  await saveItineraryItem(legacyLocation.client, itemDraft, "user-1");
  const locationInserts = legacyLocation.calls.filter(([name]) => name === "insert").map(([, payload]) => payload);
  assert.equal(locationInserts.length, 2);
  assert.equal(locationInserts[0].location_precision, "unverified");
  assert.equal(locationInserts[1].location_precision, undefined);
  assert.equal(locationInserts[1].duration_minutes, 90);

  const removeStop = createMutationClient(undefined, { data: { id: "stop-1" }, error: null });
  await deleteItineraryStop(removeStop.client, "stop-1");
  assert.deepEqual(removeStop.calls, [
    ["from", "itinerary_stops"], ["delete"], ["eq", "id", "stop-1"], ["select", "id"], ["maybeSingle"],
  ]);
  const removeItem = createMutationClient(undefined, { data: { id: "item-1" }, error: null });
  await deleteItineraryItem(removeItem.client, "item-1");
  assert.deepEqual(removeItem.calls, [
    ["from", "itinerary_items"], ["delete"], ["eq", "id", "item-1"], ["select", "id"], ["maybeSingle"],
  ]);

  const filteredStop = createMutationClient(undefined, { data: null, error: null });
  await assert.rejects(
    deleteItineraryStop(filteredStop.client, "hidden-stop"),
    /A cidade não foi removida do roteiro/,
  );
  const filteredItem = createMutationClient(undefined, { data: null, error: null });
  await assert.rejects(
    deleteItineraryItem(filteredItem.client, "hidden-item"),
    /A atividade não foi removida do roteiro/,
  );

  const staleUpdate = createMutationClient({ data: null, error: { message: "stale version" } });
  await assert.rejects(
    saveItineraryItem(staleUpdate.client, itemDraft, "user-1", "item-1", "old-version"),
    (cause) => cause?.message === "stale version",
  );
});

function lodgingImportDraft(overrides = {}) {
  return {
    tripId: "trip-1",
    cityName: "Austin",
    region: "Texas",
    country: "United States",
    startsOn: "2026-11-03",
    endsOn: "2026-11-05",
    notes: "Comprovante: hotel.pdf",
    sourceBookingId: "booking-1",
    lodgingName: "Hotel Congress",
    lodgingType: "Hotel",
    lodgingAddress: "522 Congress Ave",
    lodgingMapUrl: "https://maps.google.com/?q=Hotel+Congress",
    checkInTime: "15:00",
    checkOutTime: "11:00",
    position: 0,
    ...overrides,
  };
}

test("lodging import prefers the atomic server operation when available", async () => {
  const calls = [];
  const client = {
    rpc(name, payload) {
      calls.push([name, payload]);
      return Promise.resolve({ data: 2, error: null });
    },
  };
  const importedCount = await importLodgingItems(
    client,
    [lodgingImportDraft(), lodgingImportDraft({ sourceBookingId: "booking-2", lodgingName: "Hotel 2" })],
    "user-1",
    [],
  );
  assert.equal(importedCount, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "import_lodging_items");
  assert.equal(calls[0][1].requested_trip_id, "trip-1");
  assert.equal(calls[0][1].requested_items[0].checkInTime, "15:00");
});

test("lodging import creates one map-linked item with individual check-in/out and skips same-batch duplicate", async () => {
  const createdStop = {
    id: "stop-1",
    trip_id: "trip-1",
    city_name: "Austin",
    region: "Texas",
    country: "United States",
    starts_on: "2026-11-03",
    ends_on: "2026-11-05",
    notes: "Comprovante: hotel.pdf",
    source_booking_id: null,
    position: 0,
    updated_at: "2026-09-21T10:00:00Z",
  };
  const { client, calls } = createItineraryImportClient([
    { data: [], error: null },
    { data: createdStop, error: null },
    { data: null, error: null },
  ]);

  const importedCount = await importLodgingItems(
    client,
    [lodgingImportDraft(), lodgingImportDraft({ lodgingName: "Duplicate attempt" })],
    "user-1",
    [],
  );

  assert.equal(importedCount, 1);
  const itemInsert = calls.find((call) => call[0] === "insert" && call[1] === "itinerary_items");
  assert.deepEqual(itemInsert[2], {
    stop_id: "stop-1",
    created_by: "user-1",
    source_booking_id: "booking-1",
    category: "lodging",
    title: "Hotel Congress",
    planned_on: "2026-11-03",
    planned_time: "15:00",
    ends_on: "2026-11-05",
    ends_time: "11:00",
    location_name: "Hotel",
    address: "522 Congress Ave",
    map_url: "https://maps.google.com/?q=Hotel+Congress",
    details: "Comprovante: hotel.pdf",
    status: "booked",
    position: 0,
  });
  assert.equal(calls.filter((call) => call[0] === "insert" && call[1] === "itinerary_items").length, 1);
});

test("lodging import extends an overlapping city period with the captured stop version", async () => {
  const existingStop = {
    id: "stop-existing",
    tripId: "trip-1",
    cityName: "Austin",
    region: "Texas",
    country: "United States",
    startsOn: "2026-11-04",
    endsOn: "2026-11-05",
    notes: "Existing",
    sourceBookingId: null,
    position: 0,
    updatedAt: "2026-09-21T09:00:00Z",
    canEdit: true,
    items: [],
  };
  const { client, calls } = createItineraryImportClient([
    { data: [], error: null },
    { data: { id: existingStop.id, updated_at: "2026-09-21T10:00:00Z" }, error: null },
    { data: null, error: null },
  ]);

  assert.equal(await importLodgingItems(
    client,
    [lodgingImportDraft({ startsOn: "2026-11-02", endsOn: "2026-11-04" })],
    "user-1",
    [existingStop],
  ), 1);

  assert.deepEqual(calls.find((call) => call[0] === "update" && call[1] === "itinerary_stops")[2], {
    starts_on: "2026-11-02",
    ends_on: "2026-11-05",
  });
  assert.ok(calls.some((call) => call[0] === "eq" && call[1] === "itinerary_stops" && call[2] === "updated_at" && call[3] === existingStop.updatedAt));
});

test("lodging import skips persisted source bookings and validates dates before writes", async () => {
  const alreadyImported = createItineraryImportClient([{ data: [{ source_booking_id: "booking-1" }], error: null }]);
  assert.equal(await importLodgingItems(alreadyImported.client, [lodgingImportDraft()], "user-1", []), 0);
  assert.equal(alreadyImported.calls.some((call) => call[0] === "insert" || call[0] === "update"), false);

  const missingPeriod = createItineraryImportClient([{ data: [], error: null }]);
  await assert.rejects(
    importLodgingItems(missingPeriod.client, [lodgingImportDraft({ startsOn: "", endsOn: "" })], "user-1", []),
    /período da hospedagem/i,
  );
  assert.equal(missingPeriod.calls.some((call) => call[0] === "insert" || call[0] === "update"), false);
});

test("shopping image persistence records metadata before upload and preserves partial data when cleanup fails", async () => {
  const draft = {
    listId: "list-1",
    title: "Adapter",
    description: "",
    category: "electronics",
    status: "idea",
    priority: "medium",
    quantity: 1,
    brand: "",
    model: "",
    size: "",
    color: "",
    sku: "",
    recipient: "",
    targetPriceCents: null,
    actualPriceCents: null,
    currency: "BRL",
    practicalNotes: "",
    imageFiles: [{ name: "photo.png" }],
    legibilityMode: true,
  };
  const imageProcessor = async (_file, legibilityMode) => {
    assert.equal(legibilityMode, true);
    return { file: { name: "photo.webp", type: "image/webp", size: 24 }, width: 40, height: 30 };
  };
  const uploadError = { data: null, error: { message: "image upload failed" } };
  const client = createShoppingMutationClient([
    { data: { id: "item-1" }, error: null },
    { data: { id: "image-1" }, error: null },
    { data: { id: "item-1" }, error: null },
  ], { upload: uploadError });
  await assert.rejects(
    persistShoppingItem(client.client, "user-1", "trip-1", draft, undefined, imageProcessor),
    (cause) => cause?.message === "image upload failed",
  );

  const uploadIndex = client.calls.findIndex(([name]) => name === "upload");
  const imageMetadataIndex = client.calls.findIndex(([name, table]) => name === "insert" && table === "shopping_item_images");
  const storageRollbackIndex = client.calls.findIndex(([name]) => name === "storage-remove");
  const itemRollbackIndex = client.calls.findIndex(([name, table]) => name === "delete" && table === "shopping_items");
  assert.ok(imageMetadataIndex >= 0 && imageMetadataIndex < uploadIndex);
  assert.ok(uploadIndex < storageRollbackIndex, "an ambiguous upload error must attempt idempotent Storage cleanup");
  assert.ok(storageRollbackIndex < itemRollbackIndex);
  assert.deepEqual(client.calls[storageRollbackIndex][1], [client.calls[uploadIndex][1]]);
  assert.ok(client.calls.some(([name, table]) => name === "maybeSingle" && table === "shopping_items"));

  const itemRollbackFiltered = createShoppingMutationClient([
    { data: { id: "item-rollback-filtered" }, error: null },
    { data: { id: "image-rollback-filtered" }, error: null },
    { data: null, error: null },
  ], { upload: uploadError });
  await assert.rejects(
    persistShoppingItem(itemRollbackFiltered.client, "user-1", "trip-1", draft, undefined, imageProcessor),
    /item parcial não pôde ser desfeito/,
  );

  const metadataRollbackFiltered = createShoppingMutationClient([
    { data: { id: "image-metadata-filtered" }, error: null },
    { data: null, error: { message: "optimistic update failed" } },
    { data: [], error: null },
  ], { upload: { data: { path: "uploaded.webp" }, error: null } });
  await assert.rejects(
    persistShoppingItem(metadataRollbackFiltered.client, "user-1", "trip-1", draft, {
      id: "item-existing",
      updatedAt: "2026-09-23T12:00:00.000Z",
      images: [],
    }, imageProcessor),
    /metadados das novas imagens não puderam ser desfeitos/,
  );

  const unrolledBack = createShoppingMutationClient([
    { data: { id: "image-2" }, error: null },
    { data: null, error: { message: "optimistic update failed" } },
  ], { remove: { data: null, error: { message: "cleanup failed" } } });
  await assert.rejects(
    persistShoppingItem(unrolledBack.client, "user-1", "trip-1", draft, {
      id: "item-2",
      updatedAt: "2026-09-23T12:00:00.000Z",
      images: [],
    }, imageProcessor),
    /arquivos enviados não puderam ser desfeitos/,
  );
  assert.equal(unrolledBack.calls.some(([name, table]) => name === "delete" && table === "shopping_items"), false);

  const deleteClient = createShoppingMutationClient([{ data: { id: "item-3" }, error: null }]);
  await removeShoppingItem(deleteClient.client, {
    id: "item-3",
    images: [{ storagePath: "trip-1/item-3/user-1/photo.webp" }],
  });
  const storageDeleteIndex = deleteClient.calls.findIndex(([name]) => name === "storage-remove");
  const databaseDeleteIndex = deleteClient.calls.findIndex(([name, table]) => name === "delete" && table === "shopping_items");
  assert.ok(storageDeleteIndex >= 0 && storageDeleteIndex < databaseDeleteIndex);

  const deleteStorageFailure = createShoppingMutationClient([], {
    remove: { data: null, error: { message: "storage unavailable" } },
  });
  await assert.rejects(removeShoppingItem(deleteStorageFailure.client, {
    id: "item-4",
    images: [{ storagePath: "trip-1/item-4/user-1/photo.webp" }],
  }), /Nada foi excluído/);
  assert.equal(deleteStorageFailure.calls.some(([name, table]) => name === "delete" && table === "shopping_items"), false);
});

test("shopping image cleanup recovers an upload committed before its response was lost", async () => {
  const objects = new Set();
  const draft = {
    listId: "list-1",
    title: "Café",
    description: "",
    category: "food",
    status: "planned",
    priority: false,
    quantity: 1,
    brand: "",
    model: "",
    size: "",
    color: "",
    sku: "",
    recipient: "",
    targetPriceCents: null,
    actualPriceCents: null,
    currency: "BRL",
    practicalNotes: "",
    imageFiles: [{ name: "cafe.png" }],
    legibilityMode: false,
  };
  let uploadPath = "";
  const client = createShoppingMutationClient([
    { data: { id: "item-ambiguous" }, error: null },
    { data: { id: "image-ambiguous" }, error: null },
    { data: { id: "item-ambiguous" }, error: null },
  ], {
    upload: async (path) => {
      uploadPath = path;
      objects.add(path); // Storage committed, but the response is lost.
      return { data: null, error: new TypeError("network connection closed after upload commit") };
    },
    remove: async (paths) => {
      const removed = paths.filter((path) => objects.delete(path));
      return { data: removed.map((path) => ({ name: path })), error: null };
    },
  });
  const imageProcessor = async () => ({
    file: { name: "cafe.webp", type: "image/webp", size: 24 },
    width: 40,
    height: 30,
  });

  await assert.rejects(
    persistShoppingItem(client.client, "user-1", "trip-1", draft, undefined, imageProcessor),
    /network connection closed after upload commit/,
  );

  const uploadIndex = client.calls.findIndex(([name]) => name === "upload");
  const cleanupIndex = client.calls.findIndex(([name]) => name === "storage-remove");
  const rollbackIndex = client.calls.findIndex(([name, table]) => name === "delete" && table === "shopping_items");
  assert.equal(client.calls[uploadIndex][1], uploadPath);
  assert.deepEqual(client.calls[cleanupIndex][1], [uploadPath]);
  assert.ok(uploadIndex < cleanupIndex && cleanupIndex < rollbackIndex);
  assert.deepEqual([...objects], [], "the ambiguous object was removed before its metadata parent");
});

test("shopping image batch cleanup removes every possibly committed upload after a later failure", async () => {
  const objects = new Set();
  const uploadPaths = [];
  const cleanupBatches = [];
  let uploadCount = 0;
  const draft = {
    listId: "list-1",
    title: "Itens de viagem",
    description: "",
    category: "travel",
    status: "planned",
    priority: false,
    quantity: 1,
    brand: "",
    model: "",
    size: "",
    color: "",
    sku: "",
    recipient: "",
    targetPriceCents: null,
    actualPriceCents: null,
    currency: "BRL",
    practicalNotes: "",
    imageFiles: [{ name: "first.png" }, { name: "second.png" }],
    legibilityMode: false,
  };
  const client = createShoppingMutationClient([
    { data: { id: "item-batch" }, error: null },
    { data: { id: "image-batch-1" }, error: null },
    { data: { id: "image-batch-2" }, error: null },
    { data: { id: "item-batch" }, error: null },
  ], {
    upload: async (path) => {
      uploadCount += 1;
      uploadPaths.push(path);
      objects.add(path);
      if (uploadCount === 2) {
        return { data: null, error: new TypeError("connection lost after second image commit") };
      }
      return { data: { path }, error: null };
    },
    remove: async (paths) => {
      cleanupBatches.push([...paths]);
      const removed = paths.filter((path) => objects.delete(path));
      return { data: removed.map((path) => ({ name: path })), error: null };
    },
  });
  const imageProcessor = async (file) => ({
    file: { name: `${file.name}.webp`, type: "image/webp", size: 24 },
    width: 40,
    height: 30,
  });

  await assert.rejects(
    persistShoppingItem(client.client, "user-1", "trip-1", draft, undefined, imageProcessor),
    /connection lost after second image commit/,
  );

  assert.equal(uploadPaths.length, 2);
  assert.deepEqual(cleanupBatches, [uploadPaths], "cleanup must include successful and ambiguous upload attempts");
  assert.deepEqual([...objects], [], "neither possibly committed image should remain in Storage");
  const cleanupIndex = client.calls.findIndex(([name]) => name === "storage-remove");
  const itemRollbackIndex = client.calls.findIndex(([name, table]) => name === "delete" && table === "shopping_items");
  assert.ok(cleanupIndex > client.calls.findIndex(([name]) => name === "upload"));
  assert.ok(cleanupIndex < itemRollbackIndex, "the item metadata parent is rolled back only after Storage cleanup");
});

test("shopping item deletion can finish when metadata points to an already-missing image", async () => {
  const client = createShoppingMutationClient([{ data: { id: "item-stale-image" }, error: null }], {
    remove: { data: [], error: null },
  });

  await removeShoppingItem(client.client, {
    id: "item-stale-image",
    images: [{ storagePath: "trip-1/item-stale-image/user-1/missing.webp" }],
  });

  const storageDeleteIndex = client.calls.findIndex(([name]) => name === "storage-remove");
  const databaseDeleteIndex = client.calls.findIndex(([name, table]) => name === "delete" && table === "shopping_items");
  assert.ok(storageDeleteIndex >= 0 && storageDeleteIndex < databaseDeleteIndex);
});

test("Auth distinguishes invalid credentials from a temporary provider outage", () => {
  const invalidCredentials = authErrorMessage({ code: "invalid_credentials", message: "Invalid login credentials" });
  assert.match(invalidCredentials, /Não foi possível entrar/);
  const outage = authErrorMessage({ status: 521, message: "Web server is down" });
  assert.match(outage, /temporariamente indisponível/);
  assert.doesNotMatch(outage, /senha incorreta|não conferem/i);
  assert.match(authErrorMessage(new TypeError("Failed to fetch")), /seus dados foram mantidos/);
  assert.equal(authErrorMessage({ code: "email_not_confirmed" }), invalidCredentials);
  assert.match(authErrorMessage({ status: 429 }), /Aguarde alguns minutos/);
  assert.doesNotMatch(authErrorMessage({ status: 503, message: "private gateway details" }), /private gateway details/);
  const signupFallback = "Não foi possível concluir o cadastro. Se sua conta já existe, tente entrar ou use “Esqueci minha senha”. Caso contrário, tente novamente.";
  assert.equal(authErrorMessage({ code: "user_already_exists" }, signupFallback), signupFallback);
  assert.equal(authErrorMessage({ message: "User already registered" }, signupFallback), signupFallback);
  assert.equal(isAccountAlreadyRegisteredError({ code: "user_already_exists" }), true);
  assert.equal(isAccountAlreadyRegisteredError({ message: "User already registered" }), true);
  assert.equal(isAccountAlreadyRegisteredError({ code: "weak_password" }), false);
});

test("auth error handling translates GoTrue error_code, nested causes, and node fetch outages", () => {
  const rateLimitGoTrue = authErrorMessage({ error_code: "over_email_send_rate_limit" });
  assert.match(rateLimitGoTrue, /muitas tentativas/);

  const otpExpiredGoTrue = authErrorMessage({ error_code: "otp_expired" });
  assert.match(otpExpiredGoTrue, /expirou ou já foi usado/);

  const registeredGoTrue = isAccountAlreadyRegisteredError({ error_code: "user_already_exists" });
  assert.equal(registeredGoTrue, true);

  const registeredMsg = isAccountAlreadyRegisteredError({ msg: "User already registered" });
  assert.equal(registeredMsg, true);

  const nodeFetchError = new TypeError("fetch failed");
  assert.match(authErrorMessage(nodeFetchError), /temporariamente indisponível/);

  const systemNetworkError = { code: "ECONNREFUSED", message: "connect ECONNREFUSED 127.0.0.1:54321" };
  assert.match(authErrorMessage(systemNetworkError), /temporariamente indisponível/);

  const nestedError = new Error("fetch failed", {
    cause: { code: "UND_ERR_CONNECT_TIMEOUT", message: "Connect Timeout Error" },
  });
  assert.match(authErrorMessage(nestedError), /temporariamente indisponível/);
});

test("auth session events outrank stale bootstrap and token refresh does not reload session data", async () => {
  let listener;
  let rejectBootstrap;
  let unsubscribeCount = 0;
  const receivedSessions = [];
  const refreshedSessions = [];
  const bootstrapErrors = [];
  let recoveryEvents = 0;
  const client = {
    auth: {
      onAuthStateChange(callback) {
        listener = callback;
        return { data: { subscription: { unsubscribe() { unsubscribeCount++; } } } };
      },
      getSession() {
        return new Promise((_resolve, reject) => { rejectBootstrap = reject; });
      },
    },
  };
  const stop = startAuthSession(client, {
    onSession(session) { receivedSessions.push(session); },
    onTokenRefresh(session) { refreshedSessions.push(session); },
    onPasswordRecovery() { recoveryEvents++; },
    onBootstrapError(error) { bootstrapErrors.push(error); },
  });

  await Promise.resolve();
  const initialSession = { user: { id: "user-from-initial-event" } };
  listener("INITIAL_SESSION", initialSession);
  rejectBootstrap(new Error("redundant getSession request failed"));
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(receivedSessions, [initialSession]);
  assert.deepEqual(bootstrapErrors, []);
  const refreshedSession = { user: { id: "user-after-refresh" } };
  listener("TOKEN_REFRESHED", refreshedSession);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(refreshedSessions, [refreshedSession]);
  assert.deepEqual(receivedSessions, [initialSession]);
  listener("PASSWORD_RECOVERY", initialSession);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(recoveryEvents, 1);
  assert.deepEqual(receivedSessions, [initialSession, initialSession]);

  stop();
  listener("SIGNED_OUT", null);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(unsubscribeCount, 1);
  assert.deepEqual(receivedSessions, [initialSession, initialSession]);

  const fallbackSessions = [];
  const fallbackClient = {
    auth: {
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async getSession() {
        return { data: { session: initialSession }, error: null };
      },
    },
  };
  const stopFallback = startAuthSession(fallbackClient, {
    onSession(session) { fallbackSessions.push(session); },
    onTokenRefresh() {},
    onPasswordRecovery() {},
    onBootstrapError(error) { bootstrapErrors.push(error); },
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(fallbackSessions, [initialSession]);
  stopFallback();

  const fallbackError = new Error("session unavailable");
  const failedClient = {
    auth: {
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async getSession() {
        return { data: { session: null }, error: fallbackError };
      },
    },
  };
  const stopFailed = startAuthSession(failedClient, {
    onSession() {},
    onTokenRefresh() {},
    onPasswordRecovery() {},
    onBootstrapError(error) { bootstrapErrors.push(error); },
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(bootstrapErrors[0], fallbackError);
  stopFailed();
});

test("onAuthStateChange defers handler invocations outside callback to prevent deadlock and covers initial session, sign-out, unsubscribe, and refresh", async () => {
  let listener;
  let unsubscribeCalled = false;
  let isInsideAuthCallback = false;
  const executionLog = [];

  const client = {
    auth: {
      onAuthStateChange(callback) {
        listener = (...args) => {
          isInsideAuthCallback = true;
          try {
            return callback(...args);
          } finally {
            isInsideAuthCallback = false;
          }
        };
        return {
          data: {
            subscription: {
              unsubscribe() {
                unsubscribeCalled = true;
              },
            },
          },
        };
      },
      getSession() {
        return new Promise(() => {}); // pending fallback
      },
    },
  };

  const stop = startAuthSession(client, {
    onSession(session) {
      assert.equal(isInsideAuthCallback, false, "onSession handler must execute outside onAuthStateChange callback");
      executionLog.push({ type: "session", session });
    },
    onTokenRefresh(session) {
      assert.equal(isInsideAuthCallback, false, "onTokenRefresh handler must execute outside onAuthStateChange callback");
      executionLog.push({ type: "token_refresh", session });
    },
    onPasswordRecovery() {
      assert.equal(isInsideAuthCallback, false, "onPasswordRecovery handler must execute outside onAuthStateChange callback");
      executionLog.push({ type: "password_recovery" });
    },
    onBootstrapError(error) {
      assert.equal(isInsideAuthCallback, false, "onBootstrapError handler must execute outside onAuthStateChange callback");
      executionLog.push({ type: "bootstrap_error", error });
    },
  });

  // 1. INITIAL_SESSION: prove callback returns synchronously before handler executes
  const initialSession = { user: { id: "user-init-123" } };
  let initialCallbackReturned = false;
  listener("INITIAL_SESSION", initialSession);
  initialCallbackReturned = true;

  // Immediately after listener returned, handler must not have run yet:
  assert.equal(initialCallbackReturned, true);
  assert.equal(executionLog.length, 0, "Handler should not run synchronously within callback stack");

  // Await deferred turn
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(executionLog, [{ type: "session", session: initialSession }]);

  // 2. TOKEN_REFRESHED: prove callback returns before onTokenRefresh runs
  const refreshedSession = { user: { id: "user-init-123", refreshed_at: 1 } };
  let refreshCallbackReturned = false;
  listener("TOKEN_REFRESHED", refreshedSession);
  refreshCallbackReturned = true;

  assert.equal(refreshCallbackReturned, true);
  assert.equal(executionLog.length, 1, "onTokenRefresh should not run synchronously under callback");

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(executionLog, [
    { type: "session", session: initialSession },
    { type: "token_refresh", session: refreshedSession },
  ]);

  // 3. SIGNED_OUT: prove callback returns before sign-out onSession(null) runs
  let signOutCallbackReturned = false;
  listener("SIGNED_OUT", null);
  signOutCallbackReturned = true;

  assert.equal(signOutCallbackReturned, true);
  assert.equal(executionLog.length, 2, "SIGNED_OUT handler should not run synchronously under callback");

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(executionLog, [
    { type: "session", session: initialSession },
    { type: "token_refresh", session: refreshedSession },
    { type: "session", session: null },
  ]);

  // 4. UNSUBSCRIBE / UNMOUNT: queued deferred calls are cancelled when unsubscribed
  const cancelledSession = { user: { id: "cancelled-user" } };
  listener("SIGNED_IN", cancelledSession);
  // Unsubscribe immediately before timer fires:
  stop();
  assert.equal(unsubscribeCalled, true);

  await new Promise((resolve) => setTimeout(resolve, 10));
  // executionLog should not have received cancelledSession because active was set to false
  assert.deepEqual(executionLog, [
    { type: "session", session: initialSession },
    { type: "token_refresh", session: refreshedSession },
    { type: "session", session: null },
  ]);
});

test("the auth fetch deadline aborts stalled requests and leaves unselected requests alone", async () => {
  const stalledFetch = (_input, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
  });
  const withDeadline = createTimeoutFetch(stalledFetch, 10, (input) => String(input).includes("/auth/v1/"));

  await assert.rejects(withDeadline("https://example.test/auth/v1/token"), { name: "TimeoutError" });

  const passthrough = createTimeoutFetch(async (_input, init) => {
    assert.equal(init, undefined);
    return new Response("ok");
  }, 10, () => false);
  assert.equal(await (await passthrough("https://example.test/rest/v1/trips")).text(), "ok");
});

test("createTimeoutFetch aborts immediately on already-aborted signal and respects multiple signals", async () => {
  // 1. Already aborted signal
  const alreadyAborted = AbortSignal.abort(new Error("caller cancelled early"));
  let called = false;
  const fetchMock = async (_input, init) => {
    called = true;
    assert.equal(init.signal.aborted, true);
    assert.equal(init.signal.reason?.message, "caller cancelled early");
    throw init.signal.reason;
  };
  const timeoutFetch = createTimeoutFetch(fetchMock, 5000, () => true);
  await assert.rejects(
    timeoutFetch("https://example.test/api", { signal: alreadyAborted }),
    /caller cancelled early/,
  );
  assert.equal(called, true);

  // 2. Request object signal + init signal
  const reqController = new AbortController();
  const initController = new AbortController();
  let receivedSignal;
  const capturingFetch = async (_input, init) => {
    receivedSignal = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason));
    });
  };
  const dualTimeoutFetch = createTimeoutFetch(capturingFetch, 5000, () => true);

  const req = typeof Request !== "undefined"
    ? new Request("https://example.test/api", { signal: reqController.signal })
    : { signal: reqController.signal };
  const pending = dualTimeoutFetch(req, { signal: initController.signal });

  // Aborting the request controller must abort the combined signal
  reqController.abort(new Error("aborted via request signal"));
  await assert.rejects(pending, /aborted via request signal/);
  assert.equal(receivedSignal.aborted, true);
});

test("idempotent creates recover a committed request with a lost response without masking changed data", async () => {
  const payload = { title: "Reserva original", cash_amount_cents: 12500 };
  const stored = { id: "booking-1", ...payload };
  let lookups = 0;

  const recovered = await createIdempotently(
    async () => ({ data: null, error: new TypeError("response lost after commit") }),
    async () => {
      lookups++;
      return { data: stored, error: null };
    },
    (record) => sameIdempotentPayload(record, payload),
  );

  assert.equal(recovered.id, "booking-1");
  assert.equal(lookups, 1);
  await assert.rejects(createIdempotently(
    async () => ({ data: null, error: { code: "23505", message: "duplicate request key" } }),
    async () => ({ data: stored, error: null }),
    (record) => sameIdempotentPayload(record, { ...payload, cash_amount_cents: 99000 }),
  ), /salva com outros dados/);
});

test("idempotent creates recover a commit when the insert promise rejects after a network timeout", async () => {
  const payload = { title: "Compra após timeout", total_cents: 4200 };
  const stored = { id: "shopping-item-1", ...payload };
  const timeout = new TypeError("fetch failed after the server committed");
  let lookups = 0;

  const recovered = await createIdempotently(
    async () => { throw timeout; },
    async () => {
      lookups++;
      return { data: stored, error: null };
    },
    (record) => sameIdempotentPayload(record, payload),
  );

  assert.equal(recovered.id, "shopping-item-1");
  assert.equal(lookups, 1);
});

test("idempotent create preserves the original rejected insert when recovery cannot confirm a row", async () => {
  const timeout = new TypeError("request outcome is unknown");
  let lookups = 0;

  await assert.rejects(createIdempotently(
    async () => { throw timeout; },
    async () => {
      lookups++;
      return { data: null, error: null };
    },
  ), (error) => error === timeout);
  assert.equal(lookups, 1);
});

test("pre-commit timeout rethrows original timeout error intact without spurious update when findExisting returns null", async () => {
  const operations = [];
  const timeoutError = new Error("Gateway timeout before database commit");
  timeoutError.name = "TimeoutError";

  // Case 1: insert() throws timeoutError
  await assert.rejects(
    createIdempotently(
      async () => {
        operations.push("insert");
        throw timeoutError;
      },
      async () => {
        operations.push("findExisting");
        return { data: null, error: null }; // confirms row does NOT exist
      },
      undefined,
    ),
    (error) => {
      assert.strictEqual(error, timeoutError, "original timeout error must be rethrown intact");
      return true;
    },
  );

  assert.deepEqual(operations, ["insert", "findExisting"], "must only attempt insert and lookup, with no spurious update");

  // Case 2: insert() returns error object representing network timeout
  const networkError = new TypeError("fetch failed: connect ETIMEDOUT");
  const operationsReturnedError = [];

  await assert.rejects(
    createIdempotently(
      async () => {
        operationsReturnedError.push("insert");
        return { data: null, error: networkError };
      },
      async () => {
        operationsReturnedError.push("findExisting");
        return { data: null, error: null };
      },
    ),
    (error) => {
      assert.strictEqual(error, networkError, "original network timeout error must be rethrown intact");
      return true;
    },
  );

  assert.deepEqual(operationsReturnedError, ["insert", "findExisting"], "no spurious update performed");
});

test("double failure post-commit recovered by subsequent retry receiving 23505 duplicate key without duplication", async () => {
  // Simulated PostgreSQL table with unique constraint on client_request_id
  const database = new Map();
  let networkOnline = false;

  const clientRequestId = "req-postcommit-retry-test-123";
  const payload = {
    title: "Reserva Confirmada Pós-Commit",
    client_request_id: clientRequestId,
    cash_amount_cents: 85000,
  };

  const expectedCommittedRow = {
    id: "booking-committed-row-1",
    ...payload,
    created_at: "2026-09-27T10:00:00.000Z",
  };

  // --- ATTEMPT 1: Insert commits in DB, but connection drops before ACK, and immediate lookup also fails ---
  let attempt1Error;
  try {
    await createIdempotently(
      async () => {
        // DB commit succeeds
        database.set(clientRequestId, expectedCommittedRow);
        // Connection drops right before client gets ACK
        throw new TypeError("fetch failed: connection reset after database commit");
      },
      async () => {
        // Immediate lookup also fails due to network outage (double failure)
        if (!networkOnline) {
          throw new TypeError("fetch failed: network unreachable for recovery lookup");
        }
        return { data: database.get(clientRequestId) || null, error: null };
      },
      (existing) => sameIdempotentPayload(existing, payload),
    );
  } catch (err) {
    attempt1Error = err;
  }

  // Verify attempt 1 threw the original error and client preserved client_request_id
  assert.ok(attempt1Error instanceof TypeError);
  assert.match(attempt1Error.message, /connection reset after database commit/);
  assert.equal(database.size, 1, "DB has exactly 1 row committed from attempt 1");

  // --- ATTEMPT 2: Network recovers, caller retries with the SAME client_request_id ---
  networkOnline = true;
  let insertCallsAttempt2 = 0;
  let lookupCallsAttempt2 = 0;

  const recoveredRow = await createIdempotently(
    async () => {
      insertCallsAttempt2++;
      // DB rejects duplicate client_request_id with PostgreSQL 23505 unique violation
      if (database.has(clientRequestId)) {
        return {
          data: null,
          error: {
            code: "23505",
            message: 'duplicate key value violates unique constraint "bookings_client_request_id_key"',
            details: `Key (client_request_id)=(${clientRequestId}) already exists.`,
          },
        };
      }
      database.set(clientRequestId, expectedCommittedRow);
      return { data: expectedCommittedRow, error: null };
    },
    async () => {
      lookupCallsAttempt2++;
      const row = database.get(clientRequestId) || null;
      return { data: row, error: null };
    },
    (existing) => sameIdempotentPayload(existing, payload),
  );

  assert.equal(insertCallsAttempt2, 1);
  assert.equal(lookupCallsAttempt2, 1);
  assert.strictEqual(recoveredRow.id, "booking-committed-row-1");
  assert.strictEqual(recoveredRow.title, "Reserva Confirmada Pós-Commit");
  assert.strictEqual(recoveredRow.cash_amount_cents, 85000);
  assert.equal(database.size, 1, "row was recovered cleanly without duplicate insertion");

  // Also verify retry when insert throws an Error with code 23505 / duplicate key
  const recoveredFromThrown23505 = await createIdempotently(
    async () => {
      const err = new Error('duplicate key value violates unique constraint "bookings_client_request_id_key"');
      err.code = "23505";
      throw err;
    },
    async () => ({ data: database.get(clientRequestId), error: null }),
    (existing) => sameIdempotentPayload(existing, payload),
  );
  assert.strictEqual(recoveredFromThrown23505.id, "booking-committed-row-1");
});

test("divergent payload on 23505 duplicate key retry raises explicit conflict error", async () => {
  const clientRequestId = "req-divergent-conflict-uuid";
  const storedRow = {
    id: "booking-existing-123",
    client_request_id: clientRequestId,
    title: "Reserva de Hotel Original",
    cash_amount_cents: 50000,
  };

  const divergentPayload = {
    client_request_id: clientRequestId,
    title: "Reserva de Hotel Alterada",
    cash_amount_cents: 99999, // Changed payload
  };

  // Case 1: 23505 returned in error object
  await assert.rejects(
    createIdempotently(
      async () => ({
        data: null,
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "bookings_client_request_id_key"',
          details: `Key (client_request_id)=(${clientRequestId}) already exists.`,
        },
      }),
      async () => ({ data: storedRow, error: null }),
      (existing) => sameIdempotentPayload(existing, divergentPayload),
      "Esta solicitação já foi salva com outros dados. Atualize a tela e edite o registro existente.",
    ),
    (error) => {
      assert.match(
        error.message,
        /Esta solicitação já foi salva com outros dados/,
        "must raise clear conflict error when payload diverges",
      );
      return true;
    },
  );

  // Case 2: 23505 thrown as exception
  await assert.rejects(
    createIdempotently(
      async () => {
        const error = new Error("duplicate key value violates unique constraint");
        error.code = "23505";
        throw error;
      },
      async () => ({ data: storedRow, error: null }),
      (existing) => sameIdempotentPayload(existing, divergentPayload),
    ),
    /salva com outros dados/,
  );
});

test("isUniqueViolation correctly detects PostgreSQL 23505, duplicate key strings, and nested causes", () => {
  assert.equal(isUniqueViolation({ code: "23505" }), true);
  assert.equal(isUniqueViolation({ code: 23505 }), true);
  assert.equal(isUniqueViolation({ message: 'duplicate key value violates unique constraint "trips_key"' }), true);
  assert.equal(isUniqueViolation({ details: "Key (client_request_id)=(abc) already exists." }), true);
  assert.equal(isUniqueViolation({ message: "error occurred", details: "duplicate key error" }), true);
  assert.equal(isUniqueViolation("duplicate key value violates unique constraint"), true);
  assert.equal(isUniqueViolation("23505: unique constraint violation"), true);
  assert.equal(isUniqueViolation(new Error("violates unique constraint")), true);
  assert.equal(isUniqueViolation({ cause: { code: "23505" } }), true);
  assert.equal(isUniqueViolation({ cause: new Error("duplicate key") }), true);

  // False cases
  assert.equal(isUniqueViolation(null), false);
  assert.equal(isUniqueViolation(undefined), false);
  assert.equal(isUniqueViolation({ code: "42P01", message: "relation does not exist" }), false);
  assert.equal(isUniqueViolation({ code: "23503", message: "foreign key violation" }), false);
  assert.equal(isUniqueViolation(new TypeError("fetch failed")), false);
  assert.equal(isUniqueViolation(""), false);
});

test("idempotent comparison normalizes timestamptz offsets, free_cancellation_until, and number/undefined parity", () => {
  const expected = {
    title: "Reserva de Voo",
    starts_at: "2026-11-03T15:00:00Z",
    ends_at: "2026-11-04T18:00:00.000Z",
    free_cancellation_until: "2026-11-01T23:59:59+00:00",
    cash_amount_cents: 0,
    optional_note: undefined,
  };

  const existingFromPostgres = {
    id: "booking-uuid",
    title: "Reserva de Voo",
    starts_at: "2026-11-03T15:00:00.000Z",
    ends_at: "2026-11-04T18:00:00Z",
    free_cancellation_until: "2026-11-01T23:59:59.000Z",
    cash_amount_cents: -0,
    optional_note: null,
  };

  assert.equal(sameIdempotentPayload(existingFromPostgres, expected), true);

  // Changed date should not match
  assert.equal(
    sameIdempotentPayload(
      { ...existingFromPostgres, free_cancellation_until: "2026-11-02T00:00:00Z" },
      expected,
    ),
    false,
  );

  // Non-object existing should return false safely
  assert.equal(sameIdempotentPayload(null, expected), false);
});

test("idempotent comparison validates booking attachment metadata payloads ignoring server-generated fields", () => {
  const expectedAttachment = {
    booking_id: "booking-123",
    uploaded_by: "user-456",
    storage_path: "booking-123/user-456/req-key.pdf",
    file_name: "comprovante.pdf",
    content_type: "application/pdf",
    size_bytes: 1048576,
    client_request_id: "req-key",
  };

  const storedInDatabase = {
    id: "att-uuid-789",
    created_at: "2026-09-27T10:00:00.000Z",
    lifecycle_status: "pending_upload",
    booking_id: "booking-123",
    uploaded_by: "user-456",
    storage_path: "booking-123/user-456/req-key.pdf",
    file_name: "comprovante.pdf",
    content_type: "application/pdf",
    size_bytes: 1048576,
    client_request_id: "req-key",
  };

  assert.equal(sameIdempotentPayload(storedInDatabase, expectedAttachment), true);

  // Divergent size or file name should return false
  assert.equal(
    sameIdempotentPayload({ ...storedInDatabase, size_bytes: 2097152 }, expectedAttachment),
    false,
  );
  assert.equal(
    sameIdempotentPayload({ ...storedInDatabase, file_name: "outro.pdf" }, expectedAttachment),
    false,
  );
});

test("retry identifiers are additive, unique per owner/parent, and immutable after creation", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202609200001_mutation_idempotency.sql", import.meta.url),
    "utf8",
  );
  const [page, tripMutations, bookingMutations] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/mutations.ts", import.meta.url), "utf8"),
  ]);

  assert.match(migration, /alter table public\.trips\s+add column client_request_id uuid/i);
  assert.match(migration, /trips \(owner_id, client_request_id\)[\s\S]*where client_request_id is not null/i);
  assert.match(migration, /bookings \(created_by, client_request_id\)[\s\S]*where client_request_id is not null/i);
  assert.match(migration, /booking_attachments \(booking_id, client_request_id\)[\s\S]*where client_request_id is not null/i);
  assert.match(migration, /new\.client_request_id := old\.client_request_id/);
  assert.match(page, /seededDraft\.__createRequestId \|\|= createClientRequestId\(\)/);
  assert.match(tripMutations, /client_request_id: clientRequestId/);
  assert.match(bookingMutations, /client_request_id: attachmentKey/);
});

test("OAuth callback has one SDK owner and startup exposes an explicit unavailable state", async () => {
  const [page, authSession, client, tripMutations, bookingMutations] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/auth/session.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/supabase.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/trips/mutations.ts", import.meta.url), "utf8"),
    readFile(new URL("../features/bookings/mutations.ts", import.meta.url), "utf8"),
  ]);

  assert.match(client, /detectSessionInUrl:\s*true/);
  assert.match(client, /createTimeoutFetch\(guardedSupabaseFetch,\s*45_000/);
  assert.match(client, /createTimeoutFetch\(dataTimeoutFetch,\s*20_000/);
  assert.match(client, /createSupabaseReadOnlyFetch\(fetch,\s*normalizedSupabaseUrl,\s*supabaseReadOnlyMode\)/);
  assert.doesNotMatch(page, /auth\.setSession\(/);
  assert.doesNotMatch(page, /onAuthStateChange/);
  assert.match(page, /startAuthSession\(supabase/);
  assert.match(authSession, /onAuthStateChange/);
  assert.match(authSession, /event === "INITIAL_SESSION"/);
  assert.match(authSession, /!sessionEventObserved/);
  assert.match(tripMutations, /createIdempotently<IdempotentRow>\(/);
  assert.match(tripMutations, /sameIdempotentPayload\(/);
  assert.match(bookingMutations, /createIdempotently<IdempotentRow>\(/);
  assert.match(bookingMutations, /sameIdempotentPayload\(/);
  assert.match(page, /Tentar novamente/);
  assert.match(page, /Ir para a tela de acesso/);
});

test("itinerary and shopping drafts are owner-scoped, reset on scope changes, and omit files", async () => {
  const [drafts, itinerary, shopping, page] = await Promise.all([
    readFile(new URL("../lib/session-form-draft.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/itinerary.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/shopping.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(drafts, /sessionStorage/);
  assert.match(drafts, /encodeURIComponent\(ownerId\)/);
  assert.match(drafts, /14 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(drafts, /input\.type === "file"/);
  assert.match(drafts, /draft\.key === key \? draft\.value : initialValue/);
  assert.match(drafts, /form\.reset\(\)/);
  assert.match(drafts, /lastAppliedScope\.current\?\.key !== key/);
  assert.match(itinerary, /useSessionDraftValue/);
  assert.match(shopping, /useSessionFormDraft/);
  assert.match(shopping, /useSessionDraftValue<ShoppingCurrency>/);
  assert.match(page, /dataLoadRequestRef\.current/);
  assert.match(page, /setShoppingDialog\(null\)/);
  assert.match(page, /clearSessionFormDraftsForOwner\(previousUserId\)/);
});

test("isNoRowsError detects PostgREST PGRST116, message/details variants, and nested causes", () => {
  assert.equal(isNoRowsError({ code: "PGRST116" }), true);
  assert.equal(isNoRowsError({ message: "JSON object requested, multiple (or no) rows returned" }), true);
  assert.equal(isNoRowsError({ details: "The result contains 0 rows" }), true);
  assert.equal(isNoRowsError({ cause: { code: "PGRST116" } }), true);
  assert.equal(isNoRowsError({ originalError: { code: "PGRST116" } }), true);
  assert.equal(isNoRowsError("PGRST116: contains 0 rows"), true);
  assert.equal(isNoRowsError(null), false);
  assert.equal(isNoRowsError(undefined), false);
  assert.equal(isNoRowsError({ code: "23505" }), false);
});

test("updateIdempotently recovers committed update when update fails or throws after DB commit", async () => {
  const payload = { title: "Viagem Editada", budget_cents: 300000 };
  const committedRow = { id: "trip-upd-1", ...payload, updated_at: "2026-09-20T16:00:00Z" };

  // Case 1: update returns PGRST116 (0 rows because updated_at advanced)
  const recoveredFromPgrst = await updateIdempotently(
    async () => ({
      data: null,
      error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" },
    }),
    async () => ({ data: committedRow, error: null }),
    (existing) => sameIdempotentPayload(existing, payload),
  );
  assert.deepEqual(recoveredFromPgrst, committedRow);

  // Case 2: update throws network timeout after commit
  const recoveredFromTimeout = await updateIdempotently(
    async () => { throw new TypeError("fetch failed: connection closed after commit"); },
    async () => ({ data: committedRow, error: null }),
    (existing) => sameIdempotentPayload(existing, payload),
  );
  assert.deepEqual(recoveredFromTimeout, committedRow);
});

test("updateIdempotently rethrows original failure intact when row does not match expected payload", async () => {
  const payload = { title: "Viagem Editada", budget_cents: 300000 };
  const divergentRow = { id: "trip-upd-1", title: "Outro Título", budget_cents: 100000, updated_at: "2026-09-20T16:00:00Z" };

  const pgrstError = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" };
  await assert.rejects(
    updateIdempotently(
      async () => ({ data: null, error: pgrstError }),
      async () => ({ data: divergentRow, error: null }),
      (existing) => sameIdempotentPayload(existing, payload),
    ),
    (err) => err === pgrstError,
  );

  const timeoutError = new TypeError("fetch failed: pre-commit timeout");
  await assert.rejects(
    updateIdempotently(
      async () => { throw timeoutError; },
      async () => ({ data: divergentRow, error: null }),
      (existing) => sameIdempotentPayload(existing, payload),
    ),
    (err) => err === timeoutError,
  );
});

test("trip edit recovers committed update after lost response / PGRST116 when payload matches", async () => {
  const draft = {
    title: "Viagem Florianópolis",
    destination: "Florianópolis, SC",
    description: "Férias de verão",
    startsOn: "2026-11-10",
    endsOn: "2026-11-20",
    status: "planning",
    budgetCents: 500000,
  };
  const committedRow = {
    id: "trip-fln-1",
    title: "Viagem Florianópolis",
    destination: "Florianópolis, SC",
    description: "Férias de verão",
    starts_on: "2026-11-10",
    ends_on: "2026-11-20",
    status: "planning",
    budget_cents: 500000,
    owner_id: "user-1",
    updated_at: "2026-09-20T16:05:00.000Z", // advanced from expected "2026-09-20T15:00:00.000Z"
  };

  const client = {
    from(table) {
      assert.equal(table, "trips");
      const query = {
        update() { return query; },
        select() { return query; },
        eq() { return query; },
        single() {
          // Retry with original expectedUpdatedAt gets 0 rows
          return Promise.resolve({
            data: null,
            error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" },
          });
        },
        maybeSingle() {
          return Promise.resolve({ data: committedRow, error: null });
        },
      };
      return query;
    },
  };

  const result = await saveTripRecord(client, draft, "user-1", "trip-fln-1", "2026-09-20T15:00:00.000Z");
  assert.deepEqual(result, { id: "trip-fln-1" });
});

test("trip edit surfaces optimistic lock error when payload diverged / row was modified by another session", async () => {
  const draft = {
    title: "Minha Versão",
    destination: "Florianópolis",
    description: "",
    startsOn: "2026-11-10",
    endsOn: "2026-11-20",
    status: "planning",
    budgetCents: 500000,
  };
  const conflict = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" };
  const concurrentRow = {
    id: "trip-fln-1",
    title: "Versão do Outro Viajante",
    destination: "Florianópolis",
    description: null,
    starts_on: "2026-11-10",
    ends_on: "2026-11-20",
    status: "planning",
    budget_cents: 500000,
    updated_at: "2026-09-20T16:10:00.000Z",
  };

  const client = {
    from() {
      const query = {
        update() { return query; },
        select() { return query; },
        eq() { return query; },
        single() { return Promise.resolve({ data: null, error: conflict }); },
        maybeSingle() { return Promise.resolve({ data: concurrentRow, error: null }); },
      };
      return query;
    },
  };

  await assert.rejects(
    saveTripRecord(client, draft, "user-1", "trip-fln-1", "2026-09-20T15:00:00.000Z"),
    (error) => error === conflict,
  );
});

test("trip edit recovers when update promise rejects with network timeout after DB commit", async () => {
  const draft = {
    title: "Viagem Chile",
    destination: "Santiago",
    description: "",
    startsOn: "2026-12-01",
    endsOn: "2026-12-10",
    status: "confirmed",
    budgetCents: 800000,
  };
  const committedRow = {
    id: "trip-chile-1",
    title: "Viagem Chile",
    destination: "Santiago",
    description: null,
    starts_on: "2026-12-01",
    ends_on: "2026-12-10",
    status: "confirmed",
    budget_cents: 800000,
    owner_id: "user-1",
    updated_at: "2026-09-20T16:20:00.000Z",
  };

  const client = {
    from() {
      const query = {
        update() { return query; },
        select() { return query; },
        eq() { return query; },
        single() { throw new TypeError("fetch failed: socket closed prematurely"); },
        maybeSingle() { return Promise.resolve({ data: committedRow, error: null }); },
      };
      return query;
    },
  };

  const result = await saveTripRecord(client, draft, "user-1", "trip-chile-1", "2026-09-20T15:00:00.000Z");
  assert.deepEqual(result, { id: "trip-chile-1" });
});

test("booking edit recovers committed update after lost response / PGRST116 when payload matches", async () => {
  const bookingDraft = {
    tripId: "trip-1",
    category: "hotel",
    title: "Hotel Bella Vista",
    startsAt: "2026-11-10T15:00:00Z",
    endsAt: "2026-11-15T11:00:00Z",
    status: "confirmed",
    paymentKind: "cash",
    costStatus: "known",
    cashAmountCents: 240000,
    milesAmount: null,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "paid",
    refundedAmountCents: null,
    disbursedAmountCents: null,
    freeCancellationUntil: "2026-11-05T23:59:59Z",
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: "HTL-998",
    cancellationPolicy: "Cancelamento grátis até 5 dias antes",
    notes: "Quarto com vista",
  };
  const committedBookingRow = {
    id: "booking-hotel-1",
    trip_id: "trip-1",
    category: "hotel",
    title: "Hotel Bella Vista",
    starts_at: "2026-11-10T15:00:00.000Z",
    ends_at: "2026-11-15T11:00:00.000Z",
    status: "confirmed",
    payment_kind: "cash",
    cost_status: "known",
    cash_amount_cents: 240000,
    miles_amount: null,
    mile_thousand_cost_cents: null,
    fees_cents: 0,
    payment_status: "paid",
    refunded_amount_cents: null,
    disbursed_amount_cents: null,
    free_cancellation_until: "2026-11-05T23:59:59.000Z",
    external_url: null,
    provider: null,
    confirmation_code: "HTL-998",
    cancellation_policy: "Cancelamento grátis até 5 dias antes",
    notes: "Quarto com vista",
    created_by: "user-1",
    updated_at: "2026-09-21T12:00:05.000Z",
  };

  const client = {
    from() {
      const query = {
        update() { return query; },
        select() { return query; },
        eq() { return query; },
        single() {
          return Promise.resolve({
            data: null,
            error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" },
          });
        },
        maybeSingle() {
          return Promise.resolve({ data: committedBookingRow, error: null });
        },
      };
      return query;
    },
  };

  const result = await saveBookingRecord(
    client,
    bookingDraft,
    "user-1",
    "booking-hotel-1",
    "2026-09-21T11:00:00.000Z",
  );
  assert.deepEqual(result, {
    id: "booking-hotel-1",
    updatedAt: "2026-09-21T12:00:05.000Z",
  });
});

test("booking edit surfaces optimistic lock error when payload diverged", async () => {
  const bookingDraft = {
    tripId: "trip-1",
    category: "hotel",
    title: "Hotel Bella Vista",
    startsAt: null,
    endsAt: null,
    status: "draft",
    paymentKind: "cash",
    costStatus: "unknown",
    cashAmountCents: null,
    milesAmount: null,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "unpaid",
    refundedAmountCents: null,
    disbursedAmountCents: null,
    freeCancellationUntil: null,
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: null,
    cancellationPolicy: null,
    notes: null,
  };
  const conflict = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" };
  const concurrentBookingRow = {
    id: "booking-hotel-1",
    trip_id: "trip-1",
    category: "hotel",
    title: "Outro Hotel",
    starts_at: null,
    ends_at: null,
    status: "confirmed",
    payment_kind: "cash",
    cost_status: "known",
    cash_amount_cents: 99900,
    fees_cents: 0,
    payment_status: "paid",
    updated_at: "2026-09-21T12:05:00.000Z",
  };

  const client = {
    from() {
      const query = {
        update() { return query; },
        select() { return query; },
        eq() { return query; },
        single() { return Promise.resolve({ data: null, error: conflict }); },
        maybeSingle() { return Promise.resolve({ data: concurrentBookingRow, error: null }); },
      };
      return query;
    },
  };

  await assert.rejects(
    saveBookingRecord(client, bookingDraft, "user-1", "booking-hotel-1", "2026-09-21T11:00:00.000Z"),
    (error) => error === conflict,
  );
});

test("booking create recovers on retry after lost response when inserted with legacy fallback payload", async () => {
  const bookingDraft = {
    tripId: "trip-1",
    category: "tour",
    title: "Passeio Valle Nevado",
    startsAt: "2026-11-12T08:00:00Z",
    endsAt: "2026-11-12T18:00:00Z",
    status: "confirmed",
    paymentKind: "cash",
    costStatus: "known",
    cashAmountCents: 50000,
    milesAmount: null,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "paid",
    refundedAmountCents: null,
    disbursedAmountCents: null,
    freeCancellationUntil: null,
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: "TOUR-123",
    cancellationPolicy: "Não reembolsável",
    notes: "Levar casaco",
  };

  const requestId = "req-legacy-retry-777";

  // When DB runs a legacy schema, the stored row only contains legacy columns:
  const storedLegacyRow = {
    id: "booking-legacy-777",
    trip_id: "trip-1",
    category: "tour",
    title: "Passeio Valle Nevado",
    starts_at: "2026-11-12T08:00:00.000Z",
    ends_at: "2026-11-12T18:00:00.000Z",
    status: "confirmed",
    payment_kind: "cash",
    cash_amount_cents: 50000,
    miles_amount: null,
    mile_thousand_cost_cents: null,
    fees_cents: 0,
    free_cancellation_until: null,
    external_url: null,
    provider: null,
    created_by: "user-1",
    client_request_id: requestId,
  };

  // Attempt 2 after lost response: insert gets 23505 duplicate key
  const duplicateKeyError = {
    code: "23505",
    message: 'duplicate key value violates unique constraint "bookings_created_by_client_request_id_key"',
    details: `Key (created_by, client_request_id)=(user-1, ${requestId}) already exists.`,
  };

  const client = {
    from() {
      const query = {
        insert() { return query; },
        select() { return query; },
        eq() { return query; },
        single() {
          return Promise.resolve({ data: null, error: duplicateKeyError });
        },
        maybeSingle() {
          return Promise.resolve({ data: storedLegacyRow, error: null });
        },
      };
      return query;
    },
  };

  const result = await saveBookingRecord(
    client,
    bookingDraft,
    "user-1",
    undefined,
    undefined,
    requestId,
  );
  assert.deepEqual(result, { id: "booking-legacy-777", updatedAt: null });
});

test("deleteBookingWithAttachments fails closed if delete request times out and read returns no rows (inconclusive under RLS)", async () => {
  let deleteAttempted = false;
  const client = {
    from(table) {
      assert.equal(table, "bookings");
      const query = {
        delete() { return query; },
        eq() { return query; },
        select() { return query; },
        maybeSingle() {
          if (!deleteAttempted) {
            deleteAttempted = true;
            // First call (bookings.delete) throws network timeout after DB commit
            throw new TypeError("fetch failed: connect ETIMEDOUT after database commit");
          }
          // Second call (stillExists check) returns no rows (inconclusive under RLS)
          return Promise.resolve({ data: null, error: null });
        },
      };
      return query;
    },
    rpc() { return Promise.resolve({ data: true, error: null }); },
    storage: {
      from() {
        return {
          remove() { return Promise.resolve({ data: [], error: null }); },
        };
      },
    },
  };

  // Must fail closed because { data: null, error: null } cannot prove deletion under RLS
  await assert.rejects(
    deleteBookingWithAttachments(client, {
      id: "booking-timeout-del-1",
      attachments: [],
    }),
    /connect ETIMEDOUT after database commit/,
  );
  assert.equal(deleteAttempted, true);
});

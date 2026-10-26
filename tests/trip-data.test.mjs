import assert from "node:assert/strict";
import test from "node:test";
import { fetchTripsWithBookings } from "../features/trips/data.ts";
import {
  abortTripDataRequests,
  beginTripDataRequest,
  isTripDataRequestCurrent,
  mergeTripDataForTrips,
  normalizeTripIds,
  shouldLoadTripData,
} from "../lib/trip-data-scope.ts";

function createTripsClient(results) {
  const calls = [];
  const client = {
    from(table) {
      return {
        select(fields) {
          calls.push({ table, fields });
          const query = {
            in(column, values) {
              calls.push({ in: column, values });
              return query;
            },
            abortSignal(signal) {
              calls.push({ abortSignal: signal });
              return query;
            },
            order(column, options) {
              calls.push({ order: column, options });
              return Promise.resolve(results.shift());
            },
          };
          return query;
        },
      };
    },
  };
  return { client, calls };
}

test("trip reads retry without optional attachment columns absent from the hosted schema", async () => {
  const success = { data: [{ id: "trip-1" }], error: null };
  const { client, calls } = createTripsClient([
    { data: null, error: { message: "column booking_attachments_1.lifecycle_status does not exist" } },
    { data: null, error: { message: "Could not find the 'client_request_id' column in the schema cache" } },
    success,
  ]);

  const result = await fetchTripsWithBookings(client);
  const queries = calls.filter((call) => call.table === "trips");

  assert.equal(result, success);
  assert.equal(queries.length, 3);
  assert.match(queries[0].fields, /client_request_id/);
  assert.match(queries[0].fields, /lifecycle_status/);
  assert.doesNotMatch(queries[1].fields, /lifecycle_status/);
  assert.match(queries[1].fields, /client_request_id/);
  assert.doesNotMatch(queries[2].fields, /lifecycle_status|client_request_id/);
});

test("trip reads fall back when the optional booking URL column is absent", async () => {
  const success = { data: [], error: null };
  const { client, calls } = createTripsClient([
    { data: null, error: { message: "Could not find the 'external_url' column in the schema cache" } },
    success,
  ]);

  const result = await fetchTripsWithBookings(client);
  const queries = calls.filter((call) => call.table === "trips");

  assert.equal(result, success);
  assert.equal(queries.length, 2);
  assert.match(queries[0].fields, /external_url/);
  assert.doesNotMatch(queries[1].fields, /external_url/);
});

test("trip reads fall back when booking detail columns are absent", async () => {
  const success = { data: [], error: null };
  const { client, calls } = createTripsClient([
    { data: null, error: { message: "Could not find the 'confirmation_code' column in the schema cache" } },
    success,
  ]);

  const result = await fetchTripsWithBookings(client);
  const queries = calls.filter((call) => call.table === "trips");

  assert.equal(result, success);
  assert.equal(queries.length, 2);
  assert.match(queries[0].fields, /confirmation_code/);
  assert.match(queries[0].fields, /cancellation_policy/);
  assert.match(queries[0].fields, /bookings\([^)]*notes/);
  assert.doesNotMatch(queries[1].fields, /confirmation_code|cancellation_policy|notes/);
});

test("trip reads fall back when financial booking columns are absent", async () => {
  const success = { data: [], error: null };
  const { client, calls } = createTripsClient([
    { data: null, error: { message: "Could not find the 'payment_status' column in the schema cache" } },
    { data: null, error: { message: "column cost_status does not exist" } },
    { data: null, error: { message: "column refunded_amount_cents does not exist" } },
    { data: null, error: { message: "column disbursed_amount_cents does not exist" } },
    success,
  ]);

  const result = await fetchTripsWithBookings(client);
  const queries = calls.filter((call) => call.table === "trips");
  assert.equal(result, success);
  assert.equal(queries.length, 5);
  assert.match(queries[0].fields, /payment_status/);
  assert.match(queries[0].fields, /cost_status/);
  assert.match(queries[0].fields, /refunded_amount_cents/);
  assert.doesNotMatch(queries[1].fields, /payment_status/);
  assert.match(queries[1].fields, /cost_status/);
  assert.match(queries[1].fields, /refunded_amount_cents/);
  assert.doesNotMatch(queries[2].fields, /payment_status|cost_status/);
  assert.match(queries[2].fields, /refunded_amount_cents/);
  assert.match(queries[2].fields, /disbursed_amount_cents/);
  assert.doesNotMatch(queries[3].fields, /payment_status|cost_status|refunded_amount_cents/);
  assert.match(queries[3].fields, /disbursed_amount_cents/);
  assert.doesNotMatch(queries[4].fields, /payment_status|cost_status|refunded_amount_cents|disbursed_amount_cents/);
});

test("trip reads do not retry unrelated query errors", async () => {
  const failure = { data: null, error: { message: "permission denied for table trips" } };
  const { client, calls } = createTripsClient([failure]);

  assert.equal(await fetchTripsWithBookings(client), failure);
  assert.equal(calls.filter((call) => call.table === "trips").length, 1);
});

test("trip reads pass an optional AbortSignal to PostgREST", async () => {
  const success = { data: [], error: null };
  const { client, calls } = createTripsClient([success]);
  const controller = new AbortController();

  await fetchTripsWithBookings(client, ["trip-1"], controller.signal);

  assert.ok(calls.some((call) => call.abortSignal === controller.signal));
});

test("normalizeTripIds trims, deduplicates, and strips empty values", () => {
  assert.equal(normalizeTripIds(), null);
  assert.equal(normalizeTripIds(null), null);
  assert.equal(normalizeTripIds([]), null);
  assert.equal(normalizeTripIds(["", "   ", null, undefined]), null);
  assert.deepEqual(normalizeTripIds([" trip-a ", "trip-a", "trip-b", ""]), ["trip-a", "trip-b"]);
});

test("mergeTripDataForTrips preserves untouched trips and rejects rogue cross-trip rows", () => {
  const current = [
    { tripId: "trip-a", title: "Trip A" },
    { tripId: "trip-b", title: "Trip B" },
  ];

  // Scoped refresh for trip-a
  const refreshed = [
    { tripId: "trip-a", title: "Trip A Updated" },
    { tripId: "trip-c", title: "Rogue Trip C" }, // Should be excluded from scoped merge
  ];

  const merged = mergeTripDataForTrips(current, refreshed, ["trip-a"], (row) => row.tripId);
  assert.deepEqual(merged, [
    { tripId: "trip-b", title: "Trip B" },
    { tripId: "trip-a", title: "Trip A Updated" },
  ]);

  // Full refresh (no tripIds) replaces everything
  const fullRefresh = [{ tripId: "trip-x", title: "Trip X" }];
  assert.deepEqual(mergeTripDataForTrips(current, fullRefresh, null, (row) => row.tripId), fullRefresh);
});

test("abortTripDataRequests aborts only targeted resources and supports custom abort reason", () => {
  const controllers = {
    core: new AbortController(),
    itinerary: new AbortController(),
    shopping: new AbortController(),
    invitations: new AbortController(),
  };

  abortTripDataRequests("core", controllers, "core reload");
  assert.equal(controllers.core, undefined);
  assert.equal(controllers.itinerary.signal.aborted, false);
  assert.equal(controllers.shopping.signal.aborted, false);
  assert.equal(controllers.invitations.signal.aborted, false);

  abortTripDataRequests("all", controllers, "session closed");
  assert.equal(controllers.itinerary, undefined);
  assert.equal(controllers.shopping, undefined);
  assert.equal(controllers.invitations, undefined);
});

test("fetchTripsWithBookings normalizes trip IDs before query and filters rogue trips", async () => {
  const mixedData = [
    { id: "trip-1", title: "Trip 1" },
    { id: "trip-999", title: "Rogue Trip" },
  ];
  const { client, calls } = createTripsClient([{ data: mixedData, error: null }]);

  const result = await fetchTripsWithBookings(client, [" trip-1 ", "trip-1", ""]);
  const inCall = calls.find((call) => call.in);

  assert.deepEqual(inCall, { in: "id", values: ["trip-1"] });
  assert.deepEqual(result.data, [{ id: "trip-1", title: "Trip 1" }]);
});

test("fetchTripsWithBookings does not retry schema queries when AbortSignal is aborted", async () => {
  const controller = new AbortController();
  const { client, calls } = createTripsClient([
    { data: null, error: { message: "Could not find the 'external_url' column in the schema cache" } },
    { data: [], error: null },
  ]);

  // Abort controller
  controller.abort();

  const result = await fetchTripsWithBookings(client, ["trip-1"], controller.signal);
  const queries = calls.filter((call) => call.table === "trips");

  // Should NOT have run the second retry query because the signal was aborted
  assert.equal(queries.length, 1);
  assert.ok(result.error);
});

import assert from "node:assert/strict";
import test from "node:test";
import { fetchItineraryStops } from "../features/itinerary/data.ts";
import { mergeTripDataForTrips } from "../lib/trip-data-scope.ts";

function createItineraryClient(results) {
  const queue = Array.isArray(results) ? [...results] : [results];
  const calls = [];
  const query = {
    in(column, values) {
      calls.push({ kind: "in", column, values });
      return query;
    },
    abortSignal(signal) {
      calls.push({ kind: "abortSignal", signal });
      return query;
    },
    order(column, options) {
      calls.push({ kind: "order", column, options });
      return query;
    },
    then(resolve, reject) {
      return Promise.resolve(queue.shift()).then(resolve, reject);
    },
  };
  const client = {
    from(table) {
      calls.push({ kind: "from", table });
      return {
        select(fields) {
          calls.push({ kind: "select", table, fields });
          return query;
        },
      };
    },
  };
  return { client, calls };
}

test("itinerary read preserves the SupabaseReadResult contract with data and error", async () => {
  const expected = {
    data: [
      {
        id: "stop-1",
        trip_id: "trip-1",
        city_name: "Paris",
        starts_on: "2026-10-01",
        ends_on: "2026-10-05",
        position: 0,
        updated_at: "2026-09-27T10:00:00Z",
        itinerary_items: [],
      },
    ],
    error: null,
  };
  const { client, calls } = createItineraryClient([expected]);

  const result = await fetchItineraryStops(client, null);
  assert.deepEqual(result, expected);
  assert.ok(calls.some((c) => c.kind === "from" && c.table === "itinerary_stops"));
  assert.ok(calls.some((c) => c.kind === "order" && c.column === "starts_on" && c.options?.ascending === true));
  assert.ok(calls.some((c) => c.kind === "order" && c.column === "position" && c.options?.ascending === true));
});

test("itinerary read normalizes trip IDs before querying", async () => {
  const { client, calls } = createItineraryClient([{ data: [], error: null }]);

  await fetchItineraryStops(client, [" trip-1 ", "trip-1", "trip-2", "   ", null, undefined]);
  const inCall = calls.find((c) => c.kind === "in");
  assert.ok(inCall);
  assert.equal(inCall.column, "trip_id");
  assert.deepEqual(inCall.values, ["trip-1", "trip-2"]);
});

test("itinerary read filters out rogue stops belonging to other trips when scoped", async () => {
  const mixedData = [
    { id: "stop-1", trip_id: "trip-1", city_name: "Paris", itinerary_items: [] },
    { id: "stop-2", trip_id: "trip-rogue", city_name: "Berlin", itinerary_items: [] },
    { id: "stop-3", trip_id: "trip-1", city_name: "Lyon", itinerary_items: [] },
  ];
  const { client } = createItineraryClient([{ data: mixedData, error: null }]);

  const result = await fetchItineraryStops(client, ["trip-1"]);
  assert.deepEqual(result.data, [
    { id: "stop-1", trip_id: "trip-1", city_name: "Paris", itinerary_items: [] },
    { id: "stop-3", trip_id: "trip-1", city_name: "Lyon", itinerary_items: [] },
  ]);
});

test("itinerary read does not filter rows when tripIds is null or empty", async () => {
  const allStops = [
    { id: "stop-1", trip_id: "trip-1", city_name: "Paris" },
    { id: "stop-2", trip_id: "trip-2", city_name: "Rome" },
  ];
  const { client: clientNull, calls: callsNull } = createItineraryClient([{ data: allStops, error: null }]);
  const resultNull = await fetchItineraryStops(clientNull, null);
  assert.deepEqual(resultNull.data, allStops);
  assert.equal(callsNull.some((c) => c.kind === "in"), false);

  const { client: clientEmpty, calls: callsEmpty } = createItineraryClient([{ data: allStops, error: null }]);
  const resultEmpty = await fetchItineraryStops(clientEmpty, []);
  assert.deepEqual(resultEmpty.data, allStops);
  assert.equal(callsEmpty.some((c) => c.kind === "in"), false);
});

test("itinerary read forwards an optional AbortSignal to PostgREST query", async () => {
  const { client, calls } = createItineraryClient([{ data: [], error: null }]);
  const controller = new AbortController();

  await fetchItineraryStops(client, ["trip-1"], controller.signal);

  const abortCall = calls.find((c) => c.kind === "abortSignal");
  assert.ok(abortCall);
  assert.equal(abortCall.signal, controller.signal);
});

test("itinerary remains readable before the tags migration is installed", async () => {
  const { client, calls } = createItineraryClient([
    { data: null, error: { code: "PGRST200", message: "Could not find a relationship for itinerary_item_tags in the schema cache" } },
    { data: [{ id: "stop-1", trip_id: "trip-1" }], error: null },
  ]);
  const result = await fetchItineraryStops(client, ["trip-1"]);
  const selects = calls.filter((call) => call.kind === "select");
  assert.match(selects[0].fields, /itinerary_item_tags/);
  assert.doesNotMatch(selects[1].fields, /itinerary_item_tags/);
  assert.equal(result.data[0].id, "stop-1");
});

test("itinerary read falls back when optional location columns are absent", async () => {
  const success = { data: [{ id: "stop-1", trip_id: "trip-1" }], error: null };
  const { client, calls } = createItineraryClient([
    { data: null, error: { message: "Could not find the 'location_precision' column in the schema cache" } },
    success,
  ]);

  const result = await fetchItineraryStops(client, ["trip-1"]);
  const selects = calls.filter((c) => c.kind === "select");

  assert.equal(selects.length, 2);
  assert.match(selects[0].fields, /location_precision/);
  assert.match(selects[0].fields, /duration_minutes/);
  assert.doesNotMatch(selects[1].fields, /location_precision/);
  assert.match(selects[1].fields, /duration_minutes/);
  assert.deepEqual(result.data, success.data);
});

test("itinerary read falls back when optional planning columns are absent", async () => {
  const success = { data: [{ id: "stop-1", trip_id: "trip-1" }], error: null };
  const { client, calls } = createItineraryClient([
    { data: null, error: { message: "column itinerary_items.duration_minutes does not exist", code: "42703" } },
    success,
  ]);

  const result = await fetchItineraryStops(client, ["trip-1"]);
  const selects = calls.filter((c) => c.kind === "select");

  assert.equal(selects.length, 2);
  assert.match(selects[0].fields, /duration_minutes/);
  assert.match(selects[0].fields, /location_precision/);
  assert.doesNotMatch(selects[1].fields, /duration_minutes/);
  assert.match(selects[1].fields, /location_precision/);
  assert.deepEqual(result.data, success.data);
});

test("itinerary read falls back to legacy fields when both location and planning columns are absent", async () => {
  const success = { data: [{ id: "stop-1", trip_id: "trip-1" }], error: null };
  const { client, calls } = createItineraryClient([
    { data: null, error: { message: "Could not find the 'location_source' column in the schema cache" } },
    { data: null, error: { message: "Could not find the 'travel_minutes' column in the schema cache" } },
    success,
  ]);

  const result = await fetchItineraryStops(client, ["trip-1"]);
  const selects = calls.filter((c) => c.kind === "select");

  assert.equal(selects.length, 3);
  assert.match(selects[0].fields, /location_source/);
  assert.match(selects[0].fields, /travel_minutes/);
  assert.doesNotMatch(selects[1].fields, /location_source/);
  assert.match(selects[1].fields, /travel_minutes/);
  assert.doesNotMatch(selects[2].fields, /location_source/);
  assert.doesNotMatch(selects[2].fields, /travel_minutes/);
  assert.deepEqual(result.data, success.data);
});

test("itinerary read does not retry unrelated query errors", async () => {
  const failure = { data: null, error: { message: "permission denied for table itinerary_stops", code: "42501" } };
  const { client, calls } = createItineraryClient([failure]);

  const result = await fetchItineraryStops(client, ["trip-1"]);
  const selects = calls.filter((c) => c.kind === "select");

  assert.equal(selects.length, 1);
  assert.deepEqual(result, failure);
});

test("itinerary read does not retry fallback queries when AbortSignal is aborted", async () => {
  const controller = new AbortController();
  const { client, calls } = createItineraryClient([
    { data: null, error: { message: "Could not find the 'duration_minutes' column in the schema cache" } },
    { data: [], error: null },
  ]);

  controller.abort();

  const result = await fetchItineraryStops(client, ["trip-1"], controller.signal);
  const selects = calls.filter((c) => c.kind === "select");

  assert.equal(selects.length, 1);
  assert.ok(result.error);
});

test("itinerary cross-trip isolation preserves untouched trips and rejects rogue cross-trip stops", () => {
  const current = [
    { tripId: "trip-1", cityName: "Tokyo" },
    { tripId: "trip-2", cityName: "Kyoto" },
  ];
  const refreshed = [
    { tripId: "trip-1", cityName: "Tokyo Updated" },
    { tripId: "trip-3", cityName: "Rogue Osaka" },
  ];

  const merged = mergeTripDataForTrips(current, refreshed, ["trip-1"], (stop) => stop.tripId);
  assert.deepEqual(merged, [
    { tripId: "trip-2", cityName: "Kyoto" },
    { tripId: "trip-1", cityName: "Tokyo Updated" },
  ]);
});

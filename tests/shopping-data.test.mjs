import assert from "node:assert/strict";
import test from "node:test";
import { createShoppingImageUrlMap, fetchShoppingLists } from "../features/shopping/data.ts";
import { mergeTripDataForTrips, normalizeTripIds } from "../lib/trip-data-scope.ts";

function createShoppingClient(result) {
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
      return Promise.resolve(result);
    },
  };
  const client = {
    from(table) {
      calls.push({ kind: "from", table });
      return {
        select(fields) {
          calls.push({ kind: "select", fields });
          return query;
        },
      };
    },
  };
  return { client, calls };
}

test("shopping read preserves the Supabase result at the typed feature boundary", async () => {
  const expected = { data: [{ id: "list-1", shopping_items: [] }], error: null };
  const { client } = createShoppingClient(expected);

  assert.equal(await fetchShoppingLists(client, null), expected);
});

test("shopping read scopes lists by trip and orders by position", async () => {
  const { client, calls } = createShoppingClient({ data: [], error: null });

  await fetchShoppingLists(client, ["trip-a", "trip-b"]);

  assert.ok(calls.some((call) => call.kind === "from" && call.table === "shopping_lists"));
  assert.ok(calls.some((call) => call.kind === "in" && call.column === "trip_id"
    && call.values.join(",") === "trip-a,trip-b"));
  assert.ok(calls.some((call) => call.kind === "order" && call.column === "position"
    && call.options.ascending === true));
});

test("shopping read forwards an optional AbortSignal", async () => {
  const { client, calls } = createShoppingClient({ data: [], error: null });
  const controller = new AbortController();

  await fetchShoppingLists(client, null, controller.signal);

  assert.ok(calls.some((call) => call.kind === "abortSignal" && call.signal === controller.signal));
});

test("shopping read normalizes trip IDs before querying", async () => {
  const { client, calls } = createShoppingClient({ data: [], error: null });

  await fetchShoppingLists(client, [" trip-a ", "trip-a", "trip-b", ""]);

  const inCall = calls.find((call) => call.kind === "in");
  assert.ok(inCall);
  assert.equal(inCall.column, "trip_id");
  assert.deepEqual(inCall.values, ["trip-a", "trip-b"]);
});

test("shopping read filters out rogue lists belonging to other trips when scoped", async () => {
  const mixedData = [
    { id: "list-1", trip_id: "trip-1", title: "Trip 1 Items", shopping_items: [] },
    { id: "list-2", trip_id: "trip-2", title: "Trip 2 Items", shopping_items: [] },
  ];
  const { client } = createShoppingClient({ data: mixedData, error: null });

  const result = await fetchShoppingLists(client, ["trip-1"]);
  assert.deepEqual(result.data, [
    { id: "list-1", trip_id: "trip-1", title: "Trip 1 Items", shopping_items: [] },
  ]);
});

test("createShoppingImageUrlMap handles empty inputs, pre-aborted signal, and individual failures", async () => {
  const storageCalls = [];
  const client = {
    storage: {
      from(bucket) {
        storageCalls.push({ bucket });
        return {
          async createSignedUrl(path) {
            storageCalls.push({ path });
            if (path.includes("fail")) {
              throw new Error("storage failure");
            }
            return { data: { signedUrl: `https://signed.test/${path}` } };
          },
        };
      },
    },
  };

  // 1. Empty image list returns empty map immediately
  const emptyMap = await createShoppingImageUrlMap(client, []);
  assert.equal(emptyMap.size, 0);
  assert.equal(storageCalls.length, 0);

  // 2. Pre-aborted signal returns empty map immediately
  const abortedController = new AbortController();
  abortedController.abort();
  const abortedMap = await createShoppingImageUrlMap(client, [{ id: "img-1", storage_path: "p1.jpg" }], abortedController.signal);
  assert.equal(abortedMap.size, 0);
  assert.equal(storageCalls.length, 0);

  // 3. Normal resolution with one failing item recovers and signs valid ones
  const images = [
    { id: "img-ok", storage_path: "ok.jpg" },
    { id: "img-bad", storage_path: "fail.jpg" },
  ];
  const resultMap = await createShoppingImageUrlMap(client, images);
  assert.equal(resultMap.get("img-ok"), "https://signed.test/ok.jpg");
  assert.equal(resultMap.has("img-bad"), false);
});

test("cross-trip shopping isolation: saving items for one trip does not reload or corrupt other trips", () => {
  const currentShoppingLists = [
    {
      id: "list-trip-1",
      tripId: "trip-1",
      title: "Trip 1 List",
      items: [{ id: "item-1", title: "Item 1" }],
    },
    {
      id: "list-trip-2",
      tripId: "trip-2",
      title: "Trip 2 List",
      items: [{ id: "item-2", title: "Item 2" }],
    },
  ];

  // Scoped refresh triggered after saving an item in Trip 1
  const scopedTripIds = ["trip-1"];
  const refreshedListsFromTrip1 = [
    {
      id: "list-trip-1",
      tripId: "trip-1",
      title: "Trip 1 List Updated",
      items: [{ id: "item-1", title: "Item 1 Updated" }, { id: "item-new", title: "New Item" }],
    },
    // Rogue list from trip-2 that should NOT replace Trip 2's current state
    {
      id: "list-trip-2",
      tripId: "trip-2",
      title: "Trip 2 Stale Leaked",
      items: [],
    },
  ];

  const merged = mergeTripDataForTrips(
    currentShoppingLists,
    refreshedListsFromTrip1,
    scopedTripIds,
    (list) => list.tripId,
  );

  // Verify trip-2 list remained completely intact with original items
  const trip2List = merged.find((l) => l.tripId === "trip-2");
  assert.ok(trip2List);
  assert.equal(trip2List.title, "Trip 2 List");
  assert.equal(trip2List.items.length, 1);
  assert.equal(trip2List.items[0].title, "Item 2");

  // Verify trip-1 list was properly updated
  const trip1List = merged.find((l) => l.tripId === "trip-1");
  assert.ok(trip1List);
  assert.equal(trip1List.title, "Trip 1 List Updated");
  assert.equal(trip1List.items.length, 2);

  // Verify total list count is exactly 2 (no duplicates created)
  assert.equal(merged.length, 2);
});

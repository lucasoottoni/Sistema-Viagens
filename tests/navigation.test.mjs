import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NAVIGATION_STATE,
  isDateOnly,
  isNavigationView,
  parseNavigationLocation,
  serializeNavigationLocation,
} from "../lib/navigation.ts";

test("navigation state reads a valid view and trip from the URL", () => {
  assert.deepEqual(
    parseNavigationLocation({ search: "?view=itinerary&trip=trip-123" }),
    {
      view: "itinerary",
      tripId: "trip-123",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  );
});

test("navigation state falls back safely for unknown values", () => {
  assert.deepEqual(
    parseNavigationLocation({ search: "?view=admin&trip=" }),
    {
      view: "dashboard",
      tripId: "",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  );
  assert.equal(
    parseNavigationLocation({ search: "?view=itinerary&agenda-date=2026-02-30" }).itineraryDate,
    "",
  );
});

test("navigation serialization preserves unrelated query parameters and hash", () => {
  assert.equal(
    serializeNavigationLocation(
      { pathname: "/", search: "?recovery=1", hash: "#top" },
      {
        view: "bookings",
        tripId: "trip 123",
        itineraryMode: "cities",
        itineraryCategory: "all",
        itineraryDate: "",
        itineraryOrder: "asc",
      },
    ),
    "/?recovery=1&view=bookings&trip=trip+123#top",
  );
  assert.equal(
    serializeNavigationLocation(
      { pathname: "/", search: "?view=shopping&trip=old", hash: "" },
      {
        view: "dashboard",
        tripId: "",
        itineraryMode: "cities",
        itineraryCategory: "all",
        itineraryDate: "",
        itineraryOrder: "asc",
      },
    ),
    "/",
  );
  assert.deepEqual(
    parseNavigationLocation({ search: "?view=itinerary&trip=trip-123&agenda=days&agenda-category=restaurant&agenda-date=2026-11-05&agenda-order=desc" }),
    {
      view: "itinerary",
      tripId: "trip-123",
      itineraryMode: "days",
      itineraryCategory: "restaurant",
      itineraryDate: "2026-11-05",
      itineraryOrder: "desc",
    },
  );
  assert.equal(
    serializeNavigationLocation(
      { pathname: "/", search: "", hash: "" },
      {
        view: "itinerary",
        tripId: "trip-123",
        itineraryMode: "days",
        itineraryCategory: "restaurant",
        itineraryDate: "2026-11-05",
        itineraryOrder: "desc",
      },
    ),
    "/?view=itinerary&trip=trip-123&agenda=days&agenda-category=restaurant&agenda-date=2026-11-05&agenda-order=desc",
  );
});

test("parseNavigationLocation accepts direct URL/query strings, objects, and handles edge formats", () => {
  // 1. Direct query string with leading '?'
  assert.deepEqual(
    parseNavigationLocation("?view=trips&trip=trip-99"),
    {
      view: "trips",
      tripId: "trip-99",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  );

  // 2. Query string without leading '?'
  assert.deepEqual(
    parseNavigationLocation("view=shopping&trip=trip-42"),
    {
      view: "shopping",
      tripId: "trip-42",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  );

  // 3. Full absolute URL
  assert.deepEqual(
    parseNavigationLocation("https://partiu.app/dashboard?view=invites&trip=t-abc#section"),
    {
      view: "invites",
      tripId: "t-abc",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  );

  // 4. Relative path with query and hash
  assert.deepEqual(
    parseNavigationLocation("/viagens?view=bookings&trip=t-xyz#details"),
    {
      view: "bookings",
      tripId: "t-xyz",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  );

  // 5. Object with empty or null search
  assert.deepEqual(parseNavigationLocation({ search: "" }), DEFAULT_NAVIGATION_STATE);
  assert.deepEqual(parseNavigationLocation({ search: null }), DEFAULT_NAVIGATION_STATE);
  assert.deepEqual(parseNavigationLocation({ search: undefined }), DEFAULT_NAVIGATION_STATE);
});

test("parseNavigationLocation is resilient against null, undefined, empty, and whitespace inputs", () => {
  assert.deepEqual(parseNavigationLocation(null), DEFAULT_NAVIGATION_STATE);
  assert.deepEqual(parseNavigationLocation(undefined), DEFAULT_NAVIGATION_STATE);
  assert.deepEqual(parseNavigationLocation(""), DEFAULT_NAVIGATION_STATE);
  assert.deepEqual(parseNavigationLocation("   "), DEFAULT_NAVIGATION_STATE);
  assert.deepEqual(parseNavigationLocation({}), DEFAULT_NAVIGATION_STATE);
});

test("parseNavigationLocation trims tripId and validates known views", () => {
  // Trims leading/trailing whitespace
  const withWhitespace = parseNavigationLocation("?view=trips&trip=%20%20trip-trimmed%20%20");
  assert.equal(withWhitespace.tripId, "trip-trimmed");

  // All whitespace tripId becomes empty
  const blankTrip = parseNavigationLocation("?view=trips&trip=%20%20%20");
  assert.equal(blankTrip.tripId, "");

  // Recognized views
  const recognizedViews = ["dashboard", "trips", "bookings", "itinerary", "shopping", "invites"];
  for (const v of recognizedViews) {
    assert.equal(isNavigationView(v), true);
    assert.equal(parseNavigationLocation(`?view=${v}`).view, v);
  }

  // Unrecognized views fallback to dashboard
  const unrecognized = ["admin", "root", "settings", "null", "undefined", "123", "__proto__"];
  for (const u of unrecognized) {
    assert.equal(isNavigationView(u), false);
    assert.equal(parseNavigationLocation(`?view=${u}`).view, "dashboard");
  }
});

test("isDateOnly performs strict calendar and leap year validation", () => {
  // Valid leap year 2024
  assert.equal(isDateOnly("2024-02-29"), true);
  // Valid century leap year 2000
  assert.equal(isDateOnly("2000-02-29"), true);
  // Valid regular dates
  assert.equal(isDateOnly("2026-01-31"), true);
  assert.equal(isDateOnly("2026-04-30"), true);
  assert.equal(isDateOnly("2026-12-31"), true);

  // Invalid: non-leap year Feb 29
  assert.equal(isDateOnly("2025-02-29"), false);
  assert.equal(isDateOnly("2026-02-29"), false);
  assert.equal(isDateOnly("1900-02-29"), false); // 1900 is divisible by 100 but not 400

  // Invalid: Feb 30
  assert.equal(isDateOnly("2026-02-30"), false);
  assert.equal(isDateOnly("2024-02-30"), false);

  // Invalid: 31st in a 30-day month
  assert.equal(isDateOnly("2026-04-31"), false);
  assert.equal(isDateOnly("2026-06-31"), false);
  assert.equal(isDateOnly("2026-09-31"), false);
  assert.equal(isDateOnly("2026-11-31"), false);

  // Invalid: month 00 or > 12
  assert.equal(isDateOnly("2026-00-15"), false);
  assert.equal(isDateOnly("2026-13-01"), false);

  // Invalid: day 00 or > 31
  assert.equal(isDateOnly("2026-05-00"), false);
  assert.equal(isDateOnly("2026-05-32"), false);

  // Malformed and non-date strings
  assert.equal(isDateOnly("2026-5-1"), false);
  assert.equal(isDateOnly("2026-05-1"), false);
  assert.equal(isDateOnly("2026-05-01T00:00:00"), false);
  assert.equal(isDateOnly("2026/05/01"), false);
  assert.equal(isDateOnly("not-a-date"), false);
  assert.equal(isDateOnly(""), false);
  assert.equal(isDateOnly("   "), false);
  assert.equal(isDateOnly(null), false);
  assert.equal(isDateOnly(undefined), false);
});

test("parseNavigationLocation validates itinerary agenda, category, order, and dates", () => {
  // Valid category
  const catRes = parseNavigationLocation("?view=itinerary&agenda-category=supermarket");
  assert.equal(catRes.itineraryCategory, "supermarket");

  // Invalid category falls back to "all"
  const catInvalid = parseNavigationLocation("?view=itinerary&agenda-category=spaceship");
  assert.equal(catInvalid.itineraryCategory, "all");

  // Valid order
  const orderDesc = parseNavigationLocation("?view=itinerary&agenda-order=desc");
  assert.equal(orderDesc.itineraryOrder, "desc");

  // Invalid order falls back to "asc"
  const orderInvalid = parseNavigationLocation("?view=itinerary&agenda-order=backwards");
  assert.equal(orderInvalid.itineraryOrder, "asc");

  // Valid agenda mode
  const modeDays = parseNavigationLocation("?view=itinerary&agenda=days");
  assert.equal(modeDays.itineraryMode, "days");

  // Invalid agenda mode falls back to "cities"
  const modeInvalid = parseNavigationLocation("?view=itinerary&agenda=timeline");
  assert.equal(modeInvalid.itineraryMode, "cities");

  // Valid leap year date in query
  const dateValid = parseNavigationLocation("?view=itinerary&agenda-date=2024-02-29");
  assert.equal(dateValid.itineraryDate, "2024-02-29");

  // Invalid leap year date in query falls back to ""
  const dateInvalid = parseNavigationLocation("?view=itinerary&agenda-date=2025-02-29");
  assert.equal(dateInvalid.itineraryDate, "");
});

test("serializeNavigationLocation handles null/undefined locations and string locations", () => {
  const state = {
    view: "bookings",
    tripId: "t-1",
    itineraryMode: "cities",
    itineraryCategory: "all",
    itineraryDate: "",
    itineraryOrder: "asc",
  };

  // Null location -> default "/"
  assert.equal(serializeNavigationLocation(null, state), "/?view=bookings&trip=t-1");
  // Undefined location -> default "/"
  assert.equal(serializeNavigationLocation(undefined, state), "/?view=bookings&trip=t-1");
  // Empty string -> default "/"
  assert.equal(serializeNavigationLocation("", state), "/?view=bookings&trip=t-1");

  // String location with pathname, query, and hash
  assert.equal(
    serializeNavigationLocation("/trips/app?code=secret#overview", state),
    "/trips/app?code=secret&view=bookings&trip=t-1#overview",
  );

  // Hash without leading '#' is formatted with '#'
  assert.equal(
    serializeNavigationLocation({ pathname: "/my-app", search: "", hash: "anchor" }, state),
    "/my-app?view=bookings&trip=t-1#anchor",
  );
});

test("serializeNavigationLocation cleans itinerary parameters when view is not itinerary", () => {
  const loc = { pathname: "/", search: "?agenda=days&agenda-category=lodging&agenda-date=2026-11-10&agenda-order=desc", hash: "" };
  const state = {
    view: "shopping",
    tripId: "t-2",
    itineraryMode: "days",
    itineraryCategory: "lodging",
    itineraryDate: "2026-11-10",
    itineraryOrder: "desc",
  };

  // Switching view away from itinerary removes all agenda parameters
  const serialized = serializeNavigationLocation(loc, state);
  assert.equal(serialized, "/?view=shopping&trip=t-2");
  assert.equal(serialized.includes("agenda"), false);
});

test("bidirectional roundtrip serialization and parsing preserves semantic state", () => {
  const testStates = [
    {
      view: "dashboard",
      tripId: "",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
    {
      view: "trips",
      tripId: "t-abc",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
    {
      view: "bookings",
      tripId: "trip-777",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
    {
      view: "itinerary",
      tripId: "trip-777",
      itineraryMode: "days",
      itineraryCategory: "restaurant",
      itineraryDate: "2024-02-29",
      itineraryOrder: "desc",
    },
    {
      view: "shopping",
      tripId: "trip-888",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
    {
      view: "invites",
      tripId: "trip-999",
      itineraryMode: "cities",
      itineraryCategory: "all",
      itineraryDate: "",
      itineraryOrder: "asc",
    },
  ];

  const locations = [
    { pathname: "/", search: "", hash: "" },
    { pathname: "/viagens", search: "?utm_source=email&recovery=1", hash: "#top" },
    "/app?auth_redirect=true#modal",
    null,
    undefined,
  ];

  for (const state of testStates) {
    for (const loc of locations) {
      const serialized = serializeNavigationLocation(loc, state);
      const parsed = parseNavigationLocation(serialized);
      assert.deepEqual(
        parsed,
        state,
        `Falha no roundtrip para view="${state.view}" com loc=${JSON.stringify(loc)}`,
      );
    }
  }
});

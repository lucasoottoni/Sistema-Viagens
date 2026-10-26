import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGoogleMapsUrl,
  buildGoogleMapsPlaceUrl,
  parseGoogleMapsCoordinates,
  sanitizeMapUrl,
  validateCoordinates,
} from "../lib/maps.ts";

test("buildGoogleMapsUrl creates canonical search URLs with query", () => {
  const url = buildGoogleMapsUrl({ query: "Museu do Ipiranga, São Paulo" });
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://www.google.com");
  assert.equal(parsed.pathname, "/maps/search/");
  assert.equal(parsed.searchParams.get("api"), "1");
  assert.equal(parsed.searchParams.get("query"), "Museu do Ipiranga, São Paulo");
  assert.equal(parsed.searchParams.has("origin"), false, "Must not fix traveler origin");
});

test("buildGoogleMapsUrl creates canonical search URLs with query_place_id", () => {
  const url = buildGoogleMapsUrl({
    placeId: "ChIJbU60Q0K2zpQRkjfdjl20Jq4",
  });
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://www.google.com");
  assert.equal(parsed.pathname, "/maps/search/");
  assert.equal(parsed.searchParams.get("api"), "1");
  assert.equal(
    parsed.searchParams.get("query_place_id"),
    "ChIJbU60Q0K2zpQRkjfdjl20Jq4",
  );
  assert.equal(parsed.searchParams.has("origin"), false);
});

test("buildGoogleMapsUrl supports both query and query_place_id", () => {
  const url = buildGoogleMapsUrl({
    query: "Parque Ibirapuera",
    placeId: "ChIJ12345PlaceId",
  });
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.pathname, "/maps/search/");
  assert.equal(parsed.searchParams.get("api"), "1");
  assert.equal(parsed.searchParams.get("query"), "Parque Ibirapuera");
  assert.equal(parsed.searchParams.get("query_place_id"), "ChIJ12345PlaceId");
  assert.equal(parsed.searchParams.has("origin"), false);
});

test("buildGoogleMapsUrl builds search URLs from verified coordinates when query is omitted", () => {
  const url = buildGoogleMapsUrl({
    coordinates: { latitude: -23.55052, longitude: -46.633308 },
  });
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.pathname, "/maps/search/");
  assert.equal(parsed.searchParams.get("api"), "1");
  assert.equal(parsed.searchParams.get("query"), "-23.55052,-46.633308");
  assert.equal(parsed.searchParams.has("origin"), false);
});

test("buildGoogleMapsUrl preserves explicit query when coordinates are also provided", () => {
  const url = buildGoogleMapsUrl({
    query: "Trilha da Pedra Branca (Acesso Norte)",
    coordinates: { latitude: -22.92, longitude: -43.44 },
  });
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("query"), "Trilha da Pedra Branca (Acesso Norte)");
  assert.equal(parsed.searchParams.has("origin"), false);
});

test("buildGoogleMapsUrl rejects empty options and invalid coordinates", () => {
  assert.equal(buildGoogleMapsUrl(), null);
  assert.equal(buildGoogleMapsUrl(null), null);
  assert.equal(buildGoogleMapsUrl({}), null);
  assert.equal(buildGoogleMapsUrl({ query: "   " }), null);
  assert.equal(buildGoogleMapsUrl({ placeId: "   " }), null);
  assert.equal(
    buildGoogleMapsUrl({ coordinates: { latitude: 120, longitude: 0 } }),
    null,
  );
  assert.equal(
    buildGoogleMapsUrl({ coordinates: { latitude: 0, longitude: -200 } }),
    null,
  );
  assert.equal(
    buildGoogleMapsUrl({
      query: "Valid Name",
      coordinates: { latitude: NaN, longitude: 0 },
    }),
    null,
    "Invalid coordinates reject URL building",
  );
});

test("validateCoordinates strictly accepts valid coordinate bounds", () => {
  assert.equal(
    validateCoordinates({ latitude: -23.5505, longitude: -46.6333 }),
    true,
  );
  assert.equal(
    validateCoordinates({ latitude: 40.7128, longitude: -74.006 }),
    true,
  );
  assert.equal(validateCoordinates({ latitude: 0, longitude: 0 }), true);
  assert.equal(validateCoordinates({ latitude: -90, longitude: -180 }), true);
  assert.equal(validateCoordinates({ latitude: 90, longitude: 180 }), true);
  assert.equal(validateCoordinates({ latitude: -90, longitude: 180 }), true);
  assert.equal(validateCoordinates({ latitude: 90, longitude: -180 }), true);
});

test("validateCoordinates strictly rejects out-of-range bounds", () => {
  assert.equal(validateCoordinates({ latitude: -90.0001, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: 90.0001, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: -100, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: 100, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: -180.0001 }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: 180.0001 }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: -200 }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: 200 }), false);
});

test("validateCoordinates strictly rejects NaN, Infinity, strings, and non-numeric types", () => {
  assert.equal(validateCoordinates({ latitude: NaN, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: NaN }), false);
  assert.equal(validateCoordinates({ latitude: Infinity, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: -Infinity, longitude: 0 }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: Infinity }), false);
  assert.equal(validateCoordinates({ latitude: 0, longitude: -Infinity }), false);
  assert.equal(
    validateCoordinates({ latitude: "-23.55", longitude: "-46.63" }),
    false,
  );
  assert.equal(
    validateCoordinates({ latitude: -23.55, longitude: "-46.63" }),
    false,
  );
  assert.equal(
    validateCoordinates({ latitude: "-23.55", longitude: -46.63 }),
    false,
  );
  assert.equal(validateCoordinates(null), false);
  assert.equal(validateCoordinates(undefined), false);
  assert.equal(validateCoordinates("not an object"), false);
  assert.equal(validateCoordinates([]), false);
  assert.equal(validateCoordinates({}), false);
  assert.equal(validateCoordinates({ latitude: 10 }), false);
  assert.equal(validateCoordinates({ longitude: 20 }), false);
  assert.equal(validateCoordinates({ latitude: null, longitude: 20 }), false);
  assert.equal(validateCoordinates({ latitude: false, longitude: true }), false);
});

test("sanitizeMapUrl accepts trusted Google Maps domains with https", () => {
  const allowed = [
    "https://maps.google.com/?q=Praça+da+Sé",
    "https://maps.google.com/maps?q=Praça+da+Sé",
    "https://maps.google.com.br/?q=Rio+de+Janeiro",
    "https://maps.google.es/?q=Madrid",
    "https://maps.google.co.uk/?q=London",
    "https://google.com/maps?q=Paris",
    "https://google.com/maps/place/Torre+Eiffel",
    "https://www.google.com/maps/search/?api=1&query=Rome",
    "https://www.google.com.br/maps?q=Curitiba",
    "https://maps.app.goo.gl/wS78nBcD4192",
    "https://goo.gl/maps/abcDEF12345",
  ];

  for (const url of allowed) {
    const sanitized = sanitizeMapUrl(url);
    assert.ok(sanitized, `Should accept: ${url}`);
    assert.ok(sanitized.startsWith("https://"));
  }
});

test("sanitizeMapUrl trims whitespace from valid URLs", () => {
  assert.equal(
    sanitizeMapUrl("  https://maps.google.com/?q=Test  "),
    "https://maps.google.com/?q=Test",
  );
});

test("sanitizeMapUrl rejects unsafe schemes and non-https protocols", () => {
  const unsafe = [
    "javascript:alert(document.cookie)",
    "javascript://maps.google.com/?q=1",
    "file:///etc/passwd",
    "data:text/html,<script>alert(1)</script>",
    "http://maps.google.com/?q=Insecure",
    "http://www.google.com/maps/search/?api=1&query=Test",
    "http://maps.app.goo.gl/abc",
    "ftp://maps.google.com/files",
    "blob:https://maps.google.com/uuid",
  ];

  for (const url of unsafe) {
    assert.equal(sanitizeMapUrl(url), null, `Should reject: ${url}`);
  }
});

test("sanitizeMapUrl rejects domain spoofing, phishing, and non-maps Google URLs", () => {
  const rejected = [
    "https://maps.google.com.attacker.com/",
    "https://evil-google.com/maps",
    "https://google.com.attacker.com/maps",
    "https://attacker-maps.google.com/",
    "https://maps.app.goo.gl.attacker.com/",
    "https://fakegoo.gl/maps",
    "https://goo.gl.attacker.com/maps",
    "https://attacker.com/maps.google.com",
    "https://attacker.com/google.com/maps",
    "https://attacker.com#maps.google.com",
    "https://attacker.com?url=https://maps.google.com",
    "https://user:password@maps.google.com/",
    "https://maps.google.com:8443/",
    "https://www.google.com/",
    "https://www.google.com/search?q=maps",
    "https://google.com/drive",
    "https://goo.gl/notmaps",
  ];

  for (const url of rejected) {
    assert.equal(sanitizeMapUrl(url), null, `Should reject: ${url}`);
  }
});

test("sanitizeMapUrl rejects empty, invalid, and non-string inputs", () => {
  assert.equal(sanitizeMapUrl(""), null);
  assert.equal(sanitizeMapUrl("   "), null);
  assert.equal(sanitizeMapUrl(null), null);
  assert.equal(sanitizeMapUrl(undefined), null);
  assert.equal(sanitizeMapUrl(12345), null);
  assert.equal(sanitizeMapUrl({}), null);
  assert.equal(sanitizeMapUrl("not-a-url"), null);
});

test("buildGoogleMapsPlaceUrl converts legacy fixed-origin directions to destination searches", () => {
  const apiDirections = buildGoogleMapsPlaceUrl(
    "https://www.google.com/maps/dir/?api=1&origin=Hotel+Austin&origin_place_id=HOTEL&destination=Trader+Joe%27s&destination_place_id=STORE&travelmode=driving",
    "Trader Joe's, Austin, TX",
  );
  const apiParsed = new URL(apiDirections);
  assert.equal(apiParsed.pathname, "/maps/search/");
  assert.equal(apiParsed.searchParams.get("query"), "Trader Joe's");
  assert.equal(apiParsed.searchParams.get("query_place_id"), "STORE");
  assert.equal(apiParsed.searchParams.has("origin"), false);
  assert.equal(apiParsed.searchParams.has("origin_place_id"), false);
  assert.equal(apiParsed.searchParams.has("travelmode"), false);

  const pathDirections = buildGoogleMapsPlaceUrl(
    "https://www.google.com/maps/dir/Hotel+Austin/Trader+Joe%27s+Austin",
    "Trader Joe's, Austin, TX",
  );
  const pathParsed = new URL(pathDirections);
  assert.equal(pathParsed.searchParams.get("query"), "Trader Joe's Austin");
  assert.equal(pathParsed.searchParams.has("origin"), false);
});

test("buildGoogleMapsPlaceUrl uses the recorded place as fallback and rejects unsafe links", () => {
  const fallback = buildGoogleMapsPlaceUrl(
    "https://www.google.com/maps/dir/?api=1&origin=Hotel+Austin",
    "Target, 123 Main St, Austin, TX",
  );
  const parsed = new URL(fallback);
  assert.equal(parsed.searchParams.get("query"), "Target, 123 Main St, Austin, TX");
  assert.equal(parsed.searchParams.has("origin"), false);
  assert.equal(
    buildGoogleMapsPlaceUrl("javascript:alert(1)", "Target, Austin, TX"),
    null,
  );
  assert.equal(buildGoogleMapsPlaceUrl("https://attacker.example/", "Target"), null);
});

test("parseGoogleMapsCoordinates extracts coordinates from @lat,lng URLs", () => {
  const coords1 = parseGoogleMapsCoordinates(
    "https://www.google.com/maps/@-23.55052,-46.633308,17z",
  );
  assert.deepEqual(coords1, {
    latitude: -23.55052,
    longitude: -46.633308,
  });

  const coords2 = parseGoogleMapsCoordinates(
    "https://www.google.com/maps/place/Empire+State+Building/@40.748817,-73.985428,17z/data=!4m5!3m4",
  );
  assert.deepEqual(coords2, {
    latitude: 40.748817,
    longitude: -73.985428,
  });

  const coords3 = parseGoogleMapsCoordinates(
    "https://maps.google.com/maps/@37.774929,-122.419416,14z",
  );
  assert.deepEqual(coords3, {
    latitude: 37.774929,
    longitude: -122.419416,
  });
});

test("parseGoogleMapsCoordinates extracts coordinates from query=lat,lng URLs", () => {
  const coords1 = parseGoogleMapsCoordinates(
    "https://www.google.com/maps/search/?api=1&query=-23.5505,-46.6333",
  );
  assert.deepEqual(coords1, {
    latitude: -23.5505,
    longitude: -46.6333,
  });

  const coords2 = parseGoogleMapsCoordinates(
    "https://www.google.com/maps/search/?api=1&query=-23.5505%2C-46.6333",
  );
  assert.deepEqual(coords2, {
    latitude: -23.5505,
    longitude: -46.6333,
  });

  const coords3 = parseGoogleMapsCoordinates(
    "https://maps.google.com/?q=-22.9068,-43.1729",
  );
  assert.deepEqual(coords3, {
    latitude: -22.9068,
    longitude: -43.1729,
  });
});

test("parseGoogleMapsCoordinates returns null for URLs without valid coordinates", () => {
  assert.equal(
    parseGoogleMapsCoordinates(
      "https://www.google.com/maps/search/?api=1&query=Museu+do+Ipiranga",
    ),
    null,
  );
  assert.equal(
    parseGoogleMapsCoordinates(
      "https://www.google.com/maps/search/?api=1&query=123+Main+St,+Springfield",
    ),
    null,
  );
  assert.equal(
    parseGoogleMapsCoordinates(
      "https://www.google.com/maps/@999,-999,17z",
    ),
    null,
  );
  assert.equal(
    parseGoogleMapsCoordinates(
      "https://www.google.com/maps/search/?api=1&query=100,200",
    ),
    null,
  );
  assert.equal(parseGoogleMapsCoordinates(""), null);
  assert.equal(parseGoogleMapsCoordinates("   "), null);
  assert.equal(parseGoogleMapsCoordinates(null), null);
  assert.equal(parseGoogleMapsCoordinates(undefined), null);
  assert.equal(parseGoogleMapsCoordinates("not a url"), null);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  compareItineraryItems,
  compareItineraryStops,
  inferItineraryCityName,
  validateItineraryItem,
  validateItineraryStop,
} from "../lib/itinerary.ts";

const trip = {
  startsOn: "2026-11-02",
  endsOn: "2026-11-20",
};

const validStop = {
  tripId: "trip-id",
  cityName: "Austin",
  region: "Texas",
  country: "Estados Unidos",
  startsOn: "2026-11-02",
  endsOn: "2026-11-05",
  notes: "",
};

test("suggests a cleaner city name from common lodging titles", () => {
  assert.equal(inferItineraryCityName("Hotel Austin"), "Austin");
  assert.equal(inferItineraryCityName("Pousada - Paraty"), "Paraty");
  assert.equal(inferItineraryCityName("San Antonio"), "San Antonio");
});

test("validates itinerary stops inside the trip period", () => {
  assert.equal(validateItineraryStop(validStop, trip), null);
  assert.equal(
    validateItineraryStop({ ...validStop, startsOn: "2026-11-01" }, trip),
    "O período da cidade deve estar dentro das datas da viagem.",
  );
  assert.equal(
    validateItineraryStop({ ...validStop, endsOn: "2026-11-01" }, trip),
    "A saída da cidade não pode ser anterior à chegada.",
  );
});

test("validates itinerary item dates and external links", () => {
  const validItem = {
    stopId: "stop-id",
    category: "restaurant",
    title: "Franklin Barbecue",
    plannedOn: "2026-11-03",
    plannedTime: "12:00",
    locationName: "East Austin",
    address: "900 E 11th St",
    mapUrl: "https://maps.google.com/example",
    externalUrl: "https://franklinbbq.com",
    details: "Chegar cedo.",
    status: "planned",
  };

  assert.equal(validateItineraryItem(validItem, validStop), null);
  assert.equal(
    validateItineraryItem({ ...validItem, plannedOn: "2026-11-06" }, validStop),
    "A data deve estar dentro do período desta cidade.",
  );
  assert.match(
    validateItineraryItem({ ...validItem, mapUrl: "maps.example" }, validStop) || "",
    /Localização:.+http/i,
  );
});

test("orders cities and itinerary items chronologically with ideas last", () => {
  const stops = [
    { id: "b", startsOn: "2026-11-10", position: 0, cityName: "Taos" },
    { id: "a", startsOn: "2026-11-02", position: 0, cityName: "Austin" },
    { id: "c", startsOn: "2026-11-10", position: 1, cityName: "Durango" },
  ];
  assert.deepEqual([...stops].sort(compareItineraryStops).map((stop) => stop.id), ["a", "b", "c"]);

  const items = [
    { id: "undated", plannedOn: "", plannedTime: "", position: 0, title: "Ideia" },
    { id: "late", plannedOn: "2026-11-03", plannedTime: "19:30", position: 0, title: "Jantar" },
    { id: "early", plannedOn: "2026-11-03", plannedTime: "09:00", position: 0, title: "Museu" },
    { id: "first", plannedOn: "2026-11-02", plannedTime: "", position: 0, title: "Chegada" },
  ];
  assert.deepEqual(
    [...items].sort(compareItineraryItems).map((item) => item.id),
    ["first", "early", "late", "undated"],
  );
});

test("day-item card keeps scan hierarchy and real field wiring in shipped markup", async () => {
  const [itinerarySrc, cssSrc] = await Promise.all([
    readFile(new URL("../app/itinerary.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  // Extract the shipped ItineraryItemCard component body (not a test double).
  const cardMatch = itinerarySrc.match(
    /function ItineraryItemCard\([\s\S]*?\n\}\n\nexport function ItineraryView/,
  );
  assert.ok(cardMatch, "ItineraryItemCard must exist in app/itinerary.tsx");
  const card = cardMatch[0];

  // Real item fields still drive the card.
  assert.match(card, /item\.title/);
  assert.match(card, /item\.plannedTime/);
  assert.match(card, /item\.locationName/);
  assert.match(card, /item\.address/);
  assert.match(card, /item\.details/);
  assert.match(card, /item\.mapUrl/);
  assert.match(card, /item\.externalUrl/);
  assert.match(card, /category\.label/);
  assert.match(card, /status\.label/);
  assert.match(card, /canEdit/);
  assert.match(card, /Ver no mapa/);
  assert.match(card, /Abrir link/);
  assert.match(card, /Editar/);

  // Hierarchy: primary title/time appears before secondary category/status chips.
  const titleIdx = card.indexOf("itinerary-item-title");
  const primaryIdx = card.indexOf("itinerary-item-primary");
  const timeIdx = card.indexOf("itinerary-item-time");
  const metaIdx = card.indexOf("itinerary-item-meta");
  const catIdx = card.indexOf("itinerary-cat-chip");
  const locationIdx = card.indexOf("itinerary-location");
  const detailsIdx = card.indexOf("itinerary-item-details");
  assert.ok(primaryIdx > 0 && titleIdx > primaryIdx, "title lives inside primary row");
  assert.ok(timeIdx > primaryIdx && timeIdx < metaIdx, "time is primary, before meta chips");
  assert.ok(catIdx > metaIdx, "category chip is secondary after title/time");
  assert.ok(locationIdx > metaIdx, "location is tertiary after meta");
  assert.ok(detailsIdx > locationIdx, "details follow location");

  // Day grouping still builds from plannedOn and maps each item through the card.
  assert.match(itinerarySrc, /const key = item\.plannedOn \|\| ""/);
  assert.match(itinerarySrc, /className="itinerary-day"/);
  assert.match(itinerarySrc, /className="itinerary-day-header"/);
  assert.match(itinerarySrc, /<ItineraryItemCard[\s\S]*?item=\{item\}/);

  // Styles enforce hierarchy + compact row density (shipped CSS, not a mock).
  assert.match(cssSrc, /\.itinerary-item-title\s*\{[^}]*font-weight:\s*700/s);
  assert.match(cssSrc, /\.itinerary-item-time\s*\{[^}]*background:\s*var\(--forest\)/s);
  assert.match(cssSrc, /\.itinerary-days\s*\{[^}]*background:/s);
  assert.match(cssSrc, /\.itinerary-item-card\s*\{[^}]*border-left:\s*3px solid var\(--item-bar\)/s);
  assert.match(cssSrc, /\.itinerary-cat-chip\s*\{[^}]*font-size:\s*9px/s);
  assert.match(cssSrc, /\.itinerary-item-card\s*\{[^}]*padding:\s*8px 10px/s);
  assert.match(cssSrc, /\.itinerary-day-items\s*\{[^}]*gap:\s*6px/s);
});

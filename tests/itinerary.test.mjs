import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  compareItineraryItems,
  compareItineraryStops,
  formatItineraryLocation,
  groupStopSchedule,
  inferItineraryCityName,
  itineraryCategoryMeta,
  itemTimeOnDate,
  lodgingDayRole,
  stopItemCounts,
  validateItineraryItem,
  validateItineraryStop,
} from "../lib/itinerary.ts";
import { eachDateOnly } from "../lib/dates.ts";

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

test("offers distinct, descriptive activity categories including supermarkets", () => {
  assert.equal(itineraryCategoryMeta.supermarket.label, "Supermercado");
  assert.match(itineraryCategoryMeta.supermarket.description, /mercado|mercearia/i);
  assert.equal(itineraryCategoryMeta.attraction.label, "Ponto turístico");
  assert.equal(itineraryCategoryMeta.shop.label, "Loja e compras");
  assert.equal(
    new Set(Object.values(itineraryCategoryMeta).map((category) => category.tone)).size,
    Object.keys(itineraryCategoryMeta).length,
    "each category must keep its own visual tone",
  );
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
  assert.match(
    validateItineraryStop({ ...validStop, endsOn: "2026-11-03" }, trip, [
      { title: "Hotel Austin", plannedOn: "2026-11-02", endsOn: "2026-11-05" },
    ]) || "",
    /Hotel Austin/,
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
  assert.match(
    validateItineraryItem({ ...validItem, plannedTime: "29:90" }, validStop) || "",
    /horário inicial/i,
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

test("lists every date in a city stay, including empty days", () => {
  assert.deepEqual(eachDateOnly("2026-11-02", "2026-11-03"), ["2026-11-02", "2026-11-03"]);
  assert.deepEqual(eachDateOnly("2026-11-02", "2026-11-02"), ["2026-11-02"]);
  assert.deepEqual(eachDateOnly("2026-11-03", "2026-11-02"), []);

  const schedule = groupStopSchedule({
    startsOn: "2026-11-02",
    endsOn: "2026-11-03",
    items: [
      { id: "a", title: "TJ MAXX", plannedOn: "2026-11-02", plannedTime: "14:30", position: 0 },
      { id: "idea", title: "Franklin", plannedOn: "", plannedTime: "", position: 0 },
    ],
  });
  assert.deepEqual(schedule.days.map((day) => [day.dateOnly, day.items.map((item) => item.id)]), [
    ["2026-11-02", ["a"]],
    ["2026-11-03", []],
  ]);

  const lodgingSchedule = groupStopSchedule({
    startsOn: "2026-11-02",
    endsOn: "2026-11-05",
    items: [
      {
        id: "hotel",
        title: "Hotel Austin",
        plannedOn: "2026-11-02",
        plannedTime: "15:00",
        endsOn: "2026-11-05",
        category: "lodging",
        position: 0,
      },
    ],
  });
  assert.deepEqual(
    lodgingSchedule.days.map((day) => [day.dateOnly, day.items.map((item) => item.id)]),
    [
      ["2026-11-02", ["hotel"]],
      ["2026-11-03", []],
      ["2026-11-04", []],
      ["2026-11-05", ["hotel"]],
    ],
  );
  const hotel = lodgingSchedule.days[0].items[0];
  assert.equal(lodgingDayRole(hotel, "2026-11-02"), "check-in");
  assert.equal(lodgingDayRole(hotel, "2026-11-05"), "check-out");
  assert.equal(lodgingDayRole(hotel, "2026-11-03"), null);
  assert.equal(itemTimeOnDate({ ...hotel, plannedTime: "15:00", endsTime: "11:00" }, "2026-11-02"), "15:00");
  assert.equal(itemTimeOnDate({ ...hotel, plannedTime: "15:00", endsTime: "11:00" }, "2026-11-05"), "11:00");
  assert.deepEqual(schedule.undated.map((item) => item.id), ["idea"]);
  assert.deepEqual(stopItemCounts(schedule.days.flatMap((day) => day.items).concat(schedule.undated)), {
    scheduled: 1,
    ideas: 1,
  });
});

test("compacts location lines by dropping repeated title, city and country", () => {
  assert.equal(
    formatItineraryLocation({
      title: "TJ MAXX",
      locationName: "TJ MAXX",
      address: "TJ MAXX - 5400 Brodie Ln, Austin, TX 78745, Estados Unidos",
    }, "Austin"),
    "5400 Brodie Ln",
  );
  assert.equal(
    formatItineraryLocation({
      title: "Franklin Barbecue",
      locationName: "East Austin",
      address: "900 E 11th St",
    }, "Austin"),
    "East Austin · 900 E 11th St",
  );
  assert.equal(
    formatItineraryLocation({
      title: "Tanger Outlets San Marcos",
      locationName: "Tanger Outlets San Marcos",
      address: "",
    }, "Austin"),
    "",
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
  assert.match(card, /formatItineraryLocation\(item, cityName\)/);
  assert.match(card, /item\.details/);
  assert.match(card, /item\.mapUrl/);
  assert.match(card, /item\.externalUrl/);
  assert.match(card, /category\.label/);
  assert.match(card, /status\.label/);
  assert.match(card, /canEdit/);
  assert.match(card, /Ver no mapa/);
  assert.match(card, /Abrir link/);
  assert.match(card, /Editar \$\{item\.title\}/);
  assert.match(card, /itinerary-cat-chip/);
  assert.match(card, /itineraryCategoryIcons\[item\.category\]/);
  assert.match(card, /data-category=\{item\.category\}/);

  // Hierarchy: rendered row starts with time; body is title/status then location/details.
  const returnIdx = card.indexOf("return (");
  const timeIdx = card.indexOf("itinerary-item-time", returnIdx);
  const hitIdx = card.indexOf("itinerary-item-hit", returnIdx);
  const titleIdx = card.indexOf("itinerary-item-title");
  const primaryIdx = card.indexOf("itinerary-item-primary");
  const statusIdx = card.indexOf("itinerary-status");
  const locationIdx = card.indexOf("itinerary-location");
  const detailsIdx = card.indexOf("itinerary-item-details");
  assert.ok(returnIdx > 0 && timeIdx > returnIdx && timeIdx < hitIdx, "time column leads the row");
  assert.ok(primaryIdx < titleIdx && titleIdx < statusIdx, "title and status share the primary row");
  assert.ok(locationIdx > statusIdx, "location follows title/status");
  assert.ok(detailsIdx > locationIdx, "details follow location");

  // Every stay day is rendered, including empty ones; undated ideas stay last.
  assert.match(itinerarySrc, /groupStopSchedule\(stop\)/);
  assert.match(itinerarySrc, /\+ atividade/);
  assert.match(itinerarySrc, /Adicionar atividade/);
  assert.doesNotMatch(itinerarySrc, /Adicionar lugar/);
  assert.match(itinerarySrc, /Ideias para \{stop\.cityName\}/);
  assert.match(itinerarySrc, /defaultPlannedOn/);
  assert.match(itinerarySrc, /className="itinerary-day"/);
  assert.match(itinerarySrc, /className="itinerary-day-header"/);
  assert.match(itinerarySrc, /<ItineraryItemCard[\s\S]*?item=\{item\}/);

  // Styles enforce time-first compact rows (shipped CSS, not a mock).
  assert.match(cssSrc, /\.itinerary-item-title\s*\{[^}]*font-weight:\s*700/s);
  assert.match(cssSrc, /\.itinerary-item-time\s*\{[^}]*color:\s*var\(--forest\)/s);
  assert.match(cssSrc, /\.itinerary-item-card\s*\{[^}]*grid-template-columns:\s*46px/s);
  assert.match(cssSrc, /\.itinerary-days\s*\{[^}]*background:/s);
  assert.match(cssSrc, /\.itinerary-item-card\s*\{[^}]*border-left:\s*3px solid var\(--item-bar\)/s);
  assert.match(cssSrc, /\.itinerary-item-card\s*\{[^}]*padding:\s*8px 10px/s);
  assert.match(cssSrc, /\.itinerary-day-items\s*\{[^}]*gap:\s*6px/s);
  assert.match(cssSrc, /\.itinerary-item-card\.tone-supermarket/);
  assert.match(cssSrc, /\.itinerary-category-option-icon\.tone-supermarket/);
});

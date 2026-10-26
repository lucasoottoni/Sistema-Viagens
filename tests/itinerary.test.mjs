import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  analyzeItineraryDay,
  compareItineraryItems,
  compareItineraryStops,
  filterTripSchedule,
  formatMinutes,
  formatItineraryLocation,
  groupTripSchedule,
  groupStopSchedule,
  inferItineraryCityName,
  itineraryCategoryMeta,
  itineraryLocationPrecisionMeta,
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

test("makes map confidence explicit instead of implying every link is exact", () => {
  assert.equal(itineraryLocationPrecisionMeta.exact.label, "Local verificado");
  assert.equal(itineraryLocationPrecisionMeta.approximate.label, "Local aproximado");
  assert.equal(itineraryLocationPrecisionMeta.unverified.label, "Link não verificado");
});

test("formats planning estimates and detects overlap or insufficient travel time", () => {
  assert.equal(formatMinutes(45), "45 min");
  assert.equal(formatMinutes(90), "1h30");
  assert.equal(formatMinutes(120), "2h");
  assert.equal(formatMinutes(null), "");

  const stop = { id: "stop", tripId: "trip", cityName: "Austin", region: "Texas", country: "USA", startsOn: "2026-11-02", endsOn: "2026-11-02", notes: "", sourceBookingId: null, position: 0, updatedAt: "", canEdit: true, items: [] };
  const makeEntry = (id, title, time, durationMinutes, travelMinutes = null) => ({
    stop,
    item: {
      id,
      stopId: stop.id,
      sourceBookingId: null,
      category: "attraction",
      title,
      plannedOn: "2026-11-02",
      plannedTime: time,
      endsOn: "",
      endsTime: "",
      locationName: "",
      address: "",
      mapUrl: "",
      externalUrl: "",
      details: "",
      status: "planned",
      durationMinutes,
      travelMinutes,
      priority: "normal",
      position: 0,
      updatedAt: "",
    },
  });
  const overlap = analyzeItineraryDay([
    makeEntry("a", "Museu", "10:00", 90),
    makeEntry("b", "Almoço", "11:00", 60),
  ], "2026-11-02");
  assert.equal(overlap[0].kind, "overlap");
  const nestedOverlaps = analyzeItineraryDay([
    makeEntry("long", "Atividade longa", "09:00", 240),
    makeEntry("nested-a", "Atividade curta A", "10:00", 30),
    makeEntry("nested-b", "Atividade curta B", "11:00", 60),
    makeEntry("after-conflict", "Atividade seguinte", "13:15", 30, 60),
  ], "2026-11-02");
  assert.deepEqual(
    nestedOverlaps.map(({ kind, itemIds }) => [kind, itemIds]),
    [
      ["overlap", ["long", "nested-a"]],
      ["overlap", ["long", "nested-b"]],
      ["travel", ["long", "after-conflict"]],
    ],
    "nested conflicts are all reported and travel uses the most recently completed activity",
  );
  const stillOverlapping = analyzeItineraryDay([
    makeEntry("long", "Atividade longa", "09:00", 240),
    makeEntry("nested", "Atividade curta", "10:00", 30),
    makeEntry("current-overlap", "Atividade ainda sobreposta", "12:30", 30, 60),
  ], "2026-11-02");
  assert.deepEqual(
    stillOverlapping.map(({ kind, itemIds }) => [kind, itemIds]),
    [
      ["overlap", ["long", "nested"]],
      ["overlap", ["long", "current-overlap"]],
    ],
    "an item currently overlapped gets no additional travel warning",
  );
  const travel = analyzeItineraryDay([
    makeEntry("a", "Museu", "10:00", 60),
    makeEntry("b", "Restaurante", "11:20", 60, 30),
  ], "2026-11-02");
  assert.deepEqual(travel, [{
    kind: "travel",
    itemIds: ["a", "b"],
    message: "Pouco tempo para o deslocamento até “Restaurante”.",
  }]);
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
    locationPrecision: "exact",
    locationSource: "Google Maps",
    externalUrl: "https://franklinbbq.com",
    details: "Chegar cedo.",
    status: "planned",
    durationMinutes: 90,
    travelMinutes: 30,
    priority: "high",
  };

  assert.equal(validateItineraryItem(validItem, validStop), null);
  assert.match(
    validateItineraryItem({ ...validItem, locationPrecision: "exact", mapUrl: "" }, validStop) || "",
    /link do mapa/i,
  );
  assert.match(
    validateItineraryItem({ ...validItem, locationPrecision: "unknown" }, validStop) || "",
    /precisão/i,
  );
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
  assert.match(
    validateItineraryItem({ ...validItem, durationMinutes: 2 }, validStop) || "",
    /duração/i,
  );
  assert.match(
    validateItineraryItem({ ...validItem, travelMinutes: 721 }, validStop) || "",
    /deslocamento/i,
  );
  assert.match(
    validateItineraryItem({ ...validItem, priority: "urgent" }, validStop) || "",
    /prioridade/i,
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

test("flattens multiple city stops into one chronological daily agenda", () => {
  const stops = [
    {
      id: "stop-b",
      tripId: "trip-id",
      cityName: "Fort Davis",
      region: "Texas",
      country: "Estados Unidos",
      startsOn: "2026-11-04",
      endsOn: "2026-11-05",
      notes: "",
      sourceBookingId: null,
      position: 1,
      updatedAt: "",
      canEdit: true,
      items: [
        { id: "fort-lunch", stopId: "stop-b", category: "restaurant", title: "Almoço", plannedOn: "2026-11-05", plannedTime: "12:00", endsOn: "", endsTime: "", sourceBookingId: null, locationName: "", address: "", mapUrl: "", externalUrl: "", details: "", status: "planned", position: 0, updatedAt: "" },
      ],
    },
    {
      id: "stop-a",
      tripId: "trip-id",
      cityName: "Alpine",
      region: "Texas",
      country: "Estados Unidos",
      startsOn: "2026-11-02",
      endsOn: "2026-11-05",
      notes: "",
      sourceBookingId: null,
      position: 0,
      updatedAt: "",
      canEdit: true,
      items: [
        { id: "alpine-exit", stopId: "stop-a", category: "transport", title: "Saída", plannedOn: "2026-11-05", plannedTime: "08:00", endsOn: "", endsTime: "", sourceBookingId: null, locationName: "", address: "", mapUrl: "", externalUrl: "", details: "", status: "planned", position: 0, updatedAt: "" },
        { id: "alpine-idea", stopId: "stop-a", category: "attraction", title: "Ideia", plannedOn: "", plannedTime: "", endsOn: "", endsTime: "", sourceBookingId: null, locationName: "", address: "", mapUrl: "", externalUrl: "", details: "", status: "idea", position: 1, updatedAt: "" },
      ],
    },
  ];

  const agenda = groupTripSchedule(stops, "2026-11-02", "2026-11-05");
  assert.deepEqual(agenda.days.map((day) => [day.dateOnly, day.entries.map((entry) => entry.item.id)]), [
    ["2026-11-02", []],
    ["2026-11-03", []],
    ["2026-11-04", []],
    ["2026-11-05", ["alpine-exit", "fort-lunch"]],
  ]);
  assert.deepEqual(agenda.days[3].entries.map((entry) => entry.stop.cityName), ["Alpine", "Fort Davis"]);
  assert.deepEqual(agenda.undated.map((entry) => entry.item.id), ["alpine-idea"]);
});

test("filters the daily agenda by category/date and reverses it without mutating the source", () => {
  const entry = (id, category, dateOnly, plannedTime, position) => ({
    item: {
      id,
      category,
      plannedOn: dateOnly,
      plannedTime,
      endsOn: "",
      endsTime: "",
      position,
    },
    stop: { id: `stop-${position}`, position, cityName: `Cidade ${position}` },
  });
  const schedule = {
    days: [
      {
        dateOnly: "2026-11-05",
        entries: [
          entry("lunch", "restaurant", "2026-11-05", "12:00", 1),
          entry("market", "supermarket", "2026-11-05", "09:00", 0),
          entry("untimed-z", "other", "2026-11-05", "", 1),
          entry("untimed-a", "other", "2026-11-05", "", 0),
        ],
      },
      { dateOnly: "2026-11-06", entries: [entry("museum", "attraction", "2026-11-06", "10:00", 0)] },
    ],
    undated: [entry("idea", "restaurant", "", "", 0)],
  };

  const filtered = filterTripSchedule(schedule, "restaurant", "2026-11-05", "desc");
  assert.deepEqual(filtered.days.map((day) => [day.dateOnly, day.entries.map(({ item }) => item.id)]), [
    ["2026-11-05", ["lunch"]],
  ]);
  assert.deepEqual(filtered.undated, []);
  assert.deepEqual(schedule.days.map((day) => day.entries.map(({ item }) => item.id)), [
    ["lunch", "market", "untimed-z", "untimed-a"],
    ["museum"],
  ]);

  const reversed = filterTripSchedule(schedule, "all", "", "desc");
  assert.deepEqual(reversed.days.map((day) => day.dateOnly), ["2026-11-06", "2026-11-05"]);
  assert.deepEqual(reversed.days[1].entries.map(({ item }) => item.id), ["lunch", "market", "untimed-a", "untimed-z"]);
  const ascending = filterTripSchedule(schedule, "all", "2026-11-05", "asc");
  assert.deepEqual(ascending.days[0].entries.map(({ item }) => item.id), ["market", "lunch", "untimed-a", "untimed-z"]);
});

test("descending agenda order keeps stable tie-breaks ascending", () => {
  const entry = (id, time) => ({
    item: {
      id,
      title: "Mesmo título",
      category: "restaurant",
      plannedOn: "2026-11-05",
      plannedTime: time,
      endsOn: "",
      endsTime: "",
      position: 0,
    },
    stop: { id: "same-stop", position: 0, cityName: "Austin" },
  });
  const schedule = {
    days: [{ dateOnly: "2026-11-05", entries: [entry("z", "12:00"), entry("b", ""), entry("a", ""), entry("a-timed", "12:00")] }],
    undated: [],
  };
  assert.deepEqual(
    filterTripSchedule(schedule, "all", "", "desc").days[0].entries.map(({ item }) => item.id),
    ["a-timed", "z", "a", "b"],
  );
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

test("day-item card, daily agenda and lodging import form keep their shipped wiring", async () => {
  const [itinerarySrc, cardSrc, agendaSrc, importFormSrc, cssSrc] = await Promise.all([
    readFile(new URL("../app/itinerary.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/item-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/daily-agenda.tsx", import.meta.url), "utf8"),
    readFile(new URL("../features/itinerary/import-form.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);

  // Assert against the actual feature component used by the itinerary screen.
  assert.match(itinerarySrc, /import \{ ItineraryItemCard, itineraryCategoryIcons \} from "@\/features\/itinerary\/item-card"/);
  assert.match(itinerarySrc, /import \{ formatItineraryDayLabel, ItineraryDailyAgenda \} from "@\/features\/itinerary\/daily-agenda"/);
  assert.match(itinerarySrc, /import \{ LodgingImportForm, type LodgingImportRow \} from "@\/features\/itinerary\/import-form"/);
  assert.match(cardSrc, /export function ItineraryItemCard\(/);
  const card = cardSrc;

  // Real item fields still drive the card.
  assert.match(card, /item\.title/);
  assert.match(card, /item\.plannedTime/);
  assert.match(card, /formatItineraryLocation\(item, cityName\)/);
  assert.match(card, /item\.details/);
  assert.match(card, /durationLabel/);
  assert.match(card, /travelLabel/);
  assert.match(card, /priorityLabel/);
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
  assert.match(itinerarySrc, /groupTripSchedule\(tripStops/);
  assert.match(itinerarySrc, /Agenda diária/);
  assert.match(itinerarySrc, /<ItineraryDailyAgenda[\s\S]*?days=\{visibleDailySchedule\.days\}/);
  assert.match(itinerarySrc, /agendaCategory/);
  assert.match(itinerarySrc, /agendaDate/);
  assert.match(itinerarySrc, /agendaOrder/);
  assert.match(agendaSrc, /export function ItineraryDailyAgenda\(/);
  assert.match(agendaSrc, /itinerary-daily-agenda/);
  assert.match(agendaSrc, /itinerary-agenda-filters/);
  assert.match(agendaSrc, /Todas as categorias/);
  assert.match(agendaSrc, /Todos os dias/);
  assert.match(agendaSrc, /Mais cedo/);
  assert.match(agendaSrc, /Mais tarde/);
  assert.match(agendaSrc, /analyzeItineraryDay/);
  assert.match(agendaSrc, /itinerary-schedule-warning/);
  assert.match(itinerarySrc, /Duração estimada \(min\)/);
  assert.match(itinerarySrc, /Deslocamento antes \(min\)/);
  assert.match(itinerarySrc, /\+ atividade/);
  assert.match(itinerarySrc, /Adicionar atividade/);
  assert.match(itinerarySrc, /<LodgingImportForm[\s\S]*?onSubmit=\{submitImport\}/);
  assert.match(importFormSrc, /export function LodgingImportForm\(/);
  assert.match(importFormSrc, /row\.lodgingMapUrl/);
  assert.match(importFormSrc, /formatShortDate\(row\.startsOn\)/);
  assert.match(importFormSrc, /Importar \$\{selectedCount\}/);
  assert.doesNotMatch(itinerarySrc, /className="itinerary-import-intro"/);
  assert.doesNotMatch(itinerarySrc, /Adicionar lugar/);
  assert.match(itinerarySrc, /Opções da cidade/);
  assert.match(itinerarySrc, /<ItineraryCityOptions/);
  assert.match(itinerarySrc, /defaultPlannedOn/);
  assert.match(itinerarySrc, /className="itinerary-day"/);
  assert.match(itinerarySrc, /className="itinerary-day-header"/);
  assert.match(agendaSrc, /<ItineraryItemCard[\s\S]*?item=\{item\}/);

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
  assert.match(cssSrc, /\.itinerary-agenda-filters\s*\{/);
  assert.match(cssSrc, /\.itinerary-agenda-order button\.active\s*\{/);
});

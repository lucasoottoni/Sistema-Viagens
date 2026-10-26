import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function transpileTsx(source) {
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
}

async function evaluateTsx(source, dependencies, label) {
  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", transpileTsx(source));
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (Object.hasOwn(dependencies, id)) return dependencies[id];
      throw new Error(`Unknown require in ${label}: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );
  return moduleObj.exports;
}

const [dates, itinerary, maps, lucide] = await Promise.all([
  import("../lib/dates.ts"),
  import("../lib/itinerary.ts"),
  import("../lib/maps.ts"),
  import("lucide-react"),
]);
const itemCardSource = await readFile(path.resolve("./features/itinerary/item-card.tsx"), "utf8");
const dailyAgendaSource = await readFile(path.resolve("./features/itinerary/daily-agenda.tsx"), "utf8");
const itemCard = await evaluateTsx(itemCardSource, {
  "lucide-react": lucide,
  "@/lib/itinerary": itinerary,
  "@/lib/maps": maps,
}, "itinerary item card");
const dailyAgenda = await evaluateTsx(dailyAgendaSource, {
  "@/lib/dates": dates,
  "@/lib/itinerary": itinerary,
  "@/features/itinerary/item-card": itemCard,
}, "daily agenda");

function sampleItem(overrides = {}) {
  return {
    id: "item-1",
    stopId: "stop-a",
    category: "attraction",
    title: "Panther Junction Visitor Center",
    plannedOn: "2026-11-05",
    plannedTime: "08:00",
    endsOn: "",
    endsTime: "",
    sourceBookingId: null,
    locationName: "",
    address: "",
    mapUrl: "",
    locationPrecision: "unverified",
    locationSource: "",
    externalUrl: "",
    details: "Retirar mapas e conferir condições.",
    status: "planned",
    durationMinutes: 30,
    travelMinutes: null,
    priority: "normal",
    position: 0,
    updatedAt: "2026-09-22T10:00:00Z",
    ...overrides,
  };
}

function sampleStop(items = [], overrides = {}) {
  return {
    id: "stop-a",
    tripId: "trip-a",
    cityName: "Alpine",
    region: "Texas",
    country: "Estados Unidos",
    startsOn: "2026-11-05",
    endsOn: "2026-11-06",
    notes: "",
    sourceBookingId: null,
    position: 0,
    updatedAt: "2026-09-22T10:00:00Z",
    canEdit: true,
    items,
    ...overrides,
  };
}

function renderAgenda({
  stops = [sampleStop()],
  startsOn = "2026-11-05",
  endsOn = "2026-11-06",
  categoryFilter = "all",
  dateFilter = "",
  order = "asc",
} = {}) {
  const schedule = itinerary.groupTripSchedule(stops, startsOn, endsOn);
  const visible = itinerary.filterTripSchedule(schedule, categoryFilter, dateFilter, order);
  const trip = {
    id: "trip-a",
    title: "Big Bend",
    destination: "Texas",
    dates: "05–06 nov. 2026",
    startsOn,
    endsOn,
    canEdit: true,
  };
  return renderToStaticMarkup(React.createElement(dailyAgenda.ItineraryDailyAgenda, {
    days: visible.days,
    undated: visible.undated,
    trip,
    allDays: schedule.days,
    categoryFilter,
    setCategoryFilter() {},
    dateFilter,
    setDateFilter() {},
    order,
    setOrder() {},
    onEdit() {},
  }));
}

test("daily agenda renders accessible filters, current values, and chronological date options", () => {
  const html = renderAgenda({ order: "desc", categoryFilter: "attraction", dateFilter: "2026-11-06" });

  assert.match(html, /<h3>Todos os dias, em ordem<\/h3>/);
  assert.match(html, /aria-label="Filtros da agenda"/);
  assert.match(html, /<span>Categoria<\/span><select[^>]*>.*<option value="attraction" selected(?:="")?>/s);
  assert.match(html, /<span>Data<\/span><select[^>]*>.*<option value="2026-11-06" selected(?:="")?>/s);
  assert.match(html, /role="group" aria-label="Ordenação da agenda"/);
  assert.match(html, /aria-pressed="false">Mais cedo/);
  assert.match(html, /aria-pressed="true">Mais tarde/);
  assert.ok(html.indexOf('option value="2026-11-05"') < html.indexOf('option value="2026-11-06"'), "filter date options stay chronological when display order is reversed");
});

test("daily agenda merges cities by date and keeps empty days and undated ideas distinct", () => {
  const alpine = sampleStop([
    sampleItem({ id: "departure", title: "Saída de Alpine", category: "transport", plannedTime: "08:00", durationMinutes: null }),
    sampleItem({ id: "idea", title: "Ver estrelas", plannedOn: "", plannedTime: "", status: "idea", durationMinutes: null }),
  ]);
  const fortDavis = sampleStop([
    sampleItem({
      id: "fort-lunch",
      stopId: "stop-b",
      title: "Almoço em Fort Davis",
      category: "restaurant",
      plannedTime: "13:00",
    }),
  ], {
    id: "stop-b",
    cityName: "Fort Davis",
    position: 1,
    startsOn: "2026-11-05",
    endsOn: "2026-11-05",
  });
  const html = renderAgenda({ stops: [alpine, fortDavis] });

  assert.match(html, /Saída de Alpine/);
  assert.match(html, /Almoço em Fort Davis/);
  assert.match(html, /<span>Alpine<\/span>/);
  assert.match(html, /<span>Fort Davis<\/span>/);
  assert.match(html, /itinerary-day-count">Livre<\/span>/);
  assert.match(html, /Nenhuma atividade agendada\./);
  assert.match(html, /<h4>Ideias sem data<\/h4>/);
  assert.match(html, /Ver estrelas/);
  assert.match(html, /<small>Sem data definida<\/small>/);
  assert.ok(html.indexOf("Sexta-feira, 06 de nov de 2026") < html.indexOf("Ideias sem data"), "undated ideas follow all dated days");
});

test("schedule conflicts use an accessible status message and distinguish overlap from travel risk", () => {
  const stop = sampleStop([
    sampleItem({ id: "museum", title: "Museu", plannedTime: "09:00", durationMinutes: 90 }),
    sampleItem({ id: "lunch", title: "Almoço", category: "restaurant", plannedTime: "10:00", durationMinutes: 60 }),
    sampleItem({ id: "shop", title: "Loja", category: "shop", plannedTime: "11:20", durationMinutes: 30, travelMinutes: 30 }),
  ], { endsOn: "2026-11-05" });
  const html = renderAgenda({ stops: [stop], endsOn: "2026-11-05" });

  assert.match(html, /class="itinerary-schedule-warnings" role="status"/);
  assert.match(html, /class="itinerary-schedule-warning overlap"/);
  assert.match(html, /Sobreposição entre “Museu” e “Almoço”\./);
  assert.match(html, /class="itinerary-schedule-warning travel"/);
  assert.match(html, /Pouco tempo para o deslocamento até “Loja”\./);
  assert.doesNotMatch(html, /role="alert"/);
});

test("lodging spans check-in and checkout dates while viewer actions remain read-only", () => {
  const lodging = sampleItem({
    id: "lodging",
    stopId: "stop-a",
    category: "lodging",
    title: "The Holland Hotel",
    plannedTime: "15:00",
    plannedOn: "2026-11-05",
    endsOn: "2026-11-06",
    endsTime: "11:00",
    locationName: "The Holland Hotel",
    address: "Alpine, Texas",
    mapUrl: "https://www.google.com/maps/search/?api=1&query=The+Holland+Hotel",
    locationPrecision: "exact",
  });
  const stop = sampleStop([lodging], { canEdit: false });
  const html = renderAgenda({ stops: [stop] });

  assert.match(html, /<time dateTime="15:00">15:00<\/time>/);
  assert.match(html, /Check-in<\/span>/);
  assert.match(html, /<time dateTime="11:00">11:00<\/time>/);
  assert.match(html, /Check-out<\/span>/);
  assert.equal((html.match(/The Holland Hotel/g) || []).length >= 2, true);
  assert.match(html, /Traçar rota ↗/);
  assert.doesNotMatch(html, /aria-label="Editar The Holland Hotel"/);
});

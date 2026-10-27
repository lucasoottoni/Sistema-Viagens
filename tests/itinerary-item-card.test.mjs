import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

async function loadItineraryItemCardModule() {
  const [itinerary, lucide, maps] = await Promise.all([
    import("../lib/itinerary.ts"),
    import("lucide-react"),
    import("../lib/maps.ts"),
  ]);
  const filePath = path.resolve("./features/itinerary/item-card.tsx");
  const source = await readFile(filePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", transpiled.outputText);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "lucide-react") return lucide;
      if (id === "@/lib/itinerary") return itinerary;
      if (id === "@/lib/maps") return maps;
      throw new Error(`Unknown require in itinerary card loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );
  return { mod: moduleObj.exports, source };
}

const { mod } = await loadItineraryItemCardModule();

function sampleItem(overrides = {}) {
  return {
    id: "item-test-1",
    stopId: "stop-test-1",
    category: "attraction",
    title: "Santa Elena Canyon",
    plannedOn: "2026-11-05",
    plannedTime: "10:00",
    endsOn: "",
    endsTime: "",
    sourceBookingId: null,
    locationName: "Santa Elena Canyon",
    address: "Big Bend National Park, Texas, Estados Unidos",
    mapUrl: "https://www.google.com/maps/search/?api=1&query=Santa+Elena+Canyon",
    locationPrecision: "exact",
    locationSource: "Google Maps",
    externalUrl: "https://www.nps.gov/bibe/planyourvisit/santa-elena.htm",
    details: "Acesso pelo Ross Maxwell Scenic Drive.",
    status: "planned",
    durationMinutes: 150,
    travelMinutes: 40,
    priority: "high",
    position: 0,
    updatedAt: "2026-09-22T10:00:00Z",
    ...overrides,
  };
}

function renderCard(itemOverrides = {}, props = {}) {
  return renderToStaticMarkup(React.createElement(mod.ItineraryItemCard, {
    item: sampleItem(itemOverrides),
    cityName: "Big Bend",
    canEdit: true,
    onEdit: () => {},
    ...props,
  }));
}

test("each activity category renders its own semantic Lucide icon", () => {
  const expectedIcons = {
    lodging: "BedDouble",
    restaurant: "UtensilsCrossed",
    supermarket: "ShoppingCart",
    shop: "ShoppingBag",
    attraction: "Landmark",
    activity: "Ticket",
    nightlife: "Music2",
    transport: "BusFront",
    other: "CircleEllipsis",
  };

  assert.deepEqual(Object.keys(mod.itineraryCategoryIcons).sort(), Object.keys(expectedIcons).sort());
  for (const [category, iconName] of Object.entries(expectedIcons)) {
    assert.equal(mod.itineraryCategoryIcons[category].displayName, iconName);
    const html = renderCard({ category });
    assert.match(html, new RegExp(`data-category="${category}"`));
    assert.match(html, new RegExp(`class="itinerary-item-icon tone-[^"]+" title="[^"]+" aria-hidden="true"><svg`));
  }
});

test("renders event time, exact location confidence, details, and safe place links", () => {
  const html = renderCard({}, { dateOnly: "2026-11-05" });

  assert.match(html, /<time dateTime="10:00">10:00<\/time>/);
  assert.match(html, /Santa Elena Canyon/);
  assert.match(html, /Local verificado/);
  assert.match(html, /Google Maps/);
  assert.match(html, /Acesso pelo Ross Maxwell Scenic Drive\./);
  assert.match(html, /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Santa\+Elena\+Canyon" target="_blank" rel="noopener noreferrer">Ver no mapa/);
  assert.match(html, /href="https:\/\/www\.nps\.gov\/bibe\/planyourvisit\/santa-elena\.htm" target="_blank" rel="noopener noreferrer">Abrir link/);
  assert.doesNotMatch(html, /&amp;origin=|&amp;origin_place_id=/i);
});

test("normalizes legacy fixed-origin directions and hides unsafe map links", () => {
  const route = renderCard({
    mapUrl: "https://www.google.com/maps/dir/?api=1&origin=Hotel+Austin&destination=Target+Store",
  });
  assert.match(route, /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Target\+Store"/);
  assert.doesNotMatch(route, /origin=Hotel\+Austin/i);

  const invalid = renderCard({ mapUrl: "javascript:alert(1)" });
  assert.doesNotMatch(invalid, /href="javascript:/i);
  assert.doesNotMatch(invalid, />Ver no mapa ↗<\/a>/);

  const fallbackWithLocation = renderCard({
    mapUrl: "",
    locationName: "H-E-B Supermarket",
    address: "South Congress Ave, Austin",
  }, { cityName: "Austin" });
  assert.match(
    fallbackWithLocation,
    /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=H-E-B\+Supermarket%2C\+South\+Congress\+Ave%2C\+Austin"/,
  );
  assert.match(fallbackWithLocation, />Ver no mapa ↗<\/a>/);
});

test("lodging appears as separate check-in and check-out events with their own times", () => {
  const lodging = {
    category: "lodging",
    title: "Chisos Mountains Lodge",
    plannedOn: "2026-11-05",
    plannedTime: "15:00",
    endsOn: "2026-11-07",
    endsTime: "11:00",
    locationName: "Chisos Mountains Lodge",
    address: "Big Bend National Park, Texas, Estados Unidos",
    mapUrl: "https://www.google.com/maps/search/?api=1&query=Chisos+Mountains+Lodge",
    details: "Check-in às 15h; Check-out às 11h",
  };
  const checkIn = renderCard(lodging, { cityName: "Big Bend", dateOnly: "2026-11-05" });
  const checkOut = renderCard(lodging, { cityName: "Big Bend", dateOnly: "2026-11-07" });

  assert.match(checkIn, /<time dateTime="15:00">15:00<\/time>/);
  assert.match(checkIn, /itinerary-lodging-role check-in">Check-in<\/span>/);
  assert.match(checkOut, /<time dateTime="11:00">11:00<\/time>/);
  assert.match(checkOut, /itinerary-lodging-role check-out">Check-out<\/span>/);
  assert.match(checkIn, />Traçar rota ↗<\/a>/);
  assert.doesNotMatch(checkIn, /Check-in às 15h; Check-out às 11h/);
});

test("keeps edit actions permission-aware and represents missing time accessibly", () => {
  const editable = renderCard({ plannedTime: "" }, { dateOnly: "2026-11-05", canEdit: true });
  const viewer = renderCard({ plannedTime: "" }, { dateOnly: "2026-11-05", canEdit: false });

  assert.match(editable, /aria-label="Editar Santa Elena Canyon"/);
  assert.match(editable, /class="itinerary-item-time-empty">—<\/span>/);
  assert.doesNotMatch(viewer, /<button/);
  assert.doesNotMatch(viewer, /aria-label="Editar Santa Elena Canyon"/);
});

test("options suppress legacy visit times and offer scheduling only to editors", () => {
  const html = renderCard({ status: "idea", plannedTime: "16:30" }, { onPlan: () => {} });
  assert.doesNotMatch(html, /<time/);
  assert.match(html, /Incluir no roteiro/);
  assert.match(html, />Opção</);
  const readOnly = renderCard({ status: "idea" }, { canEdit: false, onPlan: () => {} });
  assert.doesNotMatch(readOnly, /Incluir no roteiro/);
});

test("important fuel alerts render independently from ordinary notes without exposing storage markup", () => {
  const html = renderCard({ details: "> [!IMPORTANT]\n> Abastecimento obrigatório antes do parque.\n\nBanheiro e lanches." });
  assert.match(html, /itinerary-important-note/);
  assert.match(html, /Abastecimento obrigatório antes do parque/);
  assert.match(html, /Banheiro e lanches/);
  assert.doesNotMatch(html, /\[!IMPORTANT\]/);
});

test("renders semantic Fuel, Plane and Car icons and labels for travel and fuel stops", () => {
  const fuelStop = renderCard({
    category: "transport",
    title: "Pilot Travel Center #1006 — Junction",
    details: "Parada para abastecimento opcional e café.",
  });
  assert.match(fuelStop, /tone-fuel/);
  assert.match(fuelStop, />Abastecimento<\/span>/);

  const flight = renderCard({
    category: "transport",
    title: "Pouso no Aeroporto AUS",
    details: "Voo United com chegada às 14h.",
  });
  assert.match(flight, /tone-flight/);
  assert.match(flight, />Voo<\/span>/);

  const roadCar = renderCard({
    category: "transport",
    title: "Retirada do carro na Avis",
    details: "Toyota Camry para a estrada.",
  });
  assert.match(roadCar, /tone-car/);
  assert.match(roadCar, />Carro \/ Estrada<\/span>/);
});

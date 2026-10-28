import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function transpileTsx(code) {
  return ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
}

let activeHookOverrides = null;

const testReact = {
  ...React,
  useState(initial) {
    if (activeHookOverrides) {
      activeHookOverrides.callIndex = (activeHookOverrides.callIndex || 0) + 1;
      const idx = activeHookOverrides.callIndex;
      // In ItineraryDialog:
      // Call 1: busy (boolean)
      // Call 2: error (string)
      // Call 3: confirmDelete (boolean)
      if (idx === 1 && activeHookOverrides.busy !== undefined) {
        return [activeHookOverrides.busy, () => {}];
      }
      if (idx === 2 && activeHookOverrides.error !== undefined) {
        return [activeHookOverrides.error, () => {}];
      }
      if (idx === 3 && activeHookOverrides.confirmDelete !== undefined) {
        return [activeHookOverrides.confirmDelete, () => {}];
      }
    }
    // This test shim intentionally delegates to React after checking fixture overrides.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return React.useState(initial);
  },
};

async function loadItineraryDialogModule() {
  const [datesMod, timeMod, validationMod, itineraryMod, sessionDraftMod, lucideMod, mapsMod] =
    await Promise.all([
      import("../lib/dates.ts"),
      import("../lib/time.ts"),
      import("../lib/validation.ts"),
      import("../lib/itinerary.ts"),
      import("../lib/session-form-draft.ts"),
      import("lucide-react"),
      import("../lib/maps.ts"),
    ]);

  // Transpile DateField
  const dateFieldSrc = await readFile(path.resolve("./lib/date-field.tsx"), "utf8");
  const dateFieldJs = transpileTsx(dateFieldSrc);
  const dateFieldMod = { exports: {} };
  new Function("React", "require", "exports", "module", dateFieldJs)(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/dates") return datesMod;
      throw new Error(`Unknown require in date-field: ${id}`);
    },
    dateFieldMod.exports,
    dateFieldMod,
  );

  // Transpile SelectField
  const selectFieldSrc = await readFile(path.resolve("./lib/select-field.tsx"), "utf8");
  const selectFieldJs = transpileTsx(selectFieldSrc);
  const selectFieldMod = { exports: {} };
  new Function("React", "require", "exports", "module", selectFieldJs)(
    React,
    (id) => {
      if (id === "react") return React;
      throw new Error(`Unknown require in select-field: ${id}`);
    },
    selectFieldMod.exports,
    selectFieldMod,
  );

  // Transpile TimeField
  const timeFieldSrc = await readFile(path.resolve("./lib/time-field.tsx"), "utf8");
  const timeFieldJs = transpileTsx(timeFieldSrc);
  const timeFieldMod = { exports: {} };
  new Function("React", "require", "exports", "module", timeFieldJs)(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/time") return timeMod;
      throw new Error(`Unknown require in time-field: ${id}`);
    },
    timeFieldMod.exports,
    timeFieldMod,
  );

  // Transpile LodgingImportForm
  const importFormSrc = await readFile(path.resolve("./features/itinerary/import-form.tsx"), "utf8");
  const importFormJs = transpileTsx(importFormSrc);
  const importFormMod = { exports: {} };
  new Function("React", "require", "exports", "module", importFormJs)(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/dates") return datesMod;
      throw new Error(`Unknown require in import-form: ${id}`);
    },
    importFormMod.exports,
    importFormMod,
  );

  // Transpile ItemCard (for itineraryCategoryIcons)
  const itemCardSrc = await readFile(path.resolve("./features/itinerary/item-card.tsx"), "utf8");
  const itemCardJs = transpileTsx(itemCardSrc);
  const itemCardMod = { exports: {} };
  new Function("React", "require", "exports", "module", itemCardJs)(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "lucide-react") return lucideMod;
      if (id === "@/lib/itinerary") return itineraryMod;
      if (id === "@/lib/maps") return mapsMod;
      throw new Error(`Unknown require in item-card: ${id}`);
    },
    itemCardMod.exports,
    itemCardMod,
  );

  // Transpile Dialog
  const dialogSrc = await readFile(path.resolve("./features/itinerary/dialog.tsx"), "utf8");
  const dialogJs = transpileTsx(dialogSrc);
  const dialogMod = { exports: {} };
  new Function("React", "require", "exports", "module", dialogJs)(
    testReact,
    (id) => {
      if (id === "react") return testReact;
      if (id === "@/features/itinerary/import-form") return importFormMod.exports;
      if (id === "@/features/itinerary/item-card") return itemCardMod.exports;
      if (id === "@/features/itinerary/tags") return { TagPicker: () => null };
      if (id === "@/lib/date-field") return dateFieldMod.exports;
      if (id === "@/lib/select-field") return selectFieldMod.exports;
      if (id === "@/lib/time-field") return timeFieldMod.exports;
      if (id === "@/lib/dates") return datesMod;
      if (id === "@/lib/validation") return validationMod;
      if (id === "@/lib/use-dialog-focus") return { useDialogFocus: () => {} };
      if (id === "@/lib/session-form-draft") return sessionDraftMod;
      if (id === "@/lib/itinerary") return itineraryMod;
      throw new Error(`Unknown require in dialog loader: ${id}`);
    },
    dialogMod.exports,
    dialogMod,
  );

  return {
    ...dialogMod.exports,
    dialogSource: dialogSrc,
  };
}

const {
  ItineraryDialog,
  categoryOptions,
  statusOptions,
  priorityOptions,
  locationPrecisionOptions,
  dialogSource,
} = await loadItineraryDialogModule();

function renderDialog(props, hookOverrides = null) {
  activeHookOverrides = hookOverrides ? { ...hookOverrides, callIndex: 0 } : null;
  try {
    return renderToStaticMarkup(React.createElement(ItineraryDialog, props));
  } finally {
    activeHookOverrides = null;
  }
}

const sampleTrip = {
  id: "trip-test-1",
  title: "Viagem Texas 2026",
  startsOn: "2026-11-01",
  endsOn: "2026-11-20",
  canEdit: true,
};

const sampleStop = {
  id: "stop-test-1",
  tripId: "trip-test-1",
  cityName: "Austin",
  region: "Texas",
  country: "Estados Unidos",
  startsOn: "2026-11-02",
  endsOn: "2026-11-07",
  notes: "Base em Downtown",
  sourceBookingId: null,
  position: 0,
  canEdit: true,
  items: [
    {
      id: "item-test-1",
      stopId: "stop-test-1",
      category: "attraction",
      title: "Barton Springs Pool",
      plannedOn: "2026-11-03",
      plannedTime: "14:00",
      endsOn: "",
      endsTime: "",
      sourceBookingId: null,
      locationName: "Zilker Park",
      address: "2201 Barton Springs Rd",
      mapUrl: "https://maps.google.com/?q=Barton+Springs",
      locationPrecision: "exact",
      locationSource: "Google Maps",
      externalUrl: "https://austintexas.gov/bartonspringspool",
      details: "Piscina natural de água de nascente.",
      status: "planned",
      durationMinutes: 120,
      travelMinutes: 20,
      priority: "high",
      position: 0,
    },
  ],
};

const defaultProps = {
  draftOwnerId: "user-test-1",
  close: () => {},
  saveStop: async () => {},
  saveItem: async () => {},
  importStops: async () => {},
  deleteStop: async () => {},
  deleteItem: async () => {},
};

test("dialog.tsx has 'use client' directive and exports ItineraryDialog and options", () => {
  assert.equal(typeof ItineraryDialog, "function");
  assert.match(dialogSource, /^"use client";/);
  assert.ok(Array.isArray(categoryOptions), "categoryOptions should be an array");
  assert.equal(categoryOptions.length, 9);
  assert.ok(Array.isArray(statusOptions), "statusOptions should be an array");
  assert.equal(statusOptions.length, 4);
  assert.ok(Array.isArray(priorityOptions), "priorityOptions should be an array");
  assert.equal(priorityOptions.length, 3);
  assert.ok(Array.isArray(locationPrecisionOptions), "locationPrecisionOptions should be an array");
  assert.equal(locationPrecisionOptions.length, 3);
});

test("renders stop creation mode with initial fields, placeholder, and action buttons", () => {
  const html = renderDialog({
    ...defaultProps,
    dialog: { kind: "stop", trip: sampleTrip },
  });

  assert.match(html, /<h2 id="itinerary-modal-title">Adicionar cidade<\/h2>/);
  assert.match(html, /PLANEJE SEM PRESSA/);
  assert.match(html, /Cidade ou etapa/);
  assert.match(html, /placeholder="Ex\.: Austin"[^>]*data-dialog-initial-focus/);
  assert.match(html, /placeholder="Ex\.: Texas"/);
  assert.match(html, /placeholder="Ex\.: Estados Unidos"/);
  assert.match(html, /aria-label="Chegada à cidade"/);
  assert.match(html, /aria-label="Saída da cidade"/);
  assert.match(html, /placeholder="Bairro-base, deslocamento, contexto da etapa…"/);
  assert.match(html, /<button class="primary-button"[^>]*>Salvar cidade<\/button>/);
  assert.match(html, /<button type="button" class="secondary-button"[^>]*>Cancelar<\/button>/);
  assert.doesNotMatch(html, /Excluir cidade/);
  assert.doesNotMatch(html, /Confirmar exclusão/);
});

test("renders stop edit mode with pre-filled fields and delete button", () => {
  const html = renderDialog({
    ...defaultProps,
    dialog: { kind: "stop", trip: sampleTrip, stop: sampleStop },
  });

  assert.match(html, /<h2 id="itinerary-modal-title">Editar cidade<\/h2>/);
  assert.match(html, /value="Austin"/);
  assert.match(html, /value="Texas"/);
  assert.match(html, /value="Estados Unidos"/);
  assert.match(html, />Base em Downtown<\/textarea>/);
  assert.match(html, /<button type="button" class="danger-link-button"[^>]*>Excluir cidade<\/button>/);
  assert.match(html, /<button class="primary-button"[^>]*>Salvar cidade<\/button>/);
});

test("renders stop delete confirmation with item count", () => {
  const html = renderDialog(
    {
      ...defaultProps,
      dialog: { kind: "stop", trip: sampleTrip, stop: sampleStop },
    },
    { confirmDelete: true },
  );

  assert.match(html, /<button type="button" class="danger-button"[^>]*>Confirmar exclusão \(1 atividades\)<\/button>/);
});

test("renders item creation mode with category selector, initial focus, and planning fields", () => {
  const html = renderDialog({
    ...defaultProps,
    dialog: { kind: "item", trip: sampleTrip, stop: sampleStop },
  });

  assert.match(html, /<h2 id="itinerary-modal-title">Adicionar atividade<\/h2>/);
  assert.match(html, /PLANEJE SEM PRESSA/);
  assert.match(html, /O que fazer em Austin/);
  assert.match(html, /aria-label="Categoria da atividade"/);
  assert.match(html, /data-dialog-initial-focus/);
  assert.match(html, /aria-label="Data planejada"/);
  assert.doesNotMatch(html, /aria-label="Horário planejado"/);
  assert.match(html, /Guardar como opção/);
  assert.match(html, /Aviso importante/);
  assert.match(html, /aria-label="Status da atividade"/);
  assert.match(html, /aria-label="Prioridade da atividade"/);
  assert.match(html, /Duração estimada \(min\)/);
  assert.match(html, /Deslocamento antes \(min\)/);
  assert.match(html, /Localização e links/);
  assert.match(html, /placeholder="Ex\.: South Congress"/);
  assert.match(html, /placeholder="Rua, número, bairro…"/);
  assert.match(html, /placeholder="https:\/\/maps\.google\.com\/…"/);
  assert.match(html, /aria-label="Precisão da localização"/);
  assert.match(html, /placeholder="Ex\.: Google Maps, comprovante, site oficial"/);
  assert.match(html, /<button class="primary-button"[^>]*>Adicionar atividade<\/button>/);
  assert.doesNotMatch(html, /Excluir atividade/);
});

test("renders item edit mode with populated values, save changes label, and delete button", () => {
  const html = renderDialog({
    ...defaultProps,
    dialog: {
      kind: "item",
      trip: sampleTrip,
      stop: sampleStop,
      item: sampleStop.items[0],
    },
  });

  assert.match(html, /<h2 id="itinerary-modal-title">Editar atividade<\/h2>/);
  assert.match(html, /value="Barton Springs Pool"/);
  assert.match(html, /value="Zilker Park"/);
  assert.match(html, /value="2201 Barton Springs Rd"/);
  assert.match(html, /value="https:\/\/maps\.google\.com\/\?q=Barton\+Springs"/);
  assert.match(html, /value="https:\/\/austintexas\.gov\/bartonspringspool"/);
  assert.match(html, /value="Google Maps"/);
  assert.match(html, /value="120"/);
  assert.match(html, /value="20"/);
  assert.match(html, />Piscina natural de água de nascente\.<\/textarea>/);
  assert.match(html, /<button class="primary-button"[^>]*>Salvar alterações<\/button>/);
  assert.match(html, /<button type="button" class="danger-link-button"[^>]*>Excluir atividade<\/button>/);
});

test("renders item delete confirmation state", () => {
  const html = renderDialog(
    {
      ...defaultProps,
      dialog: {
        kind: "item",
        trip: sampleTrip,
        stop: sampleStop,
        item: sampleStop.items[0],
      },
    },
    { confirmDelete: true },
  );

  assert.match(html, /<button type="button" class="danger-button"[^>]*>Confirmar exclusão<\/button>/);
});

test("renders lodging category specific fields (check-in and check-out dates and times)", () => {
  const lodgingItem = {
    ...sampleStop.items[0],
    id: "item-lodging-1",
    category: "lodging",
    title: "Hotel Van Zandt",
    plannedOn: "2026-11-02",
    plannedTime: "15:00",
    endsOn: "2026-11-07",
    endsTime: "11:00",
  };

  const html = renderDialog({
    ...defaultProps,
    dialog: {
      kind: "item",
      trip: sampleTrip,
      stop: sampleStop,
      item: lodgingItem,
    },
  });

  assert.match(html, /Check-in \(data\)/);
  assert.match(html, /Horário de check-in/);
  assert.match(html, /Check-out \(data\)/);
  assert.match(html, /Horário de check-out/);
  assert.match(html, /aria-label="Data de check-out"/);
  assert.match(html, /aria-label="Horário de check-out"/);
});

test("renders import mode with LodgingImportForm and eyebrow badge", () => {
  const html = renderDialog({
    ...defaultProps,
    dialog: {
      kind: "import",
      trip: sampleTrip,
      lodgings: [
        {
          id: "lodging-1",
          title: "Hotel Austin Downtown",
          startsOn: "2026-11-02",
          endsOn: "2026-11-07",
          provider: "Booking.com",
          lodgingName: "Hotel Austin Downtown",
          lodgingType: "Hotel",
          lodgingAddress: "Rainey St, Austin",
          lodgingMapUrl: "https://maps.google.com/?q=Hotel+Austin",
          checkInTime: "15:00",
          checkOutTime: "11:00",
          attachmentName: "reserva.pdf",
        },
      ],
    },
  });

  assert.match(html, /<h2 id="itinerary-modal-title">Importar hospedagens<\/h2>/);
  assert.match(html, /ROTA INTELIGENTE/);
  assert.match(html, /class="app-form itinerary-import-form"/);
  assert.match(html, /Hotel Austin Downtown/);
  assert.match(html, /Rainey St, Austin/);
  assert.match(html, /reserva\.pdf/);
});

test("renders error message when error state is active in stop and item modes", () => {
  const stopHtml = renderDialog(
    {
      ...defaultProps,
      dialog: { kind: "stop", trip: sampleTrip },
    },
    { error: "O período da etapa precisa estar dentro da viagem." },
  );
  assert.match(stopHtml, /<p class="form-error">O período da etapa precisa estar dentro da viagem\.<\/p>/);

  const itemHtml = renderDialog(
    {
      ...defaultProps,
      dialog: { kind: "item", trip: sampleTrip, stop: sampleStop },
    },
    { error: "Informe a duração em minutos, usando apenas números." },
  );
  assert.match(itemHtml, /<p class="form-error">Informe a duração em minutos, usando apenas números\.<\/p>/);
});

test("disables buttons and shows saving label when busy state is active", () => {
  const stopHtml = renderDialog(
    {
      ...defaultProps,
      dialog: { kind: "stop", trip: sampleTrip, stop: sampleStop },
    },
    { busy: true },
  );
  assert.match(stopHtml, /<button class="primary-button" disabled="">Salvando…<\/button>/);
  assert.match(stopHtml, /<button type="button" class="secondary-button"[^>]*disabled="">Cancelar<\/button>/);
  assert.match(stopHtml, /<button type="button" class="danger-link-button"[^>]*disabled="">Excluir cidade<\/button>/);

  const itemHtml = renderDialog(
    {
      ...defaultProps,
      dialog: { kind: "item", trip: sampleTrip, stop: sampleStop, item: sampleStop.items[0] },
    },
    { busy: true },
  );
  assert.match(itemHtml, /<button class="primary-button" disabled="">Salvando…<\/button>/);
  assert.match(itemHtml, /<button type="button" class="secondary-button"[^>]*disabled="">Cancelar<\/button>/);
  assert.match(itemHtml, /<button type="button" class="danger-link-button"[^>]*disabled="">Excluir atividade<\/button>/);
});


test("promoting an option opens the existing item with a day, time and preserved warning", () => {
  const html = renderDialog({
    ...defaultProps,
    dialog: { kind: "item", trip: sampleTrip, stop: sampleStop, item: { ...sampleStop.items[0], status: "idea", plannedOn: "", details: "> [!IMPORTANT]\n> Abastecimento obrigatório.\n\nLevar água." }, defaultStatus: "planned", defaultPlannedOn: sampleStop.startsOn },
  });
  assert.match(html, /aria-label="Horário planejado"/);
  assert.match(html, /Abastecimento obrigatório/);
  assert.match(html, /Levar água/);
  assert.doesNotMatch(html, /\[!IMPORTANT\]/);
});

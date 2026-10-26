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

async function loadTripFormModule() {
  // 1. dates.ts
  const datesCode = await readFile(path.resolve("./lib/dates.ts"), "utf8");
  const datesJs = transpileTsx(datesCode);
  const datesMod = { exports: {} };
  const datesFn = new Function("React", "require", "exports", "module", datesJs);
  datesFn(React, (id) => {
    throw new Error(`Unknown require in dates loader: ${id}`);
  }, datesMod.exports, datesMod);

  // 2. date-range-field.tsx
  const dateRangeCode = await readFile(path.resolve("./lib/date-range-field.tsx"), "utf8");
  const dateRangeJs = transpileTsx(dateRangeCode);
  const dateRangeMod = { exports: {} };
  const dateRangeFn = new Function("React", "require", "exports", "module", dateRangeJs);
  dateRangeFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/dates") return datesMod.exports;
    throw new Error(`Unknown require in date-range-field loader: ${id}`);
  }, dateRangeMod.exports, dateRangeMod);

  // 3. select-field.tsx
  const selectFieldCode = await readFile(path.resolve("./lib/select-field.tsx"), "utf8");
  const selectFieldJs = transpileTsx(selectFieldCode);
  const selectFieldMod = { exports: {} };
  const selectFieldFn = new Function("React", "require", "exports", "module", selectFieldJs);
  selectFieldFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in select-field loader: ${id}`);
  }, selectFieldMod.exports, selectFieldMod);

  // 4. versioned-draft-notice.tsx
  const versionedNoticeCode = await readFile(path.resolve("./features/forms/versioned-draft-notice.tsx"), "utf8");
  const versionedNoticeJs = transpileTsx(versionedNoticeCode);
  const versionedNoticeMod = { exports: {} };
  const versionedNoticeFn = new Function("React", "require", "exports", "module", versionedNoticeJs);
  versionedNoticeFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in versioned-draft-notice loader: ${id}`);
  }, versionedNoticeMod.exports, versionedNoticeMod);

  // 5. trip-form.tsx
  const tripFormCode = await readFile(path.resolve("./features/trips/trip-form.tsx"), "utf8");
  const tripFormJs = transpileTsx(tripFormCode);
  const tripFormMod = { exports: {} };
  const tripFormFn = new Function("React", "require", "exports", "module", tripFormJs);
  tripFormFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/date-range-field") return dateRangeMod.exports;
    if (id === "@/lib/select-field") return selectFieldMod.exports;
    if (id === "@/features/forms/versioned-draft-notice") return versionedNoticeMod.exports;
    if (id === "@/features/trips/model") return {};
    throw new Error(`Unknown require in trip-form loader: ${id}`);
  }, tripFormMod.exports, tripFormMod);

  return {
    TripForm: tripFormMod.exports.TripForm,
    TRIP_STATUS_OPTIONS: tripFormMod.exports.TRIP_STATUS_OPTIONS,
    tripStatusLabel: tripFormMod.exports.tripStatusLabel,
    source: tripFormCode,
  };
}

const { TripForm, TRIP_STATUS_OPTIONS, tripStatusLabel, source } = await loadTripFormModule();

test("exports TripForm component and auxiliary status options and label helpers with 'use client' directive", () => {
  assert.equal(typeof TripForm, "function");
  assert.match(source, /^"use client";/);
  assert.match(source, /export function TripForm\(/);
  assert.ok(Array.isArray(TRIP_STATUS_OPTIONS));
  assert.equal(TRIP_STATUS_OPTIONS.length, 5);

  const values = TRIP_STATUS_OPTIONS.map((opt) => opt.value);
  assert.deepEqual(values, ["draft", "planning", "confirmed", "completed", "cancelled"]);

  assert.equal(typeof tripStatusLabel, "function");
  assert.equal(tripStatusLabel("planning"), "Planejando");
  assert.equal(tripStatusLabel("confirmed"), "Confirmada");
  assert.equal(tripStatusLabel("unknown"), "Planejando");
});

test("renders creation mode with initial focus, required fields, placeholders, DateRangeField, and status SelectField in SSR", () => {
  const html = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: {},
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      isEditing: false,
    }),
  );

  // Form container
  assert.match(html, /<form class="app-form"[^>]*noValidate=""[^>]*>/i);

  // Title input
  assert.match(html, /<label class="field"><span class="field-label">Nome da viagem<\/span>/);
  const titleInput = html.match(/<input[^>]*name="title"[^>]*>/)?.[0] || "";
  assert.ok(titleInput);
  assert.match(titleInput, /data-dialog-initial-focus="true"/);
  assert.match(titleInput, /class="field-control"/);
  assert.match(titleInput, /placeholder="Ex\.: Verão em Floripa"/);
  assert.match(titleInput, /minlength="2"/i);
  assert.match(titleInput, /maxlength="120"/i);
  assert.match(titleInput, /\brequired/);

  // Destination input
  assert.match(html, /<label class="field"><span class="field-label">Destino<\/span>/);
  const destInput = html.match(/<input[^>]*name="destination"[^>]*>/)?.[0] || "";
  assert.ok(destInput);
  assert.match(destInput, /class="field-control"/);
  assert.match(destInput, /placeholder="Cidade ou região"/);
  assert.match(destInput, /minlength="2"/i);
  assert.match(destInput, /maxlength="180"/i);
  assert.match(destInput, /\brequired/);

  // Description textarea
  assert.match(html, /<label class="field"><span class="field-label">Descrição \(opcional\)<\/span>/);
  const descTextarea = html.match(/<textarea[^>]*name="description"[^>]*>/)?.[0] || "";
  assert.ok(descTextarea);
  assert.match(descTextarea, /class="field-control trip-description-field"/);
  assert.match(descTextarea, /placeholder="Objetivo da viagem, observações gerais ou contexto para os viajantes"/);
  assert.match(descTextarea, /maxlength="2000"/i);

  // DateRangeField
  assert.match(html, /<span class="field-label">Período da viagem<\/span>/);
  const startHidden = html.match(/<input[^>]*name="start"[^>]*>/)?.[0] || "";
  assert.ok(startHidden);
  assert.match(startHidden, /type="hidden"/);
  assert.match(startHidden, /\brequired/);
  const endHidden = html.match(/<input[^>]*name="end"[^>]*>/)?.[0] || "";
  assert.ok(endHidden);
  assert.match(endHidden, /type="hidden"/);
  assert.match(endHidden, /\brequired/);
  assert.match(html, /aria-label="Período da viagem"/);
  assert.match(html, /<small>Saída<\/small>/);
  assert.match(html, /<small>Chegada<\/small>/);

  // Budget field
  assert.match(html, /<label class="field"><span class="field-label">Orçamento inicial \(opcional\)<\/span>/);
  assert.match(html, /<div class="input-prefix"><span>R\$<\/span><input[^>]*name="budget"[^>]*>/);
  const budgetInput = html.match(/<div class="input-prefix"><span>R\$<\/span>(<input[^>]+>)/)?.[1] || "";
  assert.match(budgetInput, /inputmode="decimal"/i);
  assert.match(budgetInput, /placeholder="0,00"/);

  // Status SelectField
  assert.match(html, /<span class="field-label">Status da viagem<\/span>/);
  const statusHidden = html.match(/<div class="select-field"><input[^>]*name="status"[^>]*>/)?.[0] || "";
  assert.ok(statusHidden);
  assert.match(statusHidden, /type="hidden"/);
  assert.match(statusHidden, /value="planning"/);
  assert.match(statusHidden, /\brequired/);
  assert.match(html, /aria-label="Status da viagem"/);
  assert.match(html, /<span class="select-field-value">Planejando<\/span>/);

  // Modal actions (Creation mode)
  assert.match(html, /<div class="modal-actions"><button type="button" class="secondary-button">Cancelar<\/button><button class="primary-button">Criar viagem<\/button><\/div>/);
  assert.doesNotMatch(html, /class="primary-button"[^>]*disabled/);
});

test("renders edit mode with prefilled draft values and 'Salvar alterações' submit button", () => {
  const html = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: {
        title: "Férias em Roma",
        destination: "Roma, Itália",
        description: "Roteiro gastronômico e histórico",
        start: "2026-10-05",
        end: "2026-10-20",
        budget: "20.000,00",
        status: "confirmed",
      },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      isEditing: true,
    }),
  );

  // Pre-filled values
  assert.match(html, /value="Férias em Roma"/);
  assert.match(html, /value="Roma, Itália"/);
  assert.match(html, />Roteiro gastronômico e histórico<\/textarea>/);
  assert.match(html, /name="start" value="2026-10-05"/);
  assert.match(html, /name="end" value="2026-10-20"/);
  assert.match(html, /name="budget"[^>]*value="20\.000,00"/);

  // Status confirmed
  assert.match(html, /name="status" value="confirmed"/);
  assert.match(html, /<span class="select-field-value">Confirmada<\/span>/);

  // Action button says "Salvar alterações"
  assert.match(html, /<button class="primary-button">Salvar alterações<\/button>/);
});

test("renders edit mode when editingTrip object is provided instead of isEditing boolean", () => {
  const sampleTrip = {
    id: "trip-42",
    title: "Mochilão Peru",
    destination: "Cusco",
    description: "",
    dates: "",
    status: "Confirmada",
    statusKey: "confirmed",
    budgetCents: 500000,
    total: 0,
    accent: "",
    startsOn: "2026-11-01",
    endsOn: "2026-11-10",
    updatedAt: "",
    travelerCount: 2,
    canEdit: true,
    isOwner: true,
  };

  const html = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: { title: "Mochilão Peru" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      editingTrip: sampleTrip,
    }),
  );

  assert.match(html, /<button class="primary-button">Salvar alterações<\/button>/);
});

test("renders VersionedDraftNotice and disables submit button when hasStaleDraft is true", () => {
  const staleDraftChanges = [
    { field: "title", savedValue: "Título Original", currentValue: "Título Rascunho" },
    { field: "destination", savedValue: "Destino A", currentValue: "Destino B" },
  ];

  const html = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: { title: "Título Rascunho", destination: "Destino B" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      hasStaleDraft: true,
      staleDraftChanges,
    }),
  );

  // Notice container
  assert.match(html, /<section class="versioned-draft-notice" role="status" aria-live="polite"/);
  assert.match(html, /Rascunho de versão anterior preservado/);
  assert.match(html, /Ver 2 diferenças campo a campo/);
  assert.match(html, /Título Original/);
  assert.match(html, /Título Rascunho/);
  assert.match(html, /Descartar rascunho anterior e continuar/);

  // Submit button is disabled
  assert.match(html, /<button class="primary-button" disabled="">Criar viagem<\/button>/);
});

test("renders form validation or submission error message when error is provided", () => {
  // With error message
  const htmlWithError = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: {},
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "O período da viagem é inválido. A data de saída não pode ser posterior à chegada.",
    }),
  );

  assert.match(
    htmlWithError,
    /<p class="form-error">O período da viagem é inválido\. A data de saída não pode ser posterior à chegada\.<\/p>/,
  );

  // Without error message
  const htmlNoError = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: {},
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
    }),
  );

  assert.doesNotMatch(htmlNoError, /form-error/);
});

test("disables submit button and shows 'Salvando…' when busy=true", () => {
  const html = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: {},
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: true,
      error: null,
      isEditing: false,
    }),
  );

  assert.match(html, /<button class="primary-button" disabled="">Salvando…<\/button>/);
});

test("SSR execution guarantees: callbacks are not invoked during server rendering and are wired in source", () => {
  let draftChangeCount = 0;
  let submitCount = 0;
  let cancelCount = 0;
  let acknowledgeCount = 0;

  const html = renderToStaticMarkup(
    React.createElement(TripForm, {
      draft: { title: "Floripa", destination: "Florianópolis" },
      onDraftChange: () => { draftChangeCount++; },
      onSubmit: () => { submitCount++; },
      onCancel: () => { cancelCount++; },
      onAcknowledgeStaleDraft: () => { acknowledgeCount++; },
      busy: false,
      hasStaleDraft: true,
      staleDraftChanges: [],
    }),
  );

  assert.ok(html.length > 0);
  assert.equal(draftChangeCount, 0, "onDraftChange must not be called during SSR");
  assert.equal(submitCount, 0, "onSubmit must not be called during SSR");
  assert.equal(cancelCount, 0, "onCancel must not be called during SSR");
  assert.equal(acknowledgeCount, 0, "onAcknowledgeStaleDraft must not be called during SSR");

  // Wiring assertions
  assert.match(source, /onSubmit=\{onSubmit\}/);
  assert.match(source, /onClick=\{onCancel\}/);
  assert.match(source, /onAcknowledge=\{onAcknowledgeStaleDraft/);
  assert.match(source, /onChange=\{\(event\) => onDraftChange\("title", event\.target\.value\)\}/);
  assert.match(source, /onChange=\{\(event\) => onDraftChange\("destination", event\.target\.value\)\}/);
});

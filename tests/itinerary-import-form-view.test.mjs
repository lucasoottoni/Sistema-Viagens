import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { formatShortDate } from "../lib/dates.ts";

function transpileTsx(code) {
  return ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
}

async function loadLodgingImportFormModule() {
  const datesMod = await import("../lib/dates.ts");

  const filePath = path.resolve("./features/itinerary/import-form.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/dates") return datesMod;
      throw new Error(`Unknown require in import-form loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );

  return { LodgingImportForm: moduleObj.exports.LodgingImportForm, source: code };
}

const { LodgingImportForm, source } = await loadLodgingImportFormModule();

function createSampleRow(overrides = {}) {
  return {
    sourceBookingId: "booking-101",
    cityName: "Gramado",
    startsOn: "2026-10-15",
    endsOn: "2026-10-20",
    provider: "Booking.com",
    lodgingName: "Hotel Ritta Höppner",
    lodgingType: "Hotel",
    lodgingAddress: "R. Pedro Candiago, 305",
    lodgingMapUrl: "https://maps.google.com/?q=hotel+ritta+hoppner",
    checkInTime: "14:00",
    checkOutTime: "11:00",
    attachmentName: "reserva-ritta.pdf",
    selected: true,
    ...overrides,
  };
}

function createInertHandlers() {
  let setRowsCalled = false;
  let closeCalled = false;
  let submitCalled = false;

  return {
    setRows: () => {
      setRowsCalled = true;
    },
    close: () => {
      closeCalled = true;
    },
    onSubmit: () => {
      submitCalled = true;
    },
    verifyNotCalled: () => {
      assert.equal(setRowsCalled, false, "setRows should not be called during SSR");
      assert.equal(closeCalled, false, "close should not be called during SSR");
      assert.equal(submitCalled, false, "onSubmit should not be called during SSR");
    },
  };
}

test("exports LodgingImportForm with 'use client' directive", () => {
  assert.equal(typeof LodgingImportForm, "function");
  assert.match(source, /^"use client";/);
  assert.match(source, /export function LodgingImportForm\(/);
});

test("renders empty state when rows is empty array with intro banner, 0 count and enabled buttons", () => {
  const handlers = createInertHandlers();
  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  handlers.verifyNotCalled();

  // Root form
  assert.match(html, /<form class="app-form itinerary-import-form">/);

  // Intro banner
  assert.match(html, /<div class="itinerary-import-intro">/);
  assert.match(html, /<span aria-hidden="true">⌂<\/span>/);
  assert.match(html, /<strong>Cada hospedagem entra no roteiro\.<\/strong>/);
  assert.match(
    html,
    /<p>Hospedagens da mesma cidade ficam na mesma etapa, cada uma com check-in, check-out e rota próprios\.<\/p>/,
  );

  // Empty list container
  assert.match(html, /<div class="itinerary-import-list"><\/div>/);
  assert.doesNotMatch(html, /<article/);

  // No error paragraph
  assert.doesNotMatch(html, /class="form-error"/);

  // Modal actions: buttons enabled, plural label with 0
  assert.match(html, /<button type="button" class="secondary-button">Cancelar<\/button>/);
  assert.match(html, /<button class="primary-button">Importar 0 hospedagens<\/button>/);
});

test("renders populated rows with city, accommodation details, map link and stay period", () => {
  const handlers = createInertHandlers();
  const row1 = createSampleRow({
    sourceBookingId: "booking-1",
    cityName: "Gramado",
    lodgingName: "Hotel Ritta Höppner",
    lodgingType: "Hotel",
    lodgingAddress: "R. Pedro Candiago, 305",
    lodgingMapUrl: "https://maps.google.com/?q=hotel+ritta+hoppner",
    attachmentName: "voucher-gramado.pdf",
    startsOn: "2026-10-15",
    endsOn: "2026-10-20",
    checkInTime: "14:00",
    checkOutTime: "11:00",
    selected: true,
  });

  const row2 = createSampleRow({
    sourceBookingId: "booking-2",
    cityName: "Canela",
    lodgingName: "Pousada Don Ramon",
    lodgingType: "Pousada",
    lodgingAddress: "",
    lodgingMapUrl: "",
    attachmentName: "",
    startsOn: "2026-10-20",
    endsOn: "2026-10-23",
    checkInTime: "15:00",
    checkOutTime: "12:00",
    selected: false,
  });

  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [row1, row2],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  handlers.verifyNotCalled();

  // Row 1: selected article class
  assert.match(html, /<article class="itinerary-import-row selected">/);
  // Row 1: checked checkbox with checkmark decorative span
  assert.match(html, /<input type="checkbox" checked=""\/>/);
  assert.match(html, /<span aria-hidden="true">✓<\/span>/);

  // Row 1: city field is enabled (not disabled) because selected is true
  assert.match(html, /<span class="field-label">Cidade<\/span><input class="field-control" value="Gramado"\/>/);

  // Row 1: lodging details
  assert.match(html, /<strong>Hotel Ritta Höppner<\/strong>/);
  assert.match(html, /<span>Hotel<\/span>/);
  assert.match(html, /<small>R\. Pedro Candiago, 305<\/small>/);
  assert.match(html, /<small>Comprovante: voucher-gramado\.pdf<\/small>/);

  // Row 1: safe external map link
  assert.match(
    html,
    /<a href="https:\/\/maps\.google\.com\/\?q=hotel\+ritta\+hoppner" target="_blank" rel="noopener noreferrer">Abrir localização ↗<\/a>/,
  );

  // Row 1: dates with formatted short dates, arrow separator and checkin/checkout times
  const formattedStart1 = formatShortDate(row1.startsOn);
  const formattedEnd1 = formatShortDate(row1.endsOn);
  assert.match(html, new RegExp(`<span>${formattedStart1}<\\/span><b>→<\\/b><span>${formattedEnd1}<\\/span>`));
  assert.match(html, /<small>in 14:00 · out 11:00<\/small>/);

  // Row 2: not selected class
  assert.match(html, /<article class="itinerary-import-row ">/);
  // Row 2: city field is disabled because selected is false
  assert.match(html, /<span class="field-label">Cidade<\/span><input class="field-control" disabled="" value="Canela"\/>/);
  // Row 2: lodging details
  assert.match(html, /<strong>Pousada Don Ramon<\/strong>/);
  assert.match(html, /<span>Pousada<\/span>/);
  // Row 2: no address, voucher or map link rendered (lodging details closes directly after span)
  assert.match(html, /<strong>Pousada Don Ramon<\/strong><span>Pousada<\/span><\/div>/);
  const voucherMatches = html.match(/Comprovante:/g);
  assert.equal(voucherMatches?.length, 1, "Comprovante should only appear for row 1");

  // Primary button reflects selectedCount = 1 (singular form)
  assert.match(html, /<button class="primary-button">Importar 1 hospedagem<\/button>/);
});

test("formats button label correctly for singular and plural selected counts", () => {
  const handlers = createInertHandlers();

  // 1 selected -> "Importar 1 hospedagem"
  const htmlOne = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [createSampleRow({ sourceBookingId: "b-1", selected: true })],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );
  assert.match(htmlOne, /<button class="primary-button">Importar 1 hospedagem<\/button>/);

  // 2 selected -> "Importar 2 hospedagens"
  const htmlTwo = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [
        createSampleRow({ sourceBookingId: "b-1", selected: true }),
        createSampleRow({ sourceBookingId: "b-2", selected: true }),
      ],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );
  assert.match(htmlTwo, /<button class="primary-button">Importar 2 hospedagens<\/button>/);
});

test("falls back to cityName when lodgingName is blank and provider or default for lodgingType", () => {
  const handlers = createInertHandlers();

  // Test fallback 1: lodgingName blank -> cityName; lodgingType blank -> provider
  const rowWithProvider = createSampleRow({
    sourceBookingId: "b-fallback-1",
    cityName: "Bento Gonçalves",
    lodgingName: "",
    lodgingType: "",
    provider: "Airbnb",
  });

  const html1 = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [rowWithProvider],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  assert.match(html1, /<strong>Bento Gonçalves<\/strong>/);
  assert.match(html1, /<span>Airbnb<\/span>/);

  // Test fallback 2: lodgingName, lodgingType, and provider all blank -> fallback to "Hospedagem"
  const rowDefault = createSampleRow({
    sourceBookingId: "b-fallback-2",
    cityName: "Caxias do Sul",
    lodgingName: "",
    lodgingType: "",
    provider: "",
  });

  const html2 = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [rowDefault],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  assert.match(html2, /<strong>Caxias do Sul<\/strong>/);
  assert.match(html2, /<span>Hospedagem<\/span>/);
});

test("disables checkbox and displays informative message when reservation period is missing", () => {
  const handlers = createInertHandlers();

  const rowMissingDates = createSampleRow({
    sourceBookingId: "b-no-dates",
    cityName: "Porto Alegre",
    startsOn: "",
    endsOn: "",
    selected: false,
  });

  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [rowMissingDates],
      setRows: handlers.setRows,
      busy: false,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  // Checkbox must be disabled when startsOn or endsOn is missing
  assert.match(html, /<input type="checkbox" disabled=""\/>/);

  // Dates section shows warning message instead of dates and times
  assert.match(
    html,
    /<small>Sem data na reserva — complete o período em Custos antes de importar\.<\/small>/,
  );
  assert.doesNotMatch(html, /in 14:00/);
});

test("disables cancel and submit buttons and displays 'Importando…' label in busy state", () => {
  const handlers = createInertHandlers();

  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [createSampleRow({ selected: true })],
      setRows: handlers.setRows,
      busy: true,
      error: "",
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  handlers.verifyNotCalled();

  // Cancel button disabled
  assert.match(html, /<button type="button" class="secondary-button" disabled="">Cancelar<\/button>/);

  // Submit button disabled with busy text
  assert.match(html, /<button class="primary-button" disabled="">Importando…<\/button>/);
  assert.doesNotMatch(html, /Importar 1 hospedagem/);
});

test("renders error message in form-error paragraph when error prop is provided", () => {
  const handlers = createInertHandlers();
  const errorMessage = "Não foi possível importar as hospedagens selecionadas.";

  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [],
      setRows: handlers.setRows,
      busy: false,
      error: errorMessage,
      close: handlers.close,
      onSubmit: handlers.onSubmit,
    }),
  );

  assert.match(
    html,
    /<p class="form-error">Não foi possível importar as hospedagens selecionadas\.<\/p>/,
  );
});

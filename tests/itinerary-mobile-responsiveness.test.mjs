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

const { LodgingImportForm } = await loadLodgingImportFormModule();
const cssContent = await readFile(path.resolve("./app/globals.css"), "utf8");

function createSampleRow(overrides = {}) {
  return {
    sourceBookingId: "booking-sample-1",
    cityName: "Florianópolis",
    startsOn: "2026-11-01",
    endsOn: "2026-11-07",
    provider: "Airbnb",
    lodgingName: "Pousada Mar de Dentro",
    lodgingType: "Pousada",
    lodgingAddress: "Rua das Gaivotas, 100",
    lodgingMapUrl: "https://maps.google.com/?q=pousada+mar",
    checkInTime: "14:00",
    checkOutTime: "11:00",
    attachmentName: "reserva.pdf",
    selected: true,
    ...overrides,
  };
}

function extractMediaQuery(css, mediaRule) {
  const mediaIndex = css.indexOf(mediaRule);
  if (mediaIndex === -1) return "";
  let openBraceIndex = css.indexOf("{", mediaIndex);
  if (openBraceIndex === -1) return "";
  let depth = 1;
  let cursor = openBraceIndex + 1;
  while (cursor < css.length && depth > 0) {
    if (css[cursor] === "{") depth++;
    else if (css[cursor] === "}") depth--;
    cursor++;
  }
  return css.slice(openBraceIndex + 1, cursor - 1);
}

const mobileCss720 = extractMediaQuery(cssContent, "@media (max-width: 720px)");

// --- Test Suite: LodgingImportForm Component Rendering ---

test("LodgingImportForm renders dates container with has-no-dates class when reservation dates are missing", () => {
  const rowNoDates = createSampleRow({
    sourceBookingId: "row-no-dates",
    startsOn: "",
    endsOn: "",
    selected: false,
  });

  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [rowNoDates],
      setRows: () => {},
      busy: false,
      error: "",
      close: () => {},
      onSubmit: () => {},
    }),
  );

  // Must render container with has-no-dates modifier to allow flexible wrapping
  assert.match(
    html,
    /class="itinerary-import-dates has-no-dates"/,
    "Dates container should contain 'has-no-dates' modifier when dates are missing",
  );

  // Must render the informative warning text in small element
  assert.match(
    html,
    /<small>Sem data na reserva — complete o período em Custos antes de importar\.<\/small>/,
    "Must preserve the warning text message inside <small>",
  );

  // Must disable the checkbox for invalid row
  assert.match(html, /<input type="checkbox" disabled=""\/>/);
});

test("LodgingImportForm renders dates container without has-no-dates class when dates are valid", () => {
  const rowWithDates = createSampleRow({
    sourceBookingId: "row-with-dates",
    startsOn: "2026-10-15",
    endsOn: "2026-10-20",
    selected: true,
  });

  const html = renderToStaticMarkup(
    React.createElement(LodgingImportForm, {
      rows: [rowWithDates],
      setRows: () => {},
      busy: false,
      error: "",
      close: () => {},
      onSubmit: () => {},
    }),
  );

  // When dates are present, container should have clean itinerary-import-dates class
  assert.match(html, /class="itinerary-import-dates"/);
  assert.doesNotMatch(html, /has-no-dates/);
  assert.match(html, /<span>15 de out<\/span><b>→<\/b><span>20 de out<\/span>/);
});

// --- Test Suite: CSS Responsiveness & Overflow Prevention for Narrow Screens ---

test("globals.css configures .itinerary-import-dates and small to wrap text and prevent overflow", () => {
  // Base rule for .itinerary-import-dates should declare min-width: 0
  assert.match(
    cssContent,
    /\.itinerary-import-dates\s*\{[^}]*min-width:\s*0/s,
    ".itinerary-import-dates base rule must include 'min-width: 0' to avoid flex-item overflow",
  );

  // .itinerary-import-dates.has-no-dates must set white-space: normal
  assert.match(
    cssContent,
    /\.itinerary-import-dates\.has-no-dates[^\{]*\{[^}]*white-space:\s*normal/s,
    ".itinerary-import-dates.has-no-dates must specify white-space: normal",
  );

  // .itinerary-import-dates small must have white-space: normal and overflow-wrap
  assert.match(
    cssContent,
    /\.itinerary-import-dates\s+small\s*\{[^}]*white-space:\s*normal/s,
    ".itinerary-import-dates small must specify white-space: normal",
  );
  assert.match(
    cssContent,
    /\.itinerary-import-dates\s+small\s*\{[^}]*overflow-wrap:\s*anywhere/s,
    ".itinerary-import-dates small must specify overflow-wrap: anywhere",
  );
});

test("globals.css mobile media query (@media max-width: 720px) forces .itinerary-import-dates to wrap", () => {
  assert.ok(mobileCss720.length > 0, "mobile media query (max-width: 720px) should exist");

  // Under mobile, .itinerary-import-dates must wrap and span column 2
  assert.match(
    mobileCss720,
    /\.itinerary-import-dates\s*\{[^}]*grid-column:\s*2/s,
    "Mobile .itinerary-import-dates must have grid-column: 2",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-import-dates\s*\{[^}]*white-space:\s*normal/s,
    "Mobile .itinerary-import-dates must have white-space: normal",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-import-dates\s*\{[^}]*flex-wrap:\s*wrap/s,
    "Mobile .itinerary-import-dates must have flex-wrap: wrap",
  );
});

// --- Test Suite: Mobile Touch Targets (~44px) ---

test("globals.css mobile media query expands .itinerary-action-chip touch target to at least 44px", () => {
  assert.match(
    mobileCss720,
    /\.itinerary-action-chip\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-action-chip in mobile must have min-height: 44px",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-action-chip\s*\{[^}]*display:\s*inline-flex/s,
    ".itinerary-action-chip in mobile must have display: inline-flex",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-action-chip::before\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-action-chip::before pseudo-element should guarantee 44px touch area",
  );
});

test("globals.css mobile media query expands .itinerary-day-add touch target to at least 44px", () => {
  assert.match(
    mobileCss720,
    /\.itinerary-day-add\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-day-add in mobile must have min-height: 44px",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-day-add\s*\{[^}]*display:\s*inline-flex/s,
    ".itinerary-day-add in mobile must have display: inline-flex",
  );
});

test("globals.css mobile media query protects additional itinerary controls with ~44px touch targets", () => {
  // Empty day add button
  assert.match(
    mobileCss720,
    /\.itinerary-day-empty\s+button\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-day-empty button in mobile must have min-height: 44px",
  );

  // View switch and agenda order buttons
  assert.match(
    mobileCss720,
    /\.itinerary-view-switch\s+button\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-view-switch button in mobile must have min-height: 44px",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-agenda-order\s+button\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-agenda-order button in mobile must have min-height: 44px",
  );

  // Checkbox hit target in import modal
  assert.match(
    mobileCss720,
    /\.itinerary-import-check\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-import-check in mobile must have min-height: 44px",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-import-check\s*\{[^}]*min-width:\s*44px/s,
    ".itinerary-import-check in mobile must have min-width: 44px",
  );

  // Agenda filter selects hit target
  assert.match(
    mobileCss720,
    /\.itinerary-agenda-filter\s+select\s*\{[^}]*min-height:\s*44px/s,
    ".itinerary-agenda-filter select in mobile must have min-height: 44px",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-agenda-filter\s+select\s*\{[^}]*padding:\s*0\s+10px/s,
    ".itinerary-agenda-filter select in mobile must have comfortable padding",
  );
});

test("globals.css mobile media query prevents horizontal overflow in daily agenda header and range", () => {
  assert.match(
    mobileCss720,
    /\.itinerary-daily-range\s*\{[^}]*white-space:\s*normal/s,
    ".itinerary-daily-range in mobile must allow wrapping with white-space: normal",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-daily-range\s*\{[^}]*overflow-wrap:\s*break-word/s,
    ".itinerary-daily-range in mobile must specify overflow-wrap: break-word",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-daily-day-header\s+h4\s*\{[^}]*overflow-wrap:\s*break-word/s,
    ".itinerary-daily-day-header h4 in mobile must specify overflow-wrap: break-word to avoid overflow on 320px screens",
  );
  assert.match(
    mobileCss720,
    /\.itinerary-daily-day-header\s+h4\s*\{[^}]*min-width:\s*0/s,
    ".itinerary-daily-day-header h4 in mobile must specify min-width: 0",
  );
});

// --- Test Suite: Desktop Style Preservation ---

test("globals.css preserves compact desktop styles outside mobile media query", () => {
  // .itinerary-action-chip on desktop maintains min-height: 0 and padding: 0
  assert.match(
    cssContent,
    /\.itinerary-action-chip\s*\{[^}]*min-height:\s*0/s,
    ".itinerary-action-chip on desktop must preserve min-height: 0",
  );
  assert.match(
    cssContent,
    /\.itinerary-action-chip\s*\{[^}]*padding:\s*0/s,
    ".itinerary-action-chip on desktop must preserve padding: 0",
  );

  // .itinerary-day-add on desktop maintains padding: 0
  assert.match(
    cssContent,
    /\.itinerary-day-add\s*\{[^}]*padding:\s*0/s,
    ".itinerary-day-add on desktop must preserve padding: 0",
  );

  // .itinerary-import-dates on desktop maintains white-space: nowrap for valid date ranges
  assert.match(
    cssContent,
    /\.itinerary-import-dates\s*\{[^}]*white-space:\s*nowrap/s,
    ".itinerary-import-dates base rule must preserve white-space: nowrap for compact desktop rows",
  );

  // .itinerary-agenda-filter select on desktop maintains compact min-height: 34px
  assert.match(
    cssContent,
    /\.itinerary-agenda-filter\s+select\s*\{[^}]*min-height:\s*34px/s,
    ".itinerary-agenda-filter select on desktop must preserve compact min-height: 34px",
  );

  // .itinerary-daily-range on desktop maintains white-space: nowrap
  assert.match(
    cssContent,
    /\.itinerary-daily-range\s*\{[^}]*white-space:\s*nowrap/s,
    ".itinerary-daily-range on desktop must preserve white-space: nowrap",
  );
});

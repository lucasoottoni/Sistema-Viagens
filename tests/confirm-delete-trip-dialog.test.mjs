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

async function loadConfirmDeleteDialogModule() {
  const filePath = path.resolve("./features/trips/confirm-delete-dialog.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/lib/use-dialog-focus") return { useDialogFocus: () => {} };
      throw new Error(`Unknown require in loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );

  return { ConfirmDeleteTripDialog: moduleObj.exports.ConfirmDeleteTripDialog, source: code };
}

const { ConfirmDeleteTripDialog, source } = await loadConfirmDeleteDialogModule();

function sampleTrip(overrides = {}) {
  return {
    id: "trip-del-1",
    title: "Santiago & Deserto",
    destination: "Chile",
    description: "Férias no Chile",
    dates: "10/11 a 20/11",
    status: "Planejando",
    statusKey: "planning",
    budgetCents: 500000,
    total: 4200,
    accent: "trip-card-ocean",
    startsOn: "2026-11-10",
    endsOn: "2026-11-20",
    updatedAt: "2026-09-22T10:00:00.000Z",
    travelerCount: 2,
    canEdit: true,
    isOwner: true,
    ...overrides,
  };
}

test("exports ConfirmDeleteTripDialog component with 'use client' directive", () => {
  assert.equal(typeof ConfirmDeleteTripDialog, "function");
  assert.match(source, /^"use client";/);
  assert.match(source, /export function ConfirmDeleteTripDialog\(/);
});

test("renders accessible modal dialog semantics, labeling, and header markup in SSR", () => {
  const trip = sampleTrip();
  const html = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 2,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );

  // Modal backdrop for presentation
  assert.match(html, /^<div class="modal-backdrop" role="presentation">/);

  // Dialog section semantics
  assert.match(
    html,
    /<section tabindex="-1" class="modal-card modal-card-danger" role="dialog" aria-modal="true" aria-labelledby="delete-trip-title">/,
  );

  // Header eyebrow and title matching aria-labelledby
  assert.match(html, /<p class="eyebrow danger-eyebrow">AÇÃO DESTRUTIVA<\/p>/);
  assert.match(html, /<h2 id="delete-trip-title">Excluir viagem\?<\/h2>/);

  // Header close button
  assert.match(html, /<button type="button" class="modal-close" aria-label="Fechar">×<\/button>/);
});

test("renders confirmation warning text with trip title and destination", () => {
  const trip = sampleTrip({
    title: "Explorando Nova York",
    destination: "Estados Unidos",
  });

  const html = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 0,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );

  assert.match(
    html,
    /<p class="delete-warning-text">Tem certeza que deseja excluir permanentemente a viagem <strong>Explorando Nova York<\/strong> \(Estados Unidos\)\?<\/p>/,
  );
  assert.match(html, /<span class="impact-icon" aria-hidden="true">⚠️<\/span>/);
  assert.match(html, /<strong>Esta ação é irreversível\.<\/strong>/);
});

test("adjusts impact message based on reservationCount (plural, singular, zero)", () => {
  const trip = sampleTrip();

  // 1. Zero reservations
  const zeroHtml = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 0,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );
  assert.match(
    zeroHtml,
    /<p>Todos os dados e convites desta viagem serão permanentemente removidos\.<\/p>/,
  );

  // 2. Singular (1 reservation)
  const singularHtml = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 1,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );
  assert.match(
    singularHtml,
    /<p>Todas as 1 reserva, comprovantes e convites desta viagem serão removidos\.<\/p>/,
  );

  // 3. Plural (3 reservations)
  const pluralHtml = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 3,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );
  assert.match(
    pluralHtml,
    /<p>Todas as 3 reservas, comprovantes e convites desta viagem serão removidos\.<\/p>/,
  );
});

test("renders accessible action buttons (Cancel and Confirm) with proper classes and attributes in idle state (busy=false)", () => {
  const trip = sampleTrip();
  const html = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 2,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );

  // Header close button: not disabled
  assert.match(html, /<button type="button" class="modal-close" aria-label="Fechar">×<\/button>/);
  assert.doesNotMatch(html, /class="modal-close"[^>]*disabled/);

  // Cancel button: initial focus attribute and not disabled
  assert.match(
    html,
    /<button type="button" data-dialog-initial-focus="true" class="secondary-button">Cancelar<\/button>/,
  );
  assert.doesNotMatch(html, /class="secondary-button"[^>]*disabled/);

  // Confirm button: danger styling, not disabled, idle text
  assert.match(html, /<button type="button" class="danger-button">Sim, excluir viagem<\/button>/);
  assert.doesNotMatch(html, /class="danger-button"[^>]*disabled/);
  assert.doesNotMatch(html, /Excluindo…/);
});

test("disables header close, Cancel, and confirm buttons, and displays progress label when busy=true", () => {
  const trip = sampleTrip();
  const html = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 2,
      onClose: () => {},
      onConfirm: () => {},
      busy: true,
    }),
  );

  // Header close button is disabled
  assert.match(html, /<button type="button" class="modal-close" disabled="" aria-label="Fechar">×<\/button>/);

  // Cancel button is disabled
  assert.match(
    html,
    /<button type="button" data-dialog-initial-focus="true" class="secondary-button" disabled="">Cancelar<\/button>/,
  );

  // Confirm button is disabled and shows in-progress label
  assert.match(
    html,
    /<button type="button" class="danger-button" disabled="">Excluindo…<\/button>/,
  );
  assert.doesNotMatch(html, /Sim, excluir viagem/);
});

test("renders error alert message only when error prop is provided", () => {
  const trip = sampleTrip();

  // With error
  const withErrorHtml = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 1,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
      error: "Não foi possível remover os arquivos de comprovantes.",
    }),
  );
  assert.match(
    withErrorHtml,
    /<p class="form-error">Não foi possível remover os arquivos de comprovantes\.<\/p>/,
  );

  // Without error
  const withoutErrorHtml = renderToStaticMarkup(
    React.createElement(ConfirmDeleteTripDialog, {
      trip,
      reservationCount: 1,
      onClose: () => {},
      onConfirm: () => {},
      busy: false,
    }),
  );
  assert.doesNotMatch(withoutErrorHtml, /form-error/);
});

test("SSR scope limitation: client-only focus trap and escape key listeners require browser runtime", () => {
  // SSR validates declarative attributes (data-dialog-initial-focus, tabindex="-1", disabled)
  // Dynamic behavior (trapping Tab key, Escape handling, restoring previous focus) is wired via
  // useEffect and window event listeners in the client component source.
  assert.match(source, /useDialogFocus\(dialogRef, trip\.id\)/);
  assert.match(source, /event\.key === "Escape" && !busy/);
  assert.match(source, /window\.addEventListener\("keydown", onKeyDown\)/);
  assert.match(source, /window\.removeEventListener\("keydown", onKeyDown\)/);
});

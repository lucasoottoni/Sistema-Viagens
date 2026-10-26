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

async function loadInviteFormModule() {
  const selectFieldCode = await readFile(path.resolve("./lib/select-field.tsx"), "utf8");
  const selectFieldJs = transpileTsx(selectFieldCode);
  const selectFieldMod = { exports: {} };
  const selectFieldFn = new Function("React", "require", "exports", "module", selectFieldJs);
  selectFieldFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in select-field loader: ${id}`);
  }, selectFieldMod.exports, selectFieldMod);

  const inviteFormCode = await readFile(path.resolve("./features/collaboration/invite-form.tsx"), "utf8");
  const inviteFormJs = transpileTsx(inviteFormCode);
  const inviteFormMod = { exports: {} };
  const inviteFormFn = new Function("React", "require", "exports", "module", inviteFormJs);
  inviteFormFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/select-field") return selectFieldMod.exports;
    throw new Error(`Unknown require in invite-form loader: ${id}`);
  }, inviteFormMod.exports, inviteFormMod);

  return { InviteForm: inviteFormMod.exports.InviteForm, source: inviteFormCode };
}

const { InviteForm, source } = await loadInviteFormModule();

function sampleTrips() {
  return [
    { id: "trip-1", title: "Férias no Chile", destination: "Santiago e Atacama" },
    { id: "trip-2", title: "Roadtrip Texas", destination: "Austin e San Antonio" },
  ];
}

test("exports InviteForm component with 'use client' directive", () => {
  assert.equal(typeof InviteForm, "function");
  assert.match(source, /^"use client";/);
  assert.match(source, /export function InviteForm\(/);
});

test("renders trip selection field and displays selected trip label/description in SSR", () => {
  const trips = sampleTrips();

  // 1. With a selected trip
  const htmlSelected = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips,
      draft: { tripId: "trip-1", email: "convidado@teste.com", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  assert.match(htmlSelected, /<span class="field-label">Viagem<\/span>/);
  const hiddenInputSelected = htmlSelected.match(/<div class="select-field">(<input[^>]+>)/)?.[1] || "";
  assert.match(hiddenInputSelected, /\btype="hidden"/);
  assert.match(hiddenInputSelected, /\bname="tripId"/);
  assert.match(hiddenInputSelected, /\bvalue="trip-1"/);
  assert.match(hiddenInputSelected, /\brequired/);
  assert.match(htmlSelected, /<button type="button"[^>]*class="select-field-trigger has-value"[^>]*aria-label="Viagem"/);
  assert.match(htmlSelected, /<span class="select-field-value">Férias no Chile<\/span>/);
  assert.match(htmlSelected, /<small>Santiago e Atacama<\/small>/);

  // 2. Without a selected trip (placeholder)
  const htmlEmpty = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips,
      draft: { tripId: "", email: "", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  const hiddenInputEmpty = htmlEmpty.match(/<div class="select-field">(<input[^>]+>)/)?.[1] || "";
  assert.match(hiddenInputEmpty, /\btype="hidden"/);
  assert.match(hiddenInputEmpty, /\bname="tripId"/);
  assert.match(hiddenInputEmpty, /\bvalue=""/);
  assert.match(hiddenInputEmpty, /\brequired/);
  assert.match(htmlEmpty, /<span class="select-field-value">Selecione a viagem<\/span>/);
});

test("renders email input with accessible label, email type, placeholder, and required attribute", () => {
  const html = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "amigo@email.com", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  assert.match(html, /<label class="field"><span class="field-label">E-mail do usuário<\/span>/);

  const emailInput = html.match(/<label class="field"><span class="field-label">E-mail do usuário<\/span>(<input[^>]+>)<\/label>/)?.[1] || "";
  assert.ok(emailInput, "Email input must be rendered within its enclosing label");
  assert.match(emailInput, /\btype="email"/);
  assert.match(emailInput, /\bname="email"/);
  assert.match(emailInput, /\bplaceholder="viajante@email\.com"/);
  assert.match(emailInput, /\bvalue="amigo@email\.com"/);
  assert.match(emailInput, /\bdata-dialog-initial-focus="true"/);
  assert.match(emailInput, /\brequired/);
});

test("renders permission fieldset with viewer and editor radio options, descriptions, and default/custom selection", () => {
  // 1. Viewer permission selected (default)
  const htmlViewer = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  assert.match(htmlViewer, /<fieldset class="permission-fieldset"><legend class="field-label">Permissão na viagem<\/legend>/);

  // Viewer tile is selected
  assert.match(htmlViewer, /<label class="permission-tile selected">/);
  const viewerRadio = htmlViewer.match(/<input[^>]*value="viewer"[^>]*>/)?.[0] || "";
  assert.match(viewerRadio, /\btype="radio"/);
  assert.match(viewerRadio, /\bname="permission"/);
  assert.match(viewerRadio, /\bchecked\b/);
  assert.match(htmlViewer, /<div class="permission-tile-icon viewer" aria-hidden="true">👁<\/div>/);
  assert.match(htmlViewer, /<strong>Pode visualizar<\/strong><small>Acompanha o roteiro, reservas e custos da viagem\.<\/small>/);

  // Editor tile is not selected
  assert.match(htmlViewer, /<label class="permission-tile ">/);
  const editorRadioUnchecked = htmlViewer.match(/<input[^>]*value="editor"[^>]*>/)?.[0] || "";
  assert.match(editorRadioUnchecked, /\btype="radio"/);
  assert.match(editorRadioUnchecked, /\bname="permission"/);
  assert.doesNotMatch(editorRadioUnchecked, /\bchecked\b/);
  assert.match(htmlViewer, /<div class="permission-tile-icon editor" aria-hidden="true">✏<\/div>/);
  assert.match(htmlViewer, /<strong>Pode editar<\/strong><small>Cadastra e altera roteiros, reservas e viajantes\.<\/small>/);

  // 2. Editor permission explicitly selected
  const htmlEditor = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "", permission: "editor" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  const editorRadioChecked = htmlEditor.match(/<input[^>]*value="editor"[^>]*>/)?.[0] || "";
  assert.match(editorRadioChecked, /\bchecked\b/);
  const viewerRadioUnchecked = htmlEditor.match(/<input[^>]*value="viewer"[^>]*>/)?.[0] || "";
  assert.doesNotMatch(viewerRadioUnchecked, /\bchecked\b/);
  assert.doesNotMatch(htmlEditor, /<input[^>]*value="viewer"[^>]*checked=""/);
});

test("renders informational note regarding invitation acceptance requirement", () => {
  const html = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  assert.match(
    html,
    /<p class="form-note">O acesso só será liberado depois que o usuário aceitar o convite\.<\/p>/,
  );
});

test("renders error message only when error prop is provided", () => {
  // With error message
  const htmlWithError = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "Este usuário já recebeu um convite pendente para esta viagem.",
    }),
  );

  assert.match(
    htmlWithError,
    /<p class="form-error">Este usuário já recebeu um convite pendente para esta viagem\.<\/p>/,
  );

  // Without error message
  const htmlNoError = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  assert.doesNotMatch(htmlNoError, /form-error/);
});

test("renders cancel and submit controls and disables submit when busy=true", () => {
  // Idle state
  const htmlIdle = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "viajante@email.com", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  assert.match(htmlIdle, /<button type="button" class="secondary-button">Cancelar<\/button>/);
  assert.match(htmlIdle, /<button class="primary-button">Enviar convite<\/button>/);
  assert.doesNotMatch(htmlIdle, /class="primary-button"[^>]*disabled/);

  // Busy state
  const htmlBusy = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: sampleTrips(),
      draft: { tripId: "trip-1", email: "viajante@email.com", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: true,
      error: "",
    }),
  );

  assert.match(htmlBusy, /<button class="primary-button" disabled="">Enviando…<\/button>/);
});

test("disables submit button when no trips are available (empty state)", () => {
  const htmlNoTrips = renderToStaticMarkup(
    React.createElement(InviteForm, {
      trips: [],
      draft: { tripId: "", email: "", permission: "viewer" },
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "",
    }),
  );

  // When trips is empty, disabled={busy || !trips.length} evaluates to true
  assert.match(htmlNoTrips, /<button class="primary-button" disabled="">Enviar convite<\/button>/);
});

test("SSR scope limitation: form submit, dropdown toggle, and field changes require browser runtime", () => {
  // In SSR, declarative markup is emitted.
  // Dynamic interactivity (onSubmit handling, onDraftChange, dropdown open/close)
  // are event-driven client behaviors wired to form and input events.
  assert.match(source, /onSubmit=\{onSubmit\}/);
  assert.match(source, /onChange=\{(?:next|\(event\)) => onDraftChange/);
  assert.match(source, /onClick=\{onCancel\}/);
});

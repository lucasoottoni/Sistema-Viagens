import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

async function loadTripsViewModule() {
  const filePath = path.resolve("./features/trips/view.tsx");
  const code = await readFile(filePath, "utf8");
  const transpiled = ts.transpileModule(code, {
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
      throw new Error(`Unknown require in test loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );
  return { mod: moduleObj.exports, source: code };
}

const { mod, source } = await loadTripsViewModule();

function sampleTrip(overrides = {}) {
  return {
    id: "trip-test-1",
    title: "Viagem de Teste",
    destination: "Cidade Destino",
    description: "Descrição de teste",
    dates: "01/11 a 10/11",
    status: "Planejando",
    statusKey: "planning",
    budgetCents: 300000,
    total: 2500,
    accent: "trip-card-forest",
    startsOn: "2026-11-01",
    endsOn: "2026-11-10",
    updatedAt: "2026-09-22T12:00:00.000Z",
    travelerCount: 1,
    canEdit: true,
    isOwner: true,
    ...overrides,
  };
}

test("exports TripsView, AvatarStack, and tripStatusTone", () => {
  assert.equal(typeof mod.TripsView, "function");
  assert.equal(typeof mod.AvatarStack, "function");
  assert.equal(typeof mod.tripStatusTone, "function");

  assert.equal(mod.tripStatusTone("draft"), "draft");
  assert.equal(mod.tripStatusTone("planning"), "planning");
  assert.equal(mod.tripStatusTone("confirmed"), "confirmed");
  assert.equal(mod.tripStatusTone("completed"), "completed");
  assert.equal(mod.tripStatusTone("cancelled"), "cancelled");

  // AvatarStack rendering
  const soloAvatar = renderToStaticMarkup(React.createElement(mod.AvatarStack, { count: 1 }));
  assert.match(soloAvatar, /aria-label="1 viajante"/);
  assert.match(soloAvatar, /avatar-lucas/);
  assert.doesNotMatch(soloAvatar, /avatar-more/);

  const groupAvatar = renderToStaticMarkup(React.createElement(mod.AvatarStack, { count: 4 }));
  assert.match(groupAvatar, /aria-label="4 viajantes"/);
  assert.match(groupAvatar, /avatar-lucas/);
  assert.match(groupAvatar, /<span class="avatar avatar-more">\+3<\/span>/);
});

test("initial upcoming trips and tab count badges in SSR markup", () => {
  const trips = [
    sampleTrip({ id: "t-1", title: "Viagem Próxima 1", statusKey: "planning", isOwner: true }),
    sampleTrip({ id: "t-2", title: "Viagem Próxima 2", statusKey: "confirmed", isOwner: false }),
    sampleTrip({ id: "t-3", title: "Viagem Rascunho", statusKey: "draft", isOwner: true }),
    sampleTrip({ id: "t-4", title: "Viagem Concluída", statusKey: "completed", isOwner: true }),
    sampleTrip({ id: "t-5", title: "Viagem Cancelada Compartilhada", statusKey: "cancelled", isOwner: false }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(mod.TripsView, {
      trips,
      createTrip: () => {},
      editTrip: () => {},
      viewTrip: () => {},
      onRequestDeleteTrip: () => {},
    }),
  );

  // Tab counts
  // upcoming: t-1 (planning), t-2 (confirmed), t-3 (draft) -> 3
  // finished: t-4 (completed), t-5 (cancelled) -> 2
  // shared: t-2 (not owner), t-5 (not owner) -> 2
  assert.match(html, /<button[^>]*class="selected"[^>]*aria-pressed="true"[^>]*>Próximas <span>3<\/span><\/button>/);
  assert.match(html, /<button[^>]*class=""[^>]*aria-pressed="false"[^>]*>Encerradas <span>2<\/span><\/button>/);
  assert.match(html, /<button[^>]*class=""[^>]*aria-pressed="false"[^>]*>Compartilhadas <span>2<\/span><\/button>/);

  // Summary label
  assert.match(html, /<span class="trip-filter-summary">3 viagens<\/span>/);

  // Visible cards in initial SSR should only be the upcoming ones
  assert.match(html, /Viagem Próxima 1/);
  assert.match(html, /Viagem Próxima 2/);
  assert.match(html, /Viagem Rascunho/);
  assert.doesNotMatch(html, /Viagem Concluída/);
  assert.doesNotMatch(html, /Viagem Cancelada Compartilhada/);

  // Sequential numbering
  assert.match(html, /<span class="trip-number">01<\/span>/);
  assert.match(html, /<span class="trip-number">02<\/span>/);
  assert.match(html, /<span class="trip-number">03<\/span>/);

  // Card interactive attributes
  assert.match(html, /role="button"/);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /class="trip-view-cta">Ver reservas <span>→<\/span><\/span>/);
});

test("owner and editor action visibility on trip cards", () => {
  const trips = [
    sampleTrip({
      id: "owner-editor",
      title: "Viagem Dono Editor",
      canEdit: true,
      isOwner: true,
    }),
    sampleTrip({
      id: "shared-editor",
      title: "Viagem Convidado Editor",
      canEdit: true,
      isOwner: false,
    }),
    sampleTrip({
      id: "viewer-only",
      title: "Viagem Somente Leitura",
      canEdit: false,
      isOwner: false,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(mod.TripsView, {
      trips,
      createTrip: () => {},
      editTrip: () => {},
      viewTrip: () => {},
      onRequestDeleteTrip: () => {},
      readOnly: false,
    }),
  );

  // Owner + Editor: both edit and delete visible
  assert.match(html, /aria-label="Editar Viagem Dono Editor"/);
  assert.match(html, /aria-label="Excluir Viagem Dono Editor"/);

  // Non-owner + Editor: edit visible, delete NOT visible
  assert.match(html, /aria-label="Editar Viagem Convidado Editor"/);
  assert.doesNotMatch(html, /aria-label="Excluir Viagem Convidado Editor"/);

  // Viewer only: neither edit nor delete visible
  assert.doesNotMatch(html, /aria-label="Editar Viagem Somente Leitura"/);
  assert.doesNotMatch(html, /aria-label="Excluir Viagem Somente Leitura"/);
});

test("readOnly suppresses owner delete buttons and disables the new-trip control", () => {
  const trip = sampleTrip({
    id: "trip-ro",
    title: "Viagem ReadOnly",
    canEdit: true,
    isOwner: true,
  });

  // When readOnly is false
  const activeHtml = renderToStaticMarkup(
    React.createElement(mod.TripsView, {
      trips: [trip],
      createTrip: () => {},
      editTrip: () => {},
      viewTrip: () => {},
      onRequestDeleteTrip: () => {},
      readOnly: false,
    }),
  );
  assert.match(activeHtml, /aria-label="Excluir Viagem ReadOnly"/);
  assert.match(activeHtml, /<button class="new-trip-card"[^>]*><span>＋<\/span><strong>Planejar nova viagem<\/strong>/);
  assert.doesNotMatch(activeHtml, /class="new-trip-card"[^>]*disabled/);
  assert.match(activeHtml, /<small>O próximo destino começa aqui<\/small>/);

  // When readOnly is true
  const readOnlyHtml = renderToStaticMarkup(
    React.createElement(mod.TripsView, {
      trips: [trip],
      createTrip: () => {},
      editTrip: () => {},
      viewTrip: () => {},
      onRequestDeleteTrip: () => {},
      readOnly: true,
    }),
  );
  // Owner delete button is suppressed
  assert.doesNotMatch(readOnlyHtml, /aria-label="Excluir Viagem ReadOnly"/);
  // Edit button is still rendered
  assert.match(readOnlyHtml, /aria-label="Editar Viagem ReadOnly"/);
  // New trip button is disabled and displays read-only messaging
  assert.match(readOnlyHtml, /<button class="new-trip-card"[^>]*disabled=""[^>]*><span>＋<\/span><strong>Modo de visualização<\/strong>/);
  assert.match(readOnlyHtml, /<small>Gravações desativadas nesta sessão local<\/small>/);
});

test("renders empty state when there are no upcoming trips", () => {
  // Empty array
  const emptyHtml = renderToStaticMarkup(
    React.createElement(mod.TripsView, {
      trips: [],
      createTrip: () => {},
      editTrip: () => {},
      viewTrip: () => {},
      onRequestDeleteTrip: () => {},
    }),
  );

  assert.match(emptyHtml, /<span class="trip-filter-summary">0 viagens<\/span>/);
  assert.match(emptyHtml, /<div class="trip-filter-empty"><strong>Nenhuma viagem nesta visão<\/strong><p>Crie uma viagem ou altere seu status para começar\.<\/p><\/div>/);
  assert.doesNotMatch(emptyHtml, /class="trip-list-card/);

  // Trips present, but only finished ones
  const finishedOnlyHtml = renderToStaticMarkup(
    React.createElement(mod.TripsView, {
      trips: [
        sampleTrip({ id: "finished-1", title: "Viagem Finalizada", statusKey: "completed" }),
      ],
      createTrip: () => {},
      editTrip: () => {},
      viewTrip: () => {},
      onRequestDeleteTrip: () => {},
    }),
  );

  // upcoming count is 0, finished count is 1
  assert.match(finishedOnlyHtml, /Próximas <span>0<\/span>/);
  assert.match(finishedOnlyHtml, /Encerradas <span>1<\/span>/);
  assert.match(finishedOnlyHtml, /<span class="trip-filter-summary">0 viagens<\/span>/);
  assert.match(finishedOnlyHtml, /<div class="trip-filter-empty"><strong>Nenhuma viagem nesta visão<\/strong><p>Crie uma viagem ou altere seu status para começar\.<\/p><\/div>/);
  assert.doesNotMatch(finishedOnlyHtml, /Viagem Finalizada/);
});

test("contains defined empty-state messages for shared and finished filters in component source", () => {
  // Since TripsView does not expose a filter/tab prop in its public API and initializes filter to 'upcoming',
  // verify that the other view empty-state branches are preserved in the component logic.
  assert.match(source, /filter === "shared"\s*\?\s*"Viagens aceitas por convite aparecerão aqui\."/);
  assert.match(source, /filter === "finished"\s*\?\s*"Viagens concluídas ou canceladas aparecerão aqui\."/);
  assert.match(source, /"Crie uma viagem ou altere seu status para começar\."/);
});

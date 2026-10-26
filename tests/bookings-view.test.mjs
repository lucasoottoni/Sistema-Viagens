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

async function loadBookingsViewModule() {
  const rowCode = await readFile(path.resolve("./features/bookings/row.tsx"), "utf8");
  const rowJs = transpileTsx(rowCode);
  const rowModule = { exports: {} };
  const rowFn = new Function("React", "require", "exports", "module", rowJs);
  rowFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in row: ${id}`);
  }, rowModule.exports, rowModule);

  const modelMod = await import("../features/bookings/model.ts");
  const datesMod = await import("../lib/dates.ts");
  const sortMod = await import("../lib/reservation-sort.ts");

  const viewCode = await readFile(path.resolve("./features/bookings/view.tsx"), "utf8");
  const viewJs = transpileTsx(viewCode);
  const viewModule = { exports: {} };
  const viewFn = new Function("React", "require", "exports", "module", viewJs);
  viewFn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/features/bookings/row") return rowModule.exports;
      if (id === "@/features/bookings/model") return modelMod;
      if (id === "@/lib/dates") return datesMod;
      if (id === "@/lib/reservation-sort") return sortMod;
      throw new Error(`Unknown require in view: ${id}`);
    },
    viewModule.exports,
    viewModule,
  );

  return { BookingsView: viewModule.exports.BookingsView, source: viewCode };
}

const { BookingsView, source } = await loadBookingsViewModule();

function sampleTrip(overrides = {}) {
  return {
    id: "trip-1",
    title: "Chile 2026",
    destination: "Santiago",
    description: "",
    dates: "10/11 a 20/11",
    status: "Planejando",
    statusKey: "planning",
    budgetCents: 500000,
    total: 3500,
    accent: "trip-card-ocean",
    startsOn: "2026-11-10",
    endsOn: "2026-11-20",
    updatedAt: "2026-09-22T10:00:00Z",
    travelerCount: 2,
    canEdit: true,
    isOwner: true,
    ...overrides,
  };
}

function sampleReservation(overrides = {}) {
  return {
    id: "res-1",
    tripId: "trip-1",
    icon: "flight",
    kind: "Voo",
    category: "flight",
    title: "Voo São Paulo - Santiago",
    detail: "GRU -> SCL",
    tripTitle: "Chile 2026",
    periodSummary: "10 de nov. de 2026",
    durationLabel: null,
    checkInLabel: null,
    checkOutLabel: null,
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: null,
    cancellationPolicy: null,
    notes: null,
    value: "R$ 1.500",
    paymentDetail: "Pago à vista",
    valueCents: 150000,
    costStatus: "known",
    costKnown: true,
    startsOn: "2026-11-10",
    endsOn: "2026-11-10",
    paymentKind: "cash",
    cashAmountCents: 150000,
    milesAmount: 0,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "paid",
    refundedAmountCents: null,
    disbursedAmountCents: 150000,
    retainedCostCents: null,
    status: "Confirmada",
    statusKey: "confirmed",
    cancel: "Sem cancelamento gratuito",
    cancelAt: null,
    updatedAt: "2026-09-22T10:00:00Z",
    tone: "forest",
    canEdit: true,
    attachments: [],
    ...overrides,
  };
}

test("exports BookingsView component", () => {
  assert.equal(typeof BookingsView, "function");
  assert.match(source, /export function BookingsView\(/);
});

test("renders trip selector pills with reservation counts and active state for all trips vs single trip", () => {
  const trips = [
    sampleTrip({ id: "trip-1", title: "Chile 2026" }),
    sampleTrip({ id: "trip-2", title: "EUA 2026" }),
  ];

  const reservations = [
    sampleReservation({ id: "r-1", tripId: "trip-1" }),
    sampleReservation({ id: "r-2", tripId: "trip-1" }),
    sampleReservation({ id: "r-3", tripId: "trip-2" }),
  ];

  // 1. All trips active (selectedTripId = "")
  const allHtml = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "",
      setSelectedTripId: () => {},
    }),
  );

  assert.match(allHtml, /role="tablist" aria-label="Seletor de viagem"/);
  // "Todas as viagens" tab is active
  assert.match(allHtml, /<button[^>]*aria-selected="true"[^>]*class="trip-chip active"[^>]*>[\s\S]*?Todas as viagens/);
  // Badge has 3 (total)
  assert.match(allHtml, /Todas as viagens<\/span><small class="trip-chip-meta">2 viagens<\/small><\/div><span class="trip-chip-badge">3<\/span>/);
  // Trip 1 badge has 2, not active
  assert.match(allHtml, /Chile 2026<\/span>[\s\S]*?<span class="trip-chip-badge">2<\/span>/);
  // Trip 2 badge has 1, not active
  assert.match(allHtml, /EUA 2026<\/span>[\s\S]*?<span class="trip-chip-badge">1<\/span>/);

  // 2. Specific trip active (selectedTripId = "trip-1")
  const trip1Html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  // "Todas as viagens" is NOT active
  assert.match(trip1Html, /<button[^>]*aria-selected="false"[^>]*class="trip-chip "[^>]*>[\s\S]*?Todas as viagens/);
  // Trip 1 is active
  assert.match(trip1Html, /<button[^>]*aria-selected="true"[^>]*class="trip-chip active"[^>]*>[\s\S]*?Chile 2026/);
});

test("filters reservations by selected trip and aggregates all trips when selectedTripId is empty", () => {
  const trips = [
    sampleTrip({ id: "trip-1", title: "Chile 2026" }),
    sampleTrip({ id: "trip-2", title: "EUA 2026" }),
  ];

  const reservations = [
    sampleReservation({ id: "r-1", tripId: "trip-1", title: "Voo Santiago" }),
    sampleReservation({ id: "r-2", tripId: "trip-1", title: "Hotel Bellavista" }),
    sampleReservation({ id: "r-3", tripId: "trip-2", title: "Voo Austin" }),
  ];

  // All trips view
  const allHtml = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "",
      setSelectedTripId: () => {},
    }),
  );
  assert.match(allHtml, /Voo Santiago/);
  assert.match(allHtml, /Hotel Bellavista/);
  assert.match(allHtml, /Voo Austin/);

  // Filtered to trip-1
  const trip1Html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );
  assert.match(trip1Html, /Voo Santiago/);
  assert.match(trip1Html, /Hotel Bellavista/);
  assert.doesNotMatch(trip1Html, /Voo Austin/);
});

test("sorts reservations chronologically by default in SSR", () => {
  const trips = [sampleTrip({ id: "trip-1" })];

  // Provided out of order: Nov 20, then Nov 02, then Nov 10
  const reservations = [
    sampleReservation({ id: "r-3", tripId: "trip-1", title: "Terceiro Evento", startsOn: "2026-11-20" }),
    sampleReservation({ id: "r-1", tripId: "trip-1", title: "Primeiro Evento", startsOn: "2026-11-02" }),
    sampleReservation({ id: "r-2", tripId: "trip-1", title: "Segundo Evento", startsOn: "2026-11-10" }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  const idx1 = html.indexOf("Primeiro Evento");
  const idx2 = html.indexOf("Segundo Evento");
  const idx3 = html.indexOf("Terceiro Evento");

  assert.ok(idx1 !== -1 && idx2 !== -1 && idx3 !== -1);
  assert.ok(idx1 < idx2, "Primeiro Evento (Nov 02) should appear before Segundo Evento (Nov 10)");
  assert.ok(idx2 < idx3, "Segundo Evento (Nov 10) should appear before Terceiro Evento (Nov 20)");

  // Verify sort select control defaults to date_asc
  assert.match(html, /<select[^>]*aria-label="Ordenar reservas"[^>]*>/);
  assert.match(html, /<option[^>]*value="date_asc"[^>]*>Data — cronológica<\/option>/);
});

test("renders accessible booking search, status and date filters with mobile-friendly controls", async () => {
  const css = await readFile(path.resolve("./app/globals.css"), "utf8");
  const html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations: [sampleReservation()],
      trips: [sampleTrip()],
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  assert.match(html, /aria-label="Busca e filtros de reservas"/);
  assert.match(html, /type="search"[^>]*aria-label="Buscar reserva"/);
  assert.match(html, /placeholder="Nome, trecho, viagem ou confirmação"/);
  assert.match(html, /aria-label="Filtrar reservas por status"/);
  assert.match(html, /<option value="cancelled">Cancelado<\/option>/);
  assert.match(html, /type="date"[^>]*aria-label="Data inicial"/);
  assert.match(html, /type="date"[^>]*aria-label="Data final"/);
  assert.doesNotMatch(html, /title="Em desenvolvimento" disabled>⌕ Buscar reserva/);
  assert.match(source, /aria-live="polite"/);
  assert.match(css, /\.booking-field-control input,[\s\S]*?min-height: 44px;/);
  assert.match(css, /@media \(max-width: 720px\)[\s\S]*?\.booking-query-controls \{ grid-template-columns: minmax\(0, 1fr\); \}/);

  // Financial KPI scope deliberately remains the selected trip, not the filtered list.
  assert.match(source, /buildBookingDashboardSummary\(tripReservations\)/);
  assert.match(source, /filterAndSortReservations\(tripReservations,\s*\{/);
});

test("displays financial KPIs and category breakdown according to selected scope", () => {
  const trips = [sampleTrip({ id: "trip-1" })];

  const reservations = [
    sampleReservation({
      id: "r-paid",
      tripId: "trip-1",
      category: "flight",
      kind: "Voo",
      title: "Voo Pago",
      valueCents: 200000,
      paymentStatus: "paid",
      disbursedAmountCents: 200000,
    }),
    sampleReservation({
      id: "r-pending",
      tripId: "trip-1",
      category: "lodging",
      kind: "Hospedagem",
      title: "Hotel Pendente",
      valueCents: 300000,
      paymentStatus: "pending",
      disbursedAmountCents: null,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  // Total cost: R$ 5.000,00
  assert.match(html, /Custo líquido conhecido/);
  assert.match(html, /R\$\s*5\.000,00/);

  // Paid KPI: R$ 2.000,00 (40%)
  assert.match(html, /Pago \(ativas\)/);
  assert.match(html, /R\$\s*2\.000,00/);
  assert.match(html, /40% do custo líquido/);

  // Pending KPI: R$ 3.000,00 (1 pendente)
  assert.match(html, /A pagar \(ativas\)/);
  assert.match(html, /R\$\s*3\.000,00/);
  assert.match(html, /1 pendente/);

  // Disbursement note
  assert.match(html, /Desembolso registrado:/);
  assert.match(html, /R\$\s*2\.000,00/);

  // Category breakdown
  assert.match(html, /Distribuição do Custo Líquido por Categoria/);
  assert.match(html, /2 categorias ativas/);
  assert.match(html, /class="category-pill-item /);
  assert.match(html, /Voos/);
  assert.match(html, /Hospedagens/);
});

test("displays miles KPI or next cancellation deadline alert when present", () => {
  const trips = [sampleTrip({ id: "trip-1" })];

  // Case with miles
  const milesReservations = [
    sampleReservation({
      id: "r-miles",
      tripId: "trip-1",
      paymentKind: "miles",
      milesAmount: 120000,
      feesCents: 45000,
      valueCents: 45000,
    }),
  ];

  const milesHtml = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations: milesReservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  assert.match(milesHtml, /Milhas Utilizadas/);
  assert.match(milesHtml, /120\.000/);
  assert.match(milesHtml, /Taxas: R\$\s*450,00/);

  const milesAndDeadlineHtml = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations: [sampleReservation({
        id: "r-miles-deadline",
        tripId: "trip-1",
        paymentKind: "miles",
        milesAmount: 120000,
        cancel: "Grátis até amanhã",
        cancelAt: "2099-12-31T23:59:59Z",
      })],
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  assert.match(milesAndDeadlineHtml, /Milhas Utilizadas/);
  assert.match(milesAndDeadlineHtml, /Próximo Prazo de Cancelamento Gratuito/);
  assert.match(milesAndDeadlineHtml, /Grátis até amanhã/);

  // Case with deadline and without miles
  const deadlineReservations = [
    sampleReservation({
      id: "r-deadline",
      tripId: "trip-1",
      paymentKind: "cash",
      milesAmount: 0,
      cancel: "Cancelável grátis até amanhã",
      cancelAt: "2099-12-31T23:59:59Z",
    }),
  ];

  const deadlineHtml = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations: deadlineReservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  assert.match(deadlineHtml, /Próximo Prazo/);
  assert.match(deadlineHtml, /Cancelável grátis até amanhã/);
});

test("renders empty state when there are no reservations and renders add-reservation CTA", () => {
  const trips = [sampleTrip({ id: "trip-1" })];

  const html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations: [],
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
    }),
  );

  // Empty state message
  assert.match(html, /<div class="booking-empty-filtered">/);
  assert.match(html, /Nenhuma reserva cadastrada nesta viagem\./);

  // Add reservation CTA button
  assert.match(html, /<button type="button" class="add-booking-cta"/);
  assert.match(html, /Nova reserva ou despesa/);
  assert.match(html, /Voo, hospedagem, carro, seguro e mais/);
});

test("forwards renderAttachmentCard to rendered ReservationRow instances", () => {
  const trips = [sampleTrip({ id: "trip-1" })];

  const attachment = {
    id: "att-1",
    clientRequestId: "req-1",
    uploadedBy: "u-1",
    storagePath: "trips/trip-1/booking/res-1/voucher.pdf",
    fileName: "voucher_reserva.pdf",
    contentType: "application/pdf",
    sizeBytes: 102400,
    createdAt: "2026-09-22T10:00:00Z",
    lifecycleStatus: "ready",
  };

  const reservations = [
    sampleReservation({
      id: "res-att",
      tripId: "trip-1",
      title: "Reserva com Anexo",
      attachments: [attachment],
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(BookingsView, {
      openModal: () => {},
      reservations,
      trips,
      selectedTripId: "trip-1",
      setSelectedTripId: () => {},
      renderAttachmentCard: (att) =>
        React.createElement("div", { key: att.id, className: "custom-attachment-chip" }, att.fileName),
    }),
  );

  assert.match(html, /<div class="custom-attachment-chip">voucher_reserva\.pdf<\/div>/);
});

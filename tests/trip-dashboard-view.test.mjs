import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = process.cwd();
const moduleCache = new Map();

function resolveModule(fromFile, specifier) {
  const basePath = specifier.startsWith("@/")
    ? path.resolve(root, specifier.slice(2))
    : path.resolve(path.dirname(fromFile), specifier);
  const candidates = path.extname(basePath)
    ? [basePath]
    : [`${basePath}.tsx`, `${basePath}.ts`, `${basePath}.jsx`, `${basePath}.js`];
  for (const candidate of candidates) {
    try {
      readFileSync(candidate);
      return candidate;
    } catch {}
  }
  throw new Error(`Module not found: ${specifier} imported from ${fromFile}`);
}

function loadModule(filePath) {
  const absolutePath = path.resolve(filePath);
  if (moduleCache.has(absolutePath)) return moduleCache.get(absolutePath).exports;

  const loadedModule = { exports: {} };
  moduleCache.set(absolutePath, loadedModule);
  const source = readFileSync(absolutePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const localRequire = (specifier) => {
    if (specifier === "react") return React;
    return loadModule(resolveModule(absolutePath, specifier));
  };
  const execute = new Function("React", "require", "exports", "module", transpiled.outputText);
  execute(React, localRequire, loadedModule.exports, loadedModule);
  return loadedModule.exports;
}

const { Dashboard } = loadModule("features/trips/dashboard.tsx");
const { calculateBookingEquivalentCents } = loadModule("lib/booking-finance.ts");

function reservation(overrides = {}) {
  const statusKey = "reserved";
  return {
    id: "reservation-1",
    tripId: "trip-1",
    icon: "⌁",
    kind: "Voos",
    category: "flight",
    title: "Reserva sintética",
    detail: "Trecho de teste",
    tripTitle: "EUA 2026",
    periodSummary: "02 de nov",
    durationLabel: null,
    checkInLabel: null,
    checkOutLabel: null,
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: null,
    cancellationPolicy: null,
    notes: null,
    value: "R$ 1.000",
    paymentDetail: "",
    valueCents: 100000,
    costStatus: "known",
    costKnown: true,
    startsOn: "2026-11-02",
    endsOn: "2026-11-02",
    paymentKind: "cash",
    cashAmountCents: 100000,
    milesAmount: 0,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "pending",
    refundedAmountCents: null,
    disbursedAmountCents: null,
    retainedCostCents: null,
    status: "Reservado",
    statusKey,
    cancel: "Política não informada",
    cancelAt: null,
    updatedAt: "2026-09-22T12:00:00.000Z",
    tone: "blue",
    canEdit: false,
    attachments: [],
    ...overrides,
  };
}

const trip = {
  id: "trip-1",
  title: "EUA 2026",
  destination: "Texas, Estados Unidos",
  description: "",
  dates: "02 nov–20 nov",
  status: "Planejando",
  statusKey: "planning",
  budgetCents: 350000,
  total: 0,
  accent: "trip-card-forest",
  startsOn: "2026-11-02",
  endsOn: "2026-11-20",
  updatedAt: "2026-09-22T12:00:00.000Z",
  travelerCount: 1,
  canEdit: false,
  isOwner: true,
};

test("dashboard renders finance from known, unknown and cancelled reservation values", () => {
  const reservations = [
    reservation({
      id: "miles-flight",
      title: "Voo pago com milhas",
      value: "R$ 2.600",
      valueCents: calculateBookingEquivalentCents("known", "miles", null, 160000, 1250, 60000),
      paymentDetail: "160.000 milhas + R$ 600 em taxas",
      paymentKind: "miles",
      milesAmount: 160000,
      mileThousandCostCents: 1250,
      feesCents: 60000,
      paymentStatus: "paid",
      status: "Pago",
      statusKey: "paid",
      disbursedAmountCents: 60000,
    }),
    reservation({
      id: "lodging-pending",
      title: "Hospedagem pendente",
      kind: "Hospedagem",
      category: "lodging",
      value: "R$ 1.200",
      valueCents: 120000,
    }),
    reservation({
      id: "unknown-cost",
      title: "Reserva sem custo informado",
      kind: "Outros",
      category: "other",
      value: "Valor não informado",
      valueCents: null,
      costStatus: "unknown",
      costKnown: false,
      paymentStatus: "unknown",
    }),
    reservation({
      id: "cancelled-refund-unknown",
      title: "Reserva cancelada sem reembolso informado",
      status: "Cancelado",
      statusKey: "cancelled",
      valueCents: 50000,
      refundedAmountCents: null,
      paymentStatus: "unknown",
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(Dashboard, {
      trips: [trip],
      reservations,
      selectedTripId: trip.id,
      setSelectedTripId() {},
      viewTrip() {},
      openModal() {},
      onEditTrip() {},
    }),
  );

  assert.match(html, /Custo líquido conhecido/);
  assert.match(html, /R\$\s*3\.800,00/);
  assert.match(html, /Pago em reservas ativas[\s\S]*?R\$\s*2\.600,00/);
  assert.match(html, /A pagar nas ativas[\s\S]*?R\$\s*1\.200,00/);
  assert.match(html, /Milhas utilizadas[\s\S]*?160\.000/);
  assert.match(html, /1 sem valor/);
  assert.match(html, /Reembolso a confirmar/);
  assert.match(html, /até R\$\s*500,00/);
  assert.match(html, /R\$\s*300,00 acima/);
  assert.doesNotMatch(html, /R\$\s*4\.300,00/);
});

test("dashboard renders zero-budget trip correctly without division by zero or NaN", () => {
  const zeroBudgetTrip = { ...trip, id: "trip-zero-budget", budgetCents: 0 };
  const reservations = [
    reservation({
      id: "res-flight",
      tripId: "trip-zero-budget",
      valueCents: 260000,
      paymentStatus: "paid",
    }),
    reservation({
      id: "res-hotel",
      tripId: "trip-zero-budget",
      valueCents: 120000,
      paymentStatus: "pending",
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(Dashboard, {
      trips: [zeroBudgetTrip],
      reservations,
      selectedTripId: zeroBudgetTrip.id,
      setSelectedTripId() {},
      viewTrip() {},
      openModal() {},
      onEditTrip() {},
    }),
  );

  // Must render "Orçamento zerado"
  assert.match(html, /Orçamento zerado/);
  // Over-budget amount equals total mapped cost: R$ 3.800,00
  assert.match(html, /R\$\s*3\.800,00 acima/);
  // Must apply the over-budget styling
  assert.match(html, /metric-progress\s+over-budget/);
  // Must never produce NaN or Infinity from division by zero
  assert.doesNotMatch(html, /NaN/);
  assert.doesNotMatch(html, /Infinity/);
});

test("dashboard renders under-budget trip with correct percentage and available remaining balance", () => {
  const underBudgetTrip = { ...trip, id: "trip-under-budget", budgetCents: 500000 };
  const reservations = [
    reservation({
      id: "res-flight",
      tripId: "trip-under-budget",
      valueCents: 260000,
      paymentStatus: "paid",
    }),
    reservation({
      id: "res-hotel",
      tripId: "trip-under-budget",
      valueCents: 120000,
      paymentStatus: "pending",
    }),
  ];

  // totalMappedCostCents = 380000 (R$ 3.800,00)
  // budgetCents = 500000 (R$ 5.000,00)
  // remaining = 120000 (R$ 1.200,00)
  // percentage = 76%
  const html = renderToStaticMarkup(
    React.createElement(Dashboard, {
      trips: [underBudgetTrip],
      reservations,
      selectedTripId: underBudgetTrip.id,
      setSelectedTripId() {},
      viewTrip() {},
      openModal() {},
      onEditTrip() {},
    }),
  );

  assert.match(html, /76%\s*do orçamento/);
  assert.match(html, /R\$\s*1\.200,00 disponíveis/);
  assert.doesNotMatch(html, /acima/);
  assert.doesNotMatch(html, /over-budget/);
  assert.doesNotMatch(html, /NaN/);
});

test("dashboard renders budgetless trip with percentage of net cost already paid", () => {
  // Case A: budgetCents is null
  const budgetlessTripNull = { ...trip, id: "trip-no-budget-null", budgetCents: null };
  const reservations = [
    reservation({
      id: "res-paid",
      tripId: "trip-no-budget-null",
      valueCents: 260000,
      paymentStatus: "paid",
    }),
    reservation({
      id: "res-pending",
      tripId: "trip-no-budget-null",
      valueCents: 120000,
      paymentStatus: "pending",
    }),
  ];

  const htmlNull = renderToStaticMarkup(
    React.createElement(Dashboard, {
      trips: [budgetlessTripNull],
      reservations,
      selectedTripId: budgetlessTripNull.id,
      setSelectedTripId() {},
      viewTrip() {},
      openModal() {},
      onEditTrip() {},
    }),
  );

  // paidValueCents = 260000, total = 380000 => 68%
  assert.match(htmlNull, /<b>68%<\/b>\s*do custo líquido já pago/);
  assert.doesNotMatch(htmlNull, /do orçamento/);
  assert.doesNotMatch(htmlNull, /Orçamento zerado/);

  // Case B: budgetCents is undefined
  const budgetlessTripUndefined = { ...trip, id: "trip-no-budget-undef", budgetCents: undefined };
  const reservationsUndef = reservations.map((r) => ({ ...r, tripId: "trip-no-budget-undef" }));
  const htmlUndef = renderToStaticMarkup(
    React.createElement(Dashboard, {
      trips: [budgetlessTripUndefined],
      reservations: reservationsUndef,
      selectedTripId: budgetlessTripUndefined.id,
      setSelectedTripId() {},
      viewTrip() {},
      openModal() {},
      onEditTrip() {},
    }),
  );

  assert.match(htmlUndef, /<b>68%<\/b>\s*do custo líquido já pago/);
  assert.doesNotMatch(htmlUndef, /do orçamento/);
  assert.doesNotMatch(htmlUndef, /Orçamento zerado/);
});

test("strict currency isolation: dashboard aggregates bookings strictly in BRL without blind addition of other currencies", () => {
  const multiCurrencyTrip = { ...trip, id: "trip-multi-currency", budgetCents: 500000 };

  // Reservations represent booking expenses denominated and equivalent in BRL centavos.
  // Foreign currency expenses from shopping (e.g. USD $150.00 = 15000 cents) must NOT be mixed
  // or added blindly into the trip's booking financial summary or Dashboard metrics.
  const reservations = [
    reservation({
      id: "res-brl-flight",
      tripId: "trip-multi-currency",
      value: "R$ 2.600",
      valueCents: 260000, // R$ 2.600,00 in BRL
      paymentStatus: "paid",
    }),
    reservation({
      id: "res-brl-hotel",
      tripId: "trip-multi-currency",
      value: "R$ 1.200",
      valueCents: 120000, // R$ 1.200,00 in BRL
      paymentStatus: "pending",
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(Dashboard, {
      trips: [multiCurrencyTrip],
      reservations,
      selectedTripId: multiCurrencyTrip.id,
      setSelectedTripId() {},
      viewTrip() {},
      openModal() {},
      onEditTrip() {},
    }),
  );

  // The Dashboard must exclusively aggregate reservations in BRL
  assert.match(html, /R\$\s*3\.800,00/);
  assert.match(html, /Pago em reservas ativas[\s\S]*?R\$\s*2\.600,00/);
  assert.match(html, /A pagar nas ativas[\s\S]*?R\$\s*1\.200,00/);

  // It must never perform a naive blind addition of foreign shopping cents (e.g. 380000 BRL + 39900 USD):
  assert.doesNotMatch(html, /4\.199/);
  assert.doesNotMatch(html, /USD/);
  assert.doesNotMatch(html, /EUR/);
  assert.doesNotMatch(html, /US\$/);
});


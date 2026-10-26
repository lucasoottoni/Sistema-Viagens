import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

async function loadReservationRowModule() {
  const filePath = path.resolve("./features/bookings/row.tsx");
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

const { mod, source } = await loadReservationRowModule();

function sampleReservation(overrides = {}) {
  return {
    id: "res-test-1",
    tripId: "trip-test-1",
    icon: "flight",
    kind: "Voo",
    category: "flight",
    title: "Voo São Paulo - Santiago",
    detail: "GRU -> SCL",
    tripTitle: "Férias no Chile",
    periodSummary: "10 de nov. de 2026 · 14:00",
    durationLabel: "4h 15m",
    checkInLabel: "Check-in: 10/11 12:00",
    checkOutLabel: "Chegada: 10/11 18:15",
    externalUrl: "https://www.latamairlines.com/br/pt/reserva/XYZ987",
    externalUrlLabel: "LATAM Airlines",
    confirmationCode: "XYZ987",
    cancellationPolicy: "Cancelamento com taxa",
    notes: "Assento janela confirmado",
    value: "R$ 1.850",
    paymentDetail: "Cartão de crédito · 1x",
    valueCents: 185000,
    costStatus: "known",
    costKnown: true,
    startsOn: "2026-11-10",
    endsOn: "2026-11-10",
    paymentKind: "cash",
    cashAmountCents: 185000,
    milesAmount: 0,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "paid",
    refundedAmountCents: null,
    disbursedAmountCents: 185000,
    retainedCostCents: null,
    status: "Confirmada",
    statusKey: "reserved",
    cancel: "Cancelável até 09/11",
    cancelAt: "2026-11-09T14:00:00Z",
    updatedAt: "2026-09-22T10:00:00Z",
    tone: "forest",
    canEdit: true,
    attachments: [],
    ...overrides,
  };
}

function sampleAttachment(overrides = {}) {
  return {
    id: "att-test-1",
    clientRequestId: "req-1",
    uploadedBy: "user-1",
    storagePath: "trips/trip-test-1/bookings/res-test-1/bilhete.pdf",
    fileName: "bilhete_embarque.pdf",
    contentType: "application/pdf",
    sizeBytes: 204800,
    createdAt: "2026-09-22T10:00:00Z",
    lifecycleStatus: "ready",
    ...overrides,
  };
}

test("exports ReservationRow and ReservationCategoryIcon with valid category SVGs", () => {
  assert.equal(typeof mod.ReservationRow, "function");
  assert.equal(typeof mod.ReservationCategoryIcon, "function");

  const categories = [
    "flight",
    "lodging",
    "car_rental",
    "transport",
    "fuel",
    "insurance",
    "activity",
    "toll",
    "food",
    "other",
  ];

  for (const cat of categories) {
    const svg = renderToStaticMarkup(
      React.createElement(mod.ReservationCategoryIcon, { category: cat }),
    );
    assert.match(svg, /^<svg[^>]*width="20"[^>]*height="20"/);
    assert.match(svg, /viewBox="0 0 24 24"/);
    assert.match(svg, /fill="none"/);
    assert.match(svg, /aria-hidden="true"/);
  }
});

test("displays core reservation identity, category, status, and period labels in SSR markup", () => {
  const reservation = sampleReservation();
  const html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
    }),
  );

  // Card container and category/status classes
  assert.match(html, /^<article class="reservation-card cat-flight">/);
  assert.match(html, /<span class="reservation-icon-badge" aria-hidden="true">/);
  assert.match(html, /<span class="category-chip">Voo<\/span>/);
  assert.match(html, /<span class="status-pill status-reserved">Confirmada<\/span>/);

  // Title and Trip Title
  assert.match(html, /<h3>Voo São Paulo - Santiago<\/h3>/);
  assert.match(html, /<p class="reservation-card-detail">Férias no Chile<\/p>/);

  // Check-in, Check-out, Duration, and Cancellation pills
  assert.match(html, /<span class="meta-pill period-pill">Check-in: 10\/11 12:00<\/span>/);
  assert.match(html, /<span class="meta-pill period-pill">Chegada: 10\/11 18:15<\/span>/);
  assert.match(html, /<span class="meta-pill duration-pill">4h 15m<\/span>/);
  assert.match(html, /<span class="meta-pill cancel-pill">Cancelável até 09\/11<\/span>/);
});

test("falls back to periodSummary when checkInLabel is absent", () => {
  const reservation = sampleReservation({
    checkInLabel: null,
    checkOutLabel: null,
    durationLabel: null,
    periodSummary: "10 de nov. de 2026",
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
    }),
  );

  assert.match(html, /<span class="meta-pill period-pill">10 de nov\. de 2026<\/span>/);
  assert.doesNotMatch(html, /duration-pill/);
});

test("renders value, payment details, and optional retained net cost", () => {
  // Standard full payment
  const stdHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 2.400",
        paymentDetail: "Pontos + Taxas",
        refundedAmountCents: null,
        retainedCostCents: null,
      }),
      onEdit: () => {},
    }),
  );
  assert.match(stdHtml, /<strong>R\$ 2\.400<\/strong>/);
  assert.match(stdHtml, /<small>Pontos \+ Taxas<\/small>/);
  assert.doesNotMatch(stdHtml, /Custo líquido/);

  // Partial refund with retained cost
  const refundHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 1.000",
        paymentDetail: "Reembolso parcial processado",
        refundedAmountCents: 65000,
        retainedCostCents: 35000,
      }),
      onEdit: () => {},
    }),
  );
  assert.match(refundHtml, /<strong>R\$ 1\.000<\/strong>/);
  assert.match(refundHtml, /<small>Custo líquido R\$\s*350<\/small>/);
});

test("renders edit control only when canEdit is true", () => {
  // canEdit = true
  const editableHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({ title: "Hotel Bellavista", canEdit: true }),
      onEdit: () => {},
    }),
  );
  assert.match(
    editableHtml,
    /<button type="button" class="row-menu" aria-label="Editar Hotel Bellavista">Editar<\/button>/,
  );

  // canEdit = false
  const readOnlyHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({ title: "Hotel Bellavista", canEdit: false }),
      onEdit: () => {},
    }),
  );
  assert.doesNotMatch(readOnlyHtml, /class="row-menu"/);
  assert.doesNotMatch(readOnlyHtml, /aria-label="Editar Hotel Bellavista"/);
});

test("renders external link safely with target='_blank' and rel='noopener noreferrer'", () => {
  const reservation = sampleReservation({
    externalUrl: "https://www.booking.com/hotel/cl/bellavista.pt-br.html",
    externalUrlLabel: "Booking.com",
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
    }),
  );

  // Security attributes on outbound link
  assert.match(html, /<a[^>]*class="file-chip link-chip"/);
  assert.match(html, /href="https:\/\/www\.booking\.com\/hotel\/cl\/bellavista\.pt-br\.html"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);

  // Link title and clean hostname
  assert.match(html, /<strong>Booking\.com<\/strong>/);
  assert.match(html, /<span class="link-chip-url">booking\.com<\/span>/);
  assert.match(html, /<span class="link-chip-cta">Abrir ↗<\/span>/);
});

test("renders optional attachment cards through injected renderAttachmentCard callback", () => {
  const att1 = sampleAttachment({ id: "att-1", fileName: "voucher_hotel.pdf" });
  const att2 = sampleAttachment({ id: "att-2", fileName: "recibo_taxas.pdf" });
  const reservation = sampleReservation({
    title: "Reserva de Hotel",
    externalUrl: null,
    attachments: [att1, att2],
  });

  // With renderAttachmentCard injected
  const withSlotHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
      renderAttachmentCard: (attachment) =>
        React.createElement("div", { key: attachment.id, className: "injected-card" }, attachment.fileName),
    }),
  );

  assert.match(
    withSlotHtml,
    /<div class="reservation-attachments" aria-label="Links e comprovantes de Reserva de Hotel">/,
  );
  assert.match(withSlotHtml, /<div class="injected-card">voucher_hotel\.pdf<\/div>/);
  assert.match(withSlotHtml, /<div class="injected-card">recibo_taxas\.pdf<\/div>/);

  // Without renderAttachmentCard
  const withoutSlotHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
    }),
  );
  // With no externalUrl and no renderAttachmentCard, hasLinksOrFiles is false
  assert.doesNotMatch(withoutSlotHtml, /class="reservation-attachments"/);
  assert.doesNotMatch(withoutSlotHtml, /injected-card/);
});

test("renders extra details (confirmation code, cancellation policy, notes) when present", () => {
  const reservation = sampleReservation({
    externalUrl: null,
    externalUrlLabel: "Decolar",
    confirmationCode: "DEC-998877",
    cancellationPolicy: "Reembolso integral em até 7 dias",
    notes: "Solicitado quarto silencioso em andar alto",
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
    }),
  );

  assert.match(html, /<div class="reservation-card-extra">/);
  assert.match(html, /<span>Fornecedor: Decolar<\/span>/);
  assert.match(html, /<span>Confirmação: <strong>DEC-998877<\/strong><\/span>/);
  assert.match(html, /<span>Política: Reembolso integral em até 7 dias<\/span>/);
  assert.match(html, /<span class="reservation-card-note">Solicitado quarto silencioso em andar alto<\/span>/);
});

test("omits extra section when no extra fields are present", () => {
  const reservation = sampleReservation({
    externalUrl: null,
    externalUrlLabel: null,
    confirmationCode: null,
    cancellationPolicy: null,
    notes: null,
  });

  const html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation,
      onEdit: () => {},
    }),
  );

  assert.doesNotMatch(html, /reservation-card-extra/);
});

test("ReservationRow renders financial amounts with exact monetary precision without rounding cents", () => {
  // 1. Integer value in reais (260000 cents -> "R$ 2.600")
  const intHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 2.600",
        valueCents: 260000,
        paymentDetail: "Pago · Desembolso R$ 2.600",
      }),
      onEdit: () => {},
    }),
  );
  assert.match(intHtml, /<strong>R\$[\s\u00a0]*2\.600<\/strong>/);
  assert.doesNotMatch(intHtml, /2\.600,00/);
  assert.match(intHtml, /<small>Pago · Desembolso R\$[\s\u00a0]*2\.600<\/small>/);

  // 2. Value with 50 cents (260050 cents -> "R$ 2.600,50")
  const cents50Html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 2.600,50",
        valueCents: 260050,
        paymentDetail: "Pago · Desembolso R$ 2.600,50",
      }),
      onEdit: () => {},
    }),
  );
  assert.match(cents50Html, /<strong>R\$[\s\u00a0]*2\.600,50<\/strong>/);
  assert.doesNotMatch(cents50Html, /2\.601/);

  // 3. Value with 5 cents (260005 cents -> "R$ 2.600,05")
  const cents05Html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 2.600,05",
        valueCents: 260005,
        paymentDetail: "Pago · Desembolso R$ 2.600,05",
      }),
      onEdit: () => {},
    }),
  );
  assert.match(cents05Html, /<strong>R\$[\s\u00a0]*2\.600,05<\/strong>/);
  assert.doesNotMatch(cents05Html, /2\.600,5/);
  assert.doesNotMatch(cents05Html, /2\.601/);

  // 4. Value zero (0 cents -> "R$ 0")
  const zeroHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 0",
        valueCents: 0,
        paymentDetail: "Sem custo direto",
      }),
      onEdit: () => {},
    }),
  );
  assert.match(zeroHtml, /<strong>R\$[\s\u00a0]*0<\/strong>/);
  assert.doesNotMatch(zeroHtml, /R\$[\s\u00a0]*0,00/);

  // 5. Unknown cost: preserved as "Valor não informado" / "Custo não informado", without becoming zero
  const unknownHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "Valor não informado",
        valueCents: null,
        costStatus: "unknown",
        costKnown: false,
        paymentDetail: "Custo não informado · Pendente",
      }),
      onEdit: () => {},
    }),
  );
  assert.match(unknownHtml, /<strong>Valor não informado<\/strong>/);
  assert.match(unknownHtml, /<small>Custo não informado · Pendente<\/small>/);
  assert.doesNotMatch(unknownHtml, /<strong>R\$/);
  assert.doesNotMatch(unknownHtml, /Custo líquido/);
});

test("ReservationRow renders partial refund and retained net cost with exact cents precision", () => {
  // Retained cost with 50 cents (35050 cents -> "R$ 350,50")
  const retained50Html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 1.000,50",
        paymentDetail: "Reembolsado R$ 650",
        refundedAmountCents: 65000,
        retainedCostCents: 35050,
      }),
      onEdit: () => {},
    }),
  );
  assert.match(retained50Html, /<small>Custo líquido R\$[\s\u00a0]*350,50<\/small>/);
  assert.doesNotMatch(retained50Html, /351/);

  // Retained cost with 5 cents (35005 cents -> "R$ 350,05")
  const retained05Html = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 1.000,05",
        paymentDetail: "Reembolsado R$ 650",
        refundedAmountCents: 65000,
        retainedCostCents: 35005,
      }),
      onEdit: () => {},
    }),
  );
  assert.match(retained05Html, /<small>Custo líquido R\$[\s\u00a0]*350,05<\/small>/);
  assert.doesNotMatch(retained05Html, /350,5/);

  // Retained cost integer (35000 cents -> "R$ 350")
  const retainedIntHtml = renderToStaticMarkup(
    React.createElement(mod.ReservationRow, {
      reservation: sampleReservation({
        value: "R$ 1.000",
        paymentDetail: "Reembolsado R$ 650",
        refundedAmountCents: 65000,
        retainedCostCents: 35000,
      }),
      onEdit: () => {},
    }),
  );
  assert.match(retainedIntHtml, /<small>Custo líquido R\$[\s\u00a0]*350<\/small>/);
  assert.doesNotMatch(retainedIntHtml, /350,00/);
});

test("formatBookingMoney exports exact formatting logic directly from row module", () => {
  assert.equal(typeof mod.formatBookingMoney, "function");
  assert.match(mod.formatBookingMoney(260000), /R\$[\s\u00a0]*2\.600$/);
  assert.match(mod.formatBookingMoney(260050), /R\$[\s\u00a0]*2\.600,50$/);
  assert.match(mod.formatBookingMoney(260005), /R\$[\s\u00a0]*2\.600,05$/);
  assert.match(mod.formatBookingMoney(0), /R\$[\s\u00a0]*0$/);
  assert.equal(mod.formatBookingMoney(null), null);
  assert.equal(mod.formatBookingMoney(undefined), null);
  assert.equal(mod.formatBookingMoney(Number.NaN), null);
});

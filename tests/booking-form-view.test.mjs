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

async function loadBookingFormModule() {
  // 1. dates.ts
  const datesCode = await readFile(path.resolve("./lib/dates.ts"), "utf8");
  const datesJs = transpileTsx(datesCode);
  const datesMod = { exports: {} };
  const datesFn = new Function("React", "require", "exports", "module", datesJs);
  datesFn(React, (id) => {
    throw new Error(`Unknown require in dates loader: ${id}`);
  }, datesMod.exports, datesMod);

  // 2. money.ts
  const moneyCode = await readFile(path.resolve("./lib/money.ts"), "utf8");
  const moneyJs = transpileTsx(moneyCode);
  const moneyMod = { exports: {} };
  const moneyFn = new Function("React", "require", "exports", "module", moneyJs);
  moneyFn(React, (id) => {
    throw new Error(`Unknown require in money loader: ${id}`);
  }, moneyMod.exports, moneyMod);

  // 3. date-range-field.tsx
  const dateRangeCode = await readFile(path.resolve("./lib/date-range-field.tsx"), "utf8");
  const dateRangeJs = transpileTsx(dateRangeCode);
  const dateRangeMod = { exports: {} };
  const dateRangeFn = new Function("React", "require", "exports", "module", dateRangeJs);
  dateRangeFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/dates") return datesMod.exports;
    throw new Error(`Unknown require in date-range-field loader: ${id}`);
  }, dateRangeMod.exports, dateRangeMod);

  // 4. date-field.tsx
  const dateFieldCode = await readFile(path.resolve("./lib/date-field.tsx"), "utf8");
  const dateFieldJs = transpileTsx(dateFieldCode);
  const dateFieldMod = { exports: {} };
  const dateFieldFn = new Function("React", "require", "exports", "module", dateFieldJs);
  dateFieldFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/dates") return datesMod.exports;
    throw new Error(`Unknown require in date-field loader: ${id}`);
  }, dateFieldMod.exports, dateFieldMod);

  // 5. select-field.tsx
  const selectFieldCode = await readFile(path.resolve("./lib/select-field.tsx"), "utf8");
  const selectFieldJs = transpileTsx(selectFieldCode);
  const selectFieldMod = { exports: {} };
  const selectFieldFn = new Function("React", "require", "exports", "module", selectFieldJs);
  selectFieldFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in select-field loader: ${id}`);
  }, selectFieldMod.exports, selectFieldMod);

  // 6. versioned-draft-notice.tsx
  const versionedNoticeCode = await readFile(path.resolve("./features/forms/versioned-draft-notice.tsx"), "utf8");
  const versionedNoticeJs = transpileTsx(versionedNoticeCode);
  const versionedNoticeMod = { exports: {} };
  const versionedNoticeFn = new Function("React", "require", "exports", "module", versionedNoticeJs);
  versionedNoticeFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in versioned-draft-notice loader: ${id}`);
  }, versionedNoticeMod.exports, versionedNoticeMod);

  // 7. row.tsx (ReservationCategoryIcon)
  const rowCode = await readFile(path.resolve("./features/bookings/row.tsx"), "utf8");
  const rowJs = transpileTsx(rowCode);
  const rowMod = { exports: {} };
  const rowFn = new Function("React", "require", "exports", "module", rowJs);
  rowFn(React, (id) => {
    if (id === "react") return React;
    throw new Error(`Unknown require in row loader: ${id}`);
  }, rowMod.exports, rowMod);

  // 8. attachments.tsx
  const attachmentsCode = await readFile(path.resolve("./features/bookings/attachments.tsx"), "utf8");
  const attachmentsJs = transpileTsx(attachmentsCode);
  const attachmentsMod = { exports: {} };
  const attachmentsFn = new Function("React", "require", "exports", "module", attachmentsJs);
  attachmentsFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/use-dialog-focus") return { useDialogFocus: () => {} };
    if (id === "@/features/bookings/model") return {};
    throw new Error(`Unknown require in attachments loader: ${id}`);
  }, attachmentsMod.exports, attachmentsMod);

  // 9. booking-form.tsx
  const bookingFormCode = await readFile(path.resolve("./features/bookings/booking-form.tsx"), "utf8");
  const bookingFormJs = transpileTsx(bookingFormCode);
  const bookingFormMod = { exports: {} };
  const bookingFormFn = new Function("React", "require", "exports", "module", bookingFormJs);
  bookingFormFn(React, (id) => {
    if (id === "react") return React;
    if (id === "@/lib/date-field") return dateFieldMod.exports;
    if (id === "@/lib/date-range-field") return dateRangeMod.exports;
    if (id === "@/lib/select-field") return selectFieldMod.exports;
    if (id === "@/lib/money") return moneyMod.exports;
    if (id === "@/lib/booking-finance") return {};
    if (id === "@/features/trips/model") return {};
    if (id === "@/features/bookings/row") return rowMod.exports;
    if (id === "@/features/bookings/attachments") return attachmentsMod.exports;
    if (id === "@/features/forms/versioned-draft-notice") return versionedNoticeMod.exports;
    if (id === "@/features/bookings/model") return {};
    throw new Error(`Unknown require in booking-form loader: ${id}`);
  }, bookingFormMod.exports, bookingFormMod);

  return {
    BookingForm: bookingFormMod.exports.BookingForm,
    BOOKING_CATEGORY_OPTIONS: bookingFormMod.exports.BOOKING_CATEGORY_OPTIONS,
    BOOKING_STATUS_OPTIONS: bookingFormMod.exports.BOOKING_STATUS_OPTIONS,
    BOOKING_PAYMENT_STATUS_OPTIONS: bookingFormMod.exports.BOOKING_PAYMENT_STATUS_OPTIONS,
    BOOKING_COST_STATUS_OPTIONS: bookingFormMod.exports.BOOKING_COST_STATUS_OPTIONS,
    source: bookingFormCode,
  };
}

const {
  BookingForm,
  BOOKING_CATEGORY_OPTIONS,
  BOOKING_STATUS_OPTIONS,
  BOOKING_PAYMENT_STATUS_OPTIONS,
  BOOKING_COST_STATUS_OPTIONS,
  source,
} = await loadBookingFormModule();

const mockTrips = [
  {
    id: "trip-1",
    title: "Viagem a Paris",
    destination: "França",
    startsOn: "2026-10-01",
    endsOn: "2026-10-15",
  },
  {
    id: "trip-2",
    title: "Férias em Roma",
    destination: "Itália",
    startsOn: "2026-11-01",
    endsOn: "2026-11-10",
  },
];

function sampleReservation(overrides = {}) {
  return {
    id: "booking-10",
    tripId: "trip-1",
    icon: "flight",
    kind: "Voo",
    category: "flight",
    title: "Voo Air France AF123",
    detail: "GRU -> CDG",
    tripTitle: "Viagem a Paris",
    periodSummary: "01/10/2026",
    durationLabel: null,
    checkInLabel: null,
    checkOutLabel: null,
    externalUrl: "https://airfrance.com/booking/XYZ",
    externalUrlLabel: "Air France",
    confirmationCode: "AFXYZ1",
    cancellationPolicy: "Reembolso até 48h antes",
    notes: "Assento 12A na janela",
    value: "R$ 4.500,00",
    paymentDetail: "Em reais",
    valueCents: 450000,
    costStatus: "known",
    costKnown: true,
    startsOn: "2026-10-01",
    endsOn: "2026-10-02",
    paymentKind: "cash",
    cashAmountCents: 450000,
    milesAmount: 0,
    mileThousandCostCents: null,
    feesCents: 0,
    paymentStatus: "paid",
    refundedAmountCents: null,
    disbursedAmountCents: 450000,
    retainedCostCents: 450000,
    status: "Confirmado",
    statusKey: "reserved",
    cancel: "",
    cancelAt: null,
    updatedAt: "2026-09-20T12:00:00Z",
    tone: "neutral",
    canEdit: true,
    attachments: [],
    ...overrides,
  };
}

function sampleAttachment(overrides = {}) {
  return {
    id: "att-1",
    clientRequestId: "req-1",
    uploadedBy: "user-1",
    storagePath: "trips/trip-1/bookings/booking-10/bilhete.pdf",
    fileName: "bilhete.pdf",
    contentType: "application/pdf",
    sizeBytes: 1024 * 500,
    createdAt: "2026-09-21T10:00:00Z",
    lifecycleStatus: "ready",
    ...overrides,
  };
}

test("exports BookingForm and auxiliary options with 'use client' directive", () => {
  assert.equal(typeof BookingForm, "function");
  assert.match(source, /^"use client";/);
  assert.ok(Array.isArray(BOOKING_CATEGORY_OPTIONS));
  assert.equal(BOOKING_CATEGORY_OPTIONS.length, 14);
  assert.ok(Array.isArray(BOOKING_STATUS_OPTIONS));
  assert.equal(BOOKING_STATUS_OPTIONS.length, 4);
  assert.ok(Array.isArray(BOOKING_PAYMENT_STATUS_OPTIONS));
  assert.equal(BOOKING_PAYMENT_STATUS_OPTIONS.length, 3);
  assert.ok(Array.isArray(BOOKING_COST_STATUS_OPTIONS));
  assert.equal(BOOKING_COST_STATUS_OPTIONS.length, 2);
});

test("renders creation mode with initial fields, category tiles, and initial focus", () => {
  const html = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      hasStaleDraft: false,
      staleDraftChanges: [],
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  // Form container
  assert.match(html, /<form class="app-form booking-form modal-form-shell"[^>]*noValidate=""[^>]*>/i);

  // Context section: SelectField for trip
  assert.match(html, /Viagem da reserva/);
  assert.match(html, /Viagem a Paris/);

  // Category section: Category tiles
  assert.match(html, /role="group" aria-label="Tipo de reserva"/);
  assert.match(html, /class="category-tile cat-flight selected"/);
  assert.match(html, /Voo/);
  assert.match(html, /Hospedagem/);
  assert.match(html, /Carro/);

  // Initial focus on Description
  assert.match(html, /data-dialog-initial-focus="true"/);
  assert.match(html, /name="title"/);
  assert.match(html, /placeholder="Companhia e trecho"/);

  // Period: DateRangeField
  assert.match(html, /aria-label="Período da reserva"/);
  assert.match(html, /name="start"/);
  assert.match(html, /name="end"/);

  // Payment: cash default
  assert.match(html, /Situação do custo/);
  assert.match(html, /Valor já informado/);
  assert.match(html, /Forma de pagamento/);
  assert.match(html, /name="cashAmount"/);

  // Status and details
  assert.match(html, /name="status"/);
  assert.match(html, /name="paymentStatus"/);
  assert.match(html, /name="cancelUntil"/);
  assert.match(html, /name="externalUrlLabel"/);
  assert.match(html, /name="confirmationCode"/);
  assert.match(html, /name="externalUrl"/);
  assert.match(html, /name="cancellationPolicy"/);
  assert.match(html, /name="notes"/);

  // Attachment picker
  assert.match(html, /Selecionar comprovante/);
  assert.match(html, /name="attachment"/);

  // Action buttons
  assert.match(html, />Cancelar<\/button>/);
  assert.match(html, />Salvar reserva<\/button>/);
  assert.doesNotMatch(html, /Salvar alterações/);
  assert.doesNotMatch(html, /Excluir reserva/);
});

test("renders editing mode with populated values, locked trip, and 'Salvar alterações'", () => {
  const booking = sampleReservation();
  const html = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: {
        tripId: booking.tripId,
        title: booking.title,
        category: booking.category,
        start: booking.startsOn,
        end: booking.endsOn,
        cashAmount: "4.500,00",
        confirmationCode: booking.confirmationCode,
        externalUrl: booking.externalUrl,
      },
      editingBooking: booking,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  // Hidden tripId input when editing
  assert.match(html, /<input type="hidden" name="tripId" value="trip-1"\/>/);
  assert.match(html, /class="select-field\s+disabled"/);
  assert.match(html, /aria-label="Viagem da reserva"[^>]*disabled/);

  // Populated title and fields
  assert.match(html, /value="Voo Air France AF123"/);
  assert.match(html, /value="4.500,00"/);
  assert.match(html, /value="AFXYZ1"/);

  // Action buttons: Delete and Save Changes
  assert.match(html, /Excluir reserva/);
  assert.match(html, /Salvar alterações/);
});

test("renders costStatus === 'unknown' showing callout without amount fields", () => {
  const html = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: {
        tripId: "trip-1",
        costStatus: "unknown",
      },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  // Unknown cost callout
  assert.match(html, /class="cost-unknown-callout" role="status"/);
  assert.match(html, /Custo ainda não informado/);
  assert.match(html, /A reserva será salva sem valor/);

  // No cash/miles fields
  assert.doesNotMatch(html, /name="cashAmount"/);
  assert.doesNotMatch(html, /name="miles"/);
  assert.doesNotMatch(html, /name="mileCost"/);
  assert.doesNotMatch(html, /Forma de pagamento/);
});

test("renders miles inputs and cost preview when paymentType === 'miles'", () => {
  const html = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: {
        tripId: "trip-1",
        costStatus: "known",
        paymentType: "miles",
        miles: "45.000",
        mileCost: "25,00",
        fees: "65,50",
      },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  // Miles inputs
  assert.match(html, /name="miles"/);
  assert.match(html, /value="45.000"/);
  assert.match(html, /name="mileCost"/);
  assert.match(html, /value="25,00"/);
  assert.match(html, /name="fees"/);
  assert.match(html, /value="65,50"/);

  // Cost preview: 45 * 25 + 65.50 = 1125 + 65.50 = 1190.50
  assert.match(html, /class="cost-preview"/);
  assert.match(html, /Valor equivalente/);
  assert.match(html, /1\.190,50/);
  assert.match(html, /45\.000 milhas/);
});

test("renders existing attachments with AttachmentCard and removal confirmation", () => {
  const att1 = sampleAttachment({ id: "att-1", fileName: "recibo.pdf" });
  const att2 = sampleAttachment({ id: "att-2", fileName: "cartao-embarque.pdf" });
  const booking = sampleReservation({ attachments: [att1, att2] });

  // Normal view
  const htmlNormal = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: booking,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(htmlNormal, /class="existing-attachments" aria-label="Comprovantes salvos"/);
  assert.match(htmlNormal, /2 arquivos/);
  assert.match(htmlNormal, /recibo\.pdf/);
  assert.match(htmlNormal, /cartao-embarque\.pdf/);
  assert.match(htmlNormal, /Remover/);

  // Confirming removal for att-1
  const htmlConfirm = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: booking,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "att-1",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(htmlConfirm, /Confirmar remoção/);
  assert.match(htmlConfirm, /Manter arquivo/);
});

test("renders deletion confirmation box with impact warnings and confirmation buttons", () => {
  const att = sampleAttachment();
  const booking = sampleReservation({ title: "Hotel Grand Paris", attachments: [att] });

  const html = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: booking,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: true,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(html, /class="delete-impact-box booking-delete-impact" role="alert"/);
  assert.match(html, /Excluir “Hotel Grand Paris”?/);
  assert.match(html, /A reserva e o comprovante serão removidos permanentemente/);
  assert.match(html, /Sim, excluir/);
  assert.match(html, /Manter reserva/);
  assert.doesNotMatch(html, />Cancelar<\/button>/);
  assert.doesNotMatch(html, />Salvar alterações<\/button>/);
});

test("renders stale draft notice when hasStaleDraft is true and disables primary button", () => {
  const html = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: null,
      hasStaleDraft: true,
      staleDraftChanges: [
        { field: "Título", savedValue: "Voo Paris Alterado", currentValue: "Voo Paris" },
      ],
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(html, /Rascunho de versão anterior/);
  assert.match(html, /Voo Paris Alterado/);

  // Primary button must be disabled when hasStaleDraft is true
  const submitButton = html.match(/<button class="primary-button"[^>]*>[\s\S]*?<\/button>/)?.[0] || "";
  assert.ok(submitButton);
  assert.match(submitButton, /disabled=""/);
});

test("renders error message and disables buttons during busy state", () => {
  // 1. Error message
  const htmlError = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: false,
      error: "Ocorreu uma falha ao registrar o voo.",
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(htmlError, /<p class="form-error">Ocorreu uma falha ao registrar o voo\.<\/p>/);

  // 2. Busy state during save
  const htmlBusySave = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: true,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(htmlBusySave, /disabled=""/);
  assert.match(htmlBusySave, /Salvando…/);

  // 3. Busy state with selected file
  const mockFile = { name: "comprovante.png", size: 1024 * 200, type: "image/png" };
  const htmlBusyUpload = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: null,
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: true,
      error: null,
      selectedFile: mockFile,
      selectedFilePreview: "data:image/png;base64,123",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: false,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(htmlBusyUpload, /Enviando comprovante…/);
  assert.match(htmlBusyUpload, /comprovante\.png/);
  assert.match(htmlBusyUpload, /200 KB/);

  // 4. Busy state during delete
  const htmlBusyDelete = renderToStaticMarkup(
    React.createElement(BookingForm, {
      trips: mockTrips,
      draft: { tripId: "trip-1" },
      editingBooking: sampleReservation(),
      onDraftChange: () => {},
      onSubmit: () => {},
      onCancel: () => {},
      busy: true,
      error: null,
      selectedFile: null,
      selectedFilePreview: "",
      fileInputKey: 0,
      onSelectFile: () => {},
      onClearSelectedFile: () => {},
      confirmRemoveAttachmentId: "",
      removingAttachmentId: "",
      onConfirmAndRemoveAttachment: () => {},
      onKeepAttachment: () => {},
      confirmDeleteBooking: true,
      onStartDeleteBooking: () => {},
      onPerformDeleteBooking: () => {},
      onCancelDeleteBooking: () => {},
    }),
  );

  assert.match(htmlBusyDelete, /Excluindo…/);
});

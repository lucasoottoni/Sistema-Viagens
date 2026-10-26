import assert from "node:assert/strict";
import test from "node:test";
import {
  explainAppError,
  validateAttachmentInput,
  validateBookingInput,
  validateTripInput,
} from "../lib/validation.ts";
import {
  calculateMilesTotalCents,
  centsToInputValue,
  formatMoneyCents,
  parseMoneyToCents,
} from "../lib/money.ts";
import { sortReservations } from "../lib/reservation-sort.ts";
import { validateItineraryItem } from "../lib/itinerary.ts";

const validTrip = {
  title: "Chile e EUA",
  destination: "Santiago e Miami",
  description: "Viagem em família",
  startsOn: "2026-11-02",
  endsOn: "2026-11-20",
  status: "planning",
  budgetRaw: "1.000,00",
  budgetCents: 100000,
};

test("accepts a valid trip period and budget", () => {
  assert.equal(validateTripInput(validTrip), null);
});

test("rejects a trip whose arrival precedes departure", () => {
  assert.equal(
    validateTripInput({ ...validTrip, endsOn: "2026-07-20" }),
    "A data de chegada deve ser igual ou posterior à data de saída.",
  );
});

test("rejects invalid and negative trip budgets and accepts absent budget", () => {
  // Undefined and null with empty or omitted budgetRaw are valid (absent budget)
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "", budgetCents: undefined }),
    null,
  );
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "", budgetCents: null }),
    null,
  );
  const { budgetRaw: _raw, budgetCents: _cents, ...tripWithoutBudget } = validTrip;
  assert.equal(
    validateTripInput(tripWithoutBudget),
    null,
  );
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: undefined, budgetCents: undefined }),
    null,
  );
  // Valid budget
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "1.000,00", budgetCents: 100000 }),
    null,
  );
  // Invalid raw with null or undefined budgetCents
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "abc", budgetCents: null }),
    "Informe um orçamento válido.",
  );
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "abc", budgetCents: undefined }),
    "Informe um orçamento válido.",
  );
  // Negative
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "-1", budgetCents: -100 }),
    "O orçamento não pode ser negativo.",
  );
  // Unsafe integer
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "90071992547409,92", budgetCents: Number.MAX_SAFE_INTEGER + 1 }),
    "Informe um orçamento válido.",
  );
  // Fractional
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "12.5", budgetCents: 12.5 }),
    "Informe um orçamento válido.",
  );
  // Safe integer boundary
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "90071992547409,91", budgetCents: Number.MAX_SAFE_INTEGER }),
    null,
  );
});

test("validates editable trip details and status", () => {
  assert.equal(
    validateTripInput({ ...validTrip, status: "unknown" }),
    "Selecione um status válido para a viagem.",
  );
  assert.equal(
    validateTripInput({ ...validTrip, description: "x".repeat(2001) }),
    "A descrição deve ter no máximo 2.000 caracteres.",
  );
});

const validBooking = {
  tripId: "trip-id",
  title: "Hotel em Santiago",
  startsOn: "2026-11-02",
  endsOn: "2026-11-05",
  paymentKind: "cash",
  cashRaw: "850,00",
  cashAmountCents: 85000,
  milesAmount: null,
  mileCostRaw: "",
  mileThousandCostCents: null,
  feesRaw: "",
  feesCents: null,
  attachment: null,
};

test("validates booking periods and payment values", () => {
  assert.equal(validateBookingInput(validBooking), null);
  assert.equal(
    validateBookingInput({ ...validBooking, endsOn: "2026-11-01" }),
    "A data final da reserva deve ser igual ou posterior à data inicial.",
  );
  assert.equal(
    validateBookingInput({ ...validBooking, cashRaw: "-10", cashAmountCents: -1000 }),
    "O valor da reserva não pode ser negativo.",
  );
  assert.equal(
    validateBookingInput({
      ...validBooking,
      endsOn: "2026-11-25",
      tripStartsOn: "2026-11-02",
      tripEndsOn: "2026-11-20",
    }),
    "O período da reserva deve estar dentro das datas da viagem.",
  );
});

test("validates supplier, confirmation and reservation notes", () => {
  assert.equal(validateBookingInput({
    ...validBooking,
    externalUrl: "https://booking.example/reservation/123",
    externalUrlLabel: "Booking.com",
    confirmationCode: "ABC123",
    cancellationPolicy: "Reembolso integral até 30/10.",
    notes: "Check-in após 15h.",
  }), null);
  assert.equal(
    validateBookingInput({ ...validBooking, confirmationCode: "x".repeat(121) }),
    "O código de confirmação deve ter no máximo 120 caracteres.",
  );
  assert.equal(
    validateBookingInput({ ...validBooking, cancellationPolicy: "x".repeat(1001) }),
    "A política de cancelamento deve ter no máximo 1.000 caracteres.",
  );
  assert.equal(
    validateBookingInput({ ...validBooking, notes: "x".repeat(2001) }),
    "As observações da reserva devem ter no máximo 2.000 caracteres.",
  );
});

test("validates miles and attachments", () => {
  const milesBooking = {
    ...validBooking,
    paymentKind: "miles",
    cashRaw: "",
    cashAmountCents: null,
    milesAmount: 42000,
    mileCostRaw: "28,00",
    mileThousandCostCents: 2800,
  };
  assert.equal(validateBookingInput(milesBooking), null);
  assert.equal(
    validateBookingInput({ ...milesBooking, milesAmount: 0 }),
    "Informe uma quantidade de milhas maior que zero.",
  );
  assert.equal(
    validateBookingInput({
      ...validBooking,
      attachment: { size: 100, type: "application/zip" },
    }),
    "O comprovante deve ser PDF, JPG ou PNG.",
  );
  assert.equal(
    validateBookingInput({
      ...validBooking,
      attachment: { size: 10 * 1024 * 1024 + 1, type: "application/pdf" },
    }),
    "O comprovante deve ter no máximo 10 MB.",
  );
});

test("validates canonical 160.000 miles formula and refund bounds against known total", () => {
  const canonicalMilesBooking = {
    ...validBooking,
    paymentKind: "miles",
    cashRaw: "",
    cashAmountCents: null,
    milesAmount: 160000,
    mileCostRaw: "12,50",
    mileThousandCostCents: 1250,
    feesRaw: "600,00",
    feesCents: 60000,
    costStatus: "known",
  };
  // 160.000 miles * R$ 12,50 / 1000 + R$ 600 = R$ 2.600
  assert.equal(validateBookingInput(canonicalMilesBooking), null);

  // Exact limit of 100% refund (2600,00) is accepted
  assert.equal(
    validateBookingInput({
      ...canonicalMilesBooking,
      refundedRaw: "2600,00",
      refundedAmountCents: 260000,
    }),
    null,
  );
  // Exceeding known total by 1 cent is rejected
  assert.equal(
    validateBookingInput({
      ...canonicalMilesBooking,
      refundedRaw: "2600,01",
      refundedAmountCents: 260001,
    }),
    "O reembolso não pode ser maior que o desembolso ou custo informado.",
  );
  // Negative refund is rejected
  assert.equal(
    validateBookingInput({
      ...canonicalMilesBooking,
      refundedRaw: "-0,01",
      refundedAmountCents: -1,
    }),
    "O reembolso não pode ser negativo.",
  );
  // Disbursed amount overrides calculated total as refund limit
  assert.equal(
    validateBookingInput({
      ...canonicalMilesBooking,
      disbursedRaw: "600,00",
      disbursedAmountCents: 60000,
      refundedRaw: "600,00",
      refundedAmountCents: 60000,
    }),
    null,
  );
  assert.equal(
    validateBookingInput({
      ...canonicalMilesBooking,
      disbursedRaw: "600,00",
      disbursedAmountCents: 60000,
      refundedRaw: "600,01",
      refundedAmountCents: 60001,
    }),
    "O reembolso não pode ser maior que o desembolso ou custo informado.",
  );
});

test("enforces Number.MAX_SAFE_INTEGER bounds and detects overflow when summing valid booking components", () => {
  // Exact safe integer limit with zero fees is accepted
  assert.equal(
    validateBookingInput({
      ...validBooking,
      cashRaw: "90071992547409,91",
      cashAmountCents: Number.MAX_SAFE_INTEGER,
      feesCents: 0,
    }),
    null,
  );
  // Unsafe integer cash value is rejected
  assert.equal(
    validateBookingInput({
      ...validBooking,
      cashRaw: "90071992547409,92",
      cashAmountCents: Number.MAX_SAFE_INTEGER + 1,
    }),
    "O valor da reserva é muito alto.",
  );
  // Unsafe integer fees amount is rejected
  assert.equal(
    validateBookingInput({
      ...validBooking,
      feesRaw: "90071992547409,92",
      feesCents: Number.MAX_SAFE_INTEGER + 1,
    }),
    "O valor das taxas é muito alto.",
  );
  // Overflow when summing two individually valid safe integer components (cash + fees)
  assert.equal(
    validateBookingInput({
      ...validBooking,
      cashAmountCents: Number.MAX_SAFE_INTEGER - 50,
      cashRaw: "90071992547409,41",
      feesCents: 51,
      feesRaw: "0,51",
    }),
    "O custo total da reserva é muito alto ou inválido.",
  );
  // Boundary sum of valid components reaching exactly Number.MAX_SAFE_INTEGER is accepted
  assert.equal(
    validateBookingInput({
      ...validBooking,
      cashAmountCents: Number.MAX_SAFE_INTEGER - 50,
      cashRaw: "90071992547409,41",
      feesCents: 50,
      feesRaw: "0,50",
    }),
    null,
  );
});

test("rejects empty attachment files", () => {
  assert.equal(
    validateAttachmentInput({ size: 0, type: "application/pdf" }),
    "O comprovante selecionado está vazio.",
  );
});

test("turns database diagnostics into actionable messages", () => {
  assert.equal(
    explainAppError(
      { code: "23514", message: 'new row violates check constraint "trips_valid_period"' },
      "Falha",
    ),
    "A data de chegada deve ser igual ou posterior à data de saída.",
  );
  assert.equal(
    explainAppError({ code: "42501", message: "row-level security violation" }, "Falha"),
    "Você não tem permissão para realizar esta ação.",
  );
  assert.equal(
    explainAppError({ code: "P0001", message: "As etapas do roteiro devem permanecer dentro do período da viagem" }, "Falha"),
    "Ajuste primeiro as cidades do roteiro que ficariam fora do novo período da viagem.",
  );
  assert.equal(
    explainAppError({ code: "P0001", message: "As reservas devem permanecer dentro do período da viagem" }, "Falha"),
    "Ajuste primeiro as reservas que ficariam fora do novo período da viagem.",
  );
  assert.equal(
    explainAppError({ code: "23505", message: "duplicate key itinerary_items_one_source_booking" }, "Falha"),
    "Essa hospedagem já foi importada para o roteiro.",
  );
  assert.match(
    explainAppError({ code: "PGRST202", message: "Could not find the function transition_booking_attachment in the schema cache" }),
    /202609200002_attachment_lifecycle\.sql/,
  );
  assert.equal(
    explainAppError({ code: "PGRST116" }, "Falha"),
    "Este registro foi alterado em outra sessão e o salvamento não foi confirmado. Preserve seu rascunho, recarregue a página para comparar antes de tentar de novo.",
  );
});

test("explains PGRST116 concurrency conflict with actionable guidance to preserve draft and reload", () => {
  const expectedMessage =
    "Este registro foi alterado em outra sessão e o salvamento não foi confirmado. Preserve seu rascunho, recarregue a página para comparar antes de tentar de novo.";

  assert.equal(
    explainAppError({
      code: "PGRST116",
      message: "JSON object requested, multiple (or no) rows returned",
      details: "The result contains 0 rows",
    }),
    expectedMessage,
  );

  const errorInstance = new Error("The result contains 0 rows");
  errorInstance.code = "PGRST116";
  assert.equal(explainAppError(errorInstance), expectedMessage);

  assert.equal(
    explainAppError(new Error("PGRST116: JSON object requested, multiple (or no) rows returned")),
    expectedMessage,
  );

  const message = explainAppError({ code: "PGRST116" });
  assert.match(message, /salvamento não foi confirmado/i);
  assert.match(message, /preserve seu rascunho/i);
  assert.match(message, /recarregue/i);
  assert.match(message, /comparar/i);
  assert.match(message, /tentar de novo/i);
});

test("parses Brazilian and international decimal money inputs", () => {
  assert.equal(parseMoneyToCents("12,50"), 1250);
  assert.equal(parseMoneyToCents("12.50"), 1250);
  assert.equal(parseMoneyToCents("1.234,56"), 123456);
  assert.equal(parseMoneyToCents("1,234.56"), 123456);
  assert.equal(parseMoneyToCents("160.000"), 16000000);
  assert.equal(parseMoneyToCents("600"), 60000);
  assert.equal(parseMoneyToCents("abc"), null);
  assert.equal(parseMoneyToCents("999999999999999999999"), null);
});

test("calculates the cash equivalent of miles plus fees", () => {
  assert.equal(calculateMilesTotalCents(160000, 1250, 60000), 260000);
  assert.equal(centsToInputValue(1250), "12,50");
});

test("formats the full safe-integer cent range without losing cents", () => {
  assert.equal(centsToInputValue(Number.MAX_SAFE_INTEGER), "90.071.992.547.409,91");
  assert.match(
    formatMoneyCents(Number.MAX_SAFE_INTEGER),
    /90\.071\.992\.547\.409,91$/,
  );
  assert.equal(centsToInputValue(-1), "-0,01");
  assert.match(formatMoneyCents(-1), /-R\$\s?0,01/);
  assert.equal(centsToInputValue(Number.MAX_SAFE_INTEGER + 1), "");
  assert.equal(formatMoneyCents(Number.MAX_SAFE_INTEGER + 1), "—");
});

test("rounds fractional mile costs exactly and rejects unsafe totals", () => {
  assert.equal(calculateMilesTotalCents(1, 500), 1, "half a cent rounds up");
  assert.equal(calculateMilesTotalCents(1, 499), 0, "strictly below half a cent rounds down");
  assert.equal(calculateMilesTotalCents(1499, 1000), 1499);
  assert.equal(calculateMilesTotalCents(1500, 1000), 1500);
  assert.equal(calculateMilesTotalCents(Number.MAX_SAFE_INTEGER, 1000), Number.MAX_SAFE_INTEGER);
  assert.equal(calculateMilesTotalCents(Number.MAX_SAFE_INTEGER, 1000, 1), null);
  // Overflow when summing two individually valid safe integer components (miles cost + fees)
  assert.equal(calculateMilesTotalCents(1000, Number.MAX_SAFE_INTEGER - 100, 101), null, "overflow summing valid miles cost and fees");
  assert.equal(calculateMilesTotalCents(1000, Number.MAX_SAFE_INTEGER - 100, 100), Number.MAX_SAFE_INTEGER, "exact MAX_SAFE_INTEGER limit for miles plus fees");
  // Overflow when multiplying valid whole thousands
  assert.equal(calculateMilesTotalCents(2000, Number.MAX_SAFE_INTEGER - 10, 0), null, "overflow multiplying valid whole thousands");
  assert.equal(calculateMilesTotalCents(1.5, 1000), null);
  assert.equal(calculateMilesTotalCents(1, null), null);
});

const reservations = [
  { id: "3", title: "Voo final", kind: "Voos", startsOn: "2026-11-20", valueCents: 229800 },
  { id: "1", title: "Hotel", kind: "Hospedagem", startsOn: "2026-11-04", valueCents: 116000 },
  { id: "2", title: "Voo inicial", kind: "Voos", startsOn: "2026-11-02", valueCents: 260000 },
  { id: "4", title: "Sem data", kind: "Outros", startsOn: "", valueCents: 5000 },
];

test("orders reservations chronologically by default and keeps undated items last", () => {
  assert.deepEqual(
    sortReservations(reservations, "date_asc").map((reservation) => reservation.id),
    ["2", "1", "3", "4"],
  );
  assert.deepEqual(
    sortReservations(reservations, "date_desc").map((reservation) => reservation.id),
    ["3", "1", "2", "4"],
  );
});

test("orders reservations by type or value without mutating the source", () => {
  assert.deepEqual(
    sortReservations(reservations, "type").map((reservation) => reservation.kind),
    ["Voos", "Voos", "Hospedagem", "Outros"],
  );
  assert.deepEqual(
    sortReservations(reservations, "value_desc").map((reservation) => reservation.id),
    ["2", "3", "1", "4"],
  );
  assert.deepEqual(reservations.map((reservation) => reservation.id), ["3", "1", "2", "4"]);
});

test("orders same-day reservations by travel logic priority (Voo -> Carro -> Hospedagem)", () => {
  const sameDayReservations = [
    { id: "hotel", title: "Hotel Austin", kind: "Hospedagem", category: "lodging", startsOn: "2026-11-02", valueCents: 67500 },
    { id: "car", title: "Aluguel Carro", kind: "Aluguel de carro", category: "car_rental", startsOn: "2026-11-02", valueCents: 351000 },
    { id: "flight", title: "Voo BSB-AUS", kind: "Voos", category: "flight", startsOn: "2026-11-02", valueCents: 260000 },
  ];
  assert.deepEqual(
    sortReservations(sameDayReservations, "date_asc").map((r) => r.id),
    ["flight", "car", "hotel"],
  );
});

test("treats lodging as an itinerary item with its own check-in and check-out", () => {
  const stop = { startsOn: "2026-11-02", endsOn: "2026-11-06" };
  assert.equal(validateItineraryItem({
    stopId: "stop",
    category: "lodging",
    title: "Hotel A",
    plannedOn: "2026-11-02",
    plannedTime: "15:00",
    endsOn: "2026-11-04",
    endsTime: "11:00",
    sourceBookingId: "booking-a",
    locationName: "Hotel",
    address: "Rua A",
    mapUrl: "https://www.google.com/maps/search/?api=1&query=Rua+A",
    externalUrl: "",
    details: "",
    status: "booked",
  }, stop), null);
  assert.equal(validateItineraryItem({
    stopId: "stop",
    category: "lodging",
    title: "Hotel sem saída",
    plannedOn: "2026-11-02",
    plannedTime: "15:00",
    endsOn: "",
    endsTime: "11:00",
    locationName: "Hotel",
    address: "",
    mapUrl: "",
    externalUrl: "",
    details: "",
    status: "booked",
  }, stop), "Informe as datas de check-in e check-out da hospedagem.");
});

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

test("rejects invalid and negative trip budgets", () => {
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "abc", budgetCents: null }),
    "Informe um orçamento válido.",
  );
  assert.equal(
    validateTripInput({ ...validTrip, budgetRaw: "-1", budgetCents: -100 }),
    "O orçamento não pode ser negativo.",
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

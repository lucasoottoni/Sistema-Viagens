import assert from "node:assert/strict";
import test from "node:test";
import {
  BOOKING_CATEGORY_FILTERS,
  buildBookingDashboardSummary,
  bookingFilterForCategory,
  bookingCategoryMeta,
  countReservationsByTrip,
  filterAndSortReservations,
  findNextCancellationDeadline,
  mapBookingRowToReservationItem,
  selectReservationsForTrip,
  summarizeReservations,
} from "../features/bookings/model.ts";

function trip(overrides = {}) {
  return {
    id: "trip-1",
    owner_id: "owner-1",
    title: "EUA/CHILE 2026",
    destination: "Texas e Novo México",
    description: null,
    starts_on: "2026-11-02",
    ends_on: "2026-11-20",
    status: "planning",
    budget_cents: 1000000,
    updated_at: "2026-09-22T12:00:00Z",
    trip_members: [{ user_id: "editor-1", role: "editor" }, { user_id: "viewer-1", role: "viewer" }],
    bookings: [],
    ...overrides,
  };
}

function booking(overrides = {}) {
  return {
    id: "booking-1",
    category: "flight",
    title: "BS - AUS",
    provider: "Copa Airlines",
    starts_at: "2026-11-02T10:00:00",
    ends_at: "2026-11-02T18:00:00",
    status: "reserved",
    payment_kind: "miles",
    cost_status: "known",
    cash_amount_cents: null,
    miles_amount: 160000,
    mile_thousand_cost_cents: 1250,
    fees_cents: 60000,
    payment_status: "paid",
    refunded_amount_cents: null,
    disbursed_amount_cents: 60000,
    free_cancellation_until: "2026-10-30T23:59:59Z",
    external_url: "https://example.test/reservation",
    confirmation_code: "ABC123",
    cancellation_policy: "Taxas não reembolsáveis",
    notes: "Confirmar bagagem",
    updated_at: "2026-09-22T13:00:00Z",
    booking_attachments: [
      {
        id: "attachment-old",
        client_request_id: null,
        uploaded_by: "owner-1",
        storage_path: "booking-1/old.pdf",
        file_name: "old.pdf",
        content_type: "application/pdf",
        size_bytes: 300,
        created_at: "2026-09-20T12:00:00Z",
      },
      {
        id: "attachment-new",
        client_request_id: "request-1",
        uploaded_by: "owner-1",
        storage_path: "booking-1/new.pdf",
        file_name: "new.pdf",
        content_type: "application/pdf",
        size_bytes: 400,
        created_at: "2026-09-21T12:00:00Z",
        lifecycle_status: "ready",
      },
    ],
    ...overrides,
  };
}

test("projects persisted booking rows into the reservation model without changing financial precision", () => {
  const result = mapBookingRowToReservationItem(trip(), booking(), "editor-1", false);

  assert.equal(result.valueCents, 260000);
  assert.match(result.value, /2\.600/);
  assert.equal(result.kind, "Voos");
  assert.equal(result.tripTitle, "EUA/CHILE 2026");
  assert.equal(result.status, "Reservado");
  assert.equal(result.paymentStatus, "paid");
  assert.equal(result.externalUrl, "https://example.test/reservation");
  assert.equal(result.confirmationCode, "ABC123");
  assert.match(result.paymentDetail, /160\.000 milhas × R\$\s?12,50\/milheiro/);
  assert.match(result.paymentDetail, /Pago/);
  assert.equal(result.canEdit, true);
  assert.deepEqual(result.attachments.map((attachment) => attachment.id), ["attachment-new", "attachment-old"]);
  assert.equal(result.attachments[1].lifecycleStatus, "ready");
});

test("preserves unknown cost and blocks editing for viewers or read-only sessions", () => {
  const unknown = booking({
    category: "unrecognized-category",
    status: "cancelled",
    payment_status: null,
    cost_status: "unknown",
    miles_amount: null,
    mile_thousand_cost_cents: null,
    fees_cents: null,
    cash_amount_cents: null,
    disbursed_amount_cents: null,
    refunded_amount_cents: null,
    booking_attachments: [],
  });
  const viewerModel = mapBookingRowToReservationItem(trip(), unknown, "viewer-1", false);
  const ownerReadOnlyModel = mapBookingRowToReservationItem(trip(), unknown, "owner-1", true);

  assert.equal(viewerModel.valueCents, null);
  assert.equal(viewerModel.value, "Valor não informado");
  assert.equal(viewerModel.paymentStatus, "unknown");
  assert.equal(viewerModel.status, "Cancelado");
  assert.equal(viewerModel.kind, "Outros");
  assert.equal(viewerModel.canEdit, false);
  assert.equal(ownerReadOnlyModel.canEdit, false);
  assert.equal(bookingCategoryMeta.lodging.label, "Hospedagem");
});

test("reservation summary and trip summary use the same projected financial fields", () => {
  const items = [
    mapBookingRowToReservationItem(trip(), booking(), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-cancelled",
      status: "cancelled",
      payment_status: "paid",
      refunded_amount_cents: 160000,
      disbursed_amount_cents: 260000,
    }), "owner-1", false),
  ];

  assert.equal(summarizeReservations(items).totalMappedCostCents, 360000);
});

test("booking dashboard projection keeps known, unknown, refunded, and category totals consistent", () => {
  const items = [
    mapBookingRowToReservationItem(trip(), booking(), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-lodging",
      category: "lodging",
      payment_kind: "cash",
      cash_amount_cents: 300000,
      miles_amount: 0,
      mile_thousand_cost_cents: null,
      fees_cents: 0,
      status: "reserved",
      payment_status: "pending",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-refunded",
      status: "cancelled",
      refunded_amount_cents: 160000,
      booking_attachments: [],
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-unknown",
      category: "other",
      cost_status: "unknown",
      cash_amount_cents: null,
      miles_amount: null,
      mile_thousand_cost_cents: null,
      fees_cents: 0,
      payment_status: "unknown",
      booking_attachments: [],
    }), "owner-1", false),
  ];

  const dashboard = buildBookingDashboardSummary(items);
  assert.equal(dashboard.totalValueCents, 660000);
  assert.equal(dashboard.paidValueCents, 260000);
  assert.equal(dashboard.pendingValueCents, 300000);
  assert.equal(dashboard.unknownCount, 1);
  assert.equal(dashboard.unknownCostCount, 1);
  assert.equal(dashboard.cancelledRetainedCostCents, 100000);
  assert.equal(dashboard.activeCount, 3);
  assert.deepEqual(
    dashboard.categoryBreakdown.map(({ key, valueCents }) => [key, valueCents]),
    [["flight", 360000], ["lodging", 300000]],
  );
  assert.equal(dashboard.categoryBreakdown[0].label, "Voos");
  assert.ok(Math.abs(dashboard.categoryBreakdown.reduce((sum, category) => sum + category.percentage, 0) - 100) < 1e-10);
});

test("next cancellation deadline ignores expired and cancelled reservations", () => {
  const items = [
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-expired",
      free_cancellation_until: "2026-09-21T23:59:59Z",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-cancelled",
      status: "cancelled",
      free_cancellation_until: "2026-09-23T23:59:59Z",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-later",
      free_cancellation_until: "2026-09-25T23:59:59Z",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "booking-soonest",
      free_cancellation_until: "2026-09-22T23:59:59Z",
    }), "owner-1", false),
  ];

  assert.equal(findNextCancellationDeadline(items, "2026-09-22")?.id, "booking-soonest");
  assert.equal(findNextCancellationDeadline(items, "2026-09-26"), undefined);
});

test("next cancellation deadline expires at the exact time but keeps date-only policies active for their calendar day", () => {
  const now = "2026-09-22T18:00:00Z";
  const today = "2026-09-22";
  const expiredEarlierToday = mapBookingRowToReservationItem(trip(), booking({
    id: "booking-expired-today",
    free_cancellation_until: "2026-09-22T17:59:59Z",
  }), "owner-1", false);
  const laterToday = mapBookingRowToReservationItem(trip(), booking({
    id: "booking-later-today",
    free_cancellation_until: "2026-09-22T18:00:01Z",
  }), "owner-1", false);
  const dateOnlyToday = mapBookingRowToReservationItem(trip(), booking({
    id: "booking-date-only-today",
    free_cancellation_until: "2026-09-22",
  }), "owner-1", false);

  assert.equal(findNextCancellationDeadline([expiredEarlierToday, laterToday], now, today)?.id, "booking-later-today");
  assert.equal(findNextCancellationDeadline([dateOnlyToday], now, today)?.id, "booking-date-only-today");
  assert.equal(findNextCancellationDeadline([expiredEarlierToday], now, today), undefined);
});

test("reservation filters keep category groups, payment state, trip counts, and sort together", () => {
  const items = [
    mapBookingRowToReservationItem(trip(), booking({
      id: "flight-paid",
      starts_at: "2026-11-02T10:00:00",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "lodging-pending",
      category: "lodging",
      status: "reserved",
      payment_kind: "cash",
      cash_amount_cents: 50000,
      miles_amount: 0,
      mile_thousand_cost_cents: null,
      fees_cents: 0,
      payment_status: "pending",
      starts_at: "2026-11-04T15:00:00",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "fuel-paid",
      category: "fuel",
      starts_at: "2026-11-03T10:00:00",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "flight-cancelled",
      status: "cancelled",
      refunded_amount_cents: 260000,
      starts_at: "2026-11-01T10:00:00",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip({ id: "trip-2", title: "Outra viagem" }), booking({
      id: "other-category",
      category: "new-category",
      payment_status: "unknown",
      starts_at: "2026-11-05T10:00:00",
    }), "owner-1", false),
  ];

  assert.deepEqual(BOOKING_CATEGORY_FILTERS, ["Todas", "Voos", "Hospedagens", "Transportes", "Outros"]);
  assert.equal(bookingFilterForCategory("new-category"), "Outros");
  assert.deepEqual(countReservationsByTrip(items), { "trip-1": 4, "trip-2": 1 });
  assert.deepEqual(selectReservationsForTrip(items, "trip-2").map((item) => item.id), ["other-category"]);
  assert.equal(selectReservationsForTrip(items, ""), items);
  assert.deepEqual(
    filterAndSortReservations(items, { category: "Transportes", payment: "all", sort: "date_asc" }).map((item) => item.id),
    ["fuel-paid"],
  );
  assert.deepEqual(
    filterAndSortReservations(items, { category: "Todas", payment: "pending", sort: "date_asc" }).map((item) => item.id),
    ["lodging-pending"],
  );
  assert.ok(!filterAndSortReservations(items, { category: "Todas", payment: "paid", sort: "date_asc" }).some((item) => item.id === "flight-cancelled"));
});

test("reservation search is accent-insensitive and matches title, route, trip, and confirmation only", () => {
  const items = [
    {
      ...mapBookingRowToReservationItem(trip(), booking({
        id: "flight",
        title: "São Paulo → Santiago",
        confirmation_code: "AaB-42",
      }), "owner-1", false),
      detail: "GRU → SCL",
    },
    mapBookingRowToReservationItem(trip({ title: "Outra viagem" }), booking({
      id: "other-trip",
      title: "Passeio",
      confirmation_code: null,
    }), "owner-1", false),
  ];
  const filters = { category: "Todas", payment: "all", sort: "date_asc" };

  assert.deepEqual(filterAndSortReservations(items, { ...filters, search: "  sao paulo  " }).map((item) => item.id), ["flight"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, search: "gru → scl" }).map((item) => item.id), ["flight"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, search: "aAb-42" }).map((item) => item.id), ["flight"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, search: "OUTRA VIAGEM" }).map((item) => item.id), ["other-trip"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, search: "copa airlines" }), []);
  assert.equal(filterAndSortReservations(items, { ...filters, search: "" }).length, items.length);
});

test("reservation status and inclusive date-overlap filters compose and allow either date bound to be omitted", () => {
  const items = [
    mapBookingRowToReservationItem(trip(), booking({
      id: "flight-reserved",
      starts_at: "2026-11-02T10:00:00",
      ends_at: "2026-11-02T18:00:00",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "lodging-reserved",
      category: "lodging",
      title: "Hotel em Austin",
      status: "reserved",
      payment_kind: "cash",
      cash_amount_cents: 50000,
      miles_amount: 0,
      mile_thousand_cost_cents: null,
      fees_cents: 0,
      payment_status: "pending",
      starts_at: "2026-11-03T15:00:00",
      ends_at: "2026-11-06T11:00:00",
    }), "owner-1", false),
    mapBookingRowToReservationItem(trip(), booking({
      id: "cancelled",
      status: "cancelled",
      starts_at: "2026-11-07T10:00:00",
    }), "owner-1", false),
  ];
  const filters = { category: "Todas", payment: "all", sort: "date_asc" };

  assert.deepEqual(filterAndSortReservations(items, { ...filters, status: "cancelled" }).map((item) => item.id), ["cancelled"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, dateFrom: "2026-11-06" }).map((item) => item.id), ["lodging-reserved"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, dateTo: "2026-11-02" }).map((item) => item.id), ["flight-reserved"]);
  assert.deepEqual(filterAndSortReservations(items, {
    ...filters,
    category: "Hospedagens",
    payment: "pending",
    status: "reserved",
    dateFrom: "2026-11-06",
    dateTo: "2026-11-06",
  }).map((item) => item.id), ["lodging-reserved"]);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, dateFrom: "2026-11-08", dateTo: "2026-11-06" }), []);

  const undated = { ...items[0], id: "undated", startsOn: "", endsOn: "" };
  assert.deepEqual(filterAndSortReservations([undated], filters).map((item) => item.id), ["undated"]);
  assert.deepEqual(filterAndSortReservations([undated], { ...filters, dateFrom: "2026-11-01" }), []);
  assert.deepEqual(filterAndSortReservations(items, { ...filters, dateFrom: "", dateTo: "" }), items);
});

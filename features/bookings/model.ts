import type { BookingRow, TripRow } from "../trips/data.ts";
import {
  bookingPaymentStatusLabel,
  calculateBookingEquivalentCents,
  calculateRetainedCostCents,
  normalizeBookingCostStatus,
  normalizeBookingPaymentStatus,
  normalizeOptionalCents,
  summarizeBookingFinancials,
  type BookingCostStatus,
  type BookingFinancialSummary,
  type BookingPaymentStatus,
} from "../../lib/booking-finance.ts";
import { formatBookingPeriod, formatShortDate, toDateOnly } from "../../lib/dates.ts";
import { evaluateCancellationStatus, parseCancellationDeadline } from "../../lib/cancellation-deadline.ts";
import { sortReservations, type ReservationSort } from "../../lib/reservation-sort.ts";
import type { BookingAttachmentLifecycleStatus } from "./types";

export const BOOKING_CATEGORY_FILTERS = [
  "Todas",
  "Voos",
  "Hospedagens",
  "Transportes",
  "Outros",
] as const;

export type BookingCategoryFilter = (typeof BOOKING_CATEGORY_FILTERS)[number];
export type BookingPaymentFilter = "all" | "pending" | "paid";
export type BookingStatusFilter = "all" | "planned" | "reserved" | "paid" | "cancelled";

const categoryFilterGroups: Record<string, Exclude<BookingCategoryFilter, "Todas">> = {
  flight: "Voos",
  lodging: "Hospedagens",
  car_rental: "Transportes",
  transport: "Transportes",
  fuel: "Transportes",
  toll: "Transportes",
  parking: "Transportes",
  insurance: "Outros",
  food: "Outros",
  activity: "Outros",
  connectivity: "Outros",
  baggage: "Outros",
  visa: "Outros",
  other: "Outros",
};

export function bookingFilterForCategory(category: string): Exclude<BookingCategoryFilter, "Todas"> {
  return categoryFilterGroups[category] || "Outros";
}

export type BookingAttachment = {
  id: string;
  clientRequestId: string | null;
  uploadedBy: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  lifecycleStatus: BookingAttachmentLifecycleStatus;
};

export type ReservationItem = {
  id: string;
  tripId: string;
  icon: string;
  kind: string;
  category: string;
  title: string;
  detail: string;
  tripTitle: string;
  periodSummary: string;
  durationLabel: string | null;
  checkInLabel: string | null;
  checkOutLabel: string | null;
  externalUrl: string | null;
  externalUrlLabel: string | null;
  confirmationCode: string | null;
  cancellationPolicy: string | null;
  notes: string | null;
  value: string;
  paymentDetail: string;
  valueCents: number | null;
  costStatus: BookingCostStatus;
  costKnown: boolean;
  startsOn: string;
  endsOn: string;
  paymentKind: "cash" | "miles";
  cashAmountCents: number | null;
  milesAmount: number;
  mileThousandCostCents: number | null;
  feesCents: number;
  paymentStatus: BookingPaymentStatus;
  refundedAmountCents: number | null;
  disbursedAmountCents: number | null;
  retainedCostCents: number | null;
  status: string;
  statusKey: string;
  cancel: string;
  cancelAt: string | null;
  updatedAt: string;
  tone: string;
  canEdit: boolean;
  attachments: BookingAttachment[];
};

export function countReservationsByTrip(reservations: ReservationItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const reservation of reservations) {
    counts[reservation.tripId] = (counts[reservation.tripId] || 0) + 1;
  }
  return counts;
}

export function selectReservationsForTrip(
  reservations: ReservationItem[],
  selectedTripId: string,
): ReservationItem[] {
  return selectedTripId
    ? reservations.filter((reservation) => reservation.tripId === selectedTripId)
    : reservations;
}

export function filterAndSortReservations(
  reservations: ReservationItem[],
  filters: {
    category: BookingCategoryFilter;
    payment: BookingPaymentFilter;
    sort: ReservationSort;
    search?: string;
    status?: BookingStatusFilter;
    dateFrom?: string;
    dateTo?: string;
  },
): ReservationItem[] {
  const search = normalizeReservationSearch(filters.search || "");
  const status = filters.status || "all";
  const dateFrom = filters.dateFrom || "";
  const dateTo = filters.dateTo || "";

  if (dateFrom && dateTo && dateFrom > dateTo) return [];

  const filtered = reservations.filter((reservation) => {
    if (filters.category !== "Todas" && bookingFilterForCategory(reservation.category) !== filters.category) return false;
    if (filters.payment === "pending" && (reservation.paymentStatus !== "pending" || reservation.statusKey === "cancelled")) return false;
    if (filters.payment === "paid" && (reservation.paymentStatus !== "paid" || reservation.statusKey === "cancelled")) return false;
    if (status !== "all" && reservation.statusKey !== status) return false;
    if (search) {
      const searchableText = normalizeReservationSearch([
        reservation.title,
        reservation.detail,
        reservation.tripTitle,
        reservation.confirmationCode,
      ].filter(Boolean).join(" "));
      if (!searchableText.includes(search)) return false;
    }

    if (dateFrom || dateTo) {
      const startsOn = toDateOnly(reservation.startsOn);
      const endsOn = toDateOnly(reservation.endsOn) || startsOn;
      if (!startsOn || !endsOn) return false;
      if (dateFrom && endsOn < dateFrom) return false;
      if (dateTo && startsOn > dateTo) return false;
    }
    return true;
  });
  return sortReservations(filtered, filters.sort);
}

function normalizeReservationSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

export const bookingCategoryMeta: Record<string, { label: string; color: string }> = {
  lodging: { label: "Hospedagem", color: "#0f766e" },
  flight: { label: "Voos", color: "#3b82f6" },
  food: { label: "Alimentação", color: "#ea580c" },
  activity: { label: "Passeios", color: "#059669" },
  car_rental: { label: "Aluguel de carro", color: "#6366f1" },
  insurance: { label: "Seguro", color: "#7c3aed" },
  fuel: { label: "Combustível", color: "#d97706" },
  transport: { label: "Transporte", color: "#0284c7" },
  toll: { label: "Pedágio", color: "#64748b" },
  parking: { label: "Estacionamento", color: "#475569" },
  connectivity: { label: "Conectividade", color: "#0ea5e9" },
  baggage: { label: "Bagagem", color: "#a16207" },
  visa: { label: "Visto", color: "#be123c" },
  other: { label: "Outros", color: "#94a3b8" },
};

const statusLabels: Record<string, string> = {
  planned: "Previsto",
  reserved: "Reservado",
  paid: "Pago",
  cancelled: "Cancelado",
};

const categoryIcons: Record<string, { icon: string; tone: string }> = {
  flight: { icon: "⌁", tone: "coral" },
  lodging: { icon: "⌂", tone: "green" },
  car_rental: { icon: "▱", tone: "blue" },
  insurance: { icon: "✚", tone: "gold" },
  fuel: { icon: "◈", tone: "gold" },
};

const compactBrl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const preciseBrl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatBookingMoney(cents: number | null | undefined): string | null {
  if (cents === null || cents === undefined || !Number.isSafeInteger(cents)) {
    return null;
  }
  const abs = Math.abs(cents);
  const frac = abs % 100;
  if (frac === 0) {
    return compactBrl.format(cents / 100);
  }
  const whole = Math.floor(abs / 100);
  const valueToFormat = cents < 0 ? -(whole || 0.01) : whole;
  return preciseBrl
    .formatToParts(valueToFormat)
    .map((part) => (part.type === "fraction" ? String(frac).padStart(2, "0") : part.value))
    .join("");
}

function compactMoney(cents: number) {
  return formatBookingMoney(cents) ?? "Valor não informado";
}

function preciseMoney(cents: number) {
  return preciseBrl.format(cents / 100);
}

export function mapBookingRowToReservationItem(
  trip: TripRow,
  booking: BookingRow,
  currentUserId: string,
  readOnly: boolean,
): ReservationItem {
  const costStatus = normalizeBookingCostStatus(
    booking.cost_status,
    booking.payment_kind,
    booking.cash_amount_cents,
    booking.miles_amount,
    booking.mile_thousand_cost_cents,
  );
  const valueCents = calculateBookingEquivalentCents(
    costStatus,
    booking.payment_kind,
    booking.cash_amount_cents,
    booking.miles_amount,
    booking.mile_thousand_cost_cents,
    booking.fees_cents || 0,
  );
  const startsOn = toDateOnly(booking.starts_at);
  const endsOn = toDateOnly(booking.ends_at);
  const period = formatBookingPeriod(booking.category, startsOn, endsOn, trip.title);
  const cancelAt = booking.free_cancellation_until;
  const cancelDate = toDateOnly(cancelAt);
  const cancel = cancelDate ? `Grátis até ${formatShortDate(cancelDate)}` : "Política não informada";
  const category = bookingCategoryMeta[booking.category] || bookingCategoryMeta.other;
  const visual = categoryIcons[booking.category] || { icon: "◇", tone: "blue" };
  const membership = trip.trip_members?.find((member) => member.user_id === currentUserId);
  const canEdit = !readOnly && (
    trip.owner_id === currentUserId
    || membership?.role === "owner"
    || membership?.role === "editor"
  );
  const milesDetail = booking.miles_amount !== null && booking.miles_amount !== undefined
    && booking.mile_thousand_cost_cents !== null && booking.mile_thousand_cost_cents !== undefined
    ? `${booking.miles_amount.toLocaleString("pt-BR")} milhas × ${preciseMoney(booking.mile_thousand_cost_cents)}/milheiro`
    : "Detalhes de milhas incompletos";
  const paymentStatus = normalizeBookingPaymentStatus(booking.payment_status, booking.status);
  const refundedAmountCents = normalizeOptionalCents(booking.refunded_amount_cents);
  const disbursedAmountCents = normalizeOptionalCents(booking.disbursed_amount_cents);
  const retainedCostCents = calculateRetainedCostCents(valueCents, refundedAmountCents);
  const paymentDetailBase = costStatus === "unknown"
    ? "Custo não informado"
    : booking.payment_kind === "miles"
      ? `${milesDetail}${booking.fees_cents ? ` + ${compactMoney(booking.fees_cents)} em taxas` : ""}`
      : "";
  const refundDetail = refundedAmountCents === null
    ? "Reembolso não informado"
    : refundedAmountCents > 0
      ? `Reembolsado ${compactMoney(refundedAmountCents)}`
      : "Sem reembolso";
  const disbursementDetail = disbursedAmountCents === null
    ? ""
    : `Desembolso ${compactMoney(disbursedAmountCents)}`;

  return {
    id: booking.id,
    tripId: trip.id,
    icon: visual.icon,
    kind: category.label,
    category: booking.category,
    title: booking.title,
    detail: period.detailLine,
    tripTitle: trip.title,
    periodSummary: period.summary,
    durationLabel: period.durationLabel,
    checkInLabel: period.checkInLabel,
    checkOutLabel: period.checkOutLabel,
    externalUrl: booking.external_url || null,
    externalUrlLabel: booking.provider || null,
    confirmationCode: booking.confirmation_code || null,
    cancellationPolicy: booking.cancellation_policy || null,
    notes: booking.notes || null,
    value: valueCents === null ? "Valor não informado" : compactMoney(valueCents),
    paymentDetail: [paymentDetailBase, bookingPaymentStatusLabel(paymentStatus), disbursementDetail, refundDetail].filter(Boolean).join(" · "),
    valueCents,
    costStatus,
    costKnown: valueCents !== null,
    startsOn,
    endsOn,
    paymentKind: booking.payment_kind,
    cashAmountCents: booking.cash_amount_cents,
    milesAmount: booking.miles_amount || 0,
    mileThousandCostCents: booking.mile_thousand_cost_cents,
    feesCents: booking.fees_cents || 0,
    paymentStatus,
    refundedAmountCents,
    disbursedAmountCents,
    retainedCostCents,
    status: statusLabels[booking.status] || booking.status,
    statusKey: booking.status,
    cancel,
    cancelAt,
    updatedAt: booking.updated_at,
    tone: visual.tone,
    canEdit,
    attachments: (booking.booking_attachments || [])
      .map((attachment) => ({
        id: attachment.id,
        clientRequestId: attachment.client_request_id || null,
        uploadedBy: attachment.uploaded_by,
        storagePath: attachment.storage_path,
        fileName: attachment.file_name,
        contentType: attachment.content_type,
        sizeBytes: attachment.size_bytes,
        createdAt: attachment.created_at,
        lifecycleStatus: attachment.lifecycle_status || "ready",
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export function summarizeReservations(reservations: ReservationItem[]): BookingFinancialSummary {
  return summarizeBookingFinancials(reservations.map((reservation) => ({
    category: reservation.category,
    status: reservation.statusKey,
    valueCents: reservation.valueCents,
    paymentStatus: reservation.paymentStatus,
    paymentKind: reservation.paymentKind,
    refundedAmountCents: reservation.refundedAmountCents,
    disbursedAmountCents: reservation.disbursedAmountCents,
    milesAmount: reservation.milesAmount,
    feesCents: reservation.feesCents,
  })));
}

export type BookingDashboardSummary = {
  totalValueCents: number;
  paidValueCents: number;
  pendingValueCents: number;
  unknownValueCents: number;
  disbursedValueCents: number;
  refundedValueCents: number;
  refundedCount: number;
  cancelledRetainedCostCents: number;
  cancelledAwaitingRefundCents: number;
  cancelledAwaitingRefundCount: number;
  unknownCancelledCostCount: number;
  activeCount: number;
  paidCount: number;
  pendingCount: number;
  unknownCount: number;
  unknownCostCount: number;
  disbursedCount: number;
  paidPercentage: number;
  totalMiles: number;
  milesFeesCents: number;
  categoryBreakdown: Array<{
    key: string;
    valueCents: number;
    count: number;
    label: string;
    color: string;
    percentage: number;
  }>;
};

/** Presentation-ready dashboard values derived from the reservation domain model. */
export function buildBookingDashboardSummary(reservations: ReservationItem[]): BookingDashboardSummary {
  const summary = summarizeReservations(reservations);
  const activeCount = reservations.filter((item) => item.statusKey !== "cancelled").length;
  const categoryBreakdown = summary.categoryBreakdown.map((category) => {
    const meta = bookingCategoryMeta[category.key] || bookingCategoryMeta.other;
    return {
      ...category,
      label: meta.label,
      color: meta.color,
      percentage: summary.totalMappedCostCents > 0
        ? (category.valueCents / summary.totalMappedCostCents) * 100
        : 0,
    };
  });

  return {
    totalValueCents: summary.totalMappedCostCents,
    paidValueCents: summary.paidValueCents,
    pendingValueCents: summary.pendingValueCents,
    unknownValueCents: summary.unknownPaymentValueCents,
    disbursedValueCents: summary.disbursedValueCents,
    refundedValueCents: summary.refundedValueCents,
    refundedCount: summary.refundedCount,
    cancelledRetainedCostCents: summary.cancelledRetainedCostCents,
    cancelledAwaitingRefundCents: summary.cancelledAwaitingRefundCents,
    cancelledAwaitingRefundCount: summary.cancelledAwaitingRefundCount,
    unknownCancelledCostCount: summary.unknownCancelledCostCount,
    activeCount,
    paidCount: summary.paidCount,
    pendingCount: summary.pendingCount,
    unknownCount: summary.unknownPaymentCount,
    unknownCostCount: summary.unknownCostCount,
    disbursedCount: summary.disbursedCount,
    paidPercentage: summary.paidPercentage,
    totalMiles: summary.totalMiles,
    milesFeesCents: summary.milesFeesCents,
    categoryBreakdown,
  };
}

function localDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Find the soonest still-actionable free-cancellation deadline for the UI. */
export function findNextCancellationDeadline(
  reservations: ReservationItem[],
  reference: Date | string = new Date(),
  localToday?: string,
): ReservationItem | undefined {
  const dateOnlyReference = typeof reference === "string" && /^\d{4}-\d{2}-\d{2}$/.test(reference);
  const parsedReference = reference instanceof Date
    ? reference
    : dateOnlyReference
      ? new Date(`${reference}T00:00:00.000Z`)
      : new Date(reference);
  const now = Number.isNaN(parsedReference.getTime()) ? new Date() : parsedReference;
  const today = /^\d{4}-\d{2}-\d{2}$/.test(localToday || "")
    ? localToday!
    : dateOnlyReference
      ? reference as string
      : localDateOnly(now);

  return reservations
    .map((reservation) => ({
      reservation,
      deadline: parseCancellationDeadline(reservation.cancelAt),
    }))
    .filter(({ reservation, deadline }) => {
      if (reservation.statusKey === "cancelled" || !deadline) return false;
      if (!deadline.hasTime) {
        const deadlineDate = `${deadline.year}-${String(deadline.month).padStart(2, "0")}-${String(deadline.day).padStart(2, "0")}`;
        return deadlineDate >= today;
      }
      return evaluateCancellationStatus(reservation.cancelAt, { now }).isFreeCancellationActive;
    })
    .sort((a, b) => a.deadline!.effectiveDeadline.getTime() - b.deadline!.effectiveDeadline.getTime())
    .map(({ reservation }) => reservation)[0];
}

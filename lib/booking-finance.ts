import { calculateMilesTotalCents } from "./money.ts";

export const BOOKING_PAYMENT_STATUSES = ["unknown", "pending", "paid"] as const;
export type BookingPaymentStatus = (typeof BOOKING_PAYMENT_STATUSES)[number];

export const BOOKING_COST_STATUSES = ["known", "unknown"] as const;
export type BookingCostStatus = (typeof BOOKING_COST_STATUSES)[number];

export type BookingFinancialSnapshot = {
  category?: string | null;
  status: string;
  valueCents: number | null;
  paymentStatus: BookingPaymentStatus;
  paymentKind: "cash" | "miles";
  refundedAmountCents: number | null;
  disbursedAmountCents: number | null;
  milesAmount: number;
  feesCents: number;
};

export type BookingFinancialSummary = {
  activeKnownCostCents: number;
  cancelledRetainedCostCents: number;
  totalMappedCostCents: number;
  cancelledAwaitingRefundCents: number;
  cancelledAwaitingRefundCount: number;
  unknownCostCount: number;
  unknownCancelledCostCount: number;
  paidValueCents: number;
  paidCount: number;
  pendingValueCents: number;
  pendingCount: number;
  unknownPaymentValueCents: number;
  unknownPaymentCount: number;
  disbursedValueCents: number;
  disbursedCount: number;
  refundedValueCents: number;
  refundedCount: number;
  totalMiles: number;
  milesFeesCents: number;
  paidPercentage: number;
  categoryBreakdown: Array<{
    key: string;
    valueCents: number;
    count: number;
  }>;
};

export function isBookingPaymentStatus(value: string | null | undefined): value is BookingPaymentStatus {
  return BOOKING_PAYMENT_STATUSES.includes(value as BookingPaymentStatus);
}

export function isBookingCostStatus(value: string | null | undefined): value is BookingCostStatus {
  return BOOKING_COST_STATUSES.includes(value as BookingCostStatus);
}

export function normalizeBookingCostStatus(
  value: string | null | undefined,
  paymentKind: "cash" | "miles",
  cashAmountCents: number | null | undefined,
  milesAmount: number | null | undefined,
  mileThousandCostCents: number | null | undefined,
): BookingCostStatus {
  if (value === "unknown") return "unknown";
  if (paymentKind === "cash") {
    if (cashAmountCents !== null && cashAmountCents !== undefined) {
      if (!Number.isSafeInteger(cashAmountCents) || cashAmountCents < 0) return "unknown";
      return "known";
    }
  } else if (paymentKind === "miles") {
    const hasInvalidMiles = milesAmount !== null && milesAmount !== undefined && (!Number.isSafeInteger(milesAmount) || milesAmount < 0);
    const hasInvalidCost = mileThousandCostCents !== null && mileThousandCostCents !== undefined && (!Number.isSafeInteger(mileThousandCostCents) || mileThousandCostCents < 0);
    if (hasInvalidMiles || hasInvalidCost) return "unknown";
    if (
      milesAmount !== null
      && milesAmount !== undefined
      && mileThousandCostCents !== null
      && mileThousandCostCents !== undefined
    ) {
      return "known";
    }
  }
  if (isBookingCostStatus(value)) return value;
  return "unknown";
}

export function calculateBookingEquivalentCents(
  costStatus: BookingCostStatus,
  paymentKind: "cash" | "miles",
  cashAmountCents: number | null | undefined,
  milesAmount: number | null | undefined,
  mileThousandCostCents: number | null | undefined,
  feesCents = 0,
) {
  if (costStatus === "unknown") return null;
  if (paymentKind === "cash") {
    return cashAmountCents === null || cashAmountCents === undefined
      ? null
      : calculateCashTotalCents(cashAmountCents, feesCents);
  }
  if (milesAmount === null || milesAmount === undefined || mileThousandCostCents === null || mileThousandCostCents === undefined) return null;
  return calculateMilesTotalCents(milesAmount, mileThousandCostCents, feesCents);
}

function calculateCashTotalCents(
  cashAmountCents: number,
  feesCents: number | null | undefined,
) {
  const fees = feesCents ?? 0;
  if (
    !Number.isSafeInteger(cashAmountCents)
    || !Number.isSafeInteger(fees)
    || cashAmountCents < 0
    || fees < 0
  ) return null;
  if (cashAmountCents > Number.MAX_SAFE_INTEGER - fees) return null;
  return cashAmountCents + fees;
}

/**
 * Normalize the new payment field while keeping old rows meaningful. Before
 * payment_status existed, the operational `paid` status was the only signal
 * available. A cancelled booking deliberately remains unknown: cancellation
 * is not proof that a refund was received.
 */
export function normalizeBookingPaymentStatus(
  value: string | null | undefined,
  legacyBookingStatus: string | null | undefined,
): BookingPaymentStatus {
  if (isBookingPaymentStatus(value)) return value;
  if (legacyBookingStatus === "paid") return "paid";
  if (legacyBookingStatus === "planned" || legacyBookingStatus === "reserved") return "pending";
  return "unknown";
}

/**
 * Calculate the amount retained after a refund, preserving null when either
 * side is unknown. Values are minor units (centavos), never floating point
 * reais. The clamp prevents a malformed legacy row from producing a negative
 * retained cost in the dashboard; validation/database checks reject new bad
 * values before persistence.
 */
export function calculateRetainedCostCents(
  totalCents: number | null | undefined,
  refundedAmountCents: number | null | undefined,
) {
  if (totalCents === null || totalCents === undefined) return null;
  if (refundedAmountCents === null || refundedAmountCents === undefined) return null;
  if (
    !Number.isSafeInteger(totalCents)
    || !Number.isSafeInteger(refundedAmountCents)
    || totalCents < 0
    || refundedAmountCents < 0
  ) return null;
  return Math.max(0, totalCents - refundedAmountCents);
}

/**
 * Current mapped cost counts active bookings at their known equivalent value.
 * A cancelled booking contributes only after its refund amount is known; until
 * then its original value is surfaced separately as unresolved exposure.
 * Paid and pending totals describe active bookings, while explicit disbursed
 * and refunded amounts remain historical cash flows across every status.
 */
export function summarizeBookingFinancials(bookings: BookingFinancialSnapshot[]): BookingFinancialSummary {
  const summary: BookingFinancialSummary = {
    activeKnownCostCents: 0,
    cancelledRetainedCostCents: 0,
    totalMappedCostCents: 0,
    cancelledAwaitingRefundCents: 0,
    cancelledAwaitingRefundCount: 0,
    unknownCostCount: 0,
    unknownCancelledCostCount: 0,
    paidValueCents: 0,
    paidCount: 0,
    pendingValueCents: 0,
    pendingCount: 0,
    unknownPaymentValueCents: 0,
    unknownPaymentCount: 0,
    disbursedValueCents: 0,
    disbursedCount: 0,
    refundedValueCents: 0,
    refundedCount: 0,
    totalMiles: 0,
    milesFeesCents: 0,
    paidPercentage: 0,
    categoryBreakdown: [],
  };
  const categories = new Map<string, { valueCents: number; count: number }>();

  for (const booking of bookings) {
    const cancelled = booking.status === "cancelled";
    const value = booking.valueCents;
    const refund = booking.refundedAmountCents;
    const hasKnownValue = typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    const hasKnownRefund = typeof refund === "number" && Number.isSafeInteger(refund) && refund >= 0;

    if (booking.disbursedAmountCents !== null && Number.isSafeInteger(booking.disbursedAmountCents) && booking.disbursedAmountCents >= 0) {
      summary.disbursedValueCents += booking.disbursedAmountCents;
      summary.disbursedCount += 1;
    }
    if (hasKnownRefund) {
      summary.refundedValueCents += refund;
      summary.refundedCount += 1;
    }

    if (!cancelled) {
      if (booking.paymentStatus === "paid") summary.paidCount += 1;
      else if (booking.paymentStatus === "pending") summary.pendingCount += 1;
      else summary.unknownPaymentCount += 1;
      if (booking.paymentKind === "miles" || booking.milesAmount > 0) {
        summary.totalMiles += Math.max(0, booking.milesAmount || 0);
        summary.milesFeesCents += Math.max(0, booking.feesCents || 0);
      }
    }

    if (!hasKnownValue) {
      if (cancelled) summary.unknownCancelledCostCount += 1;
      else summary.unknownCostCount += 1;
      continue;
    }

    const retained = hasKnownRefund ? Math.max(0, value - refund) : value;
    if (cancelled) {
      if (!hasKnownRefund) {
        summary.cancelledAwaitingRefundCents += value;
        summary.cancelledAwaitingRefundCount += 1;
        continue;
      }
      summary.cancelledRetainedCostCents += retained;
    } else {
      summary.activeKnownCostCents += retained;
      if (booking.paymentStatus === "paid") {
        summary.paidValueCents += retained;
      } else if (booking.paymentStatus === "pending") {
        summary.pendingValueCents += retained;
      } else {
        summary.unknownPaymentValueCents += retained;
      }
    }

    if (retained > 0) {
      const key = booking.category || "other";
      const existing = categories.get(key) ?? { valueCents: 0, count: 0 };
      existing.valueCents += retained;
      existing.count += 1;
      categories.set(key, existing);
    }
  }

  summary.totalMappedCostCents = summary.activeKnownCostCents + summary.cancelledRetainedCostCents;
  summary.paidPercentage = summary.totalMappedCostCents > 0
    ? Math.min(100, Math.round((summary.paidValueCents / summary.totalMappedCostCents) * 100))
    : 0;
  summary.categoryBreakdown = [...categories.entries()]
    .map(([key, value]) => ({ key, ...value }))
    .sort((a, b) => b.valueCents - a.valueCents || a.key.localeCompare(b.key));
  return summary;
}

export type BookingBudgetComparison = {
  remainingCents: number;
  overBudgetCents: number;
  percentage: number | null;
  progressPercentage: number;
  isOverBudget: boolean;
};

export function compareBookingCostToBudget(
  mappedCostCents: number,
  budgetCents: number | null | undefined,
): BookingBudgetComparison | null {
  if (budgetCents === null || budgetCents === undefined) return null;
  if (
    !Number.isSafeInteger(mappedCostCents)
    || mappedCostCents < 0
    || !Number.isSafeInteger(budgetCents)
    || budgetCents < 0
  ) return null;
  const remainingCents = budgetCents - mappedCostCents;
  const isOverBudget = remainingCents < 0;
  const percentage = budgetCents === 0 ? null : Math.round((mappedCostCents / budgetCents) * 100);
  return {
    remainingCents,
    overBudgetCents: Math.max(0, mappedCostCents - budgetCents),
    percentage,
    progressPercentage: percentage === null
      ? (mappedCostCents === 0 ? 0 : 100)
      : Math.min(100, Math.max(0, percentage)),
    isOverBudget,
  };
}

export function normalizeOptionalCents(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return null;
  const cents = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

export function bookingPaymentStatusLabel(status: BookingPaymentStatus) {
  if (status === "paid") return "Pago";
  if (status === "pending") return "Pagamento pendente";
  return "Pagamento não informado";
}

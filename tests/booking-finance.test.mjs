import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateBookingEquivalentCents,
  calculateRetainedCostCents,
  compareBookingCostToBudget,
  normalizeBookingCostStatus,
  normalizeBookingPaymentStatus,
  summarizeBookingFinancials,
} from "../lib/booking-finance.ts";
import {
  calculateMilesTotalCents,
  centsToInputValue,
  formatMoneyCents,
  parseMoneyToCents,
} from "../lib/money.ts";
import { sortReservations } from "../lib/reservation-sort.ts";
import { validateBookingInput } from "../lib/validation.ts";

test("normalizes financial status without treating cancellation as a refund", () => {
  assert.equal(normalizeBookingPaymentStatus("paid", "cancelled"), "paid");
  assert.equal(normalizeBookingPaymentStatus(null, "paid"), "paid");
  assert.equal(normalizeBookingPaymentStatus(undefined, "reserved"), "pending");
  assert.equal(normalizeBookingPaymentStatus(undefined, "cancelled"), "unknown");
});

test("keeps unknown cost explicit and never turns it into zero", () => {
  assert.equal(normalizeBookingCostStatus(undefined, "cash", null, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", 0, 160000, null), "unknown");
  assert.equal(calculateBookingEquivalentCents("unknown", "cash", null, null, null, 0), null);
  assert.equal(calculateBookingEquivalentCents("known", "cash", 260000, null, null, 0), 260000);
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, 160000, 1250, 60000), 260000);
});

test("normalizes NaN, Infinity, and unsafe integers as unknown cost status", () => {
  // Cash with invalid numbers (undefined cost_status fallback)
  assert.equal(normalizeBookingCostStatus(undefined, "cash", Number.NaN, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "cash", Number.POSITIVE_INFINITY, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "cash", Number.NEGATIVE_INFINITY, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "cash", Number.MAX_SAFE_INTEGER + 1, null, null), "unknown");

  // Cash with invalid numbers even when cost_status is explicitly 'known'
  assert.equal(normalizeBookingCostStatus("known", "cash", Number.NaN, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "cash", Number.POSITIVE_INFINITY, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "cash", Number.MAX_SAFE_INTEGER + 1, null, null), "unknown");

  // Miles with invalid numbers (undefined cost_status fallback)
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, Number.NaN, 1000), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, 160000, Number.POSITIVE_INFINITY), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, Number.MAX_SAFE_INTEGER + 1, 1000), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, 160000, Number.MAX_SAFE_INTEGER + 1), "unknown");

  // Miles with invalid numbers when cost_status is 'known'
  assert.equal(normalizeBookingCostStatus("known", "miles", null, Number.NaN, 1000), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "miles", null, 160000, Number.POSITIVE_INFINITY), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "miles", null, Number.MAX_SAFE_INTEGER + 1, 1000), "unknown");

  // Valid values preserve known status
  assert.equal(normalizeBookingCostStatus(undefined, "cash", 50000, null, null), "known");
  assert.equal(normalizeBookingCostStatus("known", "cash", 50000, null, null), "known");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, 10000, 1500), "known");
  assert.equal(normalizeBookingCostStatus("known", "miles", null, 10000, 1500), "known");

  // Explicit unknown always remains unknown
  assert.equal(normalizeBookingCostStatus("unknown", "cash", 50000, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus("unknown", "miles", null, 10000, 1500), "unknown");
});

test("known booking totals refuse unsafe money-plus-fees arithmetic and detect overflow when summing valid components", () => {
  assert.equal(calculateBookingEquivalentCents("known", "cash", Number.MAX_SAFE_INTEGER, null, null, 1), null);
  assert.equal(calculateBookingEquivalentCents("known", "cash", Number.MAX_SAFE_INTEGER, null, null, 0), Number.MAX_SAFE_INTEGER);
  assert.equal(calculateBookingEquivalentCents("known", "cash", 1000, null, null, 25), 1025);
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, Number.MAX_SAFE_INTEGER, 1000, 1), null);
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, Number.MAX_SAFE_INTEGER, 1000, 0), Number.MAX_SAFE_INTEGER);
  // Overflow when summing two individually valid safe integer components (cash + fees)
  assert.equal(calculateBookingEquivalentCents("known", "cash", Number.MAX_SAFE_INTEGER - 100, null, null, 101), null);
  assert.equal(calculateBookingEquivalentCents("known", "cash", Number.MAX_SAFE_INTEGER - 100, null, null, 100), Number.MAX_SAFE_INTEGER);
  // Overflow when summing valid miles equivalent and fees
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, 1000, Number.MAX_SAFE_INTEGER - 100, 101), null);
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, 1000, Number.MAX_SAFE_INTEGER - 100, 100), Number.MAX_SAFE_INTEGER);
});

test("rounds fractional mile costs at half-cent boundaries in equivalent calculations", () => {
  // Exactly 0.5 cent rounds up to 1 cent
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, 1, 500, 0), 1);
  // Strictly below 0.5 cent rounds down to 0 cents
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, 1, 499, 0), 0);
  // Half cent rounded up with fees added
  assert.equal(calculateBookingEquivalentCents("known", "miles", null, 1, 500, 60000), 60001);
});

test("calculates retained cost only when refund is known", () => {
  assert.equal(calculateRetainedCostCents(260000, null), null);
  assert.equal(calculateRetainedCostCents(260000, 0), 260000);
  assert.equal(calculateRetainedCostCents(260000, 60000), 200000);
  assert.equal(calculateRetainedCostCents(260000, 400000), 0);
  assert.equal(calculateRetainedCostCents(260000, -60000), null, "negative refund returns null");
  assert.equal(calculateRetainedCostCents(-260000, 60000), null, "negative total returns null");
  assert.equal(calculateRetainedCostCents(Number.MAX_SAFE_INTEGER, 0), Number.MAX_SAFE_INTEGER);
  assert.equal(calculateRetainedCostCents(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), 0);
  assert.equal(calculateRetainedCostCents(Number.MAX_SAFE_INTEGER + 1, 0), null);
  assert.equal(calculateRetainedCostCents(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1), null);
});

test("summarizes active and cancelled costs without hiding unresolved refunds", () => {
  const summary = summarizeBookingFinancials([
    {
      category: "flight",
      status: "reserved",
      valueCents: 260000,
      paymentStatus: "paid",
      paymentKind: "miles",
      refundedAmountCents: null,
      disbursedAmountCents: 60000,
      milesAmount: 160000,
      feesCents: 60000,
    },
    {
      category: "lodging",
      status: "reserved",
      valueCents: 100000,
      paymentStatus: "pending",
      paymentKind: "cash",
      refundedAmountCents: 20000,
      disbursedAmountCents: 120000,
      milesAmount: 0,
      feesCents: 0,
    },
    {
      category: "transport",
      status: "cancelled",
      valueCents: 500000,
      paymentStatus: "paid",
      paymentKind: "cash",
      refundedAmountCents: null,
      disbursedAmountCents: 500000,
      milesAmount: 0,
      feesCents: 0,
    },
    {
      category: "lodging",
      status: "cancelled",
      valueCents: 200000,
      paymentStatus: "paid",
      paymentKind: "cash",
      refundedAmountCents: 120000,
      disbursedAmountCents: 200000,
      milesAmount: 0,
      feesCents: 0,
    },
    {
      category: "car_rental",
      status: "cancelled",
      valueCents: null,
      paymentStatus: "unknown",
      paymentKind: "cash",
      refundedAmountCents: null,
      disbursedAmountCents: null,
      milesAmount: 0,
      feesCents: 0,
    },
    {
      category: "food",
      status: "reserved",
      valueCents: null,
      paymentStatus: "unknown",
      paymentKind: "cash",
      refundedAmountCents: null,
      disbursedAmountCents: null,
      milesAmount: 0,
      feesCents: 0,
    },
  ]);

  assert.equal(summary.activeKnownCostCents, 340000);
  assert.equal(summary.cancelledRetainedCostCents, 80000);
  assert.equal(summary.totalMappedCostCents, 420000);
  assert.equal(summary.cancelledAwaitingRefundCents, 500000);
  assert.equal(summary.cancelledAwaitingRefundCount, 1);
  assert.equal(summary.unknownCostCount, 1);
  assert.equal(summary.unknownCancelledCostCount, 1);
  assert.equal(summary.paidValueCents, 260000);
  assert.equal(summary.paidCount, 1);
  assert.equal(summary.pendingValueCents, 80000);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.unknownPaymentCount, 1);
  assert.equal(summary.disbursedValueCents, 880000);
  assert.equal(summary.disbursedCount, 4);
  assert.equal(summary.refundedValueCents, 140000);
  assert.equal(summary.refundedCount, 2);
  assert.equal(summary.totalMiles, 160000);
  assert.equal(summary.milesFeesCents, 60000);
  assert.equal(summary.paidPercentage, 62);
  assert.deepEqual(summary.categoryBreakdown, [
    { key: "flight", valueCents: 260000, count: 1 },
    { key: "lodging", valueCents: 160000, count: 2 },
  ]);
});

test("requires an explicit refund on cancellations and excludes fully refunded costs", () => {
  const summary = summarizeBookingFinancials([
    {
      category: "lodging",
      status: "cancelled",
      valueCents: 50000,
      paymentStatus: "paid",
      paymentKind: "cash",
      refundedAmountCents: 0,
      disbursedAmountCents: 50000,
      milesAmount: 0,
      feesCents: 0,
    },
    {
      category: "flight",
      status: "cancelled",
      valueCents: 70000,
      paymentStatus: "paid",
      paymentKind: "cash",
      refundedAmountCents: 70000,
      disbursedAmountCents: 70000,
      milesAmount: 0,
      feesCents: 0,
    },
  ]);

  assert.equal(summary.totalMappedCostCents, 50000);
  assert.equal(summary.refundedValueCents, 70000);
  assert.equal(summary.cancelledAwaitingRefundCount, 0);
  assert.deepEqual(summary.categoryBreakdown, [{ key: "lodging", valueCents: 50000, count: 1 }]);
});

test("compares mapped net cost with an optional budget, including zero and over-budget cases", () => {
  assert.deepEqual(compareBookingCostToBudget(80000, 100000), {
    remainingCents: 20000,
    overBudgetCents: 0,
    percentage: 80,
    progressPercentage: 80,
    isOverBudget: false,
  });
  assert.deepEqual(compareBookingCostToBudget(130000, 100000), {
    remainingCents: -30000,
    overBudgetCents: 30000,
    percentage: 130,
    progressPercentage: 100,
    isOverBudget: true,
  });
  assert.equal(compareBookingCostToBudget(1, 0)?.percentage, null);
  assert.equal(compareBookingCostToBudget(1, 0)?.progressPercentage, 100);
  assert.equal(compareBookingCostToBudget(0, 0)?.percentage, null);
  assert.equal(compareBookingCostToBudget(0, 0)?.progressPercentage, 0);
  assert.equal(compareBookingCostToBudget(80000, null), null);
  assert.equal(compareBookingCostToBudget(-1, 100000), null);
  assert.equal(compareBookingCostToBudget(Number.MAX_SAFE_INTEGER + 1, 100000), null);
  assert.equal(compareBookingCostToBudget(100000, Number.MAX_SAFE_INTEGER + 1), null);
});

test("compareBookingCostToBudget handles zero-budget edge cases (zero cost and positive cost)", () => {
  // Case: budgetCents === 0 and mappedCostCents === 0
  assert.deepEqual(compareBookingCostToBudget(0, 0), {
    remainingCents: 0,
    overBudgetCents: 0,
    percentage: null,
    progressPercentage: 0,
    isOverBudget: false,
  });

  // Case: budgetCents === 0 and mappedCostCents > 0
  // progressPercentage = 100, percentage = null, isOverBudget = true, remainingCents = -mappedCostCents, overBudgetCents = mappedCostCents
  assert.deepEqual(compareBookingCostToBudget(1, 0), {
    remainingCents: -1,
    overBudgetCents: 1,
    percentage: null,
    progressPercentage: 100,
    isOverBudget: true,
  });

  assert.deepEqual(compareBookingCostToBudget(50000, 0), {
    remainingCents: -50000,
    overBudgetCents: 50000,
    percentage: null,
    progressPercentage: 100,
    isOverBudget: true,
  });

  assert.deepEqual(compareBookingCostToBudget(380000, 0), {
    remainingCents: -380000,
    overBudgetCents: 380000,
    percentage: null,
    progressPercentage: 100,
    isOverBudget: true,
  });
});

test("compareBookingCostToBudget strictly rejects negative numbers and non-safe integers (NaN, Infinity, MAX_SAFE_INTEGER + 1, floats)", () => {
  // Negative mapped cost
  assert.equal(compareBookingCostToBudget(-1, 100000), null);
  assert.equal(compareBookingCostToBudget(-100, 0), null);
  assert.equal(compareBookingCostToBudget(-50000, 50000), null);

  // Negative budget
  assert.equal(compareBookingCostToBudget(100000, -1), null);
  assert.equal(compareBookingCostToBudget(0, -1), null);
  assert.equal(compareBookingCostToBudget(-1, -1), null);

  // NaN inputs
  assert.equal(compareBookingCostToBudget(Number.NaN, 100000), null);
  assert.equal(compareBookingCostToBudget(100000, Number.NaN), null);
  assert.equal(compareBookingCostToBudget(Number.NaN, Number.NaN), null);

  // Infinity inputs (positive and negative)
  assert.equal(compareBookingCostToBudget(Number.POSITIVE_INFINITY, 100000), null);
  assert.equal(compareBookingCostToBudget(100000, Number.POSITIVE_INFINITY), null);
  assert.equal(compareBookingCostToBudget(Number.NEGATIVE_INFINITY, 100000), null);
  assert.equal(compareBookingCostToBudget(100000, Number.NEGATIVE_INFINITY), null);
  assert.equal(compareBookingCostToBudget(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY), null);

  // Values exceeding Number.MAX_SAFE_INTEGER
  assert.equal(compareBookingCostToBudget(Number.MAX_SAFE_INTEGER + 1, 100000), null);
  assert.equal(compareBookingCostToBudget(100000, Number.MAX_SAFE_INTEGER + 1), null);
  assert.equal(compareBookingCostToBudget(Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER + 1), null);

  // Non-integer numbers (floating point centavos)
  assert.equal(compareBookingCostToBudget(10.5, 100000), null);
  assert.equal(compareBookingCostToBudget(100000, 99.9), null);
  assert.equal(compareBookingCostToBudget(0.1, 0), null);

  // Null and undefined budget
  assert.equal(compareBookingCostToBudget(100000, null), null);
  assert.equal(compareBookingCostToBudget(100000, undefined), null);

  // Valid boundary values up to Number.MAX_SAFE_INTEGER
  const maxSafeComparison = compareBookingCostToBudget(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(maxSafeComparison, {
    remainingCents: 0,
    overBudgetCents: 0,
    percentage: 100,
    progressPercentage: 100,
    isOverBudget: false,
  });
});


function bookingValidation(overrides = {}) {
  return {
    tripId: "trip-1",
    title: "Voo",
    startsOn: "2026-11-02",
    endsOn: "2026-11-02",
    paymentKind: "cash",
    cashRaw: "2600,00",
    cashAmountCents: 260000,
    milesAmount: null,
    mileCostRaw: "",
    mileThousandCostCents: null,
    feesRaw: "",
    feesCents: 0,
    paymentStatus: "paid",
    refundedRaw: "",
    refundedAmountCents: null,
    totalValueCents: 260000,
    attachment: null,
    ...overrides,
  };
}

test("rejects a refund larger than the booking equivalent", () => {
  assert.match(
    validateBookingInput(bookingValidation({ refundedRaw: "2600,01", refundedAmountCents: 260001 })),
    /maior que o desembolso ou custo/i,
  );
});

test("accepts an explicitly zero refund and separates payment status", () => {
  assert.equal(
    validateBookingInput(bookingValidation({ paymentStatus: "pending", refundedRaw: "0,00", refundedAmountCents: 0 })),
    null,
  );
});

test("enforces refund bounds when total is known, including exact limit and negative rejection", () => {
  // Exact 100% refund of known total (2600,00 / 260000 cents) is accepted
  assert.equal(
    validateBookingInput(bookingValidation({ refundedRaw: "2600,00", refundedAmountCents: 260000, totalValueCents: 260000 })),
    null,
  );
  // Negative refund is rejected
  assert.match(
    validateBookingInput(bookingValidation({ refundedRaw: "-0,01", refundedAmountCents: -1 })),
    /reembolso não pode ser negativo/i,
  );
  // Unsafe integer refund is rejected
  assert.match(
    validateBookingInput(bookingValidation({
      refundedAmountCents: Number.MAX_SAFE_INTEGER + 1,
      refundedRaw: "90071992547409,92",
    })),
    /valor do reembolso é muito alto/i,
  );
});

test("validates booking with canonical 160.000 miles formula and verifies disbursement overrides refund limit", () => {
  const canonicalMiles = bookingValidation({
    paymentKind: "miles",
    cashRaw: "",
    cashAmountCents: null,
    milesAmount: 160000,
    mileCostRaw: "12,50",
    mileThousandCostCents: 1250,
    feesRaw: "600,00",
    feesCents: 60000,
    totalValueCents: 260000,
  });
  // 160.000 * 12,50 / 1000 + 600 = 2.600,00 is valid
  assert.equal(validateBookingInput(canonicalMiles), null);

  // When refund matches exact equivalent of 2.600,00 without explicit disbursement, it is accepted
  assert.equal(
    validateBookingInput({ ...canonicalMiles, refundedRaw: "2600,00", refundedAmountCents: 260000 }),
    null,
  );
  // Exceeding 2.600,00 is rejected
  assert.match(
    validateBookingInput({ ...canonicalMiles, refundedRaw: "2600,01", refundedAmountCents: 260001 }),
    /maior que o desembolso ou custo/i,
  );

  // When disbursed out-of-pocket amount is specified (e.g. fees R$ 600,00), it becomes the refund ceiling
  assert.equal(
    validateBookingInput({
      ...canonicalMiles,
      disbursedRaw: "600,00",
      disbursedAmountCents: 60000,
      refundedRaw: "600,00",
      refundedAmountCents: 60000,
    }),
    null,
  );
  assert.match(
    validateBookingInput({
      ...canonicalMiles,
      disbursedRaw: "600,00",
      disbursedAmountCents: 60000,
      refundedRaw: "600,01",
      refundedAmountCents: 60001,
    }),
    /maior que o desembolso ou custo/i,
  );
  // Zero disbursement sets zero refund limit even when total cost is known
  assert.match(
    validateBookingInput({
      ...canonicalMiles,
      disbursedRaw: "0,00",
      disbursedAmountCents: 0,
      refundedRaw: "0,01",
      refundedAmountCents: 1,
    }),
    /maior que o desembolso ou custo/i,
  );
});

test("rejects a known booking whose equivalent total exceeds safe cent precision or overflows when summing valid components", () => {
  assert.match(
    validateBookingInput(bookingValidation({
      cashAmountCents: Number.MAX_SAFE_INTEGER,
      cashRaw: "90071992547409,91",
      feesCents: 1,
      feesRaw: "0,01",
    })),
    /custo total da reserva é muito alto/i,
  );
  assert.match(
    validateBookingInput(bookingValidation({
      paymentKind: "miles",
      cashRaw: "",
      cashAmountCents: null,
      milesAmount: Number.MAX_SAFE_INTEGER,
      mileCostRaw: "10,00",
      mileThousandCostCents: 1000,
      feesRaw: "0,01",
      feesCents: 1,
    })),
    /custo total da reserva é muito alto/i,
  );
  // Exact Number.MAX_SAFE_INTEGER with zero fees is accepted
  assert.equal(
    validateBookingInput(bookingValidation({
      cashAmountCents: Number.MAX_SAFE_INTEGER,
      cashRaw: "90071992547409,91",
      feesCents: 0,
      feesRaw: "0,00",
      totalValueCents: Number.MAX_SAFE_INTEGER,
    })),
    null,
  );
  // Unsafe integer cash value is rejected
  assert.match(
    validateBookingInput(bookingValidation({
      cashAmountCents: Number.MAX_SAFE_INTEGER + 1,
      cashRaw: "90071992547409,92",
      totalValueCents: Number.MAX_SAFE_INTEGER + 1,
    })),
    /valor da reserva é muito alto/i,
  );
  // Overflow when summing two individually valid safe integer components (cash + fees)
  assert.match(
    validateBookingInput(bookingValidation({
      cashAmountCents: Number.MAX_SAFE_INTEGER - 100,
      cashRaw: "90071992547408,91",
      feesCents: 101,
      feesRaw: "1,01",
    })),
    /custo total da reserva é muito alto/i,
  );
  // Boundary sum of valid components reaching exactly Number.MAX_SAFE_INTEGER is accepted
  assert.equal(
    validateBookingInput(bookingValidation({
      cashAmountCents: Number.MAX_SAFE_INTEGER - 100,
      cashRaw: "90071992547408,91",
      feesCents: 100,
      feesRaw: "1,00",
      totalValueCents: Number.MAX_SAFE_INTEGER,
    })),
    null,
  );
  // Unsafe fees integer is rejected
  assert.match(
    validateBookingInput(bookingValidation({
      feesCents: Number.MAX_SAFE_INTEGER + 1,
      feesRaw: "90071992547409,92",
    })),
    /valor das taxas é muito alto/i,
  );
});

test("validates optional cash disbursement without forcing an inferred value", () => {
  assert.equal(validateBookingInput(bookingValidation({ disbursedRaw: "", disbursedAmountCents: null })), null);
  assert.equal(validateBookingInput(bookingValidation({ disbursedRaw: "600,00", disbursedAmountCents: 60000 })), null);
  assert.match(
    validateBookingInput(bookingValidation({ disbursedRaw: "-1,00", disbursedAmountCents: -100 })),
    /desembolso não pode ser negativo/i,
  );
});

test("accepts a reservation whose cost is explicitly unknown", () => {
  assert.equal(validateBookingInput(bookingValidation({
    costStatus: "unknown",
    cashRaw: "",
    cashAmountCents: null,
    totalValueCents: null,
  })), null);
});

test("validates canonical transversal formula: 160.000 milhas × R$ 12,50 / 1.000 + R$ 600 = R$ 2.600,00", () => {
  const miles = 160000;
  const costPerThousandCents = parseMoneyToCents("12,50");
  const feesCents = parseMoneyToCents("600,00");
  assert.equal(costPerThousandCents, 1250);
  assert.equal(feesCents, 60000);

  const totalCents = calculateMilesTotalCents(miles, costPerThousandCents, feesCents);
  assert.equal(totalCents, 260000);
  assert.match(formatMoneyCents(totalCents), /2\.600,00/);
  assert.equal(centsToInputValue(totalCents), "2.600,00");
  assert.equal(parseMoneyToCents("2.600,00"), 260000);
});

test("formats and parses exact cents without fractional rounding loss", () => {
  assert.match(formatMoneyCents(0), /0,00/);
  assert.match(formatMoneyCents(1), /0,01/);
  assert.match(formatMoneyCents(50), /0,50/);
  assert.match(formatMoneyCents(-50), /-.*0,50/);
  assert.match(formatMoneyCents(-1), /-.*0,01/);
  assert.equal(formatMoneyCents(null), "—");
  assert.equal(formatMoneyCents(undefined), "—");
  assert.equal(formatMoneyCents(Number.NaN), "—");

  assert.equal(parseMoneyToCents("0,01"), 1);
  assert.equal(parseMoneyToCents("0,50"), 50);
  assert.equal(parseMoneyToCents("-0,50"), -50);
  assert.equal(parseMoneyToCents("-0,01"), -1);
  assert.equal(parseMoneyToCents(","), null);
  assert.equal(parseMoneyToCents("."), null);
  assert.equal(parseMoneyToCents("-"), null);
  assert.equal(parseMoneyToCents(""), null);
  assert.equal(parseMoneyToCents(null), null);

  assert.equal(centsToInputValue(0), "0,00");
  assert.equal(centsToInputValue(1), "0,01");
  assert.equal(centsToInputValue(50), "0,50");
  assert.equal(centsToInputValue(-50), "-0,50");
  assert.equal(centsToInputValue(null), "");
});

test("normalizes negative monetary amounts to unknown cost status", () => {
  assert.equal(normalizeBookingCostStatus(undefined, "cash", -100, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "cash", -100, null, null), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, -160000, 1250), "unknown");
  assert.equal(normalizeBookingCostStatus(undefined, "miles", null, 160000, -1250), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "miles", null, -160000, 1250), "unknown");
  assert.equal(normalizeBookingCostStatus("known", "miles", null, 160000, -1250), "unknown");
});

test("orders reservations chronologically and stably with domain priority and undated items at end", () => {
  const items = [
    { id: "hotel-2", title: "Hotel B", kind: "Hospedagem", category: "lodging", startsOn: "2026-11-02", valueCents: 80000 },
    { id: "flight-1", title: "Voo Ida", kind: "Voos", category: "flight", startsOn: "2026-11-02", valueCents: 260000 },
    { id: "car-1", title: "Aluguel", kind: "Aluguel de carro", category: "car_rental", startsOn: "2026-11-02", valueCents: 150000 },
    { id: "hotel-1", title: "Hotel A", kind: "Hospedagem", category: "lodging", startsOn: "2026-11-02", valueCents: 50000 },
    { id: "future-flight", title: "Voo Volta", kind: "Voos", category: "flight", startsOn: "2026-11-20", valueCents: 260000 },
    { id: "undated", title: "Passeio sem data", kind: "Passeios", category: "activity", startsOn: "", valueCents: null },
  ];

  // date_asc: 2026-11-02 items first, same-day ordered by flight -> car -> lodging (with title tie-breaker), then 2026-11-20, then undated
  const asc = sortReservations(items, "date_asc");
  assert.deepEqual(asc.map((i) => i.id), [
    "flight-1",
    "car-1",
    "hotel-1",
    "hotel-2",
    "future-flight",
    "undated",
  ]);

  // date_desc: 2026-11-20 first, then 2026-11-02 items, then undated at the end
  const desc = sortReservations(items, "date_desc");
  assert.deepEqual(desc.map((i) => i.id), [
    "future-flight",
    "flight-1",
    "car-1",
    "hotel-1",
    "hotel-2",
    "undated",
  ]);

  // value_desc: highest known first, null value at the end
  const valDesc = sortReservations(items, "value_desc");
  assert.equal(valDesc[valDesc.length - 1].id, "undated");
  assert.equal(valDesc[0].valueCents, 260000);

  // value_asc: lowest known first, null value still at the end
  const valAsc = sortReservations(items, "value_asc");
  assert.equal(valAsc[0].valueCents, 50000);
  assert.equal(valAsc[valAsc.length - 1].id, "undated");

  // Original array must not be mutated
  assert.equal(items[0].id, "hotel-2");
});


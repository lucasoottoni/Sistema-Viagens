import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateCancellationStatus,
  formatCancellationDeadline,
  parseCancellationDeadline,
} from "../lib/cancellation-deadline.ts";

test("formatCancellationDeadline returns fallback for null, undefined, empty, or invalid values", () => {
  assert.equal(formatCancellationDeadline(null), "Política não informada");
  assert.equal(formatCancellationDeadline(undefined), "Política não informada");
  assert.equal(formatCancellationDeadline(""), "Política não informada");
  assert.equal(formatCancellationDeadline("   "), "Política não informada");
  assert.equal(formatCancellationDeadline("not-a-date"), "Política não informada");
  assert.equal(formatCancellationDeadline("2026-02-30"), "Política não informada");
  assert.equal(formatCancellationDeadline("2026-13-01"), "Política não informada");
  assert.equal(formatCancellationDeadline("2026-11-32"), "Política não informada");
  assert.equal(formatCancellationDeadline("2026-11-01T25:00:00Z"), "Política não informada");
});

test("formatCancellationDeadline formats date-only indicating time was not informed", () => {
  assert.equal(
    formatCancellationDeadline("2026-11-01"),
    "Grátis até 01 nov (horário não informado)",
  );
  assert.equal(
    formatCancellationDeadline("2026-03-05"),
    "Grátis até 05 mar (horário não informado)",
  );
  assert.equal(
    formatCancellationDeadline("2026-12-31"),
    "Grátis até 31 dez (horário não informado)",
  );
});

test("formatCancellationDeadline formats datetime-with-time in UTC and custom time zones", () => {
  assert.equal(
    formatCancellationDeadline("2026-11-01T18:00:00Z"),
    "Grátis até 01 nov às 18:00",
  );
  assert.equal(
    formatCancellationDeadline("2026-11-01T15:00:00-03:00"),
    "Grátis até 01 nov às 18:00",
  );
  assert.equal(
    formatCancellationDeadline("2026-11-01T18:00:00Z", {
      timeZone: "America/Sao_Paulo",
    }),
    "Grátis até 01 nov às 15:00",
  );
  assert.equal(
    formatCancellationDeadline("2026-05-10T09:05:00Z"),
    "Grátis até 10 mai às 09:05",
  );
  assert.equal(
    formatCancellationDeadline("2026-11-01T18:00:00"),
    "Grátis até 01 nov às 18:00",
  );
  assert.equal(
    formatCancellationDeadline("2026-11-01 18:00:00"),
    "Grátis até 01 nov às 18:00",
  );
});

test("evaluateCancellationStatus returns non-active/non-expired for unknown policies", () => {
  for (const input of [null, undefined, "", "   ", "invalid", "2026-02-30"]) {
    const status = evaluateCancellationStatus(input);
    assert.deepEqual(status, {
      isPolicyKnown: false,
      isFreeCancellationActive: false,
      isExpired: false,
      daysRemaining: null,
      isUrgent: false,
      label: "Política não informada",
    });
  }
});

test("evaluateCancellationStatus handles date-only deadlines across advance, urgent, and expired stages", () => {
  // Advance (> 48h)
  const advance = evaluateCancellationStatus("2026-11-06", {
    now: "2026-11-01",
  });
  assert.equal(advance.isPolicyKnown, true);
  assert.equal(advance.isFreeCancellationActive, true);
  assert.equal(advance.isExpired, false);
  assert.equal(advance.daysRemaining, 5);
  assert.equal(advance.isUrgent, false);
  assert.equal(advance.label, "Grátis até 06 nov (horário não informado)");

  // Urgent within 48h
  const urgent48 = evaluateCancellationStatus("2026-11-03", {
    now: "2026-11-02",
  });
  assert.equal(urgent48.isPolicyKnown, true);
  assert.equal(urgent48.isFreeCancellationActive, true);
  assert.equal(urgent48.isExpired, false);
  assert.equal(urgent48.daysRemaining, 1);
  assert.equal(urgent48.isUrgent, true);

  // Urgent on the deadline day (active until end of day)
  const today = evaluateCancellationStatus("2026-11-03", {
    now: "2026-11-03",
  });
  assert.equal(today.isPolicyKnown, true);
  assert.equal(today.isFreeCancellationActive, true);
  assert.equal(today.isExpired, false);
  assert.equal(today.daysRemaining, 0);
  assert.equal(today.isUrgent, true);

  // Expired the next day
  const expired = evaluateCancellationStatus("2026-11-03", {
    now: "2026-11-04",
  });
  assert.equal(expired.isPolicyKnown, true);
  assert.equal(expired.isFreeCancellationActive, false);
  assert.equal(expired.isExpired, true);
  assert.equal(expired.daysRemaining, 0);
  assert.equal(expired.isUrgent, false);
});

test("evaluateCancellationStatus handles datetime deadlines with hours and urgency boundaries", () => {
  // 5 days ahead (> 48h, not urgent)
  const advance = evaluateCancellationStatus("2026-11-06T18:00:00Z", {
    now: "2026-11-01T18:00:00Z",
  });
  assert.equal(advance.isFreeCancellationActive, true);
  assert.equal(advance.isExpired, false);
  assert.equal(advance.daysRemaining, 5);
  assert.equal(advance.isUrgent, false);

  // Exactly 48 hours remaining (urgent boundary)
  const boundary48 = evaluateCancellationStatus("2026-11-03T18:00:00Z", {
    now: "2026-11-01T18:00:00Z",
  });
  assert.equal(boundary48.isFreeCancellationActive, true);
  assert.equal(boundary48.isExpired, false);
  assert.equal(boundary48.daysRemaining, 2);
  assert.equal(boundary48.isUrgent, true);

  // 49 hours remaining (not urgent)
  const notUrgent49 = evaluateCancellationStatus("2026-11-03T19:00:00Z", {
    now: "2026-11-01T18:00:00Z",
  });
  assert.equal(notUrgent49.isUrgent, false);
  assert.equal(notUrgent49.daysRemaining, 2);

  // 24 hours remaining (urgent)
  const urgent24 = evaluateCancellationStatus("2026-11-02T18:00:00Z", {
    now: "2026-11-01T18:00:00Z",
  });
  assert.equal(urgent24.isFreeCancellationActive, true);
  assert.equal(urgent24.isExpired, false);
  assert.equal(urgent24.daysRemaining, 1);
  assert.equal(urgent24.isUrgent, true);

  // 6 hours remaining (same-day urgent, 0 whole days remaining)
  const urgent6 = evaluateCancellationStatus("2026-11-01T18:00:00Z", {
    now: "2026-11-01T12:00:00Z",
  });
  assert.equal(urgent6.isFreeCancellationActive, true);
  assert.equal(urgent6.isExpired, false);
  assert.equal(urgent6.daysRemaining, 0);
  assert.equal(urgent6.isUrgent, true);

  // Expired by 1 second
  const expired1s = evaluateCancellationStatus("2026-11-01T18:00:00Z", {
    now: "2026-11-01T18:00:01Z",
  });
  assert.equal(expired1s.isFreeCancellationActive, false);
  assert.equal(expired1s.isExpired, true);
  assert.equal(expired1s.daysRemaining, 0);
  assert.equal(expired1s.isUrgent, false);

  // Expired by multiple days
  const expiredLong = evaluateCancellationStatus("2026-11-01T18:00:00Z", {
    now: "2026-11-05T00:00:00Z",
  });
  assert.equal(expiredLong.isFreeCancellationActive, false);
  assert.equal(expiredLong.isExpired, true);
  assert.equal(expiredLong.daysRemaining, 0);
  assert.equal(expiredLong.isUrgent, false);
});

test("evaluateCancellationStatus supports Date instances and fallback clock", () => {
  const fromDate = evaluateCancellationStatus("2026-11-01T18:00:00Z", {
    now: new Date("2026-10-30T18:00:00Z"),
  });
  assert.equal(fromDate.daysRemaining, 2);
  assert.equal(fromDate.isUrgent, true);

  // Distant future deadline evaluates active without custom options
  const future = evaluateCancellationStatus("2099-12-31T23:59:59Z");
  assert.equal(future.isPolicyKnown, true);
  assert.equal(future.isFreeCancellationActive, true);
  assert.equal(future.isExpired, false);
  assert.equal(future.isUrgent, false);

  // Distant past deadline evaluates expired without custom options
  const past = evaluateCancellationStatus("2020-01-01T00:00:00Z");
  assert.equal(past.isPolicyKnown, true);
  assert.equal(past.isFreeCancellationActive, false);
  assert.equal(past.isExpired, true);
  assert.equal(past.daysRemaining, 0);
  assert.equal(past.isUrgent, false);
});

test("parseCancellationDeadline helper validates inputs correctly", () => {
  assert.equal(parseCancellationDeadline(null), null);
  assert.equal(parseCancellationDeadline(""), null);
  assert.equal(parseCancellationDeadline("invalid"), null);

  const dateOnly = parseCancellationDeadline("2026-11-01");
  assert.ok(dateOnly);
  assert.equal(dateOnly.hasTime, false);
  assert.equal(dateOnly.year, 2026);
  assert.equal(dateOnly.month, 11);
  assert.equal(dateOnly.day, 1);
  assert.equal(dateOnly.effectiveDeadline.toISOString(), "2026-11-01T23:59:59.999Z");

  const datetime = parseCancellationDeadline("2026-11-01T18:00:00Z");
  assert.ok(datetime);
  assert.equal(datetime.hasTime, true);
  assert.equal(datetime.effectiveDeadline.toISOString(), "2026-11-01T18:00:00.000Z");
});

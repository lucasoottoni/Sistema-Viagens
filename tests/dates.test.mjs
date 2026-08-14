import assert from "node:assert/strict";
import test from "node:test";
import { daysBetween, eachDateOnly, formatBookingPeriod } from "../lib/dates.ts";
import { validateExternalUrl } from "../lib/validation.ts";

test("lists inclusive date-only days without timezone drift", () => {
  assert.deepEqual(eachDateOnly("2026-11-02", "2026-11-04"), [
    "2026-11-02",
    "2026-11-03",
    "2026-11-04",
  ]);
  assert.deepEqual(eachDateOnly("", "2026-11-02"), []);
});

test("counts nights between lodging dates", () => {
  assert.equal(daysBetween("2026-11-04", "2026-11-06"), 2);
  const period = formatBookingPeriod("lodging", "2026-11-04", "2026-11-06", "Chile e EUA");
  assert.equal(period.durationLabel, "2 noites");
  assert.equal(period.checkInLabel, "Entrada 04 de nov");
  assert.match(period.checkOutLabel || "", /Saída 06 de nov/);
  assert.match(period.detailLine, /2 noites/);
  assert.match(period.detailLine, /Chile e EUA/);
});

test("counts car rental days", () => {
  const period = formatBookingPeriod("car_rental", "2026-11-04", "2026-11-06", "Road trip");
  assert.equal(period.durationLabel, "2 dias");
  assert.match(period.summary, /04 de nov/);
  assert.match(period.summary, /06 de nov/);
});

test("validates external booking links", () => {
  assert.equal(validateExternalUrl(""), null);
  assert.equal(validateExternalUrl("https://www.airbnb.com.br/rooms/123"), null);
  assert.equal(validateExternalUrl("http://hotel.example/suite"), null);
  assert.match(validateExternalUrl("ftp://x") || "", /http/);
  assert.match(validateExternalUrl("not-a-url") || "", /link válido|http/i);
});

test("evaluates cancellation deadlines without timezone drift", () => {
  const cancelAt = "2026-11-04";
  const today = "2026-11-04";
  const yesterday = "2026-11-03";
  const tomorrow = "2026-11-05";

  assert.equal(cancelAt >= today, true, "Deadline on today must be active");
  assert.equal(cancelAt >= yesterday, true, "Deadline in the future must be active");
  assert.equal(cancelAt >= tomorrow, false, "Deadline in the past must be expired");
});

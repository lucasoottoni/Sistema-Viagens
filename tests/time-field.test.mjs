import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  formatTimeValue,
  nearestMinuteOption,
  parseTimeValue,
} from "../lib/time.ts";

test("parses valid HH:mm times and rejects garbage", () => {
  assert.deepEqual(parseTimeValue("14:30"), { hour: "14", minute: "30" });
  assert.deepEqual(parseTimeValue("9:05"), { hour: "09", minute: "05" });
  assert.deepEqual(parseTimeValue("00:00"), { hour: "00", minute: "00" });
  assert.deepEqual(parseTimeValue("23:59"), { hour: "23", minute: "59" });
  assert.equal(parseTimeValue(""), null);
  assert.equal(parseTimeValue("25:00"), null);
  assert.equal(parseTimeValue("12:60"), null);
  assert.equal(parseTimeValue("meio-dia"), null);
});

test("formats and snaps minutes to the 5-minute grid", () => {
  assert.equal(formatTimeValue("14", "30"), "14:30");
  assert.equal(nearestMinuteOption("30"), "30");
  assert.equal(nearestMinuteOption("32"), "30");
  assert.equal(nearestMinuteOption("33"), "35");
  assert.equal(nearestMinuteOption("58"), "55");
});

test("time-field component reuses date-picker trigger chrome (no native type=time)", async () => {
  const source = await readFile(new URL("../lib/time-field.tsx", import.meta.url), "utf8");
  assert.match(source, /date-picker-trigger/);
  assert.match(source, /date-picker-value/);
  assert.match(source, /date-picker-chevron/);
  assert.doesNotMatch(source, /type=["']time["']/);
  assert.match(source, /time-picker-popover/);
});

test("itinerary form uses TimeField instead of native time input", async () => {
  const source = await readFile(new URL("../app/itinerary.tsx", import.meta.url), "utf8");
  assert.match(source, /import \{ TimeField \} from "@\/lib\/time-field"/);
  assert.match(source, /<TimeField/);
  assert.doesNotMatch(source, /type=["']time["']/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDuration, parseDuration } from "../src/renderer/views/settings/notebook-settings.ts";

test("a bare number is read in the row's unit", () => {
  assert.deepEqual(parseDuration("30", "min"), { seconds: 1800 });
  assert.deepEqual(parseDuration(" 4 ", "h"), { seconds: 14400 });
  assert.deepEqual(parseDuration("60", "s"), { seconds: 60 });
});

test("an explicit unit wins over the row's", () => {
  assert.deepEqual(parseDuration("10 s", "min"), { seconds: 10 });
  assert.deepEqual(parseDuration("2h", "min"), { seconds: 7200 });
  assert.deepEqual(parseDuration("1,5 min", "h"), { seconds: 90 });
  assert.deepEqual(parseDuration("0.5", "min"), { seconds: 30 });
});

test("text that is not a duration, or is a fraction of a second, is a problem, never rounded", () => {
  for (const text of ["", "abc", "-5", "5 days", "1e3", "0.001 s"])
    assert.ok("problem" in parseDuration(text, "min"), text);
  assert.ok("problem" in parseDuration("0.5", "s"));
});

test("what is shown parses back to what is stored", () => {
  assert.deepEqual(formatDuration(1800, "min"), { text: "30", unit: "min" });
  assert.deepEqual(formatDuration(14400, "h"), { text: "4", unit: "h" });
  assert.deepEqual(formatDuration(10, "min"), { text: "10", unit: "s" });
  assert.deepEqual(formatDuration(90, "min"), { text: "90", unit: "s" });
  for (const [seconds, unit] of [
    [10, "min"],
    [90, "h"],
    [3600, "min"],
    [259200, "h"],
    [1, "s"],
  ] as const) {
    const shown = formatDuration(seconds, unit);
    assert.deepEqual(parseDuration(shown.text, shown.unit), { seconds });
  }
});

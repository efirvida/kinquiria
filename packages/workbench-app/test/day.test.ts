import assert from "node:assert/strict";
import { test } from "node:test";
import { isoDay, isoMinute } from "../src/renderer/ui/day.ts";

test("a day and an hour are those of the clock of this computer, also late in the evening", () => {
  const evening = new Date(2026, 11, 29, 23, 12).toISOString();
  assert.equal(isoDay(evening), "2026-12-29");
  assert.equal(isoMinute(evening), "2026-12-29 23:12");
});

test("a day with no hour is that day everywhere, and what is no date is given as it is", () => {
  assert.equal(isoDay("2026-12-29"), "2026-12-29");
  assert.equal(isoMinute("2026-12-29"), "2026-12-29");
  assert.equal(isoDay("2026"), "2026");
  assert.equal(isoMinute("not a date"), "not a date");
  assert.equal(isoDay(""), "");
});

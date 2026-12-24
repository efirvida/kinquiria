import assert from "node:assert/strict";
import { test } from "node:test";
import { isDue } from "./saved-watch.js";

const DAY = 86_400_000;
const start = Date.parse("2026-12-01T00:00:00.000Z");
const day = (n: number) => new Date(start + n * DAY).toISOString();

test("a watched search is due a week after its last complete run, and a day after one that failed", () => {
  const search = { ts: day(0), weekly: true };
  const due = (more: object, n: number) => isDue({ ...search, ...more }, start + n * DAY);
  assert.equal(due({}, 6), false);
  assert.equal(due({}, 7), true);
  assert.equal(due({ weekly: false }, 70), false);
  assert.equal(due({ checkedAt: day(5) }, 11), false);
  assert.equal(due({ checkedAt: day(5) }, 12), true);
  const failure = { at: day(12), reason: "openalex: it did not answer" };
  assert.equal(due({ checkedAt: day(5), failure }, 12.5), false);
  assert.equal(due({ checkedAt: day(5), failure }, 13), true);
});

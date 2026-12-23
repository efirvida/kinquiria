import assert from "node:assert/strict";
import { test } from "node:test";
import { noteWhen } from "../src/renderer/views/notes/when.ts";

test("a note says when it was written", () => {
  const now = new Date(2026, 9, 25, 12, 0);
  assert.equal(noteWhen(new Date(2026, 9, 25, 10, 58).toISOString(), now), "today, 10:58");
  assert.equal(noteWhen(new Date(2026, 9, 24, 17, 20).toISOString(), now), "yesterday, 17:20");
  assert.equal(noteWhen(new Date(2026, 9, 14, 11, 8).toISOString(), now), "14 Oct · 11:08");
  assert.equal(noteWhen(new Date(2025, 9, 14, 11, 8).toISOString(), now), "14 Oct 2025");
  assert.equal(noteWhen("not a date", now), "not a date");
});

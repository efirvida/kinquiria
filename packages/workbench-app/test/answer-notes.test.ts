import assert from "node:assert/strict";
import { test } from "node:test";
import { draftFromAnswer } from "../src/renderer/views/agent/answer-notes.ts";
import type { AnswerText } from "../src/renderer/views/agent/types.ts";

const titleOf = (text: string) =>
  draftFromAnswer([{ id: "A-1", kind: "text", text } as unknown as AnswerText], []).title;

test("the title of a note made from an answer is its first words, without the signs of Markdown", () => {
  assert.equal(titleOf("**Short answer:** neither of them."), "Short answer: neither of them.");
  assert.equal(titleOf("## What was found\n\n- `b` is *0.71*"), "What was found b is 0.71");
  assert.equal(titleOf("2 * 3 and 4 * 5 [1]"), "2 * 3 and 4 * 5");
});

test("a long one is cut at the end of a word", () => {
  const title = titleOf("Neither paper defends a single exponent as the true value of the scaling");
  assert.equal(title, "Neither paper defends a single exponent as the true value…");
  assert.equal(titleOf("x".repeat(80)), `${"x".repeat(58)}…`);
});

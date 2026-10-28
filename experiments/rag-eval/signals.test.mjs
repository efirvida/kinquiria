import assert from "node:assert/strict";
import { test } from "node:test";
import { auc, bestThreshold, convex, looErrors, minmax, percentileRanks, termShare, vectorFirst, zscore } from "./signals.mjs";

test("auc: perfect, reversed, ties", () => {
  assert.equal(auc([3, 4], [1, 2]), 1);
  assert.equal(auc([1, 2], [3, 4]), 0);
  assert.equal(auc([1, 2], [1, 2]), 0.5);
  assert.equal(auc([], [1]), null);
});
test("bestThreshold counts false rejects and false accepts", () => {
  const r = bestThreshold([5, 6, 2], [1, 3]);
  assert.equal(r.errors, 1);
  const sep = bestThreshold([5, 6], [1, 2]);
  assert.deepEqual([sep.falseReject, sep.falseAccept], [0, 0]);
  assert.ok(sep.threshold > 2 && sep.threshold < 5);
  assert.equal(looErrors([5, 6, 7], [1, 2, 3]).errors, 0);
});
test("minmax, zscore, percentileRanks", () => {
  assert.deepEqual(minmax([2, 4, 6]), [0, 0.5, 1]);
  assert.deepEqual(minmax([3, 3]), [0, 0]);
  assert.ok(Math.abs(zscore(3, [1, 2, 3, 4, 5]) - 0) < 1e-12);
  assert.deepEqual(percentileRanks([10, 30, 20, 30]), [0.25, 1, 0.5, 1]);
});
test("termShare is the share of terms found in any text", () => {
  assert.equal(termShare(["wind", "wave", "tower"], ["Wind loads", "the tower"]), 2 / 3);
  assert.equal(termShare([], ["x"]), 0);
});
test("convex normalises each list and treats a missing id as 0", () => {
  const r = convex([{ id: 1, score: 10 }, { id: 2, score: 0 }], [{ id: 2, score: 5 }, { id: 3, score: 1 }], 0.5);
  assert.deepEqual(r.map((x) => x.id), [1, 2, 3]);
  assert.equal(r[0].score, 0.5);
  assert.equal(r[1].score, 0.5);
});
test("vectorFirst boosts only chunks that also match lexically and never adds lexical-only ones", () => {
  const r = vectorFirst([{ id: 1, score: 0.8 }, { id: 2, score: 0.79 }, { id: 3, score: 0.5 }], [2, 9], 0.02, 2);
  assert.deepEqual(r.map((x) => x.id), [2, 1]);
});

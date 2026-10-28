import assert from "node:assert/strict";
import { test } from "node:test";
import { rrf } from "./fusion.mjs";

test("rrf adds 1/(k+rank) over lists", () => {
  const r = rrf([["a", "b"], ["b", "c"]], { k: 60 });
  assert.deepEqual(r.map((x) => x.id), ["b", "a", "c"]);
  assert.ok(Math.abs(r[0].score - (1 / 62 + 1 / 61)) < 1e-12);
});
test("an id in one list only keeps its single term", () => {
  const [x] = rrf([["a"], []]);
  assert.equal(x.score, 1 / 61);
});
test("weights scale a list, a duplicate in one list counts once, ties break by id", () => {
  const r = rrf([["a", "a"], ["b"]], { weights: [1, 1] });
  assert.deepEqual(r.map((x) => x.id), ["a", "b"]);
  const w = rrf([["a"], ["b"]], { weights: [1, 2] });
  assert.equal(w[0].id, "b");
});

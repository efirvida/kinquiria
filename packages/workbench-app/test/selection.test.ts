import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_SELECTION, move, pick, reconcile } from "../src/renderer/views/library/selection.ts";

const order = ["a", "b", "c", "d", "e"];

test("a plain click selects one row and makes it primary and anchor", () => {
  const first = pick(EMPTY_SELECTION, order, "b");
  assert.deepEqual(first, { selected: ["b"], primary: "b", anchor: "b" });
  assert.deepEqual(pick(first, order, "d").selected, ["d"]);
});

test("Ctrl/Cmd click toggles rows and keeps table order", () => {
  let s = pick(EMPTY_SELECTION, order, "d");
  s = pick(s, order, "a", { toggle: true });
  assert.deepEqual(s.selected, ["a", "d"]);
  assert.equal(s.primary, "a");
  s = pick(s, order, "a", { toggle: true });
  assert.deepEqual(s.selected, ["d"]);
  assert.equal(s.primary, "d");
});

test("Shift click selects the range from the anchor in either direction", () => {
  let s = pick(EMPTY_SELECTION, order, "b");
  s = pick(s, order, "d", { range: true });
  assert.deepEqual(s.selected, ["b", "c", "d"]);
  assert.equal(s.anchor, "b");
  assert.equal(s.primary, "d");
  s = pick(s, order, "a", { range: true });
  assert.deepEqual(s.selected, ["a", "b"]);
});

test("Shift click with no anchor behaves as a plain click", () => {
  assert.deepEqual(pick(EMPTY_SELECTION, order, "c", { range: true }).selected, ["c"]);
});

test("a click on an id outside the list changes nothing", () => {
  const s = pick(EMPTY_SELECTION, order, "b");
  assert.equal(pick(s, order, "zz"), s);
});

test("arrow keys move the single selection and clamp at the ends", () => {
  let s = pick(EMPTY_SELECTION, order, "b");
  s = move(s, order, 1, false);
  assert.deepEqual(s.selected, ["c"]);
  s = move(pick(EMPTY_SELECTION, order, "a"), order, -1, false);
  assert.deepEqual(s.selected, ["a"]);
  assert.deepEqual(move(EMPTY_SELECTION, order, 1, false).selected, ["a"]);
});

test("Shift+arrow extends from the anchor and shrinks back", () => {
  let s = pick(EMPTY_SELECTION, order, "b");
  s = move(s, order, 1, true);
  s = move(s, order, 1, true);
  assert.deepEqual(s.selected, ["b", "c", "d"]);
  s = move(s, order, -1, true);
  assert.deepEqual(s.selected, ["b", "c"]);
  assert.equal(s.primary, "c");
});

test("reconcile drops vanished ids and falls back to the first row", () => {
  const s = pick(pick(EMPTY_SELECTION, order, "b"), order, "d", { toggle: true });
  assert.deepEqual(reconcile(s, ["a", "b", "c"]).selected, ["b"]);
  assert.equal(reconcile(s, ["a", "b", "c"]).primary, "b");
  assert.deepEqual(reconcile(s, ["x", "y"]).selected, ["x"]);
  assert.equal(reconcile(s, order), s);
  assert.deepEqual(reconcile(s, []), EMPTY_SELECTION);
});

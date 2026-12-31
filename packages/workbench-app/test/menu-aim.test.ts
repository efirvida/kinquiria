import assert from "node:assert/strict";
import { test } from "node:test";
import { goesTo } from "../src/renderer/ui/menu-aim.ts";

const right = { left: 200, right: 360, top: 0, bottom: 160 };
const left = { left: -160, right: 0, top: 0, bottom: 160 };

test("a pointer that goes to the card at its side aims at it, also from below", () => {
  assert.equal(goesTo({ x: 100, y: 150 }, { x: 110, y: 140 }, right), true);
  assert.equal(goesTo({ x: 100, y: 150 }, { x: 110, y: 150 }, right), true);
  assert.equal(goesTo({ x: 100, y: 150 }, { x: 90, y: 140 }, left), true);
});

test("one that goes along the rows, away, or past the card does not", () => {
  assert.equal(goesTo({ x: 100, y: 150 }, { x: 100, y: 130 }, right), false);
  assert.equal(goesTo({ x: 100, y: 150 }, { x: 90, y: 140 }, right), false);
  assert.equal(goesTo({ x: 100, y: 150 }, { x: 102, y: 130 }, right), false);
});

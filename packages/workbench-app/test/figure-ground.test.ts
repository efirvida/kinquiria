import assert from "node:assert/strict";
import { test } from "node:test";
import { askedGround, measuredGround } from "../src/renderer/views/notebook/ground.ts";

const pixels = (clear: number, ink: readonly [number, number, number], count = 40): number[] =>
  Array.from({ length: count }, (_, at) => (at < clear ? [0, 0, 0, 0] : [...ink, 255])).flat();

test("a figure with a transparent background gets the ground its ink is read on", () => {
  assert.equal(measuredGround(pixels(30, [0, 0, 0])), "light");
  assert.equal(measuredGround(pixels(30, [230, 230, 230])), "dark");
  // It brings its own ground, or there is nothing drawn.
  assert.equal(measuredGround(pixels(0, [0, 0, 0])), undefined);
  assert.equal(measuredGround(pixels(40, [0, 0, 0])), undefined);
});

test("what the output says of itself comes first", () => {
  assert.equal(askedGround({ needs_background: "light" }), "light");
  assert.equal(askedGround({ needs_background: "blue" }), undefined);
  assert.equal(askedGround(undefined), undefined);
});

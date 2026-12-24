import assert from "node:assert/strict";
import { test } from "node:test";
import { type PrintedWord, proposeAxes } from "./chart-axes.js";

const word = (text: string, x: number, y: number, high = 12): PrintedWord => {
  const wide = text.length * high * 0.5;
  return { text, left: x - wide / 2, right: x + wide / 2, top: y - high / 2, bottom: y + high / 2 };
};
/** A number that ends at `right`, as beside a vertical axis. */
const ending = (text: string, right: number, y: number): PrintedWord => {
  const one = word(text, 0, y);
  return { ...one, left: right - (one.right - one.left), right };
};

test("a logarithmic axis from its raised powers, a linear one from its numbers, and their names", () => {
  const words: PrintedWord[] = [
    ...[3, 4, 5, 6, 7].flatMap((power, i) => [
      { ...word("10", 90 + i * 132, 400) },
      { ...word(String(power), 90 + i * 132 + 9.5, 394, 8) },
    ]),
    ...[100, 200, 300, 400, 500].map((value, i) => ending(String(value), 80, 380 - i * 85)),
    word("Cycles", 320, 428),
    word("to failure", 390, 428),
    { ...word("Stress (MPa)", 34, 210), left: 28, right: 40, top: 170, bottom: 250, upright: true },
    word("T1", 540, 66),
    word("Figure 5.", 100, 470),
  ];
  const { x, y } = proposeAxes(words);
  assert.equal(x?.scale, "log10");
  assert.deepEqual(
    x?.known.map((known) => known.value),
    ["10^3", "10^7"],
  );
  assert.ok(Math.abs((x?.known[1]?.at?.[0] ?? 0) - (x?.known[0]?.at?.[0] ?? 0) - 528) < 1e-6);
  assert.equal(x?.label, "Cycles to failure");
  assert.equal(y?.scale, "linear");
  assert.deepEqual(
    y?.known.map((known) => [known.value, known.at?.[1]]),
    [
      ["100", 380],
      ["500", 40],
    ],
  );
  assert.equal(y?.label, "Stress (MPa)");
});

test("0.1, 1, 10, 100 at equal steps is a logarithmic axis", () => {
  const { x } = proposeAxes(
    ["0.1", "1", "10", "100"].map((text, i) => word(text, 100 + i * 100, 300)),
  );
  assert.equal(x?.scale, "log10");
});

test("numbers that do not agree are not an axis", () => {
  assert.deepEqual(
    proposeAxes([word("3", 100, 300), word("9", 180, 300), word("4", 260, 300)]),
    {},
  );
  assert.deepEqual(
    proposeAxes([word("0", 100, 300), word("1", 130, 300), word("2", 300, 300)]).x,
    undefined,
  );
  assert.deepEqual(proposeAxes([word("Results", 100, 300)]), {});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signOfOutline, textOfGlyph } from "./pdf-sign.js";

const shape = (...points: readonly (readonly [number, number])[]) => [
  ...points.flatMap(([x, y], i) => [i === 0 ? 0 : 1, x, y]),
  4,
];
const bar = (low: number, left = 0.12, right = 0.71) =>
  shape([right, low], [right, low + 0.046], [left, low + 0.046], [left, low]);
const cross = shape(
  ...([
    [0.39, 0.23],
    [0.43, 0.23],
    [0.43, 0.4],
    [0.71, 0.4],
    [0.71, 0.44],
    [0.43, 0.44],
    [0.43, 0.61],
    [0.39, 0.61],
    [0.39, 0.44],
    [0.12, 0.44],
    [0.12, 0.4],
    [0.39, 0.4],
  ] as const),
);
// As the font of a paper of PLOS ONE (2013) draws its less-than, in the place of the comma.
const less = shape(
  [0.748, 0.036],
  [0.748, 0.082],
  [0.144, 0.323],
  [0.748, 0.563],
  [0.748, 0.61],
  [0.084, 0.344],
  [0.084, 0.302],
);
const greater = less.map((value, i) =>
  (i - 1) % 3 === 0 && i < less.length - 1 ? 1 - value : value,
);

describe("signOfOutline", () => {
  it("tells the signs of a number apart by what they draw", () => {
    assert.equal(signOfOutline(bar(0.3)), "−");
    assert.equal(signOfOutline([...bar(0.2), ...bar(0.4)]), "=");
    assert.equal(signOfOutline(cross), "+");
    assert.equal(signOfOutline([...bar(0.028), ...cross]), "±");
    assert.equal(signOfOutline([...cross, ...bar(0.7)]), "∓");
    assert.equal(signOfOutline(less), "<");
    assert.equal(signOfOutline(greater), ">");
    assert.equal(signOfOutline([...less, ...bar(-0.1)]), "≤");
  });

  it("says nothing of a shape that may be a letter, a digit or a point", () => {
    const stop = shape([0.1, 0], [0.2, 0], [0.2, 0.1], [0.1, 0.1]);
    const one = shape([0.2, 0], [0.28, 0], [0.28, 0.7], [0.2, 0.7]);
    const hyphen = shape([0.05, 0.2], [0.28, 0.2], [0.28, 0.27], [0.05, 0.27]);
    const tee = shape(
      [0.3, 0],
      [0.4, 0],
      [0.4, 0.6],
      [0.7, 0.6],
      [0.7, 0.7],
      [0, 0.7],
      [0, 0.6],
      [0.3, 0.6],
    );
    const vee = shape(
      [0.25, 0],
      [0.33, 0],
      [0.6, 0.7],
      [0.5, 0.7],
      [0.29, 0.1],
      [0.08, 0.7],
      [0, 0.7],
    );
    for (const path of [stop, one, hyphen, tee, vee, [...one, ...stop], [2, 0, 0, 1, 1, 2, 2], []])
      assert.equal(signOfOutline(path), undefined);
  });
});

describe("textOfGlyph", () => {
  it("corrects a sign that the PDF names as a digit or a comma, and keeps one it names well", () => {
    assert.equal(textOfGlyph("2", bar(0.3)), "−");
    assert.equal(textOfGlyph("6", [...bar(0.028), ...cross]), "±");
    assert.equal(textOfGlyph(",", less), "<");
    assert.equal(textOfGlyph("–", bar(0.3)), "–");
    assert.equal(textOfGlyph("2", undefined), "2");
  });
});

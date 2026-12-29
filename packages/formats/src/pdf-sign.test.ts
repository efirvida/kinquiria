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

// As the font of a paper of PLOS Computational Biology (2008) draws its "about", in the place of the less-than.
const wave = (up: number) => {
  const y = (value: number) => value + up;
  return [
    ...[0, 0.746, y(0.312), 2, 0.701, y(0.277), 0.645, y(0.237), 0.575, y(0.237)],
    ...[2, 0.47, y(0.237), 0.374, y(0.317), 0.253, y(0.317)],
    ...[2, 0.184, y(0.317), 0.138, y(0.289), 0.086, y(0.25), 1, 0.086, y(0.196)],
    ...[2, 0.131, y(0.231), 0.187, y(0.271), 0.257, y(0.271)],
    ...[2, 0.362, y(0.271), 0.458, y(0.191), 0.579, y(0.191)],
    ...[2, 0.648, y(0.191), 0.694, y(0.219), 0.746, y(0.258), 4],
  ];
};
/** A round point of this size, on the base line or above it. */
const point = (low = 0) => {
  const [left, right, middle, high] = [0.1, 0.22, 0.16, low + 0.12];
  return [
    ...[0, left, low + 0.06, 2, left, low + 0.09, 0.13, high, middle, high],
    ...[2, 0.19, high, right, low + 0.09, right, low + 0.06],
    ...[2, right, low + 0.03, 0.19, low, middle, low],
    ...[2, 0.13, low, left, low + 0.03, left, low + 0.06, 4],
  ];
};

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

  it("reads the waves of about under the name of another sign, or under none", () => {
    const about = [...wave(0.151), ...wave(0)];
    assert.equal(textOfGlyph("<", about), "≈");
    assert.equal(textOfGlyph("≈", about), "≈");
    assert.equal(textOfGlyph("\u0002", about), "≈");
    assert.equal(textOfGlyph(",", wave(0)), "∼");
    assert.equal(textOfGlyph("~", wave(0)), "~");
    // As it was read before.
    assert.equal(textOfGlyph("<", about, false), "<");
    assert.equal(textOfGlyph("\u0002", about, false), "=");
    // Three waves, or one and a bar, are another sign.
    assert.equal(textOfGlyph("<", [...about, ...wave(0.3)]), "<");
    assert.equal(textOfGlyph("<", [...wave(0.2), ...bar(0.1)]), "<");
  });

  it("reads the point, the comma and the slash that the fonts of formulas call colon, semicolon and equals", () => {
    const comma = shape([0.1, 0.1], [0.2, 0.1], [0.2, 0], [0.12, -0.13], [0.1, -0.12], [0.15, 0]);
    const slash = shape([0.06, -0.2], [0.1, -0.2], [0.44, 0.75], [0.4, 0.75]);
    assert.equal(textOfGlyph(":", point()), ".");
    assert.equal(textOfGlyph(";", comma), ",");
    assert.equal(textOfGlyph("=", slash), "/");
    const bracket = [
      0, 0.3, 0.75, 2, 0.05, 0.5, 0.05, 0, 0.3, -0.2, 1, 0.3, -0.17, 2, 0.12, 0, 0.12, 0.5, 0.3,
      0.72, 4,
    ];
    assert.equal(textOfGlyph("ð", bracket), "(");
    assert.equal(textOfGlyph("Þ", bracket), ")");
    assert.equal(textOfGlyph("ð", [...bracket, ...point(0.1)]), "ð");
    // Those that are what they say, and any other name.
    assert.equal(textOfGlyph(":", [...point(), ...point(0.35)]), ":");
    assert.equal(textOfGlyph(";", [...comma, ...point(0.35)]), ";");
    assert.equal(textOfGlyph("=", [...bar(0.2), ...bar(0.4)]), "=");
    assert.equal(textOfGlyph("7", slash), "7");
    // As it was read before.
    assert.equal(textOfGlyph(":", point(), false), ":");
  });
});

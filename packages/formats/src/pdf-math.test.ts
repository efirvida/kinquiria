import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isFormula, latexOfPrinted, type PrintedText } from "./pdf-math.js";
import { BLOCKS, MATRIX, PARTED, PRINTED, type Sign, UNDER } from "./pdf-math-test-fixture.js";

const texts = (signs: readonly Sign[]): PrintedText[] =>
  signs.map(([text, x, y, width, size, font, code]) => ({ text, x, y, width, size, font, code }));
const rules = (lines: readonly (readonly [number, number, number])[]) =>
  lines.map(([x, y, width]) => ({ x, y, width }));
/** Signs of ten points one after the other on one line, in a font with characters of its own. */
const line = (text: string, y = 100, from = 100): PrintedText[] =>
  [...text].map((one, at) => ({
    text: one,
    x: from + at * 6,
    y,
    width: 6,
    size: 10,
    font: "STIX",
  }));

describe("latexOfPrinted", () => {
  for (const [at, { latex, signs, rules: lines }] of PRINTED.entries())
    it(`reads ${latex}`, () => {
      const read = latexOfPrinted(texts(signs), rules(lines));
      assert.ok("latex" in read, JSON.stringify(read));
      assert.equal(read.latex, latex);
      // The number at the right is not of the formula. The matrix, which is the sixth, is apart.
      assert.equal(read.label, String(at < 5 ? at + 1 : at + 2));
    });

  it("does not guess: a sign that is not known and nothing at all are not read", () => {
    assert.deepEqual(latexOfPrinted(line("a=\u2603"), []), { unread: "sign", sign: "\u2603" });
    assert.deepEqual(latexOfPrinted([], []), { unread: "empty" });
  });

  it("does not give one side of an equation for all of it", () => {
    assert.deepEqual(latexOfPrinted(line("=a+b"), []), { unread: "cut" });
    assert.deepEqual(latexOfPrinted(line("a+b="), []), { unread: "cut" });
    // A small sign with nothing before it is of something that the box left out.
    const [small, ...rest] = line("2=ab");
    assert.ok(small);
    assert.deepEqual(latexOfPrinted([{ ...small, y: 95, size: 6 }, ...rest], []), {
      unread: "cut",
    });
  });

  for (const [latex, signs, lines] of BLOCKS)
    it(`reads ${latex}`, () => {
      const read = latexOfPrinted(texts(JSON.parse(signs)), rules(JSON.parse(lines)));
      assert.deepEqual(read, { latex });
    });

  for (const [what, signs, lines, uprights] of PARTED)
    it(`does not read as another formula ${what}`, () => {
      const [own, across] = [texts(JSON.parse(signs)), rules(JSON.parse(lines))];
      assert.deepEqual(latexOfPrinted(own, across, JSON.parse(uprights)), { unread: "lines" });
    });

  it("does not take what is put under a word for an index of its letters", () => {
    assert.deepEqual(latexOfPrinted(texts(UNDER), []), { unread: "lines" });
  });

  it("reads a matrix by its rows and columns", () => {
    assert.deepEqual(latexOfPrinted(texts(MATRIX), []), {
      latex: "A=\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
      label: "6",
    });
  });

  it("reads several lines, in line by their first sign that compares, and never as an index", () => {
    assert.deepEqual(latexOfPrinted([...line("a=b"), ...line("c=d", 114)], []), {
      latex:
        "\\begin{aligned} \\mathrm{a} & =\\mathrm{b} \\\\ \\mathrm{c} & =\\mathrm{d} \\end{aligned}",
    });
  });

  it("reads accents that Unicode puts on the letter before, and the letters it has apart", () => {
    const [a, b] = line("\u0303\u{1d716}");
    assert.ok(a && b);
    const read = latexOfPrinted([a, { ...b, x: a.x }, ...line("=\u210e\u2126", 100, 106)], []);
    assert.deepEqual(read, { latex: "\\tilde{\\epsilon}=h\\Omega" });
  });
});

it("a formula has two sides or a tall sign, and words are none", () => {
  assert.ok(isFormula("E=mc^{2}"));
  assert.ok(isFormula("\\frac{a}{b}"));
  assert.ok(!isFormula("\\mathrm{adhesive}"));
  assert.ok(!isFormula("\\mathrm{where}a=b\\mathrm{with}\\mathrm{some}\\mathrm{words}"));
});

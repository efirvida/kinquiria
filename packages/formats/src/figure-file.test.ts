import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type FigureFile,
  figureOutput,
  letterOf,
  newFigure,
  panelsOf,
  parseFigure,
  serializeFigure,
  validateFigure,
} from "./figure-file.js";
import { layoutFigure, measureFigure, mmOfPoints, pixelsOf } from "./figure-layout.js";
import { formatOf, isTextFormat, validateContent } from "./formats.js";

const HASH = `sha256:${"a".repeat(64)}`;
const panel = (path: string, share = 1) => ({ path, hash: HASH, share });
const figure = (change: Partial<FigureFile> = {}): FigureFile => ({
  ...newFigure(),
  rows: [{ panels: [panel("figures/a.svg"), panel("figures/b.png", 2)] }],
  ...change,
});

describe("the file of a figure of several panels", () => {
  it("is a text format of its own that is checked before it is written", () => {
    assert.equal(formatOf("figures/Life.KQFIGURE"), "figure");
    assert.equal(isTextFormat("figure"), true);
    assert.deepEqual(validateContent("figure", serializeFigure(figure()), {}), []);
    assert.deepEqual(validateContent("figure", "{", {}), ["not valid JSON"]);
    assert.match(validateContent("figure", "{}", {})[0] ?? "", /version 1/);
    assert.equal(figureOutput("figures/life.kqfigure", "png"), "figures/life.png");
  });

  it("comes back as it was written", () => {
    const whole = figure({
      caption: "Life",
      alt: "Two panels",
      sizes: { one: 90, dpi: 300 },
      proposed: { caption: "c", alt: "a", by: "model", leftOut: 1 },
      made: { svg: HASH, png: HASH },
    });
    assert.deepEqual(parseFigure(serializeFigure(whole)), whole);
    assert.equal(panelsOf(whole).length, 2);
  });

  it("says what is wrong, and never takes a path out of the project", () => {
    const wrong = (change: object) => validateFigure({ ...figure(), ...change })[0] ?? "";
    assert.match(wrong({ rows: [{ panels: [panel("../a.png")] }] }), /inside the project/);
    assert.match(wrong({ rows: [{ panels: [panel("/etc/a.png")] }] }), /inside the project/);
    assert.match(wrong({ rows: [{ panels: [] }] }), /its panels/);
    assert.match(wrong({ rows: [{ panels: [{ ...panel("a.png"), hash: "x" }] }] }), /hash/);
    assert.match(wrong({ width: 0 }), /width/);
    assert.match(wrong({ letters: { style: "b", size: 9 } }), /letters/);
    assert.match(wrong({ sizes: { dpi: -1 } }), /dpi/);
    assert.match(
      wrong({ rows: [{ panels: Array.from({ length: 27 }, () => panel("a.png")) }] }),
      /26/,
    );
  });

  it("letters the panels in the style chosen", () => {
    assert.deepEqual(
      [letterOf(1, "a"), letterOf(1, "(a)"), letterOf(1, "A"), letterOf(1, "none")],
      ["b", "(b)", "B", ""],
    );
  });
});

describe("the layout of a figure", () => {
  const pictures = {
    "figures/a.svg": { width: 100, height: 50, kind: "svg", text: { smallest: 5, largest: 10 } },
    "figures/b.png": { width: 1000, height: 1000, kind: "raster" },
  } as const;
  const pictureOf = (path: string) => pictures[path as keyof typeof pictures];

  it("shares the width of a row, and a row is as high as its tallest panel", () => {
    const made = layoutFigure(
      figure({ width: 94, gap: 4, letters: { style: "none", size: 9 } }),
      pictureOf,
    );
    const [a, b] = made.panels;
    assert.deepEqual([a?.x, a?.width, a?.height], [0, 30, 15]);
    assert.deepEqual([b?.x, b?.width, b?.height], [34, 60, 60]);
    assert.equal(made.height, 60);
  });

  it("leaves room for the letters over each row", () => {
    const rows = [{ panels: [panel("figures/b.png")] }, { panels: [panel("figures/b.png")] }];
    const made = layoutFigure(figure({ width: 50, gap: 4, rows }), pictureOf);
    const strip = mmOfPoints(10 * 1.35);
    assert.ok(Math.abs(made.height - (2 * (strip + 50) + 4)) < 1e-9);
    assert.deepEqual(
      made.panels.map(({ letter }) => letter),
      ["a", "b"],
    );
  });

  it("measures the dots of a raster and the letters of a drawing, as printed", () => {
    const made = layoutFigure(figure({ width: 94, gap: 4 }), pictureOf);
    const [a, b] = measureFigure(made, pictureOf);
    assert.equal(b?.dpi?.toFixed(1), (1000 / (60 / 25.4)).toFixed(1));
    assert.equal(b?.text, undefined);
    // 5 units of 100, in 30 mm: 1.5 mm.
    assert.equal(a?.text?.smallest.toFixed(3), ((1.5 * 72) / 25.4).toFixed(3));
    assert.equal(a?.dpi, undefined);
    assert.deepEqual(pixelsOf({ width: 25.4, height: 50.8, panels: [] }, 300), [300, 600]);
  });

  it("keeps a place for a picture that is not there, and measures nothing of it", () => {
    const made = layoutFigure(figure(), () => undefined);
    assert.equal(made.panels.length, 2);
    assert.deepEqual(
      measureFigure(made, () => undefined),
      [],
    );
  });
});

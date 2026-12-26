import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type FigureFile,
  type FigurePanel,
  layoutFigure,
  measureFigure,
  newFigure,
  type PanelPicture,
  panelsOf,
} from "@kinquiria/formats";
import { i18n } from "@lingui/core";
import { sizesAsText, sizesIn } from "../src/renderer/ui/figure-sizes.ts";
import { factsOf } from "../src/renderer/viewers/figure-panels/facts.ts";
import {
  addPanel,
  canMove,
  changePanel,
  movePanel,
  removePanel,
} from "../src/renderer/viewers/figure-panels/figure-edit.ts";

i18n.loadAndActivate({ locale: "en", messages: {} });
const panel = (path: string): FigurePanel => ({ path, hash: `sha256:${"0".repeat(64)}`, share: 1 });
const rowsOf = (figure: FigureFile) =>
  figure.rows.map(({ panels }) => panels.map(({ path }) => path).join(" "));
const make = (...rows: string[]): FigureFile => ({
  ...newFigure(),
  rows: rows.map((row) => ({ panels: row.split(" ").map(panel) })),
});

describe("the changes of a figure", () => {
  it("adds a panel to a row or to a new one, and says where it is", () => {
    const first = addPanel(make("a b", "c"), 0, panel("d"));
    assert.deepEqual([rowsOf(first.figure), first.at], [["a b d", "c"], 2]);
    const last = addPanel(make("a b", "c"), undefined, panel("d"));
    assert.deepEqual([rowsOf(last.figure), last.at], [["a b", "c", "d"], 3]);
  });

  it("changes one panel, and a row with none is gone", () => {
    const wide = changePanel(make("a b", "c"), 2, { share: 3 });
    assert.deepEqual(
      panelsOf(wide).map(({ share }) => share),
      [1, 1, 3],
    );
    assert.deepEqual(rowsOf(removePanel(make("a b", "c"), 2)), ["a b"]);
  });

  it("moves a panel through the rows, one place at a time", () => {
    let now = { figure: make("a b", "c"), at: 0 };
    const seen: string[] = [];
    while (canMove(now.figure, now.at, 1)) {
      now = movePanel(now.figure, now.at, 1);
      seen.push(rowsOf(now.figure).join(" | "));
    }
    assert.deepEqual(seen, ["b a | c", "b | a c", "b | c a", "b | c | a"]);
    while (canMove(now.figure, now.at, -1)) now = movePanel(now.figure, now.at, -1);
    assert.equal(now.at, 0);
    assert.deepEqual(panelsOf(now.figure)[0]?.path, "a");
  });
});

describe("what is said of the sizes", () => {
  const pictures: Record<string, PanelPicture> = {
    curve: { width: 640, height: 420, kind: "svg", text: { smallest: 20, largest: 24 } },
    shapes: { width: 640, height: 420, kind: "svg" },
    photo: { width: 1200, height: 900, kind: "raster" },
  };
  const said = (row: string, change: Partial<FigureFile> = {}, sizes = {}) => {
    const figure = { ...make(row), width: 190, ...change };
    const layout = layoutFigure(figure, (path) => pictures[path]);
    const missing = layout.panels.filter(({ path }) => !(path in pictures)).map(({ name }) => name);
    return factsOf(
      figure,
      layout,
      measureFigure(layout, (path) => pictures[path]),
      sizes,
      missing,
    ).map(({ off, text }) => `${off ? "! " : ""}${text}`);
  };

  it("is only what is measured when nothing is asked for", () => {
    assert.deepEqual(said("curve photo"), [
      "190 mm wide and 74.5 mm high.",
      "Letters of the panels: 10 pt.",
      "Text inside panel a: from 8.2 to 9.9 pt.",
      "Panel b: 328 dpi as printed.",
      "The letters inside panel b cannot be measured: they are dots of a picture.",
    ]);
  });

  it("marks what is not what is asked for, with what is", () => {
    const sizes = { one: 90, two: 180, dpi: 350, smallest: 9, largest: 9.5 };
    assert.deepEqual(said("curve photo", {}, sizes), [
      "! 190 mm wide and 74.5 mm high. The columns are 90 and 180 mm.",
      "! Letters of the panels: 10 pt. At most 9.5 is asked for.",
      "! Text inside panel a: from 8.2 to 9.9 pt. At least 9 is asked for. At most 9.5 is asked for.",
      "! Panel b: 328 dpi as printed. At least 350 is asked for.",
      "The letters inside panel b cannot be measured: they are dots of a picture.",
    ]);
  });

  it("says what cannot be measured", () => {
    assert.deepEqual(said("shapes none", { letters: { style: "none", size: 10 } }), [
      "190 mm wide.",
      "Panel a has no text that can be measured. It may be drawn as shapes.",
      "! Panel b has no picture, so nothing of it is measured.",
    ]);
  });

  it("takes the sizes that are typed, without what is empty or is no size", () => {
    const typed = {
      ...sizesAsText({ one: 90 }),
      two: "190",
      dpi: "",
      smallest: "-1",
      largest: "x",
    };
    assert.deepEqual(sizesIn(typed), { one: 90, two: 190 });
    assert.equal(sizesIn(sizesAsText(undefined)), undefined);
  });
});

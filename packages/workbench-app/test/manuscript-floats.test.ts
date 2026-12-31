import assert from "node:assert/strict";
import { test } from "node:test";
import { floatsOf } from "../src/renderer/viewers/manuscript/floats.ts";
import type { KeptChoice } from "../src/renderer/viewers/manuscript/references.ts";

const kept = (id: string, more: Partial<KeptChoice> = {}): KeptChoice => ({
  id,
  title: `Title of ${id}`,
  artifact: `.kinquiria/artifacts/${id}.png`,
  format: "png",
  state: "kept",
  insertable: true,
  ...more,
});
const float = (line: number, more: object) => ({
  kind: "figure" as const,
  file: "paper/main.tex",
  line,
  kept: [],
  pictures: [],
  ...more,
});

test("the figures and tables of a manuscript, with what the project keeps of each and what is left out", () => {
  const { rows, left } = floatsOf(
    {
      root: "paper/main.tex",
      floats: [
        float(3, { number: "1", caption: "Life in \\textbf{batch}  two", kept: ["R-1"] }),
        float(9, { number: "2", pictures: ["figures/drawn"] }),
        float(10, { number: "3", caption: "\\kqcaption{R-1}", kept: ["R-1"] }),
        float(12, { kind: "table" as const, kept: ["R-gone"] }),
      ],
      uses: [
        { macro: "kqfigure", argument: "R-1", file: "paper/main.tex", line: 4 },
        { macro: "kqtable", argument: "R-loose", file: "paper/main.tex", line: 20 },
      ],
    },
    [
      kept("R-1", { newer: { id: "R-2", title: "Again" } }),
      kept("R-2"),
      kept("R-drawn", { file: "paper/figures/drawn.svg", panels: ["data/left.png"] }),
      kept("R-left-part", { file: "data/left.png" }),
      kept("R-old", { newer: { id: "R-new", title: "Again" } }),
      kept("R-changed", { state: "changed", insertable: false }),
      kept("R-new"),
    ],
    [kept("R-loose"), kept("R-table")],
  );
  assert.deepEqual(
    rows.map(({ kind, number, title, line, unknown }) => [kind, number, title, line, unknown]),
    [
      ["figure", "1", "Life in batch two", 3, []],
      ["figure", "2", "Title of R-drawn", 9, []],
      ["figure", "3", "Title of R-1", 10, []],
      ["table", undefined, "", 12, ["R-gone"]],
      ["table", undefined, "Title of R-loose", 20, []],
    ],
  );
  // The newer one of a figure of the text, a part of another and an earlier one are not said to be left out.
  assert.deepEqual(
    left.map(({ choice }) => choice.id),
    ["R-new", "R-table", "R-changed"],
  );
});

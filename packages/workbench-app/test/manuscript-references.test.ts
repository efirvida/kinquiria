import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filtered, pickerOf, step } from "../src/renderer/viewers/manuscript/references.ts";

const figures = {
  type: "figure",
  figures: [
    {
      id: "R-3f9a1c72",
      title: "Cycles to failure by batch",
      artifact: "artifacts/a.png",
      format: "png",
      state: "kept",
      insertable: true,
      notebook: "analysis/fatigue-sn-fit.ipynb",
      cell: "5",
      run: 411,
    },
    {
      id: "R-1d77f0a4",
      title: "S–N curve",
      artifact: "artifacts/b.svg",
      format: "svg",
      state: "kept",
      insertable: true,
    },
    {
      id: "R-8b04d6e1",
      title: "Residuals",
      artifact: "artifacts/c.png",
      format: "png",
      state: "changed",
      insertable: false,
      reason: "changed since kept",
    },
    {
      id: "R-c52e7a90",
      title: "Thickness",
      artifact: "artifacts/d.png",
      format: "png",
      state: "missing",
      insertable: false,
      reason: "file missing",
    },
  ],
} as const;

describe("the figure picker's rows", () => {
  const view = pickerOf(figures);
  it("count what can be inserted and say it as the mockup does", () => {
    assert.equal(view.count, "4 kept figures. 2 can be inserted.");
    assert.equal(view.title, "Figure from an artifact");
  });
  it("write the text the mockup shows, from the module the build's scanner shares", () => {
    assert.equal(
      view.rows[0]?.insertion,
      "\\begin{figure}[t]\n  \\centering\n  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}\n  \\caption{\\kqcaption{R-3f9a1c72}}\\label{fig:R-3f9a1c72}\n\\end{figure}",
    );
  });
  it("say in words that an SVG is kept and will be converted", () => {
    assert.equal(view.rows[1]?.chip.text, "Kept, SVG");
    assert.match(view.rows[1]?.note ?? "", /converts it to an image at 300 ppi/);
    assert.equal(view.rows[1]?.insertable, true);
  });
  it("give a row that cannot be inserted its state, the build's reason after ?? and no text", () => {
    assert.equal(view.rows[2]?.chip.text, "Changed since kept");
    assert.equal(view.rows[2]?.reason, "?? R-8b04d6e1: changed since kept");
    assert.equal(view.rows[2]?.insertion, undefined);
    assert.equal(view.rows[3]?.chip.text, "File missing");
    assert.deepEqual(view.rows[3]?.thumb, { kind: "icon", icon: "link-off" });
  });
  it("describe where a figure came from", () => {
    assert.deepEqual(view.rows[0]?.meta, [
      "fatigue-sn-fit.ipynb · cell 5 · run 411 · ",
      { code: "R-3f9a1c72" },
    ]);
  });
});

describe("the value, passage and table pickers", () => {
  it("a value is its name in code, as the PDF prints it, and writes \\kqvalue", () => {
    const view = pickerOf({
      type: "value",
      values: [
        {
          name: "C-004/mean",
          entity: "C-004",
          field: "mean",
          kind: "claim",
          state: "admitted",
          insertable: true,
          value: "231400",
        },
        {
          name: "C-007/n",
          entity: "C-007",
          field: "n",
          kind: "claim",
          state: "drifted",
          insertable: false,
          reason: "drifted: claims/C-007.json differs from its admitted revision",
        },
      ],
    });
    assert.equal(view.count, "2 values. 1 can be inserted.");
    assert.equal(view.rows[0]?.insertion, "\\kqvalue{C-004/mean}");
    assert.equal(view.rows[0]?.value, "231400");
    assert.equal(view.rows[1]?.chip.text, "Drifted");
    assert.equal(
      view.rows[1]?.reason,
      "?? C-007/n: drifted: claims/C-007.json differs from its admitted revision",
    );
  });
  it("a passage cites with its page, or with no page, or has no citation key", () => {
    const view = pickerOf({
      type: "passage",
      passages: [
        {
          id: "R-b7d2e905",
          quote: "Damage accumulates.",
          source: "Okonkwo et al. · 2019",
          state: "page",
          insertable: true,
          citeKey: "okonkwo2019",
          page: 7,
        },
        {
          id: "R-9e51c0d7",
          quote: "Mean life increased.",
          source: "Nakamura et al. · 2020",
          state: "no_page",
          insertable: true,
          citeKey: "nakamura2020",
        },
        {
          id: "R-5d3b8e24",
          source: "data/batch-notes.txt",
          state: "no_key",
          insertable: false,
          reason: "a passage of a project file has no citation key",
        },
      ],
    });
    assert.equal(
      view.count,
      "3 passages. 2 can be inserted. The PDF shows the citation with its page; the quote is not printed.",
    );
    assert.deepEqual(
      view.rows.map((row) => row.chip.text),
      ["Cites with page", "No page", "No citation key"],
    );
    assert.equal(view.rows[0]?.insertion, "\\kqcite{R-b7d2e905}");
    assert.equal(view.rows[0]?.title.text, "“Damage accumulates.”");
    assert.deepEqual(view.rows[0]?.meta, [
      "Okonkwo et al. · 2019 · ",
      { code: "okonkwo2019" },
      " · ",
      "PDF page 7 · ",
      { code: "R-b7d2e905" },
    ]);
    assert.deepEqual(view.rows[2]?.meta, [
      "data/batch-notes.txt · ",
      "a project file · ",
      { code: "R-5d3b8e24" },
    ]);
  });
  it("a table says its size when it was read", () => {
    const view = pickerOf({
      type: "table",
      tables: [
        {
          id: "R-6a2fd1b8",
          title: "Basquin",
          artifact: "artifacts/t.csv",
          format: "csv",
          state: "kept",
          insertable: true,
          rows: 3,
          columns: 4,
        },
      ],
    });
    assert.deepEqual(view.rows[0]?.meta, ["3 rows, 4 columns · ", { code: "R-6a2fd1b8" }]);
    assert.match(view.rows[0]?.insertion ?? "", /\\kqtable\{R-6a2fd1b8\}/);
  });
});

describe("the filter and the keyboard", () => {
  const rows = pickerOf(figures).rows;
  const ids = (found: readonly { readonly key: string }[]) => found.map((row) => row.key);
  it("keeps the rows that have every word typed, anywhere in what they show", () => {
    assert.equal(filtered(rows, "").length, 4);
    assert.deepEqual(ids(filtered(rows, "s–n")), ["R-1d77f0a4"]);
    assert.deepEqual(ids(filtered(rows, "fatigue cell 5")), ["R-3f9a1c72"]);
    assert.equal(filtered(rows, "nothing like this").length, 0);
  });
  it("the arrows pass over rows that cannot be inserted", () => {
    assert.equal(step(rows, 0, 1), 1);
    assert.equal(step(rows, 1, 1), 0);
    assert.equal(step(rows, 0, -1), 1);
    assert.equal(step([], 0, 1), -1);
  });
});

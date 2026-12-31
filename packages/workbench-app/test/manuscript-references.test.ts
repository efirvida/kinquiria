import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  choicesOf,
  filtered,
  grouped,
  ownNumber,
  placeOf,
  step,
  together,
  valueRows,
} from "../src/renderer/viewers/manuscript/references.ts";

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
      cellNumber: 5,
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

describe("the figures to choose from", () => {
  const rows = choicesOf(figures);
  it("say where each came from, and write the text of the build's own module", () => {
    assert.equal(rows[0]?.meta, "fatigue-sn-fit.ipynb, cell 5");
    assert.equal(
      rows[0]?.insertion,
      "\\begin{figure}[t]\n  \\centering\n  \\kqfigure[width=.9\\linewidth]{R-3f9a1c72}\n  \\caption{\\kqcaption{R-3f9a1c72}}\\label{fig:R-3f9a1c72}\n\\end{figure}",
    );
    assert.equal(rows[1]?.meta, "An SVG file: the build makes an image of it at 300 ppi");
  });
  it("say why one cannot go in, and give it no text", () => {
    assert.equal(rows[2]?.reason, "It changed since it was kept. Keep it again in the notebook");
    assert.equal(rows[2]?.insertion, undefined);
    assert.equal(rows[3]?.reason, "Its file is missing");
  });
  it("come with the ones that can go in first", () => {
    const turned = { ...figures, figures: [...figures.figures].reverse() };
    assert.deepEqual(
      choicesOf(turned).map((row) => row.insertion !== undefined),
      [true, true, false, false],
    );
  });
});

describe("the values, the passages and the tables to choose from", () => {
  it("a value has its name, its number and its claim", () => {
    const [mean, changed] = choicesOf({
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
    assert.deepEqual(
      [mean?.title, mean?.meta, mean?.value, mean?.insertion],
      ["C-004/mean", "claim C-004", "231400", "\\kqvalue{C-004/mean}"],
    );
    assert.equal(changed?.reason, "Drifted: claims/C-007.json differs from its admitted revision");
  });
  it("a passage has its words, its source and its page, when it has one", () => {
    const rows = choicesOf({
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
      ],
    });
    assert.deepEqual(
      rows.map((row) => [row.title, row.meta]),
      [
        ["“Damage accumulates.”", "Okonkwo et al. · 2019, p. 7"],
        ["“Mean life increased.”", "Nakamura et al. · 2020"],
      ],
    );
    assert.equal(rows[0]?.insertion, "\\kqcite{R-b7d2e905}");
  });
  it("a table says its size, and a too long one why it is not cut", () => {
    const table = {
      id: "R-6a2fd1b8",
      title: "Basquin",
      artifact: "artifacts/t.csv",
      format: "csv",
      state: "kept",
      insertable: true,
      rows: 3,
      columns: 4,
    } as const;
    const rows = choicesOf({
      type: "table",
      tables: [table, { ...table, id: "R-1", state: "too_large", insertable: false, rows: 46 }],
    });
    assert.equal(rows[0]?.meta, "3 rows, 4 columns");
    assert.match(rows[0]?.insertion ?? "", /\\kqtable\{R-6a2fd1b8\}/);
    assert.match(rows[1]?.reason ?? "", /^46 rows, and 40 is the most a page takes/);
  });
});

it("a long number has its thousands apart, and what is not a number is left as it is", () => {
  assert.equal(grouped("231400"), "231\u202f400");
  assert.equal(grouped("-1234567.891"), "−1\u202f234\u202f567.891");
  assert.equal(grouped("2019"), "2019");
  assert.equal(grouped("B2, lap joint"), "B2, lap joint");
});

describe("the filter and the keyboard", () => {
  const rows = choicesOf(figures);
  const ids = (found: readonly { readonly key: string }[]) => found.map((row) => row.key);
  it("keeps the rows that have every word typed, anywhere in what they show", () => {
    assert.equal(filtered(rows, "").length, 4);
    assert.deepEqual(ids(filtered(rows, "s–n")), ["R-1d77f0a4"]);
    assert.deepEqual(ids(filtered(rows, "fatigue cell 5")), ["R-3f9a1c72"]);
    assert.equal(filtered(rows, "nothing like this").length, 0);
  });
  it("the arrows pass over the rows that cannot go in, and stop at the ends", () => {
    assert.equal(step(rows, -1, 1), 0);
    assert.equal(step(rows, 0, 1), 1);
    assert.equal(step(rows, 1, 1), 1);
    assert.equal(step(rows, 0, -1), 0);
    assert.equal(step([], -1, 1), -1);
  });
});

describe("the numbers of one's own tables", () => {
  const own = {
    entity: "V-1a2b3c4d",
    value: "41.2",
    exact: "41.2",
    row: "",
    column: "Stress (MPa)",
    rowAt: 3,
    columnAt: 3,
    result: "R-4c81d9a0",
    resultTitle: "Stress against cycles",
    file: "artifacts/s.csv",
    estimate: true,
    uncertainty: "0.3",
    unit: "MPa",
    credit: "read from Figure 5 of~\\cite{wang2022}",
    state: "kept",
  } as const;
  const value = (field: string, text: string) => ({
    name: `V-1a2b3c4d/${field}`,
    entity: "V-1a2b3c4d",
    field,
    kind: "artifact",
    state: "accepted" as const,
    insertable: true,
    value: text,
    own,
  });
  const table = {
    id: "R-6a2fd1b8",
    title: "Fit",
    artifact: "artifacts/fit.csv",
    state: "kept",
    insertable: true,
    rows: 3,
    columns: 4,
  } as const;
  const long = {
    ...table,
    id: "R-e83f5b60",
    title: "Long",
    state: "too_large",
    insertable: false,
    reason: "46 rows, at most 40",
    rows: 46,
  } as const;
  const gone = {
    ...table,
    id: "R-00000001",
    title: "Gone",
    state: "missing",
    insertable: false,
    reason: "file missing",
  } as const;
  const values = {
    type: "value",
    values: [value("uncertainty", "0.3"), value("value", "41.2")],
  } as const;
  const tables = { type: "table", tables: [gone, table, long] } as const;

  it("are one row with how sure the number is, written with it and with its source", () => {
    const rows = valueRows(values, undefined);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.title, "Stress (MPa) · row 3");
    assert.equal(
      rows[0]?.insertion,
      "\\kqvalue{V-1a2b3c4d/value}~$\\pm$~\\kqvalue{V-1a2b3c4d/uncertainty}~MPa (read from Figure 5 of~\\cite{wang2022})",
    );
    assert.equal(ownNumber(own), "41.2 ± 0.3 MPa");
    assert.equal(placeOf({ ...own, row: "B2", column: "" }), "column 3 · B2");
  });
  it("can be taken from a table, also from one too long for a page, and the arrows stop at it", () => {
    const rows = valueRows(values, tables);
    assert.deepEqual(
      rows.map((row) => [row.title, row.cells !== undefined, row.insertion !== undefined]),
      [
        ["Stress (MPa) · row 3", false, true],
        ["Fit", true, false],
        ["Long", true, false],
        ["Gone", false, false],
      ],
    );
    assert.equal(step(rows, 1, 1), 2);
    assert.equal(step(rows, 2, 1), 2);
  });
  it("offer no table when there is no library to keep the number in", () => {
    assert.equal(valueRows({ ...values, closed: "no_library" }, tables).length, 1);
  });
});

describe("several put in at once", () => {
  const row = (name: string, insertion: string) => ({
    key: name,
    name,
    icon: "quote" as const,
    title: name,
    meta: "",
    insertion,
  });
  it("one citation names all its sources, in their order", () => {
    const both = together("citation", [
      row("b2020", "\\cite{b2020}"),
      row("a2019", "\\cite{a2019}"),
    ]);
    assert.equal(both?.insertion, "\\cite{b2020,a2019}");
    assert.equal(both?.name, "b2020,a2019");
    const inBrackets = [row("b", "\\citep{b}"), row("a", "\\citep{a}")];
    assert.equal(together("citation", inBrackets)?.insertion, "\\citep{b,a}");
  });
  it("references and numbers are a list in the language of the manuscript", () => {
    const refs = ["a", "b", "c"].map((name) => row(name, `\\ref{${name}}`));
    assert.equal(together("label", refs)?.insertion, "\\ref{a}, \\ref{b}, and \\ref{c}");
    assert.equal(together("label", refs, "es")?.insertion, "\\ref{a}, \\ref{b} y \\ref{c}");
  });
  it("figures go one after the other, and one alone stays as it is", () => {
    const one = row("R-1", "\\kqfigure{R-1}");
    assert.equal(together("figure", [one]), one);
    assert.equal(
      together("figure", [one, row("R-2", "\\kqfigure{R-2}")])?.insertion,
      "\\kqfigure{R-1}\n\n\\kqfigure{R-2}",
    );
    assert.equal(together("figure", []), undefined);
  });
});

describe("a figure or a table with no name of its own", () => {
  const row = (type: "figure" | "table", unnamed?: true) => {
    const one = {
      id: "R-3f9a1c72",
      title: "life-cell-2-output-1",
      artifact: "artifacts/a.png",
      format: "png",
      state: "kept" as const,
      insertable: true,
      ...(unnamed === undefined ? {} : { unnamed }),
    };
    const all =
      type === "figure"
        ? { type, figures: [one] }
        : { type, tables: [{ ...one, rows: 1, columns: 1 }] };
    return choicesOf(all as Parameters<typeof choicesOf>[0])[0];
  };
  it("goes in with a caption to be written over", () => {
    for (const type of ["figure", "table"] as const) {
      const { insertion = "", toWrite = "" } = row(type, true) ?? {};
      assert.notEqual(toWrite, "");
      assert.ok(insertion.includes(`\\caption{${toWrite}}`), insertion);
      assert.ok(!insertion.includes("kqcaption"));
    }
  });
  it("and one with a name takes it as its caption", () => {
    const { insertion = "", toWrite } = row("figure") ?? {};
    assert.equal(toWrite, undefined);
    assert.ok(insertion.includes("\\caption{\\kqcaption{R-3f9a1c72}}"), insertion);
  });
});

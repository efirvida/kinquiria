import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PrintedText } from "./pdf-math.js";
import { joinedTable, tableOfPrinted } from "./pdf-table.js";
import { type TableFile, tableCsv, tableProblem } from "./table-file.js";

/** Words that begin at a place, a sign each, as the page prints them. */
const words = (text: string, x: number, y: number, size = 10): PrintedText[] =>
  [...text].map((one, at) => ({ text: one, x: x + at * size * 0.5, y, width: size * 0.5, size }));
const rule = (y: number, x = 100, width = 300) => ({ x, y, width });
const COLUMNS = [100, 220, 320];
const row = (cells: readonly string[], y: number) =>
  cells.flatMap((text, at) => words(text, COLUMNS[at] ?? 0, y));

describe("tableOfPrinted", () => {
  const body = [
    ...row(["Adhesive", "Mean life", "Ratio"], 130),
    ...row(["Baseline", "167 700", "1.00"], 150),
    ...row(["Toughened T1", "231 400", "1.38"], 164),
    ...row(["Toughened T2", "", "1.19"], 178),
  ];
  const lines = [rule(118), rule(136), rule(184)];

  it("reads its caption, its heads and its cells, and an empty place stays empty", () => {
    const table = tableOfPrinted(
      [...words("Table 2. Cycles to failure under spectrum B", 100, 110), ...body],
      lines,
    );
    assert.deepEqual(table, {
      caption: "Table 2. Cycles to failure under spectrum B",
      headRows: 1,
      rows: [
        ["Adhesive", "Mean life", "Ratio"],
        ["Baseline", "167 700", "1.00"],
        ["Toughened T1", "231 400", "1.38"],
        ["Toughened T2", "", "1.19"],
      ],
    });
  });

  it("keeps an exponent as one: 10^8 is not 108", () => {
    const table = tableOfPrinted(
      [
        ...row(["Cells", "Coarse"], 130),
        ...row(["Total", "1.3 × 10"], 150),
        ...words("8", 260, 146, 7),
        ...row(["Length", "8.1"], 164),
      ],
      lines,
    );
    assert.deepEqual(table?.rows[1], ["Total", "1.3 × 10^8"]);
  });

  it("leaves out the note under the last line, but not the rows of a table without one", () => {
    const note = words("a Tested after 28 days in the chamber", 100, 196);
    assert.equal(tableOfPrinted([...body, ...note], lines)?.rows.length, 4);
    // The last line is the one under the heads.
    assert.equal(tableOfPrinted(body, lines.slice(0, 2))?.rows.length, 4);
  });

  it("is no table when what is there has no columns", () => {
    const text = [0, 1, 2].flatMap((n) =>
      words("The scatter of the baseline is larger", 100, 100 + n * 12),
    );
    assert.equal(tableOfPrinted(text, []), undefined);
    assert.equal(tableOfPrinted([], []), undefined);
  });

  it("records a head over several columns by the line under it, and the CSV has it in each", () => {
    const table = tableOfPrinted(
      [
        ...words("Life", 280, 130),
        ...row(["Adhesive", "Mean", "Spread"], 146),
        ...row(["Baseline", "167 700", "1.00"], 166),
        ...row(["Toughened", "231 400", "1.38"], 180),
      ],
      [rule(118), rule(134, 220, 130), rule(152), rule(186)],
    );
    assert.deepEqual(table?.rows[0], ["", "Life", ""]);
    assert.equal(table?.headRows, 2);
    assert.deepEqual(table?.spans, [{ row: 0, column: 1, rows: 1, columns: 2 }]);
    const file: TableFile = {
      version: 1,
      source: { name: "Table 1", work: "" },
      headRows: 2,
      printed: table?.rows ?? [],
      spans: table?.spans ?? [],
      changed: [],
    };
    assert.equal(tableProblem(file), undefined);
    assert.equal(tableCsv(file).split("\n")[0], "Adhesive,Life Mean,Life Spread");
    const over = { ...file, spans: [{ row: 1, column: 0, rows: 1, columns: 2 }] };
    assert.match(tableProblem(over) ?? "", /^spans/);
  });

  it("gives the name of several rows to all of them, at their middle or beside one", () => {
    const rows = (named: string) => [
      ...row(["Batch", "Life", "Ratio"], 130),
      ...row([named, "10", "1.0"], 150),
      ...row(["", "20", "1.1"], 164),
      ...row(["", "30", "1.2"], 184),
      ...row(["B2", "40", "1.3"], 198),
      ...row(["", "50", "1.4"], 212),
    ];
    const drawn = [rule(118), rule(136), rule(169), rule(218)];
    const between = tableOfPrinted([...rows(""), ...words("B1", 100, 157)], drawn);
    assert.deepEqual(
      between?.rows.map(([name]) => name),
      ["Batch", "B1", "", "B2", "", ""],
    );
    assert.deepEqual(between?.spans, [
      { row: 1, column: 0, rows: 2, columns: 1 },
      { row: 3, column: 0, rows: 3, columns: 1 },
    ]);
    assert.deepEqual(tableOfPrinted(rows("B1"), drawn)?.spans, between?.spans);
    // With no line between them, an empty place is an empty place.
    assert.equal(tableOfPrinted(rows("B1"), [rule(118), rule(136), rule(218)])?.spans, undefined);
  });

  it("reads a name printed on two lines, with its values at their middle, as one row", () => {
    const table = tableOfPrinted(
      [
        ...row(["Group", "Species", "Slope"], 130),
        ...row(["Eutheria", "730", "0.95"], 150),
        ...words("Non-", 100, 168),
        ...row(["", "404", "0.94"], 174),
        ...words("Passeriformes", 100, 180),
        ...row(["Passeriformes", "578", "0.86"], 198),
      ],
      [rule(118), rule(136), rule(204)],
    );
    assert.deepEqual(table?.rows, [
      ["Group", "Species", "Slope"],
      ["Eutheria", "730", "0.95"],
      ["Non-Passeriformes", "404", "0.94"],
      ["Passeriformes", "578", "0.86"],
    ]);
    assert.equal(table?.spans, undefined);
  });

  it("counts the rows of a name by its middle, one after the other, and marks none that does not fit", () => {
    const COUNT = 8;
    const named = (names: readonly (readonly [string, number])[]) =>
      tableOfPrinted(
        [
          ...row(["Batch", "Life", "Ratio"], 130),
          ...Array.from({ length: COUNT }, (_, at) =>
            row(["", `${at}0`, `1.${at}`], 150 + at * 14),
          ).flat(),
          ...names.flatMap(([name, y]) => words(name, 100, y)),
        ],
        [rule(118), rule(136), rule(150 + COUNT * 14)],
      );
    const four = named([
      ["B1", 171],
      ["B2", 227],
    ]);
    assert.deepEqual(four?.spans, [
      { row: 1, column: 0, rows: 4, columns: 1 },
      { row: 5, column: 0, rows: 4, columns: 1 },
    ]);
    assert.deepEqual(
      four?.rows.map(([name]) => name),
      ["Batch", "B1", "", "", "", "B2", "", "", ""],
    );
    // More rows under it than over it: nothing says where they end.
    assert.equal(named([["B1", 171]])?.spans, undefined);
  });

  it("does not give the name of the last row of a part to those over it", () => {
    const table = tableOfPrinted(
      [
        ...row(["Batch", "Life", "Ratio"], 130),
        ...row(["", "10", "1.0"], 150),
        ...row(["", "20", "1.1"], 164),
        ...row(["Total", "30", "1.2"], 178),
      ],
      [rule(118), rule(136), rule(184)],
    );
    assert.equal(table?.rows[3]?.[0], "Total");
    assert.equal(table?.spans, undefined);
  });

  it("reads heads that are side by side over one short line as a head each", () => {
    const table = tableOfPrinted(
      [
        ...row(["Name", "Load", "Life"], 130),
        ...row(["", "kN", "cycles"], 146),
        ...row(["B1", "10", "1.0"], 166),
        ...row(["B2", "20", "1.1"], 180),
      ],
      [rule(118), rule(134, 215, 150), rule(150), rule(186)],
    );
    assert.deepEqual(table?.rows[0], ["Name", "Load", "Life"]);
    assert.equal(table?.spans, undefined);
  });

  it("goes on with the rows of the next page, without the heads printed again", () => {
    const heads = [["Adhesive", "Life"]];
    const first = { headRows: 1, rows: [...heads, ["A", "1"], ["Continued on next page", ""]] };
    const next = { headRows: 1, rows: [...heads, ["B", "2"]] };
    assert.deepEqual(joinedTable(first, next)?.rows, [...heads, ["A", "1"], ["B", "2"]]);
    // What only says that it goes on is at the start of the page too.
    const says = {
      headRows: 1,
      rows: [["Continued from previous page", ""], ...heads, ["B", "2"]],
    };
    assert.deepEqual(joinedTable(first, says)?.rows, joinedTable(first, next)?.rows);
    // Heads that are not printed again are rows.
    const bare = {
      headRows: 1,
      rows: [
        ["B", "2"],
        ["C", "3"],
      ],
    };
    assert.deepEqual(joinedTable(first, bare)?.rows.length, 4);
    assert.equal(joinedTable(first, { headRows: 0, rows: [["B", "2", "3"]] }), undefined);
  });
});

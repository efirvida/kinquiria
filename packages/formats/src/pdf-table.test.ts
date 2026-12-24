import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PrintedText } from "./pdf-math.js";
import { tableOfPrinted } from "./pdf-table.js";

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
});

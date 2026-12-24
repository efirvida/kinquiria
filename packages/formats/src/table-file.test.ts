import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  commaOf,
  plainNumber,
  serializeTable,
  type TableFile,
  tableCsv,
  tableProblem,
} from "./table-file.js";

const table: TableFile = {
  version: 1,
  source: { name: "Table 2", work: "Wang 2022", page: 3, box: [1, 2, 3, 4] },
  headRows: 2,
  printed: [
    ["", "Life", ""],
    ["Adhesive", "cycles", "Ratio, mean"],
    ["Baseline", "167 700", "−1.00"],
    ["T1", "2.3 × 10^5", ""],
  ],
  changed: [{ row: 3, column: 2, value: "1.38" }],
};

describe("a table as a file", () => {
  it("is a CSV with one line of heads, numbers that programs read, and what a person changed", () => {
    assert.equal(
      tableCsv(table),
      'Adhesive,Life cycles,"Ratio, mean"\nBaseline,167700,-1.00\nT1,2.3e5,1.38\n',
    );
    assert.equal(tableCsv({ ...table, headRows: 0, printed: [["1", "2"]], changed: [] }), "1,2\n");
  });

  it("keeps the cells as they are printed beside it", () => {
    const kept = JSON.parse(serializeTable(table));
    assert.deepEqual(kept, table);
    assert.equal(tableProblem(kept), undefined);
  });

  it("is refused when it is not one", () => {
    const wrong = (change: object) => tableProblem({ ...table, ...change });
    assert.match(wrong({ version: 2 }) ?? "", /version/);
    assert.match(wrong({ printed: [["a"], ["a", "b"]] }) ?? "", /cells/);
    assert.match(wrong({ headRows: 9 }) ?? "", /headRows/);
    assert.match(wrong({ changed: [{ row: 9, column: 0, value: "" }] }) ?? "", /changed/);
    assert.match(wrong({ source: { name: "", work: "", path: "../x" } }) ?? "", /path/);
    assert.match(tableProblem(null) ?? "", /object/);
  });
});

describe("numbers", () => {
  it("are written as programs read them", () => {
    for (const [printed, plain] of [
      ["−0.045", "-0.045"],
      ["1.31 × 10^8", "1.31e8"],
      ["9.078 × 10^−3", "9.078e-3"],
      ["10^5", "1e5"],
      ["1.8836e+01", "1.8836e+01"],
      ["2 903 144", "2903144"],
      ["375,432", "375432"],
      [".5", ".5"],
    ] as const)
      assert.equal(plainNumber(printed, "group"), plain);
    assert.equal(plainNumber("1.234,5", "decimal"), "1234.5");
    assert.equal(plainNumber("0,25", "decimal"), "0.25");
  });

  it("stay as they are printed when they are more than a number, or could be two", () => {
    for (const text of [
      "1.2 ± 0.1",
      "3–5",
      "0.35^a",
      "< 0.05",
      "12 %",
      "DU 40",
      "1.2.3",
      "12 34",
      "–",
      "",
    ])
      assert.equal(plainNumber(text, "group"), text);
    assert.equal(plainNumber("1,500", "unknown"), "1,500");
  });

  it("have a comma that the rest of the table explains", () => {
    assert.equal(commaOf(["375,432", "0.4678"]), "group");
    assert.equal(commaOf(["2,903,144"]), "group");
    assert.equal(commaOf(["0,25", "1,5"]), "decimal");
    assert.equal(commaOf(["1,500", "a, b"]), "unknown");
  });
});

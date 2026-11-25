import assert from "node:assert/strict";
import { test } from "node:test";
import { describeColumns, parseCsv, summarizeColumns } from "./csv.js";

test("a plain table parses into rows of cells", () => {
  assert.deepEqual(parseCsv("a,b,c\n1,2,3\n4,5,6\n"), [
    ["a", "b", "c"],
    ["1", "2", "3"],
    ["4", "5", "6"],
  ]);
});

test("quotes protect embedded commas, newlines and doubled quotes", () => {
  assert.deepEqual(parseCsv('name,note\n"Doe, Jane","said ""hi""\nthen left"\n'), [
    ["name", "note"],
    ["Doe, Jane", 'said "hi"\nthen left'],
  ]);
});

test("CRLF, a lone CR, a missing final newline and a BOM are all accepted", () => {
  assert.deepEqual(parseCsv("\uFEFFa,b\r\n1,2\r\n3,4"), [
    ["a", "b"],
    ["1", "2"],
    ["3", "4"],
  ]);
  assert.deepEqual(parseCsv("a,b\r1,2"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("empty cells and empty trailing cells are kept; blank lines are skipped", () => {
  assert.deepEqual(parseCsv("a,b,c\n1,,\n\n,,3\n"), [
    ["a", "b", "c"],
    ["1", "", ""],
    ["", "", "3"],
  ]);
});

test("a quoted empty string is an empty cell, and a quoted CRLF stays inside the cell", () => {
  assert.deepEqual(parseCsv('a,b\n"","x\r\ny"\n'), [
    ["a", "b"],
    ["", "x\r\ny"],
  ]);
});

test("an unterminated quote takes the rest of the input instead of failing", () => {
  assert.deepEqual(parseCsv('a,b\n1,"open\n2,3'), [
    ["a", "b"],
    ["1", "open\n2,3"],
  ]);
});

test("the delimiter is configurable for TSV", () => {
  assert.deepEqual(parseCsv("a\tb\n1,5\t2\n", "\t"), [
    ["a", "b"],
    ["1,5", "2"],
  ]);
});

test("empty input has no rows", () => {
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv("\n\n"), []);
});

test("numeric columns report count, missing, min, max, mean and median over the present values", () => {
  const rows = [["1"], ["3"], [""], ["2"], ["10"], ["  "]];
  assert.deepEqual(summarizeColumns(["x"], rows), [
    { type: "number", count: 4, missing: 2, min: 1, max: 10, mean: 4, median: 2.5 },
  ]);
});

test("numbers accept signs, decimals and exponents but not words, units or thousands separators", () => {
  const num = (values: string[]) =>
    summarizeColumns(
      ["x"],
      values.map((v) => [v]),
    )[0] as { type: string };
  assert.equal(num(["-1.5", "+2", ".5", "1e3", "2E-1"]).type, "number");
  for (const bad of ["1,000", "12 kg", "NaN", "Infinity", "0x10", "1.2.3", "-"])
    assert.equal(num(["1", bad]).type, "text", bad);
});

test("text columns report count, missing, distinct and the top five values by frequency then value", () => {
  const values = ["b", "a", "b", "", "c", "d", "e", "f", "a", "b"];
  const [summary] = summarizeColumns(
    ["t"],
    values.map((v) => [v]),
  );
  assert.deepEqual(summary, {
    type: "text",
    count: 9,
    missing: 1,
    distinct: 6,
    top: [
      ["b", 3],
      ["a", 2],
      ["c", 1],
      ["d", 1],
      ["e", 1],
    ],
  });
});

test("a column with only missing values is text with count 0, and short rows count as missing", () => {
  assert.deepEqual(summarizeColumns(["a", "b"], [["", "1"], ["x"]]), [
    { type: "text", count: 1, missing: 1, distinct: 1, top: [["x", 1]] },
    { type: "number", count: 1, missing: 1, min: 1, max: 1, mean: 1, median: 1 },
  ]);
  assert.deepEqual(summarizeColumns(["a"], [[""]]), [
    { type: "text", count: 0, missing: 1, distinct: 0, top: [] },
  ]);
});

test("describeColumns names the kind of each column and counts its different values", () => {
  const rows = [
    ["BJ-1", "B1", "61.5", "0", "interface", "2026-03-02"],
    ["BJ-2", "B2", "36.0", "4870", "cohesive", "2026-03-09"],
    ["BJ-3", "B1", "36.0", "9320", "interface", "2026-03-16"],
    ["BJ-4", "B2", "58.0", "1204000", "interface", "2026-03-23"],
    ["", "", "", "", "", ""],
  ];
  const profile = describeColumns(["id", "batch", "stress", "cycles", "mode", "cast"], rows);
  assert.deepEqual(
    profile.map((one) => one.kind),
    ["text", "category", "float", "int", "category", "date"],
  );
  assert.deepEqual(
    profile.map((one) => one.unique),
    [4, 2, 3, 4, 2, 4],
  );
});

test("a category column has one bar per value, most frequent first, and its labels", () => {
  const rows = ["interface", "cohesive", "interface", "substrate", "interface", "cohesive"].map(
    (v) => [v],
  );
  const [one] = describeColumns(["mode"], rows);
  assert.deepEqual(one?.labels, ["interface", "cohesive", "substrate"]);
  assert.deepEqual(one?.bars, [3, 2, 1]);
});

test("a number column is a histogram of at most ten bins whose counts add up; a constant is one bar", () => {
  const rows = Array.from({ length: 48 }, (_, n) => [String(36 + (n % 11) * 2.5), "0.1"]);
  const [stress, ratio] = describeColumns(["s", "r"], rows);
  assert.equal(stress?.bars.length, 10);
  assert.equal(
    stress?.bars.reduce((a, b) => a + b, 0),
    48,
  );
  assert.deepEqual(ratio?.bars, [48]);
  assert.equal(ratio?.kind, "float");
});

test("min and max are the cells as written: numbers by value, text by character code", () => {
  const [stress, id] = describeColumns(
    ["s", "id"],
    [
      ["61.5", "BJ-B3-16"],
      ["36.0", "BJ-B1-01"],
      ["9", "BJ-B2-07"],
    ],
  );
  assert.equal(stress?.min, "9");
  assert.equal(stress?.max, "61.5");
  assert.equal(id?.min, "BJ-B1-01");
  assert.equal(id?.max, "BJ-B3-16");
  const [padded] = describeColumns(["s"], [["36.0"], ["7.50"]]);
  assert.equal(padded?.min, "7.50");
  assert.equal(padded?.max, "36.0");
});

test("an empty column is empty, and text with as many values as rows is text", () => {
  const [empty, text] = describeColumns(
    ["a", "b"],
    [
      ["", "x"],
      ["", "y"],
      ["", "z"],
    ],
  );
  assert.equal(empty?.kind, "empty");
  assert.equal(text?.kind, "text");
  assert.deepEqual(text?.bars, []);
});

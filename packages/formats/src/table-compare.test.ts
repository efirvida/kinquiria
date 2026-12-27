import assert from "node:assert/strict";
import test from "node:test";
import { compareTables, numberColumns } from "./table-compare.js";

const older = [
  ["group", "b", "n"],
  ["mammals", "0.72", "626"],
  ["bats", "0.70", "85"],
  ["birds", "0.65", "1191"],
];

test("a value is compared with the one of the row that has its name, whatever the order", () => {
  const found = compareTables(older, [
    ["group", "b", "n"],
    ["birds", "0.650", "1190"],
    ["mammals", "0.73", "626"],
    ["reptiles", "0.8", "30"],
  ]);
  assert.deepEqual([found?.values, found?.changed], [4, 2]);
  assert.deepEqual(
    found?.rows.map(({ cells, only }) => [
      ...cells.map(({ text, was }) => (was === undefined ? text : `${was}>${text}`)),
      ...(only === undefined ? [] : [only]),
    ]),
    [
      // 0.65 and 0.650 are one number.
      ["birds", "0.650", "1191>1190"],
      ["mammals", "0.72>0.73", "626"],
      ["bats", "0.70", "85", "older"],
      ["reptiles", "0.8", "30", "newer"],
    ],
  );
});

test("rows without a name of their own are compared by their order, only when both tables have as many", () => {
  const before = [["x"], ["1"], ["1"], [""]];
  assert.equal(compareTables(before, [["x"], ["1"], ["2"], [""]])?.changed, 1);
  assert.equal(compareTables(before, [["x"], ["1"]]), undefined);
});

test("other columns are another table", () => {
  assert.equal(
    compareTables(older, [
      ["group", "slope", "n"],
      ["mammals", "0.7", "1"],
    ]),
    undefined,
  );
  assert.equal(compareTables([], []), undefined);
});

test("a column of numbers is one with no other word", () => {
  assert.deepEqual(numberColumns(older), [false, true, true]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { decimalsOf, isTableNumber, withDecimals } from "./table-number.js";

test("a number of a table is a plain one, with its sign and its power", () => {
  for (const cell of ["0.709", "-0.092", "−0.092", "+3", ".5", "12.", "1.5e-07", " 48 "])
    assert.equal(isTableNumber(cell), true, cell);
  for (const cell of ["", "B1", ".", "-", "e5", "0.7 ± 0.1", "12 %", "0.709*", "1,5", "NaN"])
    assert.equal(isTableNumber(cell), false, cell);
});

test("fewer decimals are rounded on what is written; none is ever added", () => {
  const cases: [string, number, string][] = [
    ["0.709", 3, "0.709"],
    ["0.709", 5, "0.709"],
    ["0.709", 2, "0.71"],
    ["0.709", 0, "1"],
    ["2.675", 2, "2.68"],
    ["1.005", 2, "1.01"],
    ["-0.085", 2, "-0.09"],
    ["−0.085", 2, "−0.09"],
    ["-0.004", 2, "0.00"],
    [".55", 1, "0.6"],
    ["99.96", 1, "100.0"],
    ["1.2345e-07", 2, "1.23e-07"],
    ["9.96e+05", 1, "1.0e+06"],
    ["9.96e-01", 1, "1.0e+00"],
    ["123456789012345678.55", 1, "123456789012345678.6"],
  ];
  for (const [cell, decimals, want] of cases)
    assert.equal(withDecimals(cell, decimals), want, `${cell} with ${decimals}`);
  assert.deepEqual(["0.709", "1.25e4", "48"].map(decimalsOf), [3, 2, 0]);
});

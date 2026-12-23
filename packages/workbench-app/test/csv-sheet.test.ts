import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compileFind,
  findCells,
  fromTsv,
  replaceValue,
  toTsv,
  typeOf,
  valuesOf,
  viewRows,
} from "../src/renderer/viewers/csv/sheet.ts";
import { afterDelete, afterInsert, afterMove, NO_VIEW } from "../src/renderer/viewers/csv/view.ts";

const ROWS = [
  ["b", "10", "x"],
  ["a", "9", ""],
  ["c", "100", "x"],
  ["", "5", "y"],
];

describe("column types are hints from the content", () => {
  it("names text, number, date and empty", () => {
    const type = (values: string[]) =>
      typeOf(
        values.map((value) => [value]),
        0,
      );
    assert.equal(type(["1", "2.5", "-3e2", ""]), "number");
    assert.equal(type(["1", "NA"]), "number");
    assert.equal(type(["2026-03-02", "2026-03-09"]), "date");
    assert.equal(type(["1", "x"]), "text");
    assert.equal(type(["", " ", "NA"]), "empty");
    assert.equal(type(["007"]), "number");
  });
});

describe("the rows of the view", () => {
  const types = ["text", "number", "text"] as const;
  it("keeps the file's order when nothing is asked", () => {
    assert.deepEqual(viewRows(ROWS, types, []), [0, 1, 2, 3]);
  });
  it("sorts numbers as numbers, text as text, empty last whichever way", () => {
    assert.deepEqual(viewRows(ROWS, types, [{ col: 1, dir: "asc" }]), [3, 1, 0, 2]);
    assert.deepEqual(viewRows(ROWS, types, [{ col: 1, dir: "desc" }]), [2, 0, 1, 3]);
    assert.deepEqual(viewRows(ROWS, types, [{ col: 0, dir: "asc" }]), [1, 0, 2, 3]);
    assert.deepEqual(viewRows(ROWS, types, [{ col: 0, dir: "desc" }]), [2, 0, 1, 3]);
  });
  it("sorts by several columns, the first first, ties in file order", () => {
    assert.deepEqual(
      viewRows(ROWS, types, [
        { col: 2, dir: "asc" },
        { col: 1, dir: "desc" },
      ]),
      [2, 0, 3, 1],
    );
  });
});

describe("the filters", () => {
  const types = ["text", "number", "text"] as const;
  const shown = (filters: Parameters<typeof viewRows>[3]) => viewRows(ROWS, types, [], filters);
  it("keeps the rows whose value is one of the chosen; no value is a value", () => {
    assert.deepEqual(shown({ 0: { how: "oneOf", values: ["a", ""] } }), [1, 3]);
  });
  it("contains, equal, between, empty and not empty", () => {
    assert.deepEqual(shown({ 1: { how: "contains", value: "0" } }), [0, 2]);
    assert.deepEqual(shown({ 1: { how: "equal", value: "10.0" } }), [0]);
    assert.deepEqual(shown({ 1: { how: "between", from: "9", to: "10" } }), [0, 1]);
    assert.deepEqual(shown({ 1: { how: "between", from: "10", to: "" } }), [0, 2]);
    assert.deepEqual(shown({ 2: { how: "empty" } }), [1]);
    assert.deepEqual(shown({ 2: { how: "filled" } }), [0, 2, 3]);
  });
  it("every filter must keep the row, and the order applies to what is left", () => {
    const both = {
      1: { how: "between", from: "6", to: "" },
      2: { how: "equal", value: "x" },
    } as const;
    assert.deepEqual(viewRows(ROWS, types, [{ col: 1, dir: "desc" }], both), [2, 0]);
  });
  it("rows that have not arrived are kept last, and out of a filter", () => {
    const partly = [["b"], undefined, ["a"]];
    assert.deepEqual(viewRows(partly, ["text"], [{ col: 0, dir: "asc" }]), [2, 0, 1]);
    assert.deepEqual(viewRows(partly, ["text"], [], { 0: { how: "filled" } }), [0, 2]);
  });
  it("lists the values of a column in order with their counts, no value last", () => {
    assert.deepEqual(valuesOf([["10"], ["9"], ["NA"], ["9"], [""]], 0), [
      ["9", 2],
      ["10", 1],
      ["", 2],
    ]);
  });
});

describe("the clipboard", () => {
  it("writes tabs and lines, quoting only cells that need it", () => {
    assert.equal(
      toTsv([
        ["a", "b c"],
        ["d\te", 'say "hi"'],
      ]),
      'a\tb c\n"d\te"\t"say ""hi"""',
    );
  });
  it("reads what a spreadsheet wrote, with quotes, CRLF and a trailing line ending", () => {
    assert.deepEqual(fromTsv('a\tb\r\n"c\nd"\te\r\n'), [
      ["a", "b"],
      ["c\nd", "e"],
    ]);
    assert.deepEqual(fromTsv("single"), [["single"]]);
    assert.deepEqual(fromTsv("a\n\nb"), [["a"], [""], ["b"]]);
  });
  it("round-trips what it writes", () => {
    const grid = [
      ["a", 'q"x'],
      ["multi\nline", ""],
    ];
    assert.deepEqual(fromTsv(toTsv(grid)), grid);
  });
});

describe("find and replace", () => {
  const options = { query: "a", matchCase: false, wholeCell: false, regex: false };
  const found = (o: Partial<typeof options>) => {
    const pattern = compileFind({ ...options, ...o });
    assert.ok(pattern instanceof RegExp);
    return findCells(ROWS, [0, 1, 2, 3], [0, 1, 2], pattern);
  };
  it("finds cells row by row, ignoring case unless asked", () => {
    assert.deepEqual(found({}), [{ row: 1, col: 0 }]);
    assert.deepEqual(found({ query: "A" }), [{ row: 1, col: 0 }]);
    assert.deepEqual(found({ query: "A", matchCase: true }), []);
  });
  it("whole cell and regular expressions", () => {
    assert.deepEqual(found({ query: "x", wholeCell: true }), [
      { row: 0, col: 2 },
      { row: 2, col: 2 },
    ]);
    assert.deepEqual(found({ query: "^[0-9]{3}$", regex: true }), [{ row: 2, col: 1 }]);
    assert.deepEqual(found({ query: "1.0" }), []);
  });
  it("a search that is not a pattern says why", () => {
    const bad = compileFind({ ...options, query: "(", regex: true });
    assert.ok(bad !== undefined && !(bad instanceof RegExp) && bad.error.length > 0);
    assert.equal(compileFind({ ...options, query: "" }), undefined);
  });
  it("replaces every match in a cell, with groups for a regular expression", () => {
    const plain = compileFind({ ...options, query: "0" }) as RegExp;
    assert.equal(replaceValue("100", plain, "_"), "1__");
    const groups = compileFind({ ...options, query: "(\\d)(\\d)", regex: true }) as RegExp;
    assert.equal(replaceValue("12", groups, "$2$1"), "21");
    const whole = compileFind({ ...options, query: "x", wholeCell: true }) as RegExp;
    assert.equal(replaceValue("x", whole, "yy"), "yy");
    assert.equal(replaceValue("xx", whole, "yy"), "xx");
  });
});

describe("the view follows the columns when they move", () => {
  const view = {
    ...NO_VIEW,
    sorts: [{ col: 1, dir: "asc" }] as const,
    hidden: [3],
    widths: { 0: 80 },
  };
  it("shifts them when a column is inserted before", () => {
    const next = afterInsert(view, 1);
    assert.deepEqual(next.sorts, [{ col: 2, dir: "asc" }]);
    assert.deepEqual(next.hidden, [4]);
    assert.deepEqual(next.widths, { 0: 80 });
  });
  it("drops what belongs to a deleted column and shifts the rest", () => {
    const next = afterDelete(view, [1]);
    assert.deepEqual(next.sorts, []);
    assert.deepEqual(next.hidden, [2]);
  });
  it("follows a column that moves", () => {
    const next = afterMove(view, 1, 3);
    assert.deepEqual(next.sorts, [{ col: 3, dir: "asc" }]);
    assert.deepEqual(next.hidden, [2]);
  });
});

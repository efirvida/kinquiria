import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addColumn,
  addRow,
  newColumnName,
  removeColumn,
  removeRow,
  setCell,
  tableOf,
} from "../src/renderer/viewers/csv/edit.ts";

const TEXT = 'id,name,note\r\n1,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n';

describe("the table of a CSV", () => {
  it("is the header, rows as wide as the header, and a summary per column", () => {
    const table = tableOf("a,b\n1\n2,3\n", ",");
    assert.deepEqual(table.columns, ["a", "b"]);
    assert.deepEqual(table.rows, [
      ["1", ""],
      ["2", "3"],
    ]);
    assert.equal(table.summary[1]?.missing, 1);
  });

  it("splits a TSV on tabs", () => {
    assert.deepEqual(tableOf("a\tb\n1\t2\n", "\t").rows, [["1", "2"]]);
  });
});

describe("editing a cell", () => {
  it("rewrites only that cell and keeps the quoting and line endings of every other", () => {
    assert.equal(
      setCell(TEXT, ",", { row: 1, col: 0 }, "20"),
      'id,name,note\r\n1,"Doe, Jane",ok\r\n20,Roe,"say ""hi"""\r\n',
    );
  });

  it("quotes the edited cell only when its value needs it", () => {
    assert.equal(
      setCell(TEXT, ",", { row: 0, col: 2 }, "a,b"),
      'id,name,note\r\n1,"Doe, Jane","a,b"\r\n2,Roe,"say ""hi"""\r\n',
    );
    assert.equal(
      setCell(TEXT, ",", { row: 0, col: 1 }, "Plain"),
      'id,name,note\r\n1,"Plain",ok\r\n2,Roe,"say ""hi"""\r\n',
    );
  });

  it("edits a cell a short row does not have by padding the row", () => {
    assert.equal(setCell("a,b,c\n1\n", ",", { row: 0, col: 2 }, "z"), "a,b,c\n1,,z\n");
  });

  it("a header is not a row: data row 0 is the first line under it", () => {
    assert.equal(setCell("h\nx\ny\n", ",", { row: 1, col: 0 }, "Y"), "h\nx\nY\n");
  });
});

describe("rows and columns", () => {
  it("adds an empty row after a data row, or right under the header with -1", () => {
    assert.equal(addRow("a,b\n1,2\n3,4\n", ",", 0), "a,b\n1,2\n,\n3,4\n");
    assert.equal(addRow("a,b\n1,2\n", ",", -1), "a,b\n,\n1,2\n");
  });

  it("removes a data row", () => {
    assert.equal(removeRow("a,b\n1,2\n3,4\n", ",", 0), "a,b\n3,4\n");
  });

  it("adds a column with a name the header does not have yet", () => {
    assert.equal(newColumnName(["a", "new_column"]), "new_column_2");
    assert.equal(addColumn("a,b\n1,2\n", ",", 0, ["a", "b"]), "a,new_column,b\n1,,2\n");
  });

  it("removes a column, and refuses the last one", () => {
    assert.equal(removeColumn("a,b,c\n1,2,3\n", ",", 1), "a,c\n1,3\n");
    assert.throws(() => removeColumn("a\n1\n", ",", 0), RangeError);
  });

  it("works on a TSV", () => {
    assert.equal(addColumn("a\tb\n1\t2\n", "\t", 1, ["a", "b"]), "a\tb\tnew_column\n1\t2\t\n");
  });
});

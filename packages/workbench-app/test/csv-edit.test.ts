import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addColumn,
  addRows,
  copyColumn,
  copyRow,
  dropDuplicateRows,
  newColumnName,
  removeColumns,
  removeRows,
  setCells,
  shiftColumn,
  shiftRow,
  tableOf,
  trim,
  withDelimiter,
  withEol,
} from "../src/renderer/viewers/csv/edit.ts";

const TEXT = 'id,name,note\r\n1,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n';

describe("the table of a CSV", () => {
  it("is the header and rows as wide as the header, with no summary of the columns", () => {
    const table = tableOf("a,b\n1\n2,3\n", ",");
    assert.deepEqual(table.columns, ["a", "b"]);
    assert.deepEqual(table.rows, [
      ["1", ""],
      ["2", "3"],
    ]);
    assert.deepEqual(Object.keys(table), ["columns", "rows"]);
  });

  it("splits a TSV on tabs", () => {
    assert.deepEqual(tableOf("a\tb\n1\t2\n", "\t").rows, [["1", "2"]]);
  });
});

describe("editing a cell", () => {
  it("rewrites only that cell and keeps the quoting and line endings of every other", () => {
    assert.equal(
      setCells(TEXT, ",", [{ row: 1, col: 0, value: "20" }]),
      'id,name,note\r\n1,"Doe, Jane",ok\r\n20,Roe,"say ""hi"""\r\n',
    );
  });

  it("quotes the edited cell only when its value needs it", () => {
    assert.equal(
      setCells(TEXT, ",", [{ row: 0, col: 2, value: "a,b" }]),
      'id,name,note\r\n1,"Doe, Jane","a,b"\r\n2,Roe,"say ""hi"""\r\n',
    );
    assert.equal(
      setCells(TEXT, ",", [{ row: 0, col: 1, value: "Plain" }]),
      'id,name,note\r\n1,"Plain",ok\r\n2,Roe,"say ""hi"""\r\n',
    );
  });

  it("edits a cell a short row does not have by padding the row", () => {
    assert.equal(setCells("a,b,c\n1\n", ",", [{ row: 0, col: 2, value: "z" }]), "a,b,c\n1,,z\n");
  });

  it("a header is not a row: data row 0 is the first line under it", () => {
    assert.equal(setCells("h\nx\ny\n", ",", [{ row: 1, col: 0, value: "Y" }]), "h\nx\nY\n");
  });
});

describe("rows and columns", () => {
  it("adds an empty row after a data row, or right under the header with -1", () => {
    assert.equal(addRows("a,b\n1,2\n3,4\n", ",", 0, 1), "a,b\n1,2\n,\n3,4\n");
    assert.equal(addRows("a,b\n1,2\n", ",", -1, 1), "a,b\n,\n1,2\n");
  });

  it("removes a data row", () => {
    assert.equal(removeRows("a,b\n1,2\n3,4\n", ",", [0]), "a,b\n3,4\n");
  });

  it("adds a column with a name the header does not have yet", () => {
    assert.equal(newColumnName(["a", "new_column"]), "new_column_2");
    assert.equal(addColumn("a,b\n1,2\n", ",", 0, ["a", "b"]), "a,new_column,b\n1,,2\n");
  });

  it("removes a column, and refuses the last one", () => {
    assert.equal(removeColumns("a,b,c\n1,2,3\n", ",", [1]), "a,c\n1,3\n");
    assert.throws(() => removeColumns("a\n1\n", ",", [0]), RangeError);
  });

  it("works on a TSV", () => {
    assert.equal(addColumn("a\tb\n1\t2\n", "\t", 1, ["a", "b"]), "a\tb\tnew_column\n1\t2\t\n");
  });
});

describe("spreadsheet operations on the text", () => {
  const T = 'a,b,c\r\n1,"x, y",3\r\n4,5,6\r\n7,8,9\r\n';
  it("sets several cells in one go, the header too, the last of two edits of a cell winning", () => {
    assert.equal(
      setCells(T, ",", [
        { row: -1, col: 0, value: "id" },
        { row: 0, col: 2, value: "30" },
        { row: 0, col: 2, value: "31" },
        { row: 2, col: 1, value: "x,y" },
      ]),
      'id,b,c\r\n1,"x, y",31\r\n4,5,6\r\n7,"x,y",9\r\n',
    );
  });
  it("adds rows, removes several rows, copies a row and moves one", () => {
    assert.equal(addRows(T, ",", 0, 2), 'a,b,c\r\n1,"x, y",3\r\n,,\r\n,,\r\n4,5,6\r\n7,8,9\r\n');
    assert.equal(addRows(T, ",", -1, 1), 'a,b,c\r\n,,\r\n1,"x, y",3\r\n4,5,6\r\n7,8,9\r\n');
    assert.equal(removeRows(T, ",", [0, 2]), "a,b,c\r\n4,5,6\r\n");
    assert.equal(copyRow(T, ",", 0), 'a,b,c\r\n1,"x, y",3\r\n1,"x, y",3\r\n4,5,6\r\n7,8,9\r\n');
    assert.equal(shiftRow(T, ",", 2, 0), 'a,b,c\r\n7,8,9\r\n1,"x, y",3\r\n4,5,6\r\n');
  });
  it("copies, moves and removes columns", () => {
    assert.equal(copyColumn(T, ",", 1), 'a,b,b,c\r\n1,"x, y","x, y",3\r\n4,5,5,6\r\n7,8,8,9\r\n');
    assert.equal(shiftColumn(T, ",", 0, 2), 'b,c,a\r\n"x, y",3,1\r\n5,6,4\r\n8,9,7\r\n');
    assert.equal(removeColumns(T, ",", [0, 2]), 'b\r\n"x, y"\r\n5\r\n8\r\n');
  });
  it("drops duplicate rows, trims, and changes the delimiter", () => {
    assert.deepEqual(dropDuplicateRows("a,b\n1,2\n1,2\n3,4\n", ","), {
      text: "a,b\n1,2\n3,4\n",
      removed: 1,
    });
    assert.equal(trim("a, b\n 1 ,2\n", ","), "a,b\n1,2\n");
    assert.equal(withDelimiter('a,b\n"x, y",2\n', ",", ";"), 'a;b\n"x, y";2\n');
    assert.equal(withDelimiter("a;b\n1;2\n", ";", "\t"), "a\tb\n1\t2\n");
  });
  it("leaves a value like 007 and a quoted cell as they were when another cell is edited", () => {
    const text = 'id,note\n007,"kept"\n008,plain\n';
    assert.equal(
      setCells(text, ",", [{ row: 1, col: 1, value: "changed" }]),
      'id,note\n007,"kept"\n008,changed\n',
    );
  });
});

describe("the line endings of a table", () => {
  it("change between rows and not inside a quoted cell", () => {
    const text = 'a,b\n1,"two\nlines"\n2,x\n';
    const crlf = withEol(text, "CRLF");
    assert.equal(crlf, 'a,b\r\n1,"two\nlines"\r\n2,x\r\n');
    assert.equal(withEol(crlf, "LF"), text);
  });
});

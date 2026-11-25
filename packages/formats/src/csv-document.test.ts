import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyCellEdits,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  parseCsvDocument,
  serializeCsvDocument,
} from "./csv-document.js";

const FIXTURES: Readonly<Record<string, string>> = {
  plain: "a,b,c\n1,2,3\n4,5,6\n",
  crlf: "a,b\r\n1,2\r\n3,4\r\n",
  loneCr: "a,b\r1,2\r",
  bom: "﻿a,b\n1,2\n",
  quotedNewline: 'name,note\n"Doe, Jane","said ""hi""\nthen left"\nx,y\n',
  quotedCrlf: 'a,b\r\n"","x\r\ny"\r\n',
  escapes: 'a\n"say ""x"""\n""\n',
  ragged: "a,b,c\n1\n1,2,3,4\n,\n",
  noFinalNewline: "a,b\n1,2",
  blankLines: "a,b\n\n1,2\n\n\n3,4\n",
  unterminated: 'a,b\n1,"open\n2,3',
  tsv: 'a\tb\n1\t"x\ty"\n2\t3\n',
  empty: "",
  onlyNewline: "\n",
  mixedEol: "a,b\r\n1,2\n3,4\r5,6",
};

test("with no edit, text comes back byte for byte, over every fixture", () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    const delimiter = name === "tsv" ? "\t" : ",";
    assert.equal(applyCellEdits(text, [], delimiter), text, name);
    assert.equal(serializeCsvDocument(parseCsvDocument(text, delimiter)), text, name);
  }
});

test("every cell keeps its range, its quoting and the line ending of its record", () => {
  const text = 'a,"b,1"\r\nx,y';
  const doc = parseCsvDocument(text);
  assert.equal(doc.records.length, 2);
  const [first, second] = doc.records;
  assert.ok(first && second);
  assert.equal(first.eol, "\r\n");
  assert.equal(second.eol, "");
  const cell = first.cells[1];
  assert.ok(cell);
  assert.equal(text.slice(cell.start, cell.end), '"b,1"');
  assert.equal(cell.value, "b,1");
  assert.equal(cell.quoted, true);
  assert.equal(first.cells[0]?.quoted, false);
});

test("the BOM is not part of the first cell and its offsets still index the original text", () => {
  const text = "﻿a,b\n1,2\n";
  const doc = parseCsvDocument(text);
  assert.equal(doc.bom, true);
  const cell = doc.records[0]?.cells[0];
  assert.ok(cell);
  assert.equal(cell.value, "a");
  assert.equal(text.slice(cell.start, cell.end), "a");
});

test("an edit changes only the bytes of its cell", () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    const delimiter = name === "tsv" ? "\t" : ",";
    const doc = parseCsvDocument(text, delimiter);
    for (const [row, record] of doc.records.entries()) {
      for (const [col, cell] of record.cells.entries()) {
        const out = applyCellEdits(text, [{ row, col, value: "NEW" }], delimiter);
        const written = cell.quoted ? '"NEW"' : "NEW";
        assert.equal(
          out,
          text.slice(0, cell.start) + written + text.slice(cell.end),
          `${name} ${row},${col}`,
        );
      }
    }
  }
});

test("a value that needs quoting is quoted, and a quoted cell stays quoted", () => {
  const text = 'a,b\n1,"x"\n2,y\n';
  assert.equal(
    applyCellEdits(text, [{ row: 2, col: 1, value: 'say "hi", ok' }]),
    'a,b\n1,"x"\n2,"say ""hi"", ok"\n',
  );
  assert.equal(applyCellEdits(text, [{ row: 1, col: 1, value: "z" }]), 'a,b\n1,"z"\n2,y\n');
  assert.equal(
    applyCellEdits(text, [{ row: 2, col: 1, value: "l1\nl2" }]),
    'a,b\n1,"x"\n2,"l1\nl2"\n',
  );
});

test("several edits apply together, whatever their order", () => {
  const text = "a,b\n1,2\n3,4\n";
  const out = applyCellEdits(text, [
    { row: 2, col: 0, value: "30" },
    { row: 1, col: 1, value: "twenty" },
    { row: 1, col: 0, value: "" },
  ]);
  assert.equal(out, "a,b\n,twenty\n30,4\n");
});

test("an edit past the end of a ragged row appends the cells it needs", () => {
  assert.equal(applyCellEdits("a,b,c\n1\n", [{ row: 1, col: 2, value: "z" }]), "a,b,c\n1,,z\n");
  assert.equal(applyCellEdits("a,b\r\n1", [{ row: 1, col: 3, value: "z" }]), "a,b\r\n1,,,z");
});

test("a TSV edit uses the tab as its delimiter", () => {
  assert.equal(
    applyCellEdits("a\tb\n1\t2\n", [{ row: 1, col: 0, value: "x\ty" }], "\t"),
    'a\tb\n"x\ty"\t2\n',
  );
});

test("an edit of a row that does not exist, or of a cell twice, is refused", () => {
  assert.throws(() => applyCellEdits("a\n", [{ row: 3, col: 0, value: "x" }]), /row/);
  assert.throws(
    () =>
      applyCellEdits("a\n", [
        { row: 0, col: 0, value: "x" },
        { row: 0, col: 0, value: "y" },
      ]),
    /twice/,
  );
});

test("a row is added after a record and removed again, every other byte kept", () => {
  assert.equal(insertRow("a,b\n1,2\n3,4\n", 1), "a,b\n1,2\n,\n3,4\n");
  assert.equal(insertRow("a,b\r\n1,2\r\n", 0), "a,b\r\n,\r\n1,2\r\n");
  assert.equal(insertRow("a,b\n1,2", 1), "a,b\n1,2\n,");
  assert.equal(insertRow('a,b\n"x,y",2\n', 1), 'a,b\n"x,y",2\n,\n');
  assert.equal(deleteRow("a,b\n1,2\n3,4\n", 1), "a,b\n3,4\n");
  assert.equal(deleteRow("a,b\n1,2\n3,4", 2), "a,b\n1,2");
  assert.equal(deleteRow('a,b\n"x\ny",2\n3,4\n', 1), "a,b\n3,4\n");
  assert.equal(deleteRow("a,b\n\n1,2\n3,4\n", 1), "a,b\n\n3,4\n");
  assert.throws(() => deleteRow("a,b\n1,2\n", 0), RangeError);
  assert.throws(() => deleteRow("a,b\n1,2\n", 5), RangeError);
  for (const text of ["a,b\n1,2\n3,4\n", "a,b\r\n1,2\r\n3,4", "a,b\n1,2\n3,4"])
    assert.equal(deleteRow(insertRow(text, 1), 2), text);
});

test("a column is added and removed in every record, quoting of the others kept", () => {
  assert.equal(insertColumn("a,b\n1,2\n", 0, "n"), "a,n,b\n1,,2\n");
  assert.equal(insertColumn("a,b\n1,2\n", 1, "n"), "a,b,n\n1,2,\n");
  assert.equal(insertColumn("a,b\n1,2\n", -1, "n"), "n,a,b\n,1,2\n");
  assert.equal(insertColumn('a,b\n"x,y",2\n', 0, "n,m"), 'a,"n,m",b\n"x,y",,2\n');
  assert.equal(insertColumn("a,b,c\n1\n", 2, "n"), "a,b,c,n\n1,,,\n");
  assert.equal(deleteColumn("a,b,c\n1,2,3\n", 1), "a,c\n1,3\n");
  assert.equal(deleteColumn("a,b,c\n1,2,3\n", 2), "a,b\n1,2\n");
  assert.equal(deleteColumn("a,b,c\n1,2,3\n", 0), "b,c\n2,3\n");
  assert.equal(deleteColumn('a,b\n"x,y",2\n', 1), 'a\n"x,y"\n');
  assert.equal(deleteColumn("a,b,c\n1\n", 1), "a,c\n1\n");
  assert.throws(() => deleteColumn("a\n1\n", 0), RangeError);
  assert.throws(() => deleteColumn("a,b\n1,2\n", 2), RangeError);
});

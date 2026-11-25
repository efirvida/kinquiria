import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeDelimiter,
  deleteColumns,
  deleteRows,
  duplicateColumn,
  duplicateRow,
  insertRows,
  moveColumn,
  moveRow,
  removeDuplicateRows,
  reorderRows,
  trimWhitespace,
} from "./csv-document.js";

const T = 'id,name,note\r\n1,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n3,Poe,fine\r\n';
const NO_EOL = "a,b\n1,2\n3,4\n5,6";

test("deleteRows removes several rows in one pass and keeps every other byte", () => {
  assert.equal(deleteRows(T, [1, 3]), 'id,name,note\r\n2,Roe,"say ""hi"""\r\n');
  assert.equal(deleteRows(T, []), T);
  assert.throws(() => deleteRows(T, [0]));
  assert.throws(() => deleteRows(T, [9]));
});

test("deleteRows on a file without a final newline leaves it without one", () => {
  assert.equal(deleteRows(NO_EOL, [3]), "a,b\n1,2\n3,4");
  assert.equal(deleteRows(NO_EOL, [2, 3]), "a,b\n1,2");
  assert.equal(deleteRows(NO_EOL, [1]), "a,b\n3,4\n5,6");
});

test("insertRows adds blank rows of the right width, with the file's line ending", () => {
  assert.equal(
    insertRows(T, 1, 2),
    'id,name,note\r\n1,"Doe, Jane",ok\r\n,,\r\n,,\r\n2,Roe,"say ""hi"""\r\n3,Poe,fine\r\n',
  );
  assert.equal(insertRows(NO_EOL, 3, 2), "a,b\n1,2\n3,4\n5,6\n,\n,");
});

test("duplicateRow copies the row as written, quotes included", () => {
  assert.equal(
    duplicateRow(T, 2),
    'id,name,note\r\n1,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n2,Roe,"say ""hi"""\r\n3,Poe,fine\r\n',
  );
  assert.equal(duplicateRow(NO_EOL, 3), "a,b\n1,2\n3,4\n5,6\n5,6");
});

test("moveRow and reorderRows move only the lines that move; endings stay in place", () => {
  assert.equal(
    moveRow(T, 3, 1),
    'id,name,note\r\n3,Poe,fine\r\n1,"Doe, Jane",ok\r\n2,Roe,"say ""hi"""\r\n',
  );
  assert.equal(moveRow(NO_EOL, 1, 3), "a,b\n3,4\n5,6\n1,2");
  assert.equal(moveRow(T, 2, 2), T);
  assert.equal(reorderRows(T, [1, 2, 3]), T);
  assert.throws(() => reorderRows(T, [1, 1, 2]));
});

test("removeDuplicateRows keeps the first of each and counts what it removed", () => {
  const out = removeDuplicateRows("a,b\n1,2\n3,4\n1,2\n3,4\n5,6\n");
  assert.equal(out.text, "a,b\n1,2\n3,4\n5,6\n");
  assert.equal(out.removed, 2);
  assert.deepEqual(removeDuplicateRows(T), { text: T, removed: 0 });
});

test("trimWhitespace rewrites only the cells that have spaces around them", () => {
  assert.equal(trimWhitespace('a, b \n" x ",2\n007,  \n'), 'a,b\n"x",2\n007,\n');
  assert.equal(trimWhitespace(T), T);
});

test("changeDelimiter keeps quotes and adds them where the new delimiter needs", () => {
  assert.equal(changeDelimiter('a,b\n"x, y",2\n', ",", "\t"), 'a\tb\n"x, y"\t2\n');
  assert.equal(changeDelimiter('a,b\n"x, y",2\n', ",", ";"), 'a;b\n"x, y";2\n');
  assert.equal(changeDelimiter("a;b\nx,y;2\n", ";", ","), 'a,b\n"x,y",2\n');
  assert.equal(changeDelimiter("a\tb\r\n1\t2\r\n", "\t", ","), "a,b\r\n1,2\r\n");
  assert.equal(changeDelimiter("a,b\n", ",", ","), "a,b\n");
});

test("duplicateColumn copies every cell as written", () => {
  assert.equal(duplicateColumn('a,b\n"x,y",2\n', 0), 'a,a,b\n"x,y","x,y",2\n');
  assert.equal(duplicateColumn("a,b\n1\n", 1), "a,b,b\n1,,\n");
});

test("deleteColumns removes several in one pass and refuses to remove them all", () => {
  assert.equal(deleteColumns("a,b,c,d\n1,2,3,4\n", [0, 2]), "b,d\n2,4\n");
  assert.equal(deleteColumns("a,b\n1,2\n", [1]), "a\n1\n");
  assert.throws(() => deleteColumns("a,b\n1,2\n", [0, 1]));
});

test("moveColumn reorders every row and keeps quoting and endings", () => {
  assert.equal(moveColumn('a,b,c\r\n1,"x,y",3\r\n', 0, 2), 'b,c,a\r\n"x,y",3,1\r\n');
  assert.equal(moveColumn("a,b,c\n1,2,3\n", 2, 0), "c,a,b\n3,1,2\n");
  assert.equal(moveColumn("a,b\n1\n", 0, 1), "b,a\n,1\n");
  assert.equal(moveColumn("a,b\n1,2\n", 1, 1), "a,b\n1,2\n");
});

test("sniffDelimiter keeps the extension's delimiter when the header has it, else reads the header", async () => {
  const { sniffDelimiter } = await import("./csv-document.js");
  assert.equal(sniffDelimiter("a,b\n1,2\n", ","), ",");
  assert.equal(sniffDelimiter("a;b\n1;2\n", ","), ";");
  assert.equal(sniffDelimiter("a\tb\n", ","), "\t");
  assert.equal(sniffDelimiter("a,b\n", "\t"), ",");
  assert.equal(sniffDelimiter('"a;b",c\n', ","), ",");
  assert.equal(sniffDelimiter("single\n1\n", "\t"), "\t");
  assert.equal(sniffDelimiter("﻿a;b\n", ","), ";");
});

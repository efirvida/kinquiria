import assert from "node:assert/strict";
import { test } from "node:test";
import { onlyIn, replaceInText, searchLines, searchPattern } from "./search.js";

const find = (text: string, search: Parameters<typeof searchPattern>[0]) =>
  searchLines(text, searchPattern(search), 100);

test("only the lines that were chosen change, and the ends of the lines stay", () => {
  const text = "load 1\r\nother\r\nload 2, load 3\nload 4";
  const search = { query: "load" };
  const hits = find(text, search);
  assert.deepEqual(
    hits.map((hit) => hit.line),
    [1, 3, 4],
  );
  assert.deepEqual(replaceInText(text, search, "force", hits.slice(1)), {
    text: "load 1\r\nother\r\nforce 2, force 3\nforce 4",
    replaced: 3,
  });
});

test("a dollar is a dollar, unless the search is a regular expression", () => {
  const plain = { query: "x" };
  assert.equal(replaceInText("a x", plain, "$&$1", find("a x", plain)).text, "a $&$1");
  const groups = { query: "(\\d+) MPa", regex: true };
  const text = "61 MPa and 58 MPa";
  assert.equal(
    replaceInText(text, groups, "$1 N/mm2", find(text, groups)).text,
    "61 N/mm2 and 58 N/mm2",
  );
});

test("a pattern that looks around its match fills its groups in too", () => {
  const search = { query: "(?<=load )(\\d+)(?= kN)", regex: true };
  const text = "load 25 kN, load 25 N";
  assert.equal(
    replaceInText(text, search, "[$1]$$", find(text, search)).text,
    "load [25]$ kN, load 25 N",
  );
  const named = { query: "(?<n>\\d+)x", regex: true, wholeWord: true };
  assert.equal(
    replaceInText("1x 22x 3xy", named, "$<n>·$&", find("1x 22x 3xy", named)).text,
    "1·1x 22·22x 3xy",
  );
});

test("a line that says something else now is left as it is", () => {
  const search = { query: "load" };
  const hits = find("load 1\nload 2", search);
  assert.deepEqual(replaceInText("a load\nload 2", search, "force", hits), {
    text: "a load\nforce 2",
    replaced: 1,
  });
});

test("whole words and an empty replacement", () => {
  const search = { query: "load", wholeWord: true };
  const text = "load loads";
  assert.equal(replaceInText(text, search, "", find(text, search)).text, " loads");
});

test("only some files: names, folders and alternatives", () => {
  const test = (words: string, path: string) => onlyIn(words)?.(path);
  assert.equal(test("", "a/b.txt"), true);
  assert.equal(test("*.tex, data/", "sections/results.tex"), true);
  assert.equal(test("*.tex, data/", "data/raw/a.csv"), true);
  assert.equal(test("*.tex, data/", "notes.md"), false);
  assert.equal(test("*.{csv,tsv}", "data/a.tsv"), true);
  assert.equal(onlyIn("../x"), undefined);
});

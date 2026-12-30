import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Association,
  chooseViewer,
  compileGlob,
  DEFAULT_VIEWERS,
  FORMAT_IDS,
  viewerFormat,
} from "./index.js";

const matches = (glob: string, path: string) => {
  const compiled = compileGlob(glob);
  assert.equal(compiled.ok, true, glob);
  return compiled.ok && compiled.test(path);
};

test("a glob without a slash matches the file name at any depth", () => {
  assert.equal(matches("*.txt", "a.txt"), true);
  assert.equal(matches("*.txt", "deep/er/a.txt"), true);
  assert.equal(matches("*.txt", "a.txtx"), false);
  assert.equal(matches("data?.csv", "x/data1.csv"), true);
});

test("a glob with a slash matches the project path; * stops at a slash, ** does not", () => {
  assert.equal(matches("notes/*.md", "notes/a.md"), true);
  assert.equal(matches("notes/*.md", "notes/sub/a.md"), false);
  assert.equal(matches("notes/**/*.md", "notes/sub/deeper/a.md"), true);
  assert.equal(matches("notes/**", "notes/a/b/c.bin"), true);
  assert.equal(matches("notes/*.md", "other/notes/a.md"), false);
});

test("alternatives and regex characters are literal where they should be", () => {
  assert.equal(matches("*.{tex,ltx}", "a/b.ltx"), true);
  assert.equal(matches("*.{tex,ltx}", "b.md"), false);
  assert.equal(matches("a+b(1).txt", "a+b(1).txt"), true);
  assert.equal(matches("a+b(1).txt", "aab1.txt"), false);
});

test("a broken glob is reported, never thrown", () => {
  for (const glob of [
    "",
    "  ",
    "*.{tex",
    "a}b",
    "/abs/*.md",
    "../x/*.md",
    "a/../b",
    "a\0b",
    "{a,{b,c}}",
  ]) {
    const compiled = compileGlob(glob);
    assert.equal(compiled.ok, false, JSON.stringify(glob));
    if (!compiled.ok) assert.match(compiled.problem, /\S/);
  }
});

test("every format has a default viewer, and the viewer names its format", () => {
  for (const format of FORMAT_IDS) assert.ok(DEFAULT_VIEWERS[format], format);
  assert.equal(DEFAULT_VIEWERS.latex, "manuscript");
  assert.equal(DEFAULT_VIEWERS.markdown, "markdown");
  assert.equal(viewerFormat("manuscript"), "latex");
  assert.equal(viewerFormat("notebook-preview"), "ipynb");
  assert.equal(viewerFormat("map-preview"), "canvas");
  assert.equal(viewerFormat("some-plugin"), undefined);
});

const choose = (over: {
  path: string;
  head?: string;
  associations?: readonly Association[];
  manuscript?: string;
}) =>
  chooseViewer({
    path: over.path,
    ...(over.head === undefined ? {} : { head: Buffer.from(over.head, "latin1") }),
    associations: over.associations ?? [],
    ...(over.manuscript === undefined ? {} : { manuscriptMain: over.manuscript }),
  });

test("precedence: association over the manuscript location over the extension over the sniff", () => {
  // Sniff only: an unknown extension with text bytes is text, with a NUL is binary.
  assert.deepEqual(
    [
      choose({ path: "x.dat", head: "hello" }).format,
      choose({ path: "x.dat", head: "a\0b" }).format,
    ],
    ["text", "binary"],
  );
  // Extension over sniff: a known text extension with binary bytes is binary (the sniff guards), a .md is markdown.
  assert.equal(choose({ path: "a.md", head: "# hi" }).format, "markdown");
  assert.equal(choose({ path: "a.md", head: "# hi" }).viewer, "markdown");
  assert.equal(choose({ path: "a.tex", head: "\\a" }).viewer, "manuscript");
  assert.equal(choose({ path: "a.tex", head: "\\a" }).from, "default");
  // The manuscript location beats the extension.
  const main = choose({ path: "paper/main.md", head: "x", manuscript: "paper/main.md" });
  assert.deepEqual([main.viewer, main.from, main.format], ["manuscript", "location", "latex"]);
  // An association beats the location and the extension; the first match wins.
  const associations: Association[] = [
    { glob: "paper/*.md", viewer: "text" },
    { glob: "*.md", viewer: "manuscript" },
  ];
  const won = choose({
    path: "paper/main.md",
    head: "x",
    associations,
    manuscript: "paper/main.md",
  });
  assert.deepEqual([won.viewer, won.from, won.format], ["text", "association", "text"]);
  assert.equal(choose({ path: "n/other.md", head: "x", associations }).viewer, "manuscript");
});

test("an association to a text viewer is ignored for bytes that are binary, and says so", () => {
  const result = choose({
    path: "a.bin",
    head: "\0\0",
    associations: [{ glob: "*.bin", viewer: "text" }],
  });
  assert.equal(result.format, "binary");
  assert.equal(result.from, "default");
  assert.equal(result.problems.length, 1);
});

test("an association with an unknown viewer id keeps the format of the extension (a plugin viewer)", () => {
  const result = choose({
    path: "m.gcode",
    head: "x",
    associations: [{ glob: "*.gcode", viewer: "toolpath" }],
  });
  assert.deepEqual(
    [result.viewer, result.from, result.format],
    ["toolpath", "association", "text"],
  );
});

test("a broken glob among the associations is reported and the rest still apply", () => {
  const result = choose({
    path: "a.txt",
    head: "x",
    associations: [
      { glob: "*.{txt", viewer: "markdown" },
      { glob: "*.txt", viewer: "markdown" },
    ],
  });
  assert.equal(result.viewer, "markdown");
  assert.equal(result.problems.length, 1);
  assert.match(result.problems[0] as string, /\*\.\{txt/);
});

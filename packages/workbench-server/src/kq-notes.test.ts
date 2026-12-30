import assert from "node:assert/strict";
import { test } from "node:test";
import type { Reference } from "@kinquiria/core";
import { texEscape } from "@kinquiria/formats";
import { noteBody, paragraphsOf } from "./kq-notes.js";

const of = (type: string, anchor: object = {}) =>
  ({ id: "R-00000001", type, anchor }) as unknown as Reference;

test("a note is its own words: no title, no marks, no pictures, and TeX's characters escaped", () => {
  assert.deepEqual(
    paragraphsOf(
      "# Title\n\nSee [[Load ratio|the ratio]] and **R** at\n[a page](http://x).\n\n![p](a.png)\n\n## Part\n\n2*3 stays, *so* does this.",
    ),
    ["See the ratio and R at a page.", "Part", "2*3 stays, so does this."],
  );
  assert.deepEqual(noteBody(of("note"), "# T\n\n50% & more\n\nEnd", texEscape), {
    ok: true,
    body: "50\\% \\& more\\par End",
  });
  assert.equal(noteBody(of("note"), "# Only a title\n", texEscape).ok, false);
});

test("an answer is quoted, attributed to the agent and not evidence; another type says what it is", () => {
  const said = noteBody(
    of("answer", { quote: { type: "TextQuoteSelector", exact: "It drifts_" } }),
    "",
    texEscape,
  );
  assert.ok(said.ok && said.body.startsWith("\\begin{quote}It drifts\\_"));
  assert.ok(said.ok && said.body.includes("agent. It is not evidence."));
  assert.deepEqual(noteBody(of("figure"), "", texEscape), {
    ok: false,
    reason: "this reference is a figure, not a note",
  });
});

test("a note on a cell, a file, a link or a passage of a file of the project is its words, or what it quotes", () => {
  const quote = { type: "TextQuoteSelector", exact: "5% drift" };
  const file = of("file", { path: "data/a.md", selectors: [quote] });
  assert.deepEqual(noteBody(of("cell"), "# T\n\nThe fit", texEscape), {
    ok: true,
    body: "The fit",
  });
  assert.equal(noteBody(of("cell"), "# T\n", texEscape).ok, false);
  assert.deepEqual(noteBody(file, "# T\n\nMine", texEscape), { ok: true, body: "Mine" });
  assert.deepEqual(noteBody(file, "# T\n", texEscape), {
    ok: true,
    body: "\\begin{quote}5\\% drift\\end{quote}",
  });
  const several = { type: "TextQuoteSelector", exact: "# One\n\nTwo" };
  assert.deepEqual(noteBody(of("file", { path: "a.md", selectors: [several] }), "", texEscape), {
    ok: true,
    body: "\\begin{quote}\\# One\\par Two\\end{quote}",
  });
  const lines = { type: "TextQuoteSelector", exact: "if a_b:\n  c = 1" };
  assert.deepEqual(noteBody(of("file", { path: "a.py", selectors: [lines] }), "", texEscape), {
    ok: true,
    body: "\\begin{quote}\\ttfamily \\mbox{}if a\\_b:\\\\\\mbox{}~~c = 1\\end{quote}",
  });
  const link = of("link", { url: "https://a.org/b_c" });
  const printed = "https:/\\allowbreak{}/\\allowbreak{}a.org/\\allowbreak{}b\\_c";
  assert.deepEqual(noteBody(link, "# T\n", texEscape), { ok: true, body: printed });
  assert.deepEqual(noteBody(link, "# T\n\nSee", texEscape), {
    ok: true,
    body: `See (${printed})`,
  });
  const passage = (target: object) =>
    of("source-passage", { target, locator: { selectors: [quote] } });
  assert.ok(noteBody(passage({ file: "papers/a.pdf" }), "", texEscape).ok);
  assert.equal(noteBody(passage({ source: "S-0001" }), "Mine", texEscape).ok, false);
});

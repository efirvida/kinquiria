import assert from "node:assert/strict";
import { test } from "node:test";
import type { Reference } from "@kinquiria/core";
import { noteBody, paragraphsOf } from "./kq-notes.js";
import { texEscape } from "./kq-preprocess.js";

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
  assert.deepEqual(noteBody(of("cell"), "", texEscape), {
    ok: false,
    reason: "this reference is a cell, not a note",
  });
});

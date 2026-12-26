import assert from "node:assert/strict";
import { readFileSync, statSync, utimesSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { parseNote } from "@kinquiria/core";
import { anchorOf } from "@kinquiria/formats";
import { errorOf, type Harness, withHarness } from "./test-support.js";

const WORDS = "We tested 50 coupons";
const textOf = async (h: Harness, path = h.fixture.manuscript) =>
  (await h.call("manuscript.read", { path })).text;
async function keep(h: Harness, text = "Ask Ana which joints", words = WORDS) {
  const path = h.fixture.manuscript;
  const before = await textOf(h);
  const at = before.indexOf(words);
  assert.ok(at >= 0, words);
  return h.call("references.create", {
    from: "manuscript",
    path,
    anchor: anchorOf(before, at, at + words.length),
    text,
  });
}
const listed = async (h: Harness, path = h.fixture.manuscript) =>
  (await h.call("manuscript.comments", { path })).comments;
const save = async (h: Harness, change: (text: string) => string) => {
  const path = h.fixture.manuscript;
  const { text, revision } = await h.call("manuscript.read", { path });
  await h.call("manuscript.save", { path, text: change(text), baseRevision: revision });
};
const noteAt = (h: Harness, path: string) => join(h.fixture.projectDir, path);

test("a note on the text is a note of the project, listed beside the comments and not one of them", () =>
  withHarness(async (h) => {
    const before = await textOf(h);
    const { id, path } = await keep(h);
    const [one, ...more] = await listed(h);
    assert.deepEqual(more, []);
    assert.deepEqual(
      [one?.id, one?.note, one?.text, one?.words, one?.byYou],
      [id, path, "Ask Ana which joints", WORDS, true],
    );
    assert.equal(basename(path), "ask-ana-which-joints.md");
    assert.equal(await textOf(h), before);

    const [note] = (await h.call("notes.list", {})).notes.filter((held) => held.path === path);
    assert.equal(note?.title, "Ask Ana which joints");
    assert.equal(note?.place?.file, h.fixture.manuscript);
    assert.equal((await h.call("notes.read", { path })).quote, WORDS);

    const holds = await h.call("review.prepare", { path: h.fixture.manuscript });
    assert.equal(holds.comments, 0, "it is not in a copy that is sent");

    await h.call("notes.delete", { path });
    assert.deepEqual(await listed(h), []);
  }));

test("the note goes with its words when the text changes, and keeps the date it was written on", () =>
  withHarness(async (h) => {
    const { path } = await keep(h);
    const old = new Date("2026-01-02T03:04:05Z");
    utimesSync(noteAt(h, path), old, old);
    await save(h, (text) => text.replace(WORDS, `In this work ${WORDS}`));
    await h.call("manuscript.comments", { path: h.fixture.manuscript });
    const parsed = parseNote(readFileSync(noteAt(h, path), "utf8"));
    assert.ok("note" in parsed && parsed.note.reference.type === "file");
    const quote = parsed.note.reference.anchor.selectors?.find(
      (held) => held.type === "TextQuoteSelector",
    );
    assert.ok(quote?.type === "TextQuoteSelector");
    assert.equal(quote.exact, WORDS);
    assert.ok(quote.prefix?.endsWith("In this work "));
    assert.deepEqual(statSync(noteAt(h, path)).mtime, old);
  }));

test("the note goes with the file that is renamed, and other words can be chosen for it", () =>
  withHarness(async (h) => {
    const { id } = await keep(h);
    const to = h.fixture.manuscript.replace("main.tex", "paper.tex");
    await h.call("files.rename", { from: h.fixture.manuscript, to });
    assert.equal((await listed(h, to))[0]?.id, id);

    const text = await textOf(h, to);
    const anchor = anchorOf(text, text.indexOf("50"), text.indexOf("50") + 2);
    await h.call("manuscript.comment.place", { commentId: id, anchor });
    assert.equal((await listed(h, to))[0]?.words, "50");
    assert.equal(
      errorOf(await h.raw("manuscript.comment.place", { commentId: "R-00000000", anchor })).code,
      "not_found",
    );
  }));

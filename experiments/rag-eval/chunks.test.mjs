import assert from "node:assert/strict";
import { test } from "node:test";
import { CAP, chunkBlocks, splitText, withContext } from "./chunks.mjs";

const meta = { sourceId: "S-1", textAsset: "sha256:abcdefghijkl", title: "T" };
const para = "x".repeat(60);
const blocks = [
  { kind: "title", section: "", text: "A title that is long enough to matter", start: 0, end: 37 },
  { kind: "heading", section: "Intro", text: "Intro", start: 39, end: 44 },
  { kind: "paragraph", section: "Intro", text: para, start: 46, end: 106, regions: [{ page: 1, x: 0, y: 0, width: 1, height: 1 }] },
  { kind: "paragraph", section: "Intro", text: "too short", start: 108, end: 117 },
  { kind: "formula", section: "Intro", text: "E=mc2", start: 119, end: 124 },
  { kind: "heading", section: "Orphan", text: "Orphan", start: 126, end: 132 },
];

test("heading merges into the next paragraph; short blocks go, tables and formulas stay; titles are context", () => {
  const cs = chunkBlocks(blocks, meta);
  assert.equal(cs.length, 2);
  assert.equal(cs[0].text, `Intro\n\n${para}`);
  assert.equal(cs[0].start, 39);
  assert.equal(cs[0].end, 106);
  assert.equal(cs[0].blockStart, 46);
  assert.equal(cs[0].kind, "paragraph");
  assert.deepEqual(cs[0].regions, blocks[2].regions);
  assert.equal(cs[1].kind, "formula");
  assert.equal(cs[1].text, "E=mc2");
});

test("long blocks split on sentence boundaries under the cap and keep section and kind", () => {
  const sentence = "This is one sentence of moderate length, with some words in it. ";
  const text = sentence.repeat(60).trim();
  const cs = chunkBlocks([{ kind: "paragraph", section: "S > T", text, start: 0, end: text.length }], meta);
  assert.ok(cs.length > 2);
  for (const c of cs) {
    assert.ok(c.text.length <= CAP);
    assert.equal(c.section, "S > T");
    assert.ok(c.text.endsWith("."));
    assert.equal(text.slice(c.start, c.end), c.text);
  }
  assert.equal(new Set(cs.map((c) => c.id)).size, cs.length);
});

test("a single unit longer than the cap is cut at a space, offsets stay exact", () => {
  const text = "word ".repeat(600).trim();
  for (const p of splitText(text)) {
    assert.ok(p.text.length <= CAP);
    assert.equal(text.slice(p.offset, p.offset + p.text.length), p.text);
  }
});

test("context text is title › section › text", () => {
  assert.equal(withContext({ title: "T", section: "A > B", text: "x", kind: "paragraph" }), "T › A > B › x");
});

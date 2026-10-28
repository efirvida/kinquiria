import assert from "node:assert/strict";
import { test } from "node:test";
import { alignOne, alignToBlocks, findCaptions, iou, jaccard, linkCaption, tokensOf } from "./align.mjs";
import { fuse } from "./adapters/ensemble.mjs";

const R = (page, x, y, width, height) => ({ page, x, y, width, height });

test("iou of identical, disjoint and half-overlapping boxes", () => {
  assert.equal(iou(R(1, 0, 0, 10, 10), R(1, 0, 0, 10, 10)), 1);
  assert.equal(iou(R(1, 0, 0, 10, 10), R(1, 20, 0, 10, 10)), 0);
  assert.ok(Math.abs(iou(R(1, 0, 0, 10, 10), R(1, 5, 0, 10, 10)) - 1 / 3) < 1e-9);
});

test("regions: IoU >= 0.3 aligns, a small box whose centre is inside the block aligns, a far box does not", () => {
  const block = { page: 1, text: "x", region: R(1, 0, 0, 100, 100) };
  assert.equal(alignOne({ page: 1, region: R(1, 0, 0, 60, 60) }, block).by, "region"); // IoU 0.36
  assert.equal(alignOne({ page: 1, region: R(1, 40, 40, 10, 10) }, block).by, "region"); // IoU 0.01, centre inside
  assert.equal(alignOne({ page: 1, region: R(1, 90, 90, 40, 40) }, block), null); // IoU < 0.3, centre (110,110) outside
});

test("blockCentreInside (off by default) lets a big table region cover a small line block", () => {
  const line = { page: 1, text: "x", region: R(1, 10, 10, 50, 10) };
  const table = { page: 1, region: R(1, 0, 0, 300, 300) };
  assert.equal(alignOne(table, line), null);
  assert.equal(alignOne(table, line, { iou: 0.3, centreInside: true, textJaccard: 0.8, blockCentreInside: true }).by, "region");
});

test("a different page never aligns, even with identical text or box", () => {
  const block = { page: 1, text: "Introduction", region: R(1, 0, 0, 10, 10) };
  assert.equal(alignOne({ page: 2, text: "Introduction", region: R(2, 0, 0, 10, 10) }, block), null);
  assert.equal(alignOne({ page: null, text: "Introduction" }, block), null);
});

test("without regions on both sides the text decides: Jaccard 0.8 aligns, 0.5 does not", () => {
  const block = { page: 3, text: "2.1 Wind turbine model" };
  assert.equal(alignOne({ page: 3, text: "2.1 Wind turbine model." }, block).by, "text");
  assert.equal(alignOne({ page: 3, text: "Wind turbine" }, block), null);
  assert.ok(jaccard(tokensOf("a b c d"), tokensOf("a b c e")) === 3 / 5);
});

test("a contribution with a region against a block without one falls back to text, not to the region", () => {
  assert.equal(alignOne({ page: 1, text: "Results", region: R(1, 0, 0, 5, 5) }, { page: 1, text: "Results" }).by, "text");
});

test("alignToBlocks picks the best score and reports no alignment as null", () => {
  const blocks = [{ page: 1, text: "a", region: R(1, 0, 0, 100, 100) }, { page: 1, text: "b", region: R(1, 0, 0, 50, 50) }];
  assert.equal(alignToBlocks({ page: 1, region: R(1, 0, 0, 50, 50) }, blocks).index, 1);
  assert.equal(alignToBlocks({ page: 1, region: R(1, 500, 500, 5, 5) }, blocks), null);
});

// ---- fusion on small synthetic members ----
const rules = {
  members: ["a", "b", "c"], rules: { text: "a", textFallback: ["b"] }, align: { iou: 0.3, centreInside: true, textJaccard: 0.8 },
  purposes: { regions: ["b", "a"], tables: ["b", "c"], headings: ["b", "a"], figures: ["c"], formulas: [], references: [] },
};
const mk = (engine, extra = {}) => ({ engine, engineVersion: "1", sourceId: "S", seconds: 1, pages: 2, blocks: [], tables: [], figures: [], formulas: [], headings: [], ...extra });
const blk = (text, region, kind = "paragraph") => ({ kind, text, page: region.page, region });

test("fuse: canonical text comes only from the text member; annotations are aligned, strangers are unaligned", () => {
  const a = mk("a", { blocks: [blk("Intro text", R(1, 0, 0, 100, 20)), blk("Table body", R(1, 0, 50, 100, 40))] });
  const b = mk("b", { blocks: [blk("Different words", R(1, 0, 0, 100, 20)), blk("Elsewhere", R(1, 300, 300, 10, 10))] });
  const out = fuse({ a, b }, rules);
  assert.deepEqual(out.blocks.map((x) => x.text), ["Intro text", "Table body"]);
  assert.equal(out.blocks[0].confidence, "high");
  assert.equal(out.blocks[1].confidence, "low");
  assert.deepEqual(out.unaligned.filter((u) => u.purpose === "regions").map((u) => u.source), ["b"]);
});

test("fuse: a table seen by two members is high, by one low; the ranked member is preferred and the other is kept apart", () => {
  const a = mk("a", { blocks: [blk("t", R(1, 0, 50, 100, 40)), blk("u", R(2, 0, 50, 100, 40))] });
  const t = (page, y) => ({ page, rows: 2, cols: 2, region: R(page, 0, y, 100, 40) });
  const b = mk("b", { tables: [t(1, 50), t(2, 50)] });
  const c = mk("c", { tables: [t(1, 50), { page: 2, rows: 2, cols: 2, region: R(2, 0, 400, 5, 5) }] });
  const out = fuse({ a, b, c }, rules);
  assert.deepEqual(out.tables.map((x) => [x.source, x.confidence, x.preferred]), [["b", "high", true], ["b", "low", true]]);
  assert.equal(out.fusion.served.tables, "b");
  assert.ok(out.alternatives.some((x) => x.source === "c" && x.purpose === "tables" && x.preferred === false), "a non-agreeing table is kept apart, not dropped");
  assert.ok(!out.unaligned.some((u) => u.purpose === "tables"), "a table with a region is never unaligned");
});

test("fuse: a missing member skips its contributions, serves the purpose from the next one and lists it as degraded; purposes without a ranked source are not degraded", () => {
  const a = mk("a", { blocks: [blk("t", R(1, 0, 50, 100, 40))] });
  const c = mk("c", { tables: [{ page: 1, rows: 2, cols: 2, region: R(1, 0, 50, 100, 40) }] });
  const out = fuse({ a, c }, rules); // b has no cache
  assert.equal(out.fusion.served.tables, "c");
  assert.ok(out.degraded.includes("tables") && out.degraded.includes("regions") && out.degraded.includes("headings"));
  assert.ok(!out.degraded.includes("formulas") && !out.degraded.includes("references"));
  assert.deepEqual(out.fusion.notServed, ["formulas", "references"]);
});

test("fuse: no text member falls back to the next one and says text is degraded", () => {
  const b = mk("b", { blocks: [blk("hello", R(1, 0, 0, 10, 10))] });
  const out = fuse({ b }, rules);
  assert.equal(out.blocks[0].source, "b");
  assert.ok(out.degraded.includes("text"));
});

test("captions: Table N / Fig. N blocks are found; the nearest one within 1.5 lines above or below links to an element", () => {
  const blocks = [blk("Table 2. Cases", R(1, 0, 100, 200, 10)), blk("Fig. 3: Setup", R(1, 0, 400, 200, 10)), blk("Table of contents", R(1, 0, 0, 100, 10))];
  const caps = findCaptions(blocks);
  assert.deepEqual(caps.map((c) => [c.kind, c.number, c.block]), [["table", "2", 0], ["figure", "3", 1]]);
  assert.equal(caps.lineHeight, 10);
  const table = { page: 1, region: R(1, 0, 112, 200, 80) }; // 2 pt below the caption
  assert.equal(linkCaption(table, caps, "table", 15)?.number, "2");
  assert.equal(linkCaption({ page: 1, region: R(1, 0, 150, 200, 80) }, caps, "table", 15), null); // 40 pt away
  assert.equal(linkCaption(table, caps, "figure", 15), null); // wrong kind
});

test("fuse: standalone elements dedupe by IoU >= 0.5 or by caption number, never by a text block", () => {
  const a = mk("a", { blocks: [blk("Table 1. Cases", R(1, 0, 100, 200, 10)), blk("text far away", R(1, 0, 700, 200, 10))] });
  // b and c: the same table with different boxes (IoU < 0.5) but both under the same caption -> one cluster, high
  const b = mk("b", { tables: [{ page: 1, rows: 2, cols: 2, region: R(1, 0, 112, 200, 100) }] });
  const c = mk("c", { tables: [{ page: 1, rows: 2, cols: 2, region: R(1, 0, 112, 200, 30) }] });
  const out = fuse({ a, b, c }, rules);
  assert.equal(out.tables.length, 1);
  assert.equal(out.tables[0].confidence, "high");
  assert.equal(out.tables[0].caption.number, "1");
  assert.equal(out.alternatives.filter((x) => x.purpose === "tables").length, 0);
});

test("fuse: an image without a Fig. N caption is an image (low), not a figure; with a caption it is a figure", () => {
  const a = mk("a", { blocks: [blk("Fig. 1: Setup", R(1, 0, 300, 200, 10)), blk("body", R(1, 0, 700, 200, 10))] });
  const c = mk("c", { figures: [{ page: 1, region: R(1, 0, 200, 200, 98) }, { page: 1, region: R(1, 0, 500, 50, 50) }] });
  const out = fuse({ a, c }, rules);
  assert.equal(out.figures.length, 1);
  assert.equal(out.figures[0].caption.number, "1");
  assert.deepEqual(out.images.map((i) => [i.source, i.confidence]), [["c", "low"]]);
});

test("fuse: only an element with no region at all falls back to a text match, and is unaligned when that fails", () => {
  const a = mk("a", { blocks: [blk("Table 1 cell alpha beta gamma", R(1, 0, 100, 200, 10))] });
  const b = mk("b", { tables: [{ page: 1, rows: 1, cols: 3, cellTexts: ["Table 1 cell alpha beta gamma"] }, { page: 1, rows: 1, cols: 1, cellTexts: ["nothing alike"] }] });
  const out = fuse({ a, b }, rules);
  assert.equal(out.tables.length, 1);
  assert.equal(out.tables[0].block, 0);
  assert.deepEqual(out.unaligned.filter((u) => u.purpose === "tables").map((u) => u.source), ["b"]);
});

test("the pure ruleset has only pure members, a source for each bundled purpose, and the same alignment thresholds", async () => {
  const { readFileSync } = await import("node:fs");
  const full = JSON.parse(readFileSync(new URL("./fusion-rules.json", import.meta.url), "utf8"));
  const pure = JSON.parse(readFileSync(new URL("./fusion-rules.pure.json", import.meta.url), "utf8"));
  assert.deepEqual(pure.members, ["pdfjs", "pdf-oxide"]);
  for (const [p, list] of Object.entries(pure.purposes)) {
    assert.ok(list.every((m) => pure.members.includes(m)), `${p} lists only pure members`);
    assert.equal(list.length === 0, full.purposes[p].length === 0, `${p}: served in one iff served in the other`);
  }
  assert.deepEqual(pure.align, full.align);
  assert.equal(pure.id, "ensemble-pure");
});

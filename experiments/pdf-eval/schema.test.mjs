import assert from "node:assert/strict";
import { test } from "node:test";
import { flipBottomLeft, validate } from "./schema.mjs";

const good = () => ({
  engine: "x", engineVersion: "1", sourceId: "S-0001", seconds: 1, pages: 2,
  blocks: [{ kind: "paragraph", text: "hello", page: 1, region: { page: 1, x: 10, y: 10, width: 50, height: 12 } }],
  tables: [{ page: 2, rows: 2, cols: 2 }], figures: [], formulas: [], headings: [{ text: "1. Intro" }],
});

test("validate accepts a well-formed result and rejects a bad adapter loudly", () => {
  assert.equal(validate(good()).engine, "x");
  const r = good();
  r.blocks[0].kind = "para";
  r.blocks[0].page = 9;
  r.tables[0].rows = 1.5;
  assert.throws(() => validate(r), (e) => /kind "para"/.test(e.message) && /page 9 outside 1\.\.2/.test(e.message) && /rows\/cols/.test(e.message));
});

test("a bottom-left box is flipped to top-left: y = pageHeight - y - height", () => {
  // a header at the top of an 800 pt page: bottom edge at y=750, 10 pt tall -> 40 pt from the top
  assert.deepEqual(flipBottomLeft({ page: 3, x: 5, y: 750, width: 100, height: 10 }, 800), { page: 3, x: 5, y: 40, width: 100, height: 10 });
});

test("optional fusion provenance is accepted when well-formed and rejected loudly otherwise", () => {
  const ok = good();
  ok.blocks[0].source = "pdfjs";
  ok.blocks[0].confidence = "high";
  ok.tables[0].source = "liteparse";
  ok.tables[0].block = 0;
  ok.tables[0].blockSource = "pdfjs";
  ok.tables[0].preferred = true;
  ok.unaligned = [{ source: "pdf-oxide", purpose: "tables", page: 2 }];
  ok.degraded = ["tables"];
  ok.alternatives = [{ source: "pdf-inspector", purpose: "tables", preferred: false, confidence: "low", page: 2 }];
  assert.equal(validate(ok).engine, "x");
  const bad = good();
  bad.blocks[0].confidence = "medium";
  bad.tables[0].block = 5;
  bad.unaligned = [{ purpose: "tables", page: 1 }];
  bad.degraded = [3];
  assert.throws(() => validate(bad), (e) => /confidence must be high\|low/.test(e.message) && /tables\[0\]\.block/.test(e.message) && /unaligned must be/.test(e.message) && /degraded must be/.test(e.message));
});

test("a result without any fusion field stays valid (backward compatible)", () => {
  assert.doesNotThrow(() => validate(good()));
});

test("caption links and images of the ensemble are validated", () => {
  const ok = good();
  ok.tables[0].caption = { kind: "table", number: "1", block: 0 };
  ok.images = [{ page: 1, region: { page: 1, x: 0, y: 0, width: 5, height: 5 }, source: "pdf-oxide", confidence: "low" }];
  assert.doesNotThrow(() => validate(ok));
  ok.tables[0].caption.block = 3;
  ok.images[0].confidence = "high";
  assert.throws(() => validate(ok), (e) => /caption must be/.test(e.message) && /images must be/.test(e.message));
});

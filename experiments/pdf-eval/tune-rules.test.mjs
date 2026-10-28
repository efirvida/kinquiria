import assert from "node:assert/strict";
import { test } from "node:test";
import { countsForHeadings, measure, rankMembers, splitHalves, toPurposes } from "./tune-rules.mjs";

const e = (member, primary, secondary = null) => ({ member, primary, secondary });

test("ranking: higher primary first; equal primary falls to the secondary and is then NOT a tie", () => {
  const r = rankMembers([e("a", 0.5, 0.1), e("b", 0.9, 0.0), e("c", 0.5, 0.7)]);
  assert.deepEqual(r.ranking, ["b", "c", "a"]);
  assert.deepEqual(r.ties, []);
});

test("ranking: members equal on primary and secondary are listed as a tie, in input order", () => {
  const r = rankMembers([e("a", 0.5, 0.2), e("b", 0.5, 0.2), e("c", 0.4, 0.9), e("d", 0.8, 0.1)]);
  assert.deepEqual(r.ranking, ["d", "a", "b", "c"]);
  assert.deepEqual(r.ties, [["a", "b"]]);
});

test("ranking: values within eps are equal; a missing secondary ranks last among equal primaries and two missing are a tie", () => {
  const r = rankMembers([e("a", 0.5), e("b", 0.5 + 1e-9, 0.1), e("c", 0.5), e("d", 0.1, 1)]);
  assert.deepEqual(r.ranking, ["b", "a", "c", "d"]);
  assert.deepEqual(r.ties, [["a", "c"]]);
});

test("ranking: a member without the capability (null primary) is excluded, not ranked last", () => {
  const r = rankMembers([e("pdfjs", null, 0.9), e("x", 0.1, 0.1)]);
  assert.deepEqual(r.ranking, ["x"]);
  assert.deepEqual(r.excluded, ["pdfjs"]);
});

test("halves alternate over the sorted ids", () => {
  assert.deepEqual(splitHalves(["S-0003", "S-0001", "S-0002", "S-0004", "S-0005"]), { A: ["S-0001", "S-0003", "S-0005"], B: ["S-0002", "S-0004"] });
});

test("minimum-papers rule: a paper counts for headings only with >= 3 numbered headings", () => {
  assert.equal(countsForHeadings(2), false);
  assert.equal(countsForHeadings(3), true);
  const size = { width: 600, height: 800 };
  const h = (...texts) => texts.map((text) => ({ text, page: 1 }));
  const paper = (id, headings) => ({ sourceId: id, blocks: [{ kind: "paragraph", text: "word", page: 1, region: { page: 1, x: 0, y: 0, width: 10, height: 10 } }], tables: [], figures: [], headings, pageSizes: [size] });
  const data = {
    poppler: { P1: { referenceText: "word" }, P2: { referenceText: "word" } },
    m: { P1: paper("P1", h("1. A", "2. B", "3. C")), P2: paper("P2", h("1. A", "2. B")) }, // P2 has only 2 numbered headings
  };
  const out = measure(data, "m", ["P1", "P2"]);
  assert.equal(out.headings.primary, 3, "only P1's 3 increasing headings count");
  assert.equal(out.headings.countingPapers, 1);
});

test("a ranking becomes rules: the first of the text ranking is the canonical text, the others its fallback", () => {
  const d = { text: { ranking: ["pdfjs", "pdf-oxide"] }, regions: { ranking: ["liteparse"] }, tables: { ranking: ["liteparse", "pdf-inspector"] }, headings: { ranking: ["pdfjs"] }, figures: { ranking: ["pdf-oxide"] } };
  const r = toPurposes(d);
  assert.deepEqual(r.rules, { text: "pdfjs", textFallback: ["pdf-oxide"] });
  assert.deepEqual(r.purposes.formulas, []);
  assert.deepEqual(r.purposes.tables, ["liteparse", "pdf-inspector"]);
});

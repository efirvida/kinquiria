import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ASSET_MEDIA_TYPE, detectMediaType, extractText } from "./index.js";

const TEI = readFileSync(new URL("../src/grobid-fulltext.fixture.tei.xml", import.meta.url));

describe("GROBID TEI full text (#30, #153)", () => {
  it("is recognised by its bytes", () => {
    assert.equal(detectMediaType(TEI), ASSET_MEDIA_TYPE.tei);
  });

  it("extracts title, abstract, headed sections, paragraphs, figures, tables and formulas, each with its pages", () => {
    const out = extractText(ASSET_MEDIA_TYPE.tei, TEI);
    assert.equal(out.status, "extracted");
    if (out.status !== "extracted") return;
    assert.equal(out.extractor, "grobid-tei@2");
    const kinds = out.blocks.map((b) => b.kind);
    for (const k of ["title", "abstract", "heading", "paragraph", "figure", "table", "formula"])
      assert.ok(kinds.includes(k), k);
    for (const block of out.blocks)
      assert.equal(out.text.slice(block.start, block.end), block.text, block.kind);
    const results = out.blocks.find((b) => b.kind === "paragraph" && b.text.includes("load ratio"));
    assert.equal(results?.section, "2 Results");
    assert.deepEqual(results?.pages, [2]);
    const spanning = out.blocks.find(
      (b) => b.kind === "paragraph" && b.text.includes("Uniform refinement"),
    );
    assert.deepEqual(
      spanning?.pages,
      [1, 2],
      "a paragraph that crosses a page break names both pages",
    );
    assert.match(spanning?.text ?? "", /expensive & slow/, "entities are decoded");
    const figure = out.blocks.find((b) => b.kind === "figure");
    assert.deepEqual(figure?.pages, [3]);
    assert.match(figure?.text ?? "", /Fig\. 1 \. Error against degrees of freedom\./);
    assert.match(figure?.coords ?? "", /^3,72\.00,100\.00/);
    const table = out.blocks.find((b) => b.kind === "table");
    assert.match(table?.text ?? "", /Run\tR\n1\t0\.4/, "cells keep their rows and columns");
    assert.equal(
      out.blocks.find((b) => b.text.includes("A reference"))?.section,
      "References",
      "the reference list is not body text",
    );
    assert.doesNotMatch(out.text, /<ref|<s |<\/s>/, "markup never leaks");
  });

  it("gives each block its regions in PDF points from the top-left, in order", () => {
    const out = extractText(ASSET_MEDIA_TYPE.tei, TEI);
    assert.equal(out.status, "extracted");
    if (out.status !== "extracted") return;
    const table = out.blocks.find((b) => b.kind === "table");
    assert.deepEqual(table?.regions, [{ page: 3, x: 72, y: 400, width: 400, height: 120 }]);
    const formula = out.blocks.find((b) => b.kind === "formula");
    assert.deepEqual(formula?.regions, [{ page: 2, x: 200, y: 170, width: 150, height: 20 }]);
    const spanning = out.blocks.find(
      (b) => b.kind === "paragraph" && b.text.includes("Uniform refinement"),
    );
    assert.deepEqual([...new Set(spanning?.regions?.map((r) => r.page))], [1, 2]);
    assert.equal(out.blocks.find((b) => b.kind === "title")?.regions, undefined);
  });

  it("skips a malformed coords entry and never throws", () => {
    const tei = `<TEI><text><body><div><head coords="1,10,20,30,40;x,1,2,3,4;2,1,2">A</head><p><s coords="1,1,2,3">B</s> text</p><formula coords="4,1,2,3,4;oops;5,5,5,5,5">e</formula></div></body></text></TEI>`;
    const out = extractText(ASSET_MEDIA_TYPE.tei, Buffer.from(tei));
    assert.equal(out.status, "extracted");
    if (out.status !== "extracted") return;
    const [head, para, formula] = out.blocks;
    assert.deepEqual(head?.regions, [{ page: 1, x: 10, y: 20, width: 30, height: 40 }]);
    assert.equal(para?.regions, undefined);
    assert.deepEqual(
      formula?.regions?.map((r) => r.page),
      [4, 5],
    );
  });

  it("refuses TEI without a body", () => {
    const out = extractText(
      ASSET_MEDIA_TYPE.tei,
      Buffer.from(
        '<?xml version="1.0"?><TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader/></TEI>',
      ),
    );
    assert.equal(out.status, "not_extracted");
  });
});

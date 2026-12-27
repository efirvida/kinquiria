import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { CHUNKER_VERSION, chunkExtracted, splitText } from "./retrieval-chunks.js";
import type { ExtractedText } from "./text.js";

type Extracted = Extract<ExtractedText, { status: "extracted" }>;

interface Spec {
  kind: string;
  text: string;
  section?: string;
  regions?: { page: number; x: number; y: number; width: number; height: number }[];
}

/** Extracted text as the extractors lay it out: blocks joined by a blank line. */
function extractedOf(specs: Spec[]): Extracted {
  let text = "";
  const blocks = specs.map((spec) => {
    if (text !== "") text += "\n\n";
    const start = text.length;
    text += spec.text;
    return {
      kind: spec.kind,
      section: spec.section ?? "",
      text: spec.text,
      start,
      end: text.length,
      ...(spec.regions === undefined ? {} : { regions: spec.regions }),
    };
  });
  return {
    status: "extracted",
    extractor: "test@1",
    text,
    textHash: `sha256:${createHash("sha256").update(text).digest("hex")}`,
    blocks,
  };
}

const para = (n: number) =>
  `Paragraph number ${n} is long enough to be indexed as a chunk of its own.`;

describe("chunkExtracted", () => {
  it("makes one chunk per block and keeps its range, section, kind and regions", () => {
    const regions = [{ page: 2, x: 1, y: 2, width: 3, height: 4 }];
    const extracted = extractedOf([
      { kind: "title", text: "A title that is not a chunk of the text" },
      { kind: "abstract", section: "Abstract", text: para(1) },
      { kind: "paragraph", section: "Methods", text: para(2), regions },
      { kind: "table", section: "Methods", text: "a|b" },
      { kind: "formula", section: "Methods", text: "E=mc2" },
    ]);
    const chunks = chunkExtracted({ sourceId: "S-1", extracted });
    assert.deepEqual(
      chunks.map((c) => c.kind),
      ["abstract", "paragraph", "table", "formula"],
    );
    for (const chunk of chunks) {
      assert.equal(extracted.text.slice(chunk.start, chunk.end), chunk.text);
      assert.equal(chunk.sourceId, "S-1");
      assert.equal(chunk.textAsset, extracted.textHash);
      assert.equal(chunk.extractor, "test@1");
      assert.equal(chunk.abstractOnly, false);
    }
    assert.equal(chunks[1]?.section, "Methods");
    assert.deepEqual(chunks[1]?.regions, regions);
    assert.equal(chunks[0]?.regions, undefined);
  });

  it("skips blocks under 40 characters except tables, formulas and whole sentences", () => {
    const extracted = extractedOf([
      { kind: "paragraph", text: "Page 14 of 20" },
      { kind: "paragraph", text: "Three patients died." },
      { kind: "figure", text: "Fig. 1." },
      { kind: "table", text: "x|y" },
      { kind: "paragraph", text: para(1) },
    ]);
    const chunks = chunkExtracted({ sourceId: "S", extracted });
    assert.deepEqual(
      chunks.map((c) => c.kind),
      ["paragraph", "table", "paragraph"],
    );
    assert.equal(chunks[0]?.text, "Three patients died.");
    assert.equal(chunkExtracted({ sourceId: "S", extracted }, { minChars: 5 }).length, 4);
  });

  it("merges a heading into the paragraph that follows it, and only into a paragraph", () => {
    const extracted = extractedOf([
      { kind: "heading", section: "Results", text: "Results" },
      { kind: "paragraph", section: "Results", text: para(1) },
      { kind: "heading", section: "Tables", text: "Tables" },
      { kind: "table", section: "Tables", text: "a|b" },
    ]);
    const chunks = chunkExtracted({ sourceId: "S", extracted });
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0]?.text, `Results\n\n${para(1)}`);
    assert.equal(chunks[0]?.start, 0);
    assert.equal(extracted.text.slice(chunks[0]?.start, chunks[0]?.end), chunks[0]?.text);
    assert.equal(chunks[1]?.text, "a|b");
  });

  it("splits a long block at sentence boundaries and keeps every piece within the cap", () => {
    const sentence = "The adaptive mesh is refined where the estimated error is largest.";
    const long = Array.from({ length: 60 }, () => sentence).join(" ");
    const extracted = extractedOf([{ kind: "paragraph", section: "S", text: long }]);
    const chunks = chunkExtracted({ sourceId: "S", extracted });
    assert.ok(long.length > 1200 && chunks.length >= 3);
    for (const chunk of chunks) {
      assert.ok(chunk.text.length <= 1200, `chunk of ${chunk.text.length}`);
      assert.equal(extracted.text.slice(chunk.start, chunk.end), chunk.text);
      assert.ok(chunk.text.endsWith("."), "cut after a sentence end");
    }
    assert.equal(new Set(chunks.map((c) => c.chunkId)).size, chunks.length);
    assert.equal(splitText("short").length, 1);
    assert.ok(
      chunkExtracted({ sourceId: "S", extracted }, { maxChars: 300 }).length > chunks.length,
    );
  });

  it("cuts a long table after a row, and each later part says which table it is and names its columns", () => {
    const rows = Array.from({ length: 90 }, (_, i) => `Species ${i}. Group A; B\t${i * 2.5}\t0.75`);
    const head = "Table 2 Metabolic rate by species.\nSpecies\tMass (g)\tExponent";
    const extracted = extractedOf([
      { kind: "table", section: "Results", text: [head, ...rows].join("\n") },
      { kind: "table", section: "Results", text: "Table 3 Short.\na\tb\n1\t2" },
    ]);
    const chunks = chunkExtracted({ sourceId: "S", extracted });
    const parts = chunks.slice(0, -1);
    assert.ok(parts.length >= 3);
    for (const [at, chunk] of parts.entries()) {
      assert.equal(extracted.text.slice(chunk.start, chunk.end), chunk.text);
      assert.equal(chunk.tableHead, at === 0 ? undefined : head);
      for (const line of chunk.text.split("\n").slice(at === 0 ? 2 : 0))
        assert.match(line, /^Species \d+\. Group A; B\t[\d.]+\t0\.75$/);
    }
    assert.equal(chunks.at(-1)?.tableHead, undefined);
  });

  it("cuts a sentence longer than the cap at a space", () => {
    const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
    const pieces = splitText(words, 500);
    assert.ok(pieces.length >= 2);
    for (const piece of pieces) {
      assert.ok(piece.text.length <= 500);
      assert.ok(!piece.text.endsWith(" "));
    }
  });

  it("gives stable chunk ids that change with the text asset, the range and the source", () => {
    const specs: Spec[] = [
      { kind: "paragraph", section: "A", text: para(1) },
      { kind: "paragraph", section: "B", text: para(2) },
    ];
    const a = chunkExtracted({ sourceId: "S", extracted: extractedOf(specs) });
    const b = chunkExtracted({ sourceId: "S", extracted: extractedOf(specs) });
    assert.deepEqual(
      a.map((c) => c.chunkId),
      b.map((c) => c.chunkId),
    );
    assert.equal(new Set(a.map((c) => c.chunkId)).size, 2);
    const changed = chunkExtracted({
      sourceId: "S",
      extracted: extractedOf([
        { kind: "paragraph", section: "A", text: para(9) },
        specs[1] as Spec,
      ]),
    });
    assert.notEqual(changed[1]?.chunkId, a[1]?.chunkId, "another text asset, another id");
    const other = chunkExtracted({ sourceId: "T", extracted: extractedOf(specs) });
    assert.notEqual(other[0]?.chunkId, a[0]?.chunkId);
    assert.match(a[0]?.chunkId ?? "", /^chunk:[0-9a-f]{32}$/);
    assert.equal(CHUNKER_VERSION, "chunks@4");
  });

  it("flags chunks of an abstract-only input and returns nothing without text", () => {
    const extracted = extractedOf([{ kind: "abstract", text: para(1) }]);
    assert.equal(
      chunkExtracted({ sourceId: "S", extracted, abstractOnly: true })[0]?.abstractOnly,
      true,
    );
    assert.deepEqual(chunkExtracted({ sourceId: "S" }), []);
  });
  describe("merging small blocks", () => {
    const small = (n: number, len = 100) => `Block ${n} `.padEnd(len - 1, "x").concat(".");
    const region = (page: number) => ({ page, x: 1, y: 2, width: 3, height: 4 });

    it("merges consecutive small blocks of a section up to the target and not beyond", () => {
      const specs: Spec[] = Array.from({ length: 20 }, (_, n) => ({
        kind: "paragraph",
        section: "Methods",
        text: small(n),
      }));
      const extracted = extractedOf(specs);
      const chunks = chunkExtracted({ sourceId: "S", extracted });
      assert.ok(chunks.length >= 2 && chunks.length < 20);
      for (const chunk of chunks) {
        assert.ok(chunk.text.length <= 600, `chunk of ${chunk.text.length}`);
        assert.equal(extracted.text.slice(chunk.start, chunk.end), chunk.text);
        assert.equal(chunk.kind, "paragraph");
        assert.equal(chunk.section, "Methods");
      }
      // 5 blocks of 100 characters and their blank lines fit 600; the sixth would not.
      assert.equal(chunks[0]?.text.length, 5 * 100 + 4 * 2);
      assert.equal(chunks[0]?.start, 0);
      assert.equal(chunks.at(-1)?.end, extracted.text.length);
    });

    it("splits at a section boundary", () => {
      const extracted = extractedOf([
        { kind: "paragraph", section: "A", text: small(1) },
        { kind: "paragraph", section: "A", text: small(2) },
        { kind: "paragraph", section: "B", text: small(3) },
      ]);
      const chunks = chunkExtracted({ sourceId: "S", extracted });
      assert.deepEqual(
        chunks.map((c) => [c.section, c.text]),
        [
          ["A", `${small(1)}\n\n${small(2)}`],
          ["B", small(3)],
        ],
      );
    });

    it("joins regions in order, up to 12, and keeps the first 12 beyond", () => {
      const few = chunkExtracted({
        sourceId: "S",
        extracted: extractedOf([
          { kind: "paragraph", section: "A", text: small(1), regions: [region(1)] },
          { kind: "paragraph", section: "A", text: small(2) },
          { kind: "paragraph", section: "A", text: small(3), regions: [region(2), region(3)] },
        ]),
      });
      assert.equal(few.length, 1);
      assert.deepEqual(few[0]?.regions, [region(1), region(2), region(3)]);
      const many = chunkExtracted({
        sourceId: "S",
        extracted: extractedOf(
          Array.from({ length: 14 }, (_, n) => ({
            kind: "paragraph",
            section: "A",
            text: small(n, 40),
            regions: [region(n)],
          })),
        ),
      });
      assert.equal(many.length, 1);
      assert.deepEqual(
        many[0]?.regions,
        Array.from({ length: 12 }, (_, n) => region(n)),
      );
    });

    it("never merges tables, figures, formulas, captions or abstracts with prose", () => {
      const extracted = extractedOf([
        { kind: "paragraph", section: "A", text: small(1) },
        { kind: "table", section: "A", text: "a|b|c" },
        { kind: "paragraph", section: "A", text: small(2) },
        { kind: "formula", section: "A", text: "E=mc2" },
        { kind: "paragraph", section: "A", text: small(3) },
        { kind: "caption", section: "A", text: small(4) },
        { kind: "paragraph", section: "A", text: small(5) },
      ]);
      assert.deepEqual(
        chunkExtracted({ sourceId: "S", extracted }).map((c) => c.kind),
        ["paragraph", "table", "paragraph", "formula", "paragraph", "caption", "paragraph"],
      );
    });

    it("lets a heading join the paragraph after it, which then takes the small ones that follow", () => {
      const extracted = extractedOf([
        { kind: "paragraph", section: "A", text: small(1) },
        { kind: "heading", section: "B", text: "2 Methods" },
        { kind: "paragraph", section: "B", text: small(2) },
        { kind: "paragraph", section: "B", text: small(3) },
      ]);
      const chunks = chunkExtracted({ sourceId: "S", extracted });
      assert.deepEqual(
        chunks.map((c) => c.text),
        [small(1), `2 Methods\n\n${small(2)}\n\n${small(3)}`],
      );
    });

    it("leaves paragraphs of 400 to 1,000 characters as they were", () => {
      const lens = [400, 650, 1000, 420, 900];
      const extracted = extractedOf(
        lens.map((len, n) => ({ kind: "paragraph", section: "A", text: small(n, len) })),
      );
      const chunks = chunkExtracted({ sourceId: "S", extracted });
      assert.deepEqual(
        chunks.map((c) => c.text),
        lens.map((len, n) => small(n, len)),
      );
    });

    it("keeps ids stable and different from the previous chunker's", () => {
      const specs: Spec[] = [
        { kind: "paragraph", section: "A", text: small(1) },
        { kind: "paragraph", section: "A", text: small(2) },
      ];
      const a = chunkExtracted({ sourceId: "S", extracted: extractedOf(specs) });
      const b = chunkExtracted({ sourceId: "S", extracted: extractedOf(specs) });
      assert.equal(a[0]?.chunkId, b[0]?.chunkId);
      const extracted = extractedOf(specs);
      const old = `chunk:${createHash("sha256")
        .update(`S\n${extracted.textHash}\n0\n${a[0]?.end}\nchunks@1`)
        .digest("hex")
        .slice(0, 32)}`;
      assert.notEqual(a[0]?.chunkId, old);
    });
  });
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ASSET_MEDIA_TYPE, extractTextWith } from "@gentle-science/library";
import {
  PDF_LAYOUT_EXTRACTOR_ID,
  PDF_LAYOUT_FORMAT,
  type PdfLayout,
  parsePdfLayout,
  pdfLayoutExtractor,
  registerPdfLayoutExtractor,
  serializePdfLayout,
} from "./lowfi-layout.js";

const region = (page: number, x: number, y: number, width: number, height: number) => ({
  page,
  x,
  y,
  width,
  height,
});

const layout: PdfLayout = {
  format: PDF_LAYOUT_FORMAT,
  reader: "lowfi-reader@1",
  members: { pdfjs: "6.4.299", liteparse: "2.17.0" },
  degraded: [],
  notServed: ["formulas", "references"],
  pages: [
    {
      page: 1,
      width: 612,
      height: 792,
      blocks: [
        {
          kind: "heading",
          section: "1 Method",
          text: "1 Method",
          source: "pdfjs",
          confidence: "high",
          regions: [region(1, 72, 80, 100, 14)],
        },
        {
          kind: "paragraph",
          section: "1 Method",
          text: "We ran the turbine at three wind speeds.",
          source: "pdfjs",
          confidence: "low",
          regions: [region(1, 72, 100, 400, 30)],
          layout: { source: "liteparse", kind: "paragraph", regions: [region(1, 70, 98, 404, 34)] },
        },
        {
          kind: "table",
          section: "1 Method",
          caption: "Table 1. Thrust by wind speed",
          cells: [
            ["Speed", "Thrust"],
            ["8", "410"],
          ],
          source: "liteparse",
          confidence: "high",
          regions: [region(1, 72, 200, 300, 60)],
        },
      ],
    },
    {
      page: 2,
      blocks: [
        {
          kind: "figure",
          section: "2 Results",
          text: "Figure 1. The rotor wake",
          source: "pdfjs",
          confidence: "low",
          regions: [region(2, 72, 90, 200, 100), region(2, 280, 90, 100, 100)],
        },
        {
          kind: "paragraph",
          section: "2 Results",
          text: "   ",
          source: "pdfjs",
          confidence: "low",
          regions: [],
        },
      ],
    },
  ],
  images: [{ page: 2, region: region(2, 10, 10, 20, 20), source: "pdfjs", confidence: "low" }],
};

const stored = serializePdfLayout(layout);

describe("pdfLayoutExtractor", () => {
  it("has the id stored with the text assets it makes", () => {
    assert.equal(PDF_LAYOUT_EXTRACTOR_ID, "pdf-layout-json@1");
    assert.equal(pdfLayoutExtractor.id, PDF_LAYOUT_EXTRACTOR_ID);
  });

  it("reproduces the blocks of a stored layout, with offsets, pages and regions", () => {
    const result = pdfLayoutExtractor.extract(stored);
    assert.ok(!(result instanceof Promise) && "text" in result);
    const { text, blocks } = result;
    assert.deepEqual(
      blocks.map((b) => [b.kind, b.pages]),
      [
        ["heading", [1]],
        ["paragraph", [1]],
        ["table", [1]],
        ["figure", [2]],
      ],
      "a block with no text is left out",
    );
    for (const b of blocks) assert.equal(text.slice(b.start, b.end), b.text);
    assert.equal(blocks[1]?.section, "1 Method");
    assert.deepEqual(blocks[1]?.regions, [region(1, 72, 100, 400, 30)]);
    assert.equal(
      blocks[2]?.text,
      "Table 1. Thrust by wind speed\nSpeed\tThrust\n8\t410",
      "a table is its caption, then rows joined with tabs and newlines",
    );
    assert.equal(blocks[3]?.text, "Figure 1. The rotor wake", "a figure carries its caption text");
    assert.deepEqual(blocks[3]?.regions, [
      region(2, 72, 90, 200, 100),
      region(2, 280, 90, 100, 100),
    ]);
    assert.equal(text, blocks.map((b) => b.text).join("\n\n"));
  });

  it("parses what it serialised, nothing added and nothing lost", () => {
    const parsed = parsePdfLayout(stored);
    assert.ok("layout" in parsed);
    assert.deepEqual(parsed.layout, layout);
  });

  it("is deterministic: the same bytes give the same blocks, and the same layout the same bytes", () => {
    assert.deepEqual(pdfLayoutExtractor.extract(stored), pdfLayoutExtractor.extract(stored));
    assert.ok(serializePdfLayout(layout).equals(stored));
  });

  it("is registered by id for its media type, so a stored text can be reproduced", () => {
    const undo = registerPdfLayoutExtractor();
    try {
      const read = extractTextWith(PDF_LAYOUT_EXTRACTOR_ID, ASSET_MEDIA_TYPE.pdfLayout, stored);
      assert.equal(read.status, "extracted");
      assert.equal(read.status === "extracted" && read.extractor, PDF_LAYOUT_EXTRACTOR_ID);
      const wrong = extractTextWith(PDF_LAYOUT_EXTRACTOR_ID, ASSET_MEDIA_TYPE.pdf, stored);
      assert.equal(wrong.status, "not_extracted");
    } finally {
      undo();
    }
    assert.equal(
      extractTextWith(PDF_LAYOUT_EXTRACTOR_ID, ASSET_MEDIA_TYPE.pdfLayout, stored).status,
      "not_extracted",
    );
  });

  it("reproduces the text with both PDF engines made unloadable", () => {
    const here = fileURLToPath(new URL("./lowfi-layout.js", import.meta.url));
    const hooks = `data:text/javascript,${encodeURIComponent(
      `export async function resolve(s, c, next) {
         if (/pdfjs-dist|liteparse/.test(s)) throw new Error("poisoned: " + s);
         return next(s, c);
       }`,
    )}`;
    const script = `
      import { register } from "node:module";
      register(${JSON.stringify(hooks)});
      for (const name of ["pdfjs-dist/legacy/build/pdf.mjs", "@llamaindex/liteparse"])
        await import(name).then(() => { throw new Error("not poisoned: " + name); }, () => {});
      const { pdfLayoutExtractor } = await import(${JSON.stringify(`file://${here}`)});
      const out = pdfLayoutExtractor.extract(Buffer.from(process.env.LAYOUT, "utf8"));
      process.stdout.write(JSON.stringify(out));
    `;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...process.env, LAYOUT: stored.toString("utf8") },
      encoding: "utf8",
    });
    assert.deepEqual(
      JSON.parse(out),
      JSON.parse(JSON.stringify(pdfLayoutExtractor.extract(stored))),
    );
  });

  it("gives a reason for a corrupt or foreign raw JSON", () => {
    const reason = (data: string) => {
      const out = pdfLayoutExtractor.extract(Buffer.from(data, "utf8"));
      assert.ok(
        !(out instanceof Promise) && "reason" in out,
        `expected a reason for ${data.slice(0, 40)}`,
      );
      return out.reason;
    };
    assert.match(reason("{not json"), /not valid JSON/);
    assert.match(reason("[]"), /not a JSON object/);
    assert.match(
      reason(JSON.stringify({ ...layout, format: "pdf-layout@2" })),
      /unsupported layout format/,
    );
    assert.match(reason(JSON.stringify({ ...layout, pages: "x" })), /no pages/);
    const bad = (block: object) =>
      reason(JSON.stringify({ ...layout, pages: [{ page: 1, blocks: [block] }] }));
    const ok = layout.pages[0]?.blocks[1] as object;
    assert.match(bad({ ...ok, confidence: "medium" }), /confidence/);
    assert.match(
      bad({ ...ok, regions: [{ page: 0, x: 1, y: 1, width: 1, height: 1 }] }),
      /malformed region/,
    );
    assert.match(bad({ ...ok, text: 3 }), /text is missing/);
    assert.match(
      bad({
        kind: "table",
        section: "",
        source: "x",
        confidence: "low",
        regions: [],
        caption: "c",
        cells: [[1]],
      }),
      /cells/,
    );
    assert.match(
      reason(JSON.stringify({ ...layout, pages: [{ page: 1, blocks: [] }] })),
      /holds no text/,
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ASSET_MEDIA_TYPE } from "@kinquiria/library";
import { type PdfLayout, parsePdfLayout, pdfLayoutExtractor } from "./lowfi-layout.js";
import {
  drawnParts,
  type LiteBlock,
  type LiteLoader,
  type LiteResult,
  LowFidelityProvider,
} from "./lowfi-provider.js";

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly text: string;
}
interface Drawn {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A hand-written one-page PDF: lines of text, and 1×1 gray images stretched over boxes. */
function pdf(texts: readonly Placed[], images: readonly Drawn[] = []): Buffer {
  const content = [
    ...texts.map(
      (p) => `BT /F1 12 Tf ${p.x} ${p.y} Td (${p.text.replace(/[()\\]/g, "\\$&")}) Tj ET`,
    ),
    ...images.map((im) => `q ${im.width} 0 0 ${im.height} ${im.x} ${im.y} cm /Im1 Do Q`),
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> /XObject << /Im1 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nA\nendstream",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

const body = (top: number, from: number): Placed[] =>
  [0, 1, 2].map((i) => ({
    x: 72,
    y: top - i * 14,
    text: `Body line ${from + i} of the running text of the paper`,
  }));

/** The paper: a paragraph, a table caption with its table below it, a figure above its caption, a stray image. */
const paper = pdf(
  [
    ...body(740, 1),
    { x: 72, y: 600, text: "Table 1. Results of the run" },
    ...body(560, 4),
    { x: 72, y: 380, text: "Figure 1. A schematic of the rig" },
    ...body(300, 7),
  ],
  [
    { x: 72, y: 400, width: 200, height: 100 },
    { x: 72, y: 100, width: 40, height: 40 },
  ],
);

// pdf.js's caption block lies at the top-left y of 792 - 600 - 9.6 = 182.4 .. 194.4; the fake table is just under it.
const tableBox = { x: 72, y: 196, width: 250, height: 60 };
const liteTable: LiteBlock = {
  kind: "table",
  header: [{ text: "Run" }, { text: "Thrust" }],
  rows: [
    [{ text: "1" }, { text: "410" }],
    [{ text: "2" }, { text: "455" }],
  ],
  bbox: tableBox,
};

const fake =
  (pages: LiteResult["pages"], version = "9.9.9"): LiteLoader =>
  async () => ({ version, parse: async () => ({ pages }) });

const layoutOf = (raw: { bytes: Buffer }): PdfLayout => {
  const parsed = parsePdfLayout(raw.bytes);
  assert.ok("layout" in parsed, "reason" in parsed ? parsed.reason : "");
  return parsed.layout;
};

async function read(provider: LowFidelityProvider, data = paper) {
  const result = await provider.structure(data);
  assert.equal(result.status, "ok", result.status === "ok" ? "" : result.detail);
  assert.ok(result.status === "ok");
  return { raw: result.raw, layout: layoutOf(result.raw) };
}

const blocksOf = (layout: PdfLayout) => layout.pages.flatMap((p) => p.blocks);

describe("LowFidelityProvider", () => {
  it("is the lowfi provider and serves neither the header nor the references", async () => {
    const provider = new LowFidelityProvider({ liteparse: fake([]) });
    assert.equal(provider.id, "lowfi");
    assert.deepEqual(await provider.header?.(paper), { status: "unsupported" });
    assert.deepEqual(await provider.references?.(paper), { status: "unsupported" });
  });

  it("takes tables with their cells and regions from liteparse and the text from pdf.js", async () => {
    const { raw, layout } = await read(
      new LowFidelityProvider({ liteparse: fake([{ pageNum: 1, blocks: [liteTable] }]) }),
    );
    assert.equal(raw.mediaType, ASSET_MEDIA_TYPE.pdfLayout);
    assert.match(raw.extractor, /^lowfi-reader@2\+pdfjs-\d[\w.]*\+liteparse-9\.9\.9$/);
    assert.deepEqual(layout.members.liteparse, "9.9.9");
    assert.deepEqual(layout.degraded, []);
    assert.deepEqual(layout.notServed, ["formulas", "references"]);

    const blocks = blocksOf(layout);
    const table = blocks.find((b) => b.kind === "table");
    assert.ok(table);
    assert.deepEqual(table.cells, [
      ["Run", "Thrust"],
      ["1", "410"],
      ["2", "455"],
    ]);
    assert.equal(table.source, "liteparse");
    assert.equal(table.confidence, "high", "a table with its caption in reach is high confidence");
    assert.equal(table.caption, "Table 1. Results of the run");
    assert.deepEqual(table.regions, [{ page: 1, ...tableBox }]);
    assert.equal(
      blocks.filter((b) => b.text?.startsWith("Table 1.")).length,
      0,
      "the caption is not said twice",
    );

    const paragraphs = blocks.filter((b) => b.kind === "paragraph");
    assert.ok(paragraphs.length >= 3);
    assert.ok(paragraphs.every((b) => b.source === "pdfjs"));
    assert.match(paragraphs[0]?.text ?? "", /^Body line 1 of the running text/);
  });

  it("keeps an image with a Figure caption nearby as a figure and drops the other to a low-confidence image", async () => {
    const { layout } = await read(
      new LowFidelityProvider({ liteparse: fake([{ pageNum: 1, blocks: [] }]) }),
    );
    const figures = blocksOf(layout).filter((b) => b.kind === "figure");
    assert.equal(figures.length, 1);
    assert.equal(figures[0]?.text, "Figure 1. A schematic of the rig");
    assert.equal(figures[0]?.source, "pdfjs");
    const region = figures[0]?.regions[0];
    assert.ok(region && Math.abs(region.x - 72) < 1 && Math.abs(region.width - 200) < 1);
    assert.ok(
      Math.abs(region.y - 292) < 1 && Math.abs(region.height - 100) < 1,
      JSON.stringify(region),
    );
    assert.equal(layout.images.length, 1);
    assert.equal(layout.images[0]?.confidence, "low");
    assert.ok(Math.abs((layout.images[0]?.region.width ?? 0) - 40) < 1);
  });

  it("raises a figure's confidence when liteparse sees the same picture, and a block's when its layout agrees", async () => {
    const figureBox = { x: 72, y: 292, width: 200, height: 100 };
    const first = {
      kind: "paragraph",
      text: "Body line 1",
      bbox: { x: 72, y: 40, width: 330, height: 40 },
    };
    const { layout } = await read(
      new LowFidelityProvider({
        liteparse: fake([{ pageNum: 1, blocks: [first, { kind: "figure", bbox: figureBox }] }]),
      }),
    );
    const blocks = blocksOf(layout);
    assert.equal(blocks.find((b) => b.kind === "figure")?.confidence, "high");
    const agreed = blocks.find((b) => b.layout);
    assert.equal(agreed?.confidence, "high");
    assert.equal(agreed?.layout?.source, "liteparse");
    assert.equal(agreed?.layout?.kind, "paragraph");
    assert.equal(blocks.find((b) => !b.layout && b.kind === "paragraph")?.confidence, "low");
  });

  it("keeps a table with no caption in reach at the end of its page, low confidence", async () => {
    const loose: LiteBlock = { ...liteTable, bbox: { x: 72, y: 700, width: 250, height: 30 } };
    const { layout } = await read(
      new LowFidelityProvider({ liteparse: fake([{ pageNum: 1, blocks: [loose] }]) }),
    );
    const last = layout.pages[0]?.blocks.at(-1);
    assert.equal(last?.kind, "table");
    assert.equal(last?.confidence, "low");
    assert.equal(last?.caption, "");
  });

  it("deduplicates tables that lie on the same place", async () => {
    const { layout } = await read(
      new LowFidelityProvider({
        liteparse: fake([{ pageNum: 1, blocks: [liteTable, liteTable] }]),
      }),
    );
    assert.equal(blocksOf(layout).filter((b) => b.kind === "table").length, 1);
  });

  it("answers with the pdf.js part alone when liteparse cannot load, and says what is degraded", async () => {
    const provider = new LowFidelityProvider({ liteparse: async () => undefined });
    const { raw, layout } = await read(provider);
    assert.match(raw.extractor, /^lowfi-reader@2\+pdfjs-\d[\w.]*$/);
    assert.deepEqual(layout.degraded, ["tables", "regions"]);
    assert.equal(layout.members.liteparse, null);
    assert.equal(blocksOf(layout).filter((b) => b.kind === "table").length, 0);
    assert.ok(blocksOf(layout).every((b) => b.confidence === "low" || b.kind === "figure"));
    assert.equal(
      blocksOf(layout).filter((b) => b.kind === "figure").length,
      1,
      "figures still come from the images",
    );
    const availability = await provider.availability();
    assert.equal(availability.status, "available");
    assert.match(availability.detail ?? "", /pdfjs-\d.*liteparse is missing/);
    // and the stored result still reads
    const text = pdfLayoutExtractor.extract(raw.bytes);
    assert.ok(!(text instanceof Promise) && "text" in text);
    assert.match(text.text, /Table 1\. Results of the run/);
  });

  it("answers with the pdf.js part alone when the liteparse loader itself throws (import or platform package)", async () => {
    const throwing: LiteLoader = async () => {
      throw new Error("Cannot find module '@llamaindex/liteparse-linux-x64-gnu'");
    };
    const provider = new LowFidelityProvider({ liteparse: throwing });
    const { raw, layout } = await read(provider);
    assert.match(raw.extractor, /^lowfi-reader@2\+pdfjs-\d[\w.]*$/);
    assert.deepEqual(layout.degraded, ["tables", "regions"]);
    assert.equal(layout.members.liteparse, null);
    assert.deepEqual(layout.notServed, ["formulas", "references"]);
    const availability = await provider.availability();
    assert.equal(availability.status, "available");
    assert.match(availability.detail ?? "", /liteparse is missing/);
  });

  it("degrades the same way when liteparse fails on a document", async () => {
    const failing: LiteLoader = async () => ({
      version: "9.9.9",
      parse: async () => {
        throw new Error("native addon crashed");
      },
    });
    const { layout } = await read(new LowFidelityProvider({ liteparse: failing }));
    assert.deepEqual(layout.degraded, ["tables", "regions"]);
    assert.equal(layout.members.liteparse, null);
  });

  it("reports the members it has in availability", async () => {
    const availability = await new LowFidelityProvider({ liteparse: fake([]) }).availability();
    assert.match(availability.detail ?? "", /pdfjs-\d[\w.]*, liteparse-9\.9\.9/);
  });

  it("produces the same bytes for the same input", async () => {
    const make = () =>
      new LowFidelityProvider({ liteparse: fake([{ pageNum: 1, blocks: [liteTable] }]) });
    const [a, b] = [await read(make()), await read(make())];
    assert.ok(a.raw.bytes.equals(b.raw.bytes));
  });

  it("gives offsets and regions that agree once read back", async () => {
    const { raw } = await read(
      new LowFidelityProvider({ liteparse: fake([{ pageNum: 1, blocks: [liteTable] }]) }),
    );
    const out = pdfLayoutExtractor.extract(raw.bytes);
    assert.ok(!(out instanceof Promise) && "text" in out);
    for (const b of out.blocks) {
      assert.equal(out.text.slice(b.start, b.end), b.text);
      for (const r of b.regions ?? []) {
        assert.equal(r.page, 1);
        assert.ok(r.width >= 0 && r.height >= 0);
      }
    }
    const table = out.blocks.find((b) => b.kind === "table");
    assert.equal(table?.text, "Table 1. Results of the run\nRun\tThrust\n1\t410\n2\t455");
  });

  it("fails on bytes that are not a readable PDF", async () => {
    const result = await new LowFidelityProvider({ liteparse: fake([]) }).structure(
      Buffer.from("not a pdf"),
    );
    assert.equal(result.status, "failed");
  });
});

it("the lines of a chart are one drawing; a rule, a fraction and the frame of the page are none", () => {
  const at = (x: number, y: number, width: number, height: number) => ({
    page: 1,
    x,
    y,
    width,
    height,
  });
  const page = { width: 595, height: 842 };
  const chart = [at(90, 160, 400, 260), at(86, 200, 4, 0), at(120, 300, 6, 6)];
  assert.deepEqual(
    drawnParts([at(0, 0, 595, 842), at(60, 100, 450, 0), at(300, 600, 20, 0), ...chart], page),
    [at(86, 160, 404, 260)],
  );
  // Two pieces that only a third one brings together.
  assert.deepEqual(drawnParts([at(0, 0, 50, 50), at(90, 0, 50, 50), at(55, 20, 30, 1)], page), [
    at(0, 0, 140, 50),
  ]);
});

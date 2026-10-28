// lowfi: the bundled low-fidelity layout provider (packages/harness/src/lowfi-provider.ts, ADR-0032 decision 6) run for
// real: pdfjs-dist + @llamaindex/liteparse behind its router and caption filter. Unlike `ensemble*`, which read the
// cached outputs of their members, this adapter runs the engines through the product code, then reads the STORED raw
// output (`pdf-layout@1`) back with the product parser, so the numbers describe what the library would keep.
// `lowfi-pdfjs-only.mjs` is the same with liteparse made unloadable: the degraded answer a platform without the native addon gets.
// Needs the built `packages/harness/dist`. `seconds` is the wall time of `structure(pdf)` (both members and the router).
//   - blocks:   the layout's blocks in page order; a table block's text is its caption plus tab/newline rows, as the extractor builds it
//   - tables:   the layout's table blocks (cells, region); figures: one entry per image region of a figure block
//   - images:   embedded pictures with no `Fig. N` caption in reach (low confidence, not figures)
//   - degraded: purposes a missing member left unserved
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "packages", "harness", "dist");
const { lowFidelityProvider } = await import(join(dist, "index.js"));
const { parsePdfLayout, tableText } = await import(join(dist, "lowfi-layout.js"));

const numbered = /^\d{1,2}(\.\d{1,2})*\.?\s+\p{Lu}/u;

/** An adapter over one provider instance: `lowfi` uses the packaged one, `lowfi-pdfjs-only` one whose liteparse cannot load. */
export const makeLowfi = (id, provider) => ({
  id,
  version: "lowfi-reader@1",
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const result = await provider.structure(readFileSync(pdfPath));
    const seconds = (performance.now() - t0) / 1000;
    if (result.status !== "ok") throw new Error(`lowfi: ${result.status}: ${result.detail}`);
    const parsed = parsePdfLayout(result.raw.bytes);
    if ("reason" in parsed) throw new Error(`lowfi: unreadable raw output: ${parsed.reason}`);
    const { layout } = parsed;
    const blocks = [], tables = [], figures = [], headings = [];
    for (const pg of layout.pages) {
      for (const b of pg.blocks) {
        const provenance = { source: b.source, confidence: b.confidence };
        const region = b.regions[0];
        if (b.kind === "table") {
          const text = tableText(b.caption ?? "", b.cells ?? []);
          const cells = (b.cells ?? []).flat().filter((c) => c.trim());
          tables.push({ page: pg.page, rows: (b.cells ?? []).length, cols: Math.max(0, ...(b.cells ?? []).map((r) => r.length)), ...(cells.length ? { cellTexts: cells } : {}), ...(region ? { region } : {}), ...provenance });
          if (text.trim()) blocks.push({ kind: "table", text, page: pg.page, ...(region ? { region } : {}), ...provenance });
        } else {
          const text = (b.text ?? "").trim();
          if (!text) continue;
          if (b.kind === "figure") for (const r of b.regions) figures.push({ page: pg.page, region: r, ...provenance });
          blocks.push({ kind: b.kind, text, page: pg.page, ...(region ? { region } : {}), ...provenance });
          if (b.kind === "heading") headings.push({ text, ...(numbered.test(text) ? { level: text.match(/^[\d.]+/)[0].replace(/\.$/, "").split(".").length } : {}), page: pg.page });
        }
      }
    }
    return {
      engine: id, engineVersion: result.raw.extractor, sourceId, seconds,
      pages: layout.pages.at(-1)?.page ?? 1,
      blocks, tables, figures, formulas: [], headings,
      images: layout.images.map((i) => ({ region: i.region, source: i.source, confidence: "low" })),
      degraded: [...layout.degraded],
      notes: { rawBytes: result.raw.bytes.length, members: layout.members },
    };
  },
});

export default makeLowfi("lowfi", lowFidelityProvider);

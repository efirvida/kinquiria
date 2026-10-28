// @llamaindex/liteparse 2.17.0 (Apache-2.0), library API with OCR off and `extractBlocks`: its classified layout
// blocks (heading, paragraph, list_item, table with cell boxes, figure, ...) in reading order, each with a box
// in the top-left, 72-dpi viewport space of the page (the CropBox; it matched pdfinfo's CropBox size on the
// papers checked), so no flip is needed. It has no caption kind: captions come as paragraphs and are
// re-labelled `caption` here by the same `Table N` / `Fig. N` test the other adapters use.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { LiteParse } = await import("@llamaindex/liteparse");
const VERSION = createRequire(import.meta.url)("@llamaindex/liteparse/package.json").version;
const CAPTION = /^(fig(ure)?\.?|table)\s*[A-Z]?\.?\d+/i;
const union = (boxes, page) => {
  const bs = boxes.filter(Boolean);
  if (!bs.length) return undefined;
  const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
  return { page, x: x0, y: y0, width: Math.max(...bs.map((b) => b.x + b.width)) - x0, height: Math.max(...bs.map((b) => b.y + b.height)) - y0 };
};
const region = (bbox, page) => (bbox ? { page, x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height } : undefined);

export default {
  id: "liteparse",
  version: VERSION,
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const parser = new LiteParse({ ocrEnabled: false, extractBlocks: true, outputFormat: "json" });
    try {
      const result = await parser.parse(readFileSync(pdfPath));
      const blocks = [], tables = [], figures = [], headings = [];
      const notes = { gridFallback: 0 };
      for (const pg of result.pages) {
        const page = pg.pageNum;
        for (const b of pg.blocks ?? []) {
          const reg = region(b.bbox, page);
          const put = (kind, text) => text.trim() && blocks.push({ kind, text: text.trim(), page, ...(reg ? { region: reg } : {}) });
          if (b.kind === "heading") {
            if (b.text?.trim()) { put("heading", b.text); headings.push({ text: b.text.trim(), ...(b.level ? { level: b.level } : {}), page }); }
          } else if (b.kind === "paragraph") put(CAPTION.test((b.text ?? "").trim()) ? "caption" : "paragraph", b.text ?? "");
          else if (b.kind === "list_item") put("list_item", `${b.marker ?? ""} ${b.text ?? ""}`.trim());
          else if (b.kind === "code") put("other", (b.lines ?? [b.text ?? ""]).join("\n"));
          else if (b.kind === "grid_fallback") { notes.gridFallback += 1; put("other", (b.lines ?? []).join("\n")); }
          else if (b.kind === "table") {
            const rows = [...(b.header?.length ? [b.header] : []), ...(b.rows ?? [])];
            const treg = reg ?? union(rows.flat().map((c) => c.bbox), page);
            const text = rows.map((r) => r.map((c) => c.text).join("\t")).join("\n");
            const cells = rows.flat().map((c) => c.text).filter((t) => t.trim());
            tables.push({ page, rows: rows.length, cols: Math.max(0, ...rows.map((r) => r.length)), ...(cells.length ? { cellTexts: cells } : {}), ...(treg ? { region: treg } : {}) });
            if (text.trim()) blocks.push({ kind: "table", text, page, ...(treg ? { region: treg } : {}) });
          } else if (b.kind === "figure") figures.push({ page, ...(reg ? { region: reg } : {}) });
          // `rule` (a ruled line) carries no content
        }
      }
      return { engine: "liteparse", engineVersion: VERSION, sourceId, seconds: (performance.now() - t0) / 1000, pages: result.totalPages ?? result.pages.length, blocks, tables, figures, formulas: [], headings, notes };
    } finally {
      parser.close?.();
    }
  },
};

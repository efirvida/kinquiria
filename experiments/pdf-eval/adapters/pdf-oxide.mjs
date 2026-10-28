// pdf_oxide through its WASM build. Blocks come from the page markdown (headings from `#` lines);
// regions are not reported for markdown, so each block is aligned to the page's text spans (adapter
// heuristic: normalised text matched in reading order) and takes the union of the spans' boxes.
// Boxes are BOTTOM-LEFT: flipped with the CropBox height.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { flipBottomLeft } from "../schema.mjs";

const require = createRequire(import.meta.url);
const { WasmPdfDocument } = require("pdf-oxide-wasm");
const VERSION = require("pdf-oxide-wasm/package.json").version;

/** wasm-bindgen returns Maps for objects. */
const plain = (v) => (v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, plain(x)])) : Array.isArray(v) ? v.map(plain) : v);
const squash = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const clean = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*+/g, "").replace(/\s+/g, " ").trim();
const CAPTION = /^(fig(ure)?\.?|table)\s*[A-Z]?\.?\d+/i;

function classify(raw) {
  const heading = /^(#{1,6})\s+(.*)$/s.exec(raw);
  if (heading) return { kind: "heading", text: clean(heading[2]), level: heading[1].length };
  if (/^\|/.test(raw)) return { kind: "table", text: raw.split("\n").filter((l) => !/^\|[\s:|-]+\|?$/.test(l)).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()).join("\t")).join("\n") };
  if (/^!\[/.test(raw)) return { kind: "figure", text: clean(raw) };
  const text = clean(raw);
  if (/^([-•]|\d+[.)])\s/.test(text) && raw.split("\n").length === 1 && text.length < 200) return { kind: "list_item", text };
  return { kind: CAPTION.test(text) ? "caption" : "paragraph", text };
}

/** Per page: spans in extraction order as one squashed stream, with a map from stream offset to span. */
function spanStream(spans) {
  let stream = "";
  const owner = [];
  spans.forEach((s, i) => {
    const q = squash(s.text ?? "");
    stream += q;
    for (let k = 0; k < q.length; k++) owner.push(i);
  });
  return { stream, owner };
}

function alignRegion(text, { stream, owner }, spans, cursor, page, pageHeight, origin) {
  const q = squash(text);
  if (q.length < 3) return { cursor };
  const probe = q.slice(0, Math.min(24, q.length));
  let at = stream.indexOf(probe, cursor);
  if (at < 0) at = stream.indexOf(probe);
  if (at < 0) return { cursor };
  const last = Math.min(at + q.length, stream.length) - 1;
  const used = new Set();
  for (let k = at; k <= last; k++) used.add(owner[k]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of used) {
    const b = spans[i].bbox;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  return { cursor: last + 1, region: flipBottomLeft({ page, x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, pageHeight, origin) };
}

export default {
  id: "pdf-oxide",
  version: VERSION,
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const doc = new WasmPdfDocument(new Uint8Array(readFileSync(pdfPath)));
    try {
      const pages = doc.pageCount();
      const blocks = [], tables = [], figures = [], headings = [];
      for (let p = 0; p < pages; p++) {
        const page = p + 1;
        const crop = plain(doc.pageCropBox(p) ?? doc.pageMediaBox(p)); // [x0, y0, x1, y1] in user space
        const pageHeight = crop[3] - crop[1];
        const origin = { x: crop[0], y: crop[1] };
        const spans = plain(doc.extractSpans(p));
        const stream = spanStream(spans);
        let cursor = 0;
        for (const raw of doc.toMarkdown(p, true, false, false).split(/\n{2,}/).map((s) => s.trim()).filter(Boolean)) {
          const c = classify(raw);
          if (!c.text) continue;
          const aligned = alignRegion(c.text, stream, spans, cursor, page, pageHeight, origin);
          cursor = aligned.cursor;
          blocks.push({ kind: c.kind, text: c.text, page, ...(aligned.region ? { region: aligned.region } : {}) });
          if (c.kind === "heading") headings.push({ text: c.text, level: c.level, page });
        }
        for (const t of plain(doc.extractTables(p))) {
          tables.push({ page, rows: t.row_count, cols: t.col_count, cellTexts: t.rows.flatMap((r) => r.cells.map((c) => c.text)), region: flipBottomLeft({ page, ...t.bbox }, pageHeight, origin) });
        }
        for (const im of plain(doc.extractImages(p))) figures.push({ page, region: flipBottomLeft({ page, ...im.bbox }, pageHeight, origin) });
      }
      return { engine: "pdf-oxide", engineVersion: VERSION, sourceId, seconds: (performance.now() - t0) / 1000, pages, blocks, tables, figures, formulas: [], headings };
    } finally {
      doc.free();
    }
  },
};

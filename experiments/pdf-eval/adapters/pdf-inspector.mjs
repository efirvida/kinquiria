// @firecrawl/pdf-inspector 1.25.2 (MIT, napi binding of the Rust crate). Its output is page markdown
// (`extractPagesMarkdown`: headings as `#` lines, tables as pipe rows, some headings only as `**1. Title**` /
// `*1.1. Title*` run-ins), page classification (`classifyPdf`), and positioned text items
// (`extractTextWithPositions`, lower-left origin relative to the visible page box, y = baseline, height = font
// size). The markdown has NO boxes, so block and table regions come from aligning block text to the page's
// items (adapter heuristic, regions left absent when no match); figures are the items with itemType "Image".
// Markdown is split by line; a line that starts with a space continues the previous block.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { flipBottomLeft, pdfPages } from "../schema.mjs";

const inspector = await import("@firecrawl/pdf-inspector");
const VERSION = createRequire(import.meta.url)("@firecrawl/pdf-inspector/package.json").version;
const CAPTION = /^(fig(ure)?\.?|table)\s*[A-Z]?\.?\d+/i;
const NUMBERED_RUN_IN = /^(\*{1,2})(\d{1,2}(?:\.\d{1,2})*\.?\s[^*]{1,150}?)\1\s*(.*)$/s;
const squash = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const unmark = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*+/g, "").replace(/\s+/g, " ").trim();

function aligner(items) {
  let stream = "";
  const owner = [];
  items.forEach((it, i) => { const q = squash(it.text); stream += q; for (let k = 0; k < q.length; k++) owner.push(i); });
  return (text, cursor) => {
    const q = squash(text);
    if (q.length < 3) return { cursor };
    const probe = q.slice(0, Math.min(24, q.length));
    let at = stream.indexOf(probe, cursor);
    if (at < 0) at = stream.indexOf(probe);
    if (at < 0) return { cursor };
    const last = Math.min(at + q.length, stream.length) - 1;
    const used = [...new Set(owner.slice(at, last + 1))].map((i) => items[i].box);
    const x0 = Math.min(...used.map((b) => b.x)), y0 = Math.min(...used.map((b) => b.y));
    return { cursor: last + 1, region: { page: used[0].page, x: x0, y: y0, width: Math.max(...used.map((b) => b.x + b.width)) - x0, height: Math.max(...used.map((b) => b.y + b.height)) - y0 } };
  };
}

export default {
  id: "pdf-inspector",
  version: VERSION,
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const bytes = readFileSync(pdfPath);
    const sizes = pdfPages(pdfPath);
    const markdown = inspector.extractPagesMarkdown(bytes);
    const cls = inspector.classifyPdf(bytes);
    const items = inspector.extractTextWithPositions(bytes);
    const byPage = new Map();
    const figures = [];
    for (const it of items) {
      const H = sizes[it.page - 1]?.height;
      if (H === undefined) continue;
      const box = flipBottomLeft({ page: it.page, x: it.x, y: it.y, width: it.width, height: it.height }, H);
      if (it.itemType === "Image") { figures.push({ page: it.page, region: box }); continue; }
      if (it.itemType !== undefined && it.itemType !== "Text") continue;
      if (!byPage.has(it.page)) byPage.set(it.page, []);
      byPage.get(it.page).push({ text: it.text, box });
    }
    const blocks = [], tables = [], headings = [];
    for (const pg of markdown.pages) {
      const page = pg.page + 1;
      const align = aligner(byPage.get(page) ?? []);
      let cursor = 0;
      const put = (kind, text, extra = {}) => {
        if (!text) return;
        const a = align(text, cursor);
        cursor = a.cursor;
        const block = { kind, text, page, ...(a.region ? { region: a.region } : {}), ...extra };
        blocks.push(block);
        return block;
      };
      const heading = (text, level) => { if (put("heading", text)) headings.push({ text, ...(level ? { level } : {}), page }); };
      const lines = pg.markdown.split("\n");
      let tableRows = [];
      let last = null; // the last prose block, for continuation lines
      const flushTable = () => {
        if (!tableRows.length) return;
        const rows = tableRows.map((r) => r.replace(/^\||\|$/g, "").split("|").map((c) => unmark(c)));
        const text = rows.map((r) => r.join("\t")).join("\n");
        const block = put("table", text);
        tables.push({ page, rows: rows.length, cols: Math.max(...rows.map((r) => r.length)), cellTexts: rows.flat().filter(Boolean), ...(block?.region ? { region: block.region } : {}) });
        tableRows = [];
        last = null;
      };
      for (const raw of lines) {
        if (/^\|/.test(raw)) { if (!/^\|[\s:|-]+\|?\s*$/.test(raw)) tableRows.push(raw.trim()); continue; }
        flushTable();
        if (!raw.trim()) { last = null; continue; }
        if (/^\s/.test(raw) && last) { last.text = `${last.text} ${unmark(raw)}`; continue; }
        const h = /^(#{1,6})\s+(.*)$/.exec(raw);
        if (h) { heading(unmark(h[2]), h[1].length); last = null; continue; }
        const run = NUMBERED_RUN_IN.exec(raw.trim());
        if (run) {
          const title = unmark(run[2]);
          heading(title, title.match(/^[\d.]+/)[0].replace(/\.$/, "").split(".").length);
          if (run[3].trim()) last = put("paragraph", unmark(run[3])); else last = null;
          continue;
        }
        const text = unmark(raw);
        const li = /^\s*([-*•]|\d+[.)])\s/.test(raw) && text.length < 250;
        last = put(CAPTION.test(text) ? "caption" : li ? "list_item" : "paragraph", text);
      }
      flushTable();
    }
    return {
      engine: "pdf-inspector", engineVersion: VERSION, sourceId, seconds: (performance.now() - t0) / 1000, pages: sizes.length,
      blocks, tables, figures, formulas: [], headings,
      classification: { pdfType: cls.pdfType, pagesNeedingOcr: cls.pagesNeedingOcr, pagesWithTables: markdown.pagesWithTables, pagesWithColumns: markdown.pagesWithColumns },
    };
  },
};

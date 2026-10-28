// pdfjs-dist (Apache-2.0), legacy build, getTextContent only. pdf.js reports text items, not structure, so
// everything here is this adapter's heuristic on top of items: lines by baseline, columns by an x-gap in the
// page's text coverage, paragraphs by line spacing, headings by font size against the document's body size
// (plus short numbered standalone lines). Tables, figures and formulas are NOT detected (left empty).
// Font names are opaque ids in getTextContent, so bold is unknown (a numbered line followed by a line in another font id still counts as a heading). Item boxes are bottom-left in user space:
// flipped with the CropBox height and origin (page.view) through flipBottomLeft.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { flipBottomLeft } from "../schema.mjs";

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const VERSION = createRequire(import.meta.url)("pdfjs-dist/package.json").version;
const CAPTION = /^(fig(ure)?\.?|table)\s*[A-Z]?\.?\d+/i;
const NUMBERED = /^\d{1,2}(\.\d{1,2})*\.?\s+\p{Lu}/u;
const BULLET = /^([•▪●◦–-]|\(?[a-z0-9]{1,2}\))\s/u;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Items of one page as upright runs with a bottom-left box in CropBox coordinates; counts the rotated ones left out. */
function runsOf(content, view) {
  const runs = [];
  let rotated = 0;
  for (const it of content.items) {
    if (!it.str || !it.str.trim()) continue;
    const [a, b, , d, e, f] = it.transform;
    if (Math.abs(b) > 0.02 * Math.abs(a) || a === 0) { rotated += 1; continue; }
    const size = Math.abs(d);
    runs.push({ font: it.fontName, str: it.str, x: e - view[0], baseline: f - view[1], width: it.width, size });
  }
  return { runs, rotated };
}

/** A gutter between two columns, if the narrow runs leave a clear vertical gap near the middle of the page. */
function gutter(runs, pageWidth) {
  const narrow = runs.filter((r) => r.width < 0.5 * pageWidth);
  const cover = new Uint16Array(Math.ceil(pageWidth) + 1);
  const tolerance = Math.max(1, Math.floor(0.01 * narrow.length)); // a few centred runs (page number, label) may cross the gutter
  for (const r of narrow) for (let x = Math.max(0, Math.floor(r.x)); x <= Math.min(cover.length - 1, Math.ceil(r.x + r.width)); x++) cover[x] += 1;
  let best = null, start = null;
  for (let x = Math.floor(0.3 * pageWidth); x <= Math.ceil(0.7 * pageWidth); x++) {
    if (cover[x] <= tolerance && start === null) start = x;
    if ((cover[x] > tolerance || x === Math.ceil(0.7 * pageWidth)) && start !== null) {
      if (x - start >= 10 && (!best || x - start > best.len)) best = { len: x - start, at: (start + x) / 2 };
      start = null;
    }
  }
  if (!best) return null;
  const chars = (rs) => rs.reduce((n, r) => n + r.str.length, 0);
  const sideL = narrow.filter((r) => r.x + r.width / 2 < best.at), sideR = narrow.filter((r) => r.x + r.width / 2 >= best.at);
  const left = chars(sideL), right = chars(sideR);
  return Math.min(sideL.length, sideR.length) >= 3 && Math.min(left, right) >= 0.05 * (left + right) ? best.at : null;
}

/**
 * Reading order: a "slot" per run, `[key, column]`. Runs that cross the gutter are spanning lines; the runs
 * between two spanning lines form a band, read left column then right. Keys increase down the page.
 */
function order(runs, g) {
  if (g === null) return runs.map((r) => ({ ...r, group: "0:0" }));
  const crosses = (r) => r.x < g - 2 && r.x + r.width > g + 2;
  const spanning = runs.filter(crosses).map((r) => r.baseline);
  return runs.map((r) => {
    const above = spanning.filter((y) => y > r.baseline + 1).length;
    return { ...r, group: crosses(r) ? `${above * 2 + 1}:0` : `${above * 2}:${r.x + r.width / 2 < g ? 0 : 1}` };
  });
}

function toLines(runs) {
  const groups = new Map();
  for (const r of runs) { if (!groups.has(r.group)) groups.set(r.group, []); groups.get(r.group).push(r); }
  const keys = [...groups.keys()].sort((a, b) => { const [ka, ca] = a.split(":").map(Number), [kb, cb] = b.split(":").map(Number); return ka - kb || ca - cb; });
  const lines = [];
  for (const k of keys) {
    const rs = groups.get(k).sort((p, q) => q.baseline - p.baseline || p.x - q.x);
    let cur = [];
    const flush = () => {
      if (!cur.length) return;
      cur.sort((p, q) => p.x - q.x);
      let text = "";
      let end = null;
      for (const r of cur) {
        if (end !== null && r.x - end > 0.15 * r.size && !text.endsWith(" ") && !r.str.startsWith(" ")) text += " ";
        text += r.str;
        end = r.x + r.width;
      }
      lines.push({ firstFont: cur[0].font, lastFont: cur.at(-1).font, group: k, text: text.replace(/\s+/g, " ").trim(), x: Math.min(...cur.map((r) => r.x)), x1: Math.max(...cur.map((r) => r.x + r.width)), baseline: cur[0].baseline, size: median(cur.map((r) => r.size)), chars: text.length });
      cur = [];
    };
    for (const r of rs) {
      if (cur.length && Math.abs(cur[0].baseline - r.baseline) > 0.5 * Math.min(cur[0].size, r.size)) flush();
      cur.push(r);
    }
    flush();
  }
  return lines.filter((l) => l.text);
}

export default {
  id: "pdfjs",
  version: VERSION,
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdfPath)), verbosity: 0, useSystemFonts: false, isEvalSupported: false });
    const doc = await task.promise;
    try {
      const pages = [];
      let rotatedDropped = 0;
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const view = page.view; // CropBox in user space [x0, y0, x1, y1]
        const width = view[2] - view[0], height = view[3] - view[1];
        const { runs, rotated } = runsOf(await page.getTextContent(), view);
        rotatedDropped += rotated;
        pages.push({ page: p, width, height, view, lines: toLines(order(runs, gutter(runs, width))) });
        page.cleanup();
      }
      // body size: the font size carrying the most characters in the document
      const bySize = new Map();
      for (const pg of pages) for (const l of pg.lines) { const k = Math.round(l.size * 10) / 10; bySize.set(k, (bySize.get(k) ?? 0) + l.chars); }
      const body = [...bySize].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
      const blocks = [], headings = [];
      for (const pg of pages) {
        const box = (ls) => {
          const x0 = Math.min(...ls.map((l) => l.x)), x1 = Math.max(...ls.map((l) => l.x1));
          const top = Math.max(...ls.map((l) => l.baseline + l.size * 0.8)), bottom = Math.min(...ls.map((l) => l.baseline - l.size * 0.2));
          return flipBottomLeft({ page: pg.page, x: x0 + pg.view[0], y: bottom + pg.view[1], width: x1 - x0, height: top - bottom }, pg.height, { x: pg.view[0], y: pg.view[1] });
        };
        let para = [];
        const flush = () => {
          if (!para.length) return;
          const text = para.reduce((acc, l) => (acc === "" ? l.text : /\p{L}-$/u.test(acc) && /^\p{Ll}/u.test(l.text) ? acc.slice(0, -1) + l.text : `${acc} ${l.text}`), "");
          const size = median(para.map((l) => l.size));
          const standalone = para.length === 1 && text.length < 100;
          const sized = size >= 1.15 * body && text.length < 200;
          const heading = sized || (standalone && NUMBERED.test(text) && size >= body - 0.3 && !/[.,;:]$/.test(text.replace(/^\d[\d.]*\s/, "")));
          const kind = heading ? "heading" : CAPTION.test(text) ? "caption" : BULLET.test(text) && para.length === 1 ? "list_item" : "paragraph";
          blocks.push({ kind, text, page: pg.page, region: box(para) });
          if (kind === "heading") headings.push({ text, ...(NUMBERED.test(text) ? { level: text.match(/^[\d.]+/)[0].replace(/\.$/, "").split(".").length } : {}), page: pg.page });
          para = [];
        };
        // a short numbered line whose font differs from the next line's is a body-size heading
        pg.lines.forEach((l, i) => {
          const next = pg.lines[i + 1];
          l.headingLine = !!next && next.group === l.group && NUMBERED.test(l.text) && l.text.length < 90 && l.lastFont !== next.firstFont && !/[.,;:]$/.test(l.text.replace(/^\d[\d.]*\s/, ""));
        });
        let prev = null;
        for (const l of pg.lines) {
          if (prev) {
            const gap = prev.baseline - l.baseline;
            const newPara = l.headingLine || prev.headingLine || l.group !== prev.group || gap > 1.6 * Math.max(prev.size, l.size) || gap < -2 || Math.abs(l.size - prev.size) > 0.8 || (prev.size >= 1.15 * body) !== (l.size >= 1.15 * body);
            if (newPara) flush();
          }
          para.push(l);
          prev = l;
        }
        flush();
      }
      return { engine: "pdfjs", engineVersion: VERSION, sourceId, seconds: (performance.now() - t0) / 1000, pages: doc.numPages, blocks, tables: [], figures: [], formulas: [], headings, notes: { bodyFontSize: body, rotatedItemsDropped: rotatedDropped } };
    } finally {
      await task.destroy();
    }
  },
};

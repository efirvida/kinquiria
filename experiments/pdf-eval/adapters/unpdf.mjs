// unpdf 1.9.1 (MIT): a serverless wrapper around pdf.js whose public text API returns plain text per page
// (`extractText`, mergePages false). It gives NO page boxes, fonts or structure, so regions are absent,
// tables/figures/formulas are not detected, and headings are only short numbered standalone lines. Blocks are
// built from its lines: a paragraph ends after a line that closes a sentence and is clearly shorter than the
// page's longest line (adapter heuristic). Anything richer is the pdfjs adapter's job.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { extractText, getDocumentProxy } = await import("unpdf");
// the package does not export its package.json, so read it from node_modules
const VERSION = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "unpdf", "package.json"), "utf8")).version;
const CAPTION = /^(fig(ure)?\.?|table)\s*[A-Z]?\.?\d+/i;
const NUMBERED = /^\d{1,2}(\.\d{1,2})*\.?\s+\p{Lu}/u;

export default {
  id: "unpdf",
  version: VERSION,
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const pdf = await getDocumentProxy(new Uint8Array(readFileSync(pdfPath)));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const blocks = [], headings = [];
    text.forEach((pageText, i) => {
      const page = i + 1;
      const lines = pageText.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
      const longest = Math.max(0, ...lines.map((l) => l.length));
      let para = [];
      const flush = () => {
        if (!para.length) return;
        const joined = para.reduce((a, l) => (a === "" ? l : /\p{L}-$/u.test(a) && /^\p{Ll}/u.test(l) ? a.slice(0, -1) + l : `${a} ${l}`), "");
        const heading = para.length === 1 && joined.length < 90 && NUMBERED.test(joined) && !/[.,;:]$/.test(joined.replace(/^\d[\d.]*\s/, ""));
        blocks.push({ kind: heading ? "heading" : CAPTION.test(joined) ? "caption" : "paragraph", text: joined, page });
        if (heading) headings.push({ text: joined, level: joined.match(/^[\d.]+/)[0].replace(/\.$/, "").split(".").length, page });
        para = [];
      };
      for (const l of lines) {
        const standaloneHeading = NUMBERED.test(l) && l.length < 90 && !/[.,;:]$/.test(l.replace(/^\d[\d.]*\s/, ""));
        if (standaloneHeading) flush();
        para.push(l);
        if (standaloneHeading || (/[.!?:]$/.test(l) && l.length < 0.8 * longest)) flush();
      }
      flush();
    });
    return { engine: "unpdf", engineVersion: VERSION, sourceId, seconds: (performance.now() - t0) / 1000, pages: totalPages, blocks, tables: [], figures: [], formulas: [], headings };
  },
};

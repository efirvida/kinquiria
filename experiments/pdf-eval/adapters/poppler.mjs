// Baseline only: pdftotext paragraphs with -bbox-layout boxes. It also supplies `referenceText`, the raw
// text the report uses as the coverage reference and for counting captions and numbered equations.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pdfPages } from "../schema.mjs";

const exec = promisify(execFile);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (w, b) => (b[0] === "#" ? String.fromCodePoint(b[1].toLowerCase() === "x" ? parseInt(b.slice(2), 16) : Number(b.slice(1))) : (ENTITIES[b] ?? w)));
const tool = async (args) => (await exec("pdftotext", args, { encoding: "utf8", maxBuffer: 1 << 28 })).stdout;

/** Join lines into a paragraph, dropping a line-end hyphen before a lower-case continuation. */
const joinLines = (lines) => lines.reduce((acc, l) => (acc === "" ? l : /\p{L}-$/u.test(acc) && /^\p{Ll}/u.test(l) ? acc.slice(0, -1) + l : `${acc} ${l}`), "");

export default {
  id: "poppler",
  version: "pdftotext",
  async run(pdfPath, sourceId) {
    const t0 = performance.now();
    const version = (await exec("pdftotext", ["-v"]).catch((e) => e)).stderr?.split("\n")[0] ?? "";
    const [referenceText, xml] = await Promise.all([tool([pdfPath, "-"]), tool(["-bbox-layout", pdfPath, "-"])]);
    const pages = pdfPages(pdfPath);
    const blocks = [];
    let page = 0;
    for (const pm of xml.matchAll(/<page width="[\d.]+" height="[\d.]+">([\s\S]*?)<\/page>/g)) {
      page += 1;
      const { cropX, cropY } = pages[page - 1] ?? { cropX: 0, cropY: 0 };
      for (const bm of pm[1].matchAll(/<block xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([\s\S]*?)<\/block>/g)) {
        const [x0, y0, x1, y1] = bm.slice(1, 5).map(Number);
        const lines = [...bm[5].matchAll(/<line\b[^>]*>([\s\S]*?)<\/line>/g)].map((l) => [...l[1].matchAll(/<word\b[^>]*>([^<]*)<\/word>/g)].map((w) => decode(w[1])).join(" ")).filter(Boolean);
        const text = joinLines(lines);
        if (!text) continue;
        blocks.push({ kind: "paragraph", text, page, region: { page, x: x0 - cropX, y: y0 - cropY, width: x1 - x0, height: y1 - y0 } });
      }
    }
    return {
      engine: "poppler", engineVersion: version.replace(/^pdftotext version /, ""), sourceId,
      seconds: (performance.now() - t0) / 1000, pages: pages.length,
      blocks, tables: [], figures: [], formulas: [], headings: [], referenceText,
    };
  },
};

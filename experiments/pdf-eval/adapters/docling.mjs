// Docling from its exported JSON (DoclingDocument dict), produced by docling-run.sh. Not run live here:
// it takes minutes per paper. Boxes are BOTTOMLEFT (t > b) unless coord_origin says TOPLEFT.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { flipBottomLeft } from "../schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DIRS = [process.env.DOCLING_OUT, join(here, "..", "docling-out"), join(homedir(), ".cache/docling-run/out4")].filter(Boolean);
const dirOf = (id) => DIRS.find((d) => existsSync(join(d, `${id}.json`)));
const KIND = { text: "paragraph", section_header: "heading", list_item: "list_item", caption: "caption", formula: "formula", title: "title", footnote: "other", code: "other" };

function region(prov, pages) {
  const b = prov?.[0]?.bbox;
  if (!b) return undefined;
  const page = prov[0].page_no;
  const height = pages[String(page)]?.size?.height;
  const box = { page, x: b.l, width: b.r - b.l };
  if (b.coord_origin === "TOPLEFT") return { ...box, y: b.t, height: b.b - b.t };
  return flipBottomLeft({ ...box, y: b.b, height: b.t - b.b }, height);
}

export default {
  id: "docling",
  version: "docling-json",
  async has(sourceId) { return dirOf(sourceId) !== undefined; },
  async run(_pdfPath, sourceId) {
    const dir = dirOf(sourceId);
    const doc = JSON.parse(readFileSync(join(dir, `${sourceId}.json`), "utf8"));
    const summary = existsSync(join(dir, "summary.json")) ? JSON.parse(readFileSync(join(dir, "summary.json"), "utf8"))[sourceId] : undefined;
    const pageNos = Object.keys(doc.pages);
    const byRef = (ref) => ref.$ref.split("/").slice(1).reduce((o, k) => o[k], doc);
    const blocks = [], tables = [], figures = [], formulas = [], headings = [];
    const seen = new Set();
    const visit = (ref) => {
      if (seen.has(ref.$ref)) return;
      seen.add(ref.$ref);
      const item = byRef(ref);
      const prov = item.prov ?? [];
      const page = prov[0]?.page_no ?? null;
      const reg = region(prov, doc.pages);
      const label = String(item.label ?? "");
      if (label === "table") {
        const grid = item.data?.grid ?? [];
        const cells = item.data?.table_cells ?? [];
        tables.push({ page, rows: item.data?.num_rows ?? 0, cols: item.data?.num_cols ?? 0, ...(cells.length ? { cellTexts: cells.map((c) => c.text ?? "") } : {}), ...(reg ? { region: reg } : {}) });
        const text = grid.map((r) => r.map((c) => c.text ?? "").join("\t")).join("\n");
        if (text.trim()) blocks.push({ kind: "table", text, page, ...(reg ? { region: reg } : {}) });
      } else if (label === "picture") {
        figures.push({ page, ...(reg ? { region: reg } : {}) });
      } else if (item.text !== undefined) {
        const insidePicture = item.parent?.$ref?.startsWith("#/pictures/");
        const kind = insidePicture ? "other" : (KIND[label] ?? "other");
        const text = (item.text || item.orig || "").trim();
        if (label === "formula") formulas.push({ page, text });
        if (text || label === "formula") blocks.push({ kind, text, page, ...(reg ? { region: reg } : {}) });
        if (kind === "heading" && text) headings.push({ text, ...(Number.isInteger(item.level) ? { level: item.level } : {}), ...(page ? { page } : {}) });
      }
      for (const child of item.children ?? []) visit(child);
    };
    for (const child of doc.body.children) visit(child);
    // formulas with no recoverable text carry no block text; keep the others' blocks only when non-empty
    return {
      engine: "docling", engineVersion: `${doc.version ?? "?"} (exported JSON)`, sourceId,
      seconds: summary?.seconds ?? null, pages: pageNos.length,
      blocks: blocks.filter((b) => b.text !== ""), tables, figures, formulas, headings,
    };
  },
};

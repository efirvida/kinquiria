// GROBID from a stored TEI (the application's own library copy), read with the library's `grobidTeiText`
// so blocks and regions are the production ones. Tables, figures and references are read from the TEI
// itself. `--live` sends the PDF to a running GROBID (packages/harness/dist/grobid-provider.js) instead.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pdfPages } from "../schema.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const LIBRARY = process.env.GROBID_LIB ?? "/tmp/rag-ws/test";
const GROBID_URL = process.env.GROBID_URL ?? "http://127.0.0.1:8070";
const lib = await import(join(repo, "packages/library/dist/index.js"));

const attr = (attrs, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[n]);
const text = (xml) => decode(xml.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
/** First box of GROBID's `page,x,y,w,h;…` (already top-left, CropBox-relative). */
const firstBox = (coords) => {
  const m = /^(\d+),([\d.-]+),([\d.-]+),([\d.-]+),([\d.-]+)/.exec(coords ?? "");
  return m ? { page: Number(m[1]), x: Number(m[2]), y: Number(m[3]), width: Number(m[4]), height: Number(m[5]) } : undefined;
};

let state;
/** Source id -> TEI bytes: the TEI asset derived from the source's PDF asset, newest version first. */
function storedTei(sourceId) {
  state ??= lib.loadCatalogState(LIBRARY).state;
  const versions = state.versions.filter((v) => v.sourceId === sourceId).map((v) => v.id).sort().reverse();
  for (const vid of versions) {
    const tei = state.assets.find((a) => a.sourceVersionId === vid && a.mediaType === lib.ASSET_MEDIA_TYPE.tei);
    if (tei) return { bytes: lib.readAsset(LIBRARY, tei.byteHash), extractor: tei.extractor };
  }
  return undefined;
}

async function liveTei(pdfPath) {
  const { GrobidProvider } = await import(join(repo, "packages/harness/dist/grobid-provider.js"));
  const answer = await new GrobidProvider({ baseUrl: GROBID_URL }).structure(readFileSync(pdfPath));
  if (answer.status !== "ok") throw new Error(`GROBID ${answer.status}: ${answer.detail}`);
  return { bytes: answer.raw.bytes, extractor: answer.raw.extractor };
}

export default {
  id: "grobid",
  version: "0.9.1",
  async has(sourceId) { return storedTei(sourceId) !== undefined || process.argv.includes("--live"); },
  async run(pdfPath, sourceId, { live } = {}) {
    const t0 = performance.now();
    const tei = live ? await liveTei(pdfPath) : storedTei(sourceId);
    if (!tei) throw new Error(`no stored TEI for ${sourceId} in ${LIBRARY}`);
    const xml = tei.bytes.toString("utf8");
    const parsed = lib.grobidTeiText.extract(tei.bytes);
    if ("reason" in parsed) throw new Error(`grobidTeiText: ${parsed.reason}`);
    const pages = pdfPages(pdfPath).length;
    const blocks = parsed.blocks.map((b) => ({
      kind: b.kind, text: b.text, section: b.section, page: b.pages?.[0] ?? b.regions?.[0]?.page ?? null,
      ...(b.regions?.[0] ? { region: b.regions[0] } : {}),
    }));
    const headings = blocks.filter((b) => b.kind === "heading").map((b) => {
      const n = /^(\d+(?:\.\d+)*)\s/.exec(b.text)?.[1];
      return { text: b.text, ...(n ? { level: n.split(".").length } : {}), ...(b.page ? { page: b.page } : {}) };
    });
    const body = /<body\b[^>]*>([\s\S]*?)<\/body>/.exec(xml)?.[1] ?? "";
    const tables = [], figures = [];
    for (const f of body.matchAll(/<figure\b([^>]*)>([\s\S]*?)<\/figure>/g)) {
      const box = firstBox(attr(f[1], "coords"));
      const page = box?.page ?? null;
      if (attr(f[1], "type") === "table") {
        const rows = [...f[2].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<cell\b[^>]*>([\s\S]*?)<\/cell>/g)].map((c) => text(c[1])));
        tables.push({ page, rows: rows.length, cols: Math.max(0, ...rows.map((r) => r.length)), ...(rows.length ? { cellTexts: rows.flat() } : {}), ...(box ? { region: box } : {}) });
      } else figures.push({ page, ...(box ? { region: box } : {}) });
    }
    const formulas = blocks.filter((b) => b.kind === "formula").map((b) => ({ page: b.page, text: b.text }));
    const references = [...xml.matchAll(/<biblStruct\b[^>]*>([\s\S]*?)<\/biblStruct>/g)].map((m) => {
      const raw = /<note type="raw_reference">([\s\S]*?)<\/note>/.exec(m[1])?.[1];
      const doi = /<idno type="DOI">([^<]+)<\/idno>/i.exec(m[1])?.[1];
      return { raw: text(raw ?? /<title\b[^>]*>([\s\S]*?)<\/title>/.exec(m[1])?.[1] ?? ""), ...(doi ? { doi: doi.trim() } : {}) };
    }).filter((r) => r.raw);
    return {
      engine: "grobid", engineVersion: `${tei.extractor}${live ? " (live)" : " (stored TEI)"}`, sourceId,
      seconds: live ? (performance.now() - t0) / 1000 : null, // a stored TEI carries no timing
      pages, blocks, tables, figures, formulas, headings, references,
      libraryBlocks: { tables: blocks.filter((b) => b.kind === "table").length, figures: blocks.filter((b) => b.kind === "figure").length },
    };
  },
};

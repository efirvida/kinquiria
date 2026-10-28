// The normalized result every adapter produces for one PDF, plus the helpers they share.
// Regions follow the ADR-0032 / docs/research/pdf-block-regions.md contract: PDF points, origin at the
// TOP-LEFT of the page's CropBox, y growing downward.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export const KINDS = ["title", "abstract", "heading", "paragraph", "table", "figure", "formula", "caption", "list_item", "other"];

/**
 * A bottom-left-origin box (pdf_oxide, Docling) to the contract: y = pageHeight - y - height.
 * `origin` is the CropBox's lower-left corner in user space when it is not (0,0): the result is relative to it.
 */
export function flipBottomLeft(box, pageHeight, origin = { x: 0, y: 0 }) {
  return { page: box.page, x: box.x - origin.x, y: pageHeight - (box.y - origin.y) - box.height, width: box.width, height: box.height };
}

/** Per page: CropBox size and its offset inside the MediaBox (top-left, as poppler reports boxes). */
export function pdfPages(pdfPath) {
  const run = (...args) => execFileSync("pdfinfo", [...args, pdfPath], { encoding: "utf8", maxBuffer: 1 << 26 });
  const count = Number(/^Pages:\s+(\d+)/m.exec(run())?.[1]);
  if (!Number.isInteger(count) || count < 1) throw new Error(`pdfinfo: no page count for ${pdfPath}`);
  const out = run("-f", "1", "-l", String(count), "-box");
  const boxes = { MediaBox: {}, CropBox: {} };
  for (const m of out.matchAll(/^Page\s+(\d+) (MediaBox|CropBox):\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/gm)) {
    boxes[m[2]][Number(m[1])] = m.slice(3, 7).map(Number);
  }
  return Array.from({ length: count }, (_, i) => {
    const [mx0, , , my1] = boxes.MediaBox[i + 1];
    const [cx0, cy0, cx1, cy1] = boxes.CropBox[i + 1];
    return { width: cx1 - cx0, height: cy1 - cy0, cropX: cx0 - mx0, cropY: my1 - cy1 };
  });
}

const num = (v) => typeof v === "number" && Number.isFinite(v);
const isRegion = (r) => r && Number.isInteger(r.page) && r.page >= 1 && num(r.x) && num(r.y) && num(r.width) && num(r.height) && r.width >= 0 && r.height >= 0;

export const CONFIDENCES = ["high", "low"];

/** Throws one error listing every problem; an adapter that returns a malformed result must fail loudly. */
export function validate(result) {
  const problems = [];
  const bad = (msg) => problems.length < 25 && problems.push(msg);
  const r = result ?? {};
  for (const k of ["engine", "engineVersion", "sourceId"]) if (typeof r[k] !== "string" || !r[k]) bad(`${k} must be a non-empty string`);
  if (r.seconds !== null && !(num(r.seconds) && r.seconds >= 0)) bad("seconds must be a number >= 0 or null (unknown)");
  if (!Number.isInteger(r.pages) || r.pages < 1) bad("pages must be an integer >= 1");
  const pageOk = (p, what) => (p === null || (Number.isInteger(p) && p >= 1 && p <= r.pages)) || bad(`${what}: page ${p} outside 1..${r.pages}`);
  const regionOk = (g, what) => g === undefined || isRegion(g) || bad(`${what}: malformed region ${JSON.stringify(g)}`);
  for (const k of ["blocks", "tables", "figures", "formulas", "headings"]) if (!Array.isArray(r[k])) bad(`${k} must be an array`);
  // Optional fusion provenance (the ensemble adapter): source engine, confidence, preferred flag, aligned block.
  const provenanceOk = (e, what) => {
    if (e.source !== undefined && (typeof e.source !== "string" || !e.source)) bad(`${what}.source must be a non-empty string`);
    if (e.confidence !== undefined && !CONFIDENCES.includes(e.confidence)) bad(`${what}.confidence must be ${CONFIDENCES.join("|")}`);
    if (e.preferred !== undefined && typeof e.preferred !== "boolean") bad(`${what}.preferred must be a boolean`);
    if (e.blockSource !== undefined && typeof e.blockSource !== "string") bad(`${what}.blockSource must be a string`);
    if (e.block !== undefined && !(Number.isInteger(e.block) && e.block >= 0 && e.block < (r.blocks?.length ?? 0))) bad(`${what}.block must be an index into blocks`);
  };
  for (const k of ["blocks", "tables", "figures", "formulas", "headings"]) (Array.isArray(r[k]) ? r[k] : []).forEach((e, i) => provenanceOk(e ?? {}, `${k}[${i}]`));
  if (r.unaligned !== undefined && !(Array.isArray(r.unaligned) && r.unaligned.every((u) => u && typeof u.source === "string" && u.source && typeof u.purpose === "string" && (u.page === null || Number.isInteger(u.page))))) bad("unaligned must be [{source, purpose, page}]");
  if (r.degraded !== undefined && !(Array.isArray(r.degraded) && r.degraded.every((d) => typeof d === "string" && d))) bad("degraded must be a list of purpose names");
  if (r.alternatives !== undefined && !(Array.isArray(r.alternatives) && r.alternatives.every((a) => a && typeof a.source === "string" && typeof a.purpose === "string" && a.preferred === false && CONFIDENCES.includes(a.confidence)))) bad("alternatives must be [{source, purpose, preferred: false, confidence}]");
  if (r.images !== undefined && !(Array.isArray(r.images) && r.images.every((x) => isRegion(x?.region) && x.confidence === "low" && typeof x.source === "string"))) bad("images must be [{region, source, confidence: low}]");
  (r.tables ?? []).concat(r.figures ?? [], r.formulas ?? []).forEach((e, i) => {
    if (e.caption !== undefined && !(typeof e.caption.number === "string" && ["table", "figure"].includes(e.caption.kind) && Number.isInteger(e.caption.block) && e.caption.block >= 0 && e.caption.block < (r.blocks?.length ?? 0))) bad(`element ${i}: caption must be {kind, number, block}`);
  });
  if (r.fusion !== undefined && !(r.fusion && typeof r.fusion === "object" && Array.isArray(r.fusion.members) && r.fusion.served && typeof r.fusion.served === "object")) bad("fusion must be {members, served, ...}");
  (r.blocks ?? []).forEach((b, i) => {
    if (!KINDS.includes(b.kind)) bad(`blocks[${i}].kind ${JSON.stringify(b.kind)} is not one of ${KINDS.join("|")}`);
    if (typeof b.text !== "string") bad(`blocks[${i}].text must be a string`);
    if (b.section !== undefined && typeof b.section !== "string") bad(`blocks[${i}].section must be a string`);
    pageOk(b.page, `blocks[${i}]`);
    regionOk(b.region, `blocks[${i}]`);
  });
  (r.tables ?? []).forEach((t, i) => {
    pageOk(t.page, `tables[${i}]`);
    if (!Number.isInteger(t.rows) || t.rows < 0 || !Number.isInteger(t.cols) || t.cols < 0) bad(`tables[${i}] rows/cols must be integers >= 0`);
    if (t.cellTexts !== undefined && !(Array.isArray(t.cellTexts) && t.cellTexts.every((c) => typeof c === "string"))) bad(`tables[${i}].cellTexts must be strings`);
    regionOk(t.region, `tables[${i}]`);
  });
  (r.figures ?? []).forEach((f, i) => { pageOk(f.page, `figures[${i}]`); regionOk(f.region, `figures[${i}]`); });
  (r.formulas ?? []).forEach((f, i) => { pageOk(f.page, `formulas[${i}]`); if (f.text !== undefined && typeof f.text !== "string") bad(`formulas[${i}].text must be a string`); });
  (r.headings ?? []).forEach((h, i) => {
    if (typeof h.text !== "string" || !h.text) bad(`headings[${i}].text must be a non-empty string`);
    if (h.level !== undefined && !Number.isInteger(h.level)) bad(`headings[${i}].level must be an integer`);
    if (h.page !== undefined) pageOk(h.page, `headings[${i}]`);
  });
  if (r.references !== undefined && !(Array.isArray(r.references) && r.references.every((x) => typeof x.raw === "string"))) bad("references must be [{raw, doi?}]");
  if (problems.length) throw new Error(`invalid result from ${r.engine ?? "?"}/${r.sourceId ?? "?"}:\n  ${problems.join("\n  ")}`);
  return result;
}

/** The result's blocks as the library's `ExtractedText` (text joined with offsets), for buildRetrievalIndex. */
export function toExtractedText(result) {
  let text = "";
  let section = "";
  const blocks = [];
  for (const b of result.blocks) {
    if (!b.text.trim()) continue;
    if (b.kind === "heading") section = b.text;
    if (text !== "") text += "\n\n";
    const start = text.length;
    text += b.text;
    blocks.push({ kind: b.kind, section: b.section ?? section, text: b.text, start, end: text.length, ...(b.region ? { regions: [b.region] } : {}) });
  }
  return { status: "extracted", extractor: `${result.engine}@${result.engineVersion}`, text, textHash: `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`, blocks };
}

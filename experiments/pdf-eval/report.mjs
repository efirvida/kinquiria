// node report.mjs — compares the engines found in cache/ per purpose; writes report.md and report.json.
// Everything is computed from the cached results and the baseline (poppler) text: no hand labels.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { toExtractedText } from "./schema.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const { buildRetrievalIndex, retrieve } = await import(join(repo, "packages/library/dist/index.js"));
const queries = JSON.parse(readFileSync(join(repo, "experiments/rag-spike/queries-library.json"), "utf8"));
const BASELINE = "poppler";

// ---------- load the cache ----------
const ORDER = [BASELINE, "pdf-oxide", "pdfjs", "liteparse", "pdf-inspector", "ensemble", "ensemble-pure", "unpdf", "grobid", "docling"];
const rulesFile = JSON.parse(readFileSync(join(here, "fusion-rules.json"), "utf8"));
const COMPOSITE = "ensemble";
const PURE = "ensemble-pure";
const pureRules = JSON.parse(readFileSync(join(here, "fusion-rules.pure.json"), "utf8"));
const COMPOSITES = [COMPOSITE, PURE];
const NATIVE = rulesFile.members.filter((m) => !pureRules.members.includes(m)); // the native addons the pure variant leaves out
const REFERENCES = rulesFile.referenceEngines; // on-demand high-fidelity plugins: comparison columns only
const cacheDir = join(here, "cache");
const data = {};
for (const e of existsSync(cacheDir) ? readdirSync(cacheDir) : []) {
  const files = readdirSync(join(cacheDir, e)).filter((f) => f.endsWith(".json"));
  if (files.length) data[e] = Object.fromEntries(files.map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(cacheDir, e, f), "utf8"))]));
}
if (!data[BASELINE]) { console.error(`no ${BASELINE} results in cache/: run \`node run.mjs ${BASELINE}\` first (it is the coverage reference)`); process.exit(1); }
const AUX = ["ensemble-no-liteparse", "ensemble-no-inspector", "ensemble-tuned", "ensemble-router"]; // shown only in their own sections
const OWN = ["lowfi", "lowfi-pdfjs-only"]; // the bundled provider run for real (packages/harness): its own section at the end, outside the shared-paper scopes
const engines = Object.keys(data).filter((e) => !AUX.includes(e) && !OWN.includes(e)).sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));

// ---------- text helpers ----------
const norm = (s) => s.normalize("NFKC").toLowerCase().replace(/\u00ad/g, "");
const tokens = (s) => norm(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const words = (s) => tokens(s).filter((w) => w.length >= 4);
const dehyphen = (s) => s.replace(/(\p{L})-[ \t]*\n[ \t]*(\p{Ll})/gu, "$1$2");
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ratio = (a, b) => (b ? a / b : null);
const engineText = (r) => r.blocks.map((b) => b.text).join("\n");

/** The reference text without its bibliography: cut at the last "References"-like line, if it lies in the last 70%. */
function bodyOnly(text) {
  const hits = [...text.matchAll(/^\s*(references|bibliography|literature cited)\s*$/gim)];
  const at = hits.at(-1)?.index;
  return at !== undefined && at > 0.3 * text.length ? text.slice(0, at) : text;
}
const distinctMatches = (text, re) => new Set([...text.matchAll(re)].map((m) => m[1].toUpperCase()));
const TABLE_RE = /^\s*table\s+((?:[A-Z]\.)?\d+)/gim;
const FIGURE_RE = /^\s*fig(?:ure)?s?\.?\s*((?:[A-Z]\.)?\d+)/gim;
const EQUATION_RE = /\((\d{1,3})\)\s*$/gm;

function duplication(r) {
  const seen = new Set();
  let dup = 0, total = 0;
  for (const b of r.blocks) {
    const n = norm(b.text).replace(/\s+/g, " ").trim();
    total += n.length;
    if (n.length < 30) continue;
    if (seen.has(n)) dup += n.length; else seen.add(n);
  }
  const toks = tokens(engineText(r));
  const grams = new Map();
  for (let i = 0; i + 8 <= toks.length; i++) { const g = toks.slice(i, i + 8).join(" "); grams.set(g, (grams.get(g) ?? 0) + 1); }
  const occurrences = sum([...grams.values()]);
  return { dupBlocks: ratio(dup, total), repeated8: ratio(occurrences - grams.size, occurrences) };
}

// ---------- headings ----------
const headingNumber = (t) => { const m = /^(\d{1,2}(?:\.\d{1,2})*)\.?\s+\S/.exec(t); return m ? m[1].split(".").map(Number) : null; };
const lexGreater = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] > b[i]; return a.length > b.length; };
function sequence(headings) {
  let prev = null, numbered = 0, valid = 0;
  for (const h of headings) {
    const n = headingNumber(h.text);
    if (!n) continue;
    numbered += 1;
    if (prev === null ? n.length === 1 : lexGreater(n, prev)) { valid += 1; prev = n; }
  }
  return { numbered, valid };
}
const headingKey = (t) => norm(t).replace(/^\d{1,2}(\.\d{1,2})*\.?\s+/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const jaccard = (a, b) => { const i = [...a].filter((x) => b.has(x)).length; const u = new Set([...a, ...b]).size; return u ? i / u : null; };

// ---------- regions ----------
const inside = (g, size) => !!size && g.x >= -2 && g.y >= -2 && g.x + g.width <= size.width + 2 && g.y + g.height <= size.height + 2;

// ---------- caption proximity (guards the count-only table proxy) ----------
// Expected captions are the distinct `Table N` of the baseline text; each is located as the start of a pdfjs block
// (pdfjs is the canonical text of the fusion; its blocks carry boxes). Line height = median height of pdfjs blocks under
// 20 pt in that paper (a block is mostly one line). A caption is near a table when, on the same page, a detected table
// region overlaps it horizontally and the vertical gap between the two boxes is at most 1.5 lines (0 when they overlap).
const CAPTION_LINES = rulesFile.captionProximityLines ?? 1.5;
function captionsOf(id, kind = "table") {
  const pj = data.pdfjs?.[id];
  const ref = data[BASELINE][id]?.referenceText;
  if (!pj || ref === undefined) return null;
  const expected = distinctMatches(dehyphen(ref), kind === "table" ? TABLE_RE : FIGURE_RE);
  const heights = pj.blocks.filter((b) => b.region && b.region.height < 20).map((b) => b.region.height);
  const lh = median(heights) ?? 10;
  const located = [];
  for (const n of expected) {
    const hits = pj.blocks.filter((b) => b.region && new RegExp(`^\\s*${kind === "table" ? "table" : "fig(?:ure)?s?\\.?"}\\s*${n.replace(".", "\\.")}\\b`, "i").test(b.text));
    if (hits.length) located.push(hits.map((b) => b.region));
  }
  return { expected: expected.size, located, lh };
}
const gapY = (a, b) => Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height));
const overlapX = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0;
function captionProximity(r, id, kind = "table") {
  const caps = captionsOf(id, kind);
  const regions = (kind === "table" ? r.tables : r.figures).filter((t) => t.region).map((t) => t.region);
  if (!caps) return { located: 0, near: 0 };
  const near = caps.located.filter((boxes) => boxes.some((c) => regions.some((t) => t.page === c.page && overlapX(c, t) && gapY(c, t) <= CAPTION_LINES * caps.lh))).length;
  return { located: caps.located.length, near };
}

// ---------- per paper metrics ----------
function paperMetrics(engine, id) {
  const r = data[engine][id];
  const ref = data[BASELINE][id]?.referenceText;
  const m = { seconds: r.seconds, maxRssMb: r.maxRssMb ?? null };
  if (ref !== undefined) {
    const full = dehyphen(ref);
    const refAll = new Set(words(full));
    const refBody = new Set(words(bodyOnly(full)));
    const eng = new Set(words(engineText(r)));
    const cover = (set) => ratio([...set].filter((w) => eng.has(w)).length, set.size);
    m.coverAll = cover(refAll);
    m.coverBody = cover(refBody);
    m.volume = ratio(words(engineText(r)).length, words(full).length);
    m.expectedTables = distinctMatches(full, TABLE_RE).size;
    m.expectedFigures = distinctMatches(full, FIGURE_RE).size;
    m.expectedEquations = distinctMatches(full, EQUATION_RE).size;
  }
  Object.assign(m, duplication(r));
  m.tables = r.tables.length;
  m.tablesBig = r.tables.filter((t) => t.rows >= 2 && t.cols >= 2).length;
  m.tablesWithCells = r.tables.filter((t) => t.cellTexts?.some((c) => c.trim())).length;
  m.tablesWithRegion = r.tables.filter((t) => t.region).length;
  Object.assign(m, (({ located, near }) => ({ capLocated: located, capNear: near }))(captionProximity(r, id)));
  Object.assign(m, (({ located, near }) => ({ figCapLocated: located, figCapNear: near }))(captionProximity(r, id, "figure")));
  m.figures = r.figures.length;
  m.figuresWithRegion = r.figures.filter((f) => f.region).length;
  m.formulas = r.formulas.length;
  m.formulasWithText = r.formulas.filter((f) => f.text?.trim()).length;
  m.headings = r.headings.length;
  Object.assign(m, sequence(r.headings));
  m.blocks = r.blocks.length;
  const sizes = r.pageSizes ?? [];
  const withRegion = r.blocks.filter((b) => b.region);
  m.blocksWithRegion = withRegion.length;
  m.blocksInside = withRegion.filter((b) => inside(b.region, sizes[b.region.page - 1])).length;
  m.references = r.references ? r.references.length : null;
  m.referencesWithDoi = r.references ? r.references.filter((x) => x.doi).length : null;
  return m;
}

const aggMemo = new Map();
const aggregate = (engine, papers) => { const k = `${engine}|${papers.join(",")}`; if (!aggMemo.has(k)) aggMemo.set(k, aggregateRaw(engine, papers)); return aggMemo.get(k); };
function aggregateRaw(engine, papers) {
  const ms = papers.map((id) => paperMetrics(engine, id));
  const withRef = ms.filter((m) => m.coverAll !== undefined);
  const exp = (k) => sum(withRef.map((m) => m[k]));
  const recall = (det, expected) => ratio(sum(withRef.map((m) => Math.min(m[det], m[expected]))), exp(expected));
  const refs = ms.filter((m) => m.references !== null);
  const nonNull = (k) => ms.map((m) => m[k]).filter((v) => v !== null);
  return {
    papers: papers.length,
    coverAll: mean(withRef.map((m) => m.coverAll)), coverBody: mean(withRef.map((m) => m.coverBody)), volume: mean(withRef.map((m) => m.volume)),
    dupBlocks: mean(ms.map((m) => m.dupBlocks).filter((v) => v !== null)), repeated8: mean(ms.map((m) => m.repeated8).filter((v) => v !== null)),
    tables: { expected: exp("expectedTables"), detected: sum(ms.map((m) => m.tables)), beyondExpected: sum(withRef.map((m) => Math.max(0, m.tables - m.expectedTables))), detectedWithRef: sum(withRef.map((m) => m.tables)), recall: recall("tables", "expectedTables"), big: ratio(sum(ms.map((m) => m.tablesBig)), sum(ms.map((m) => m.tables))), withCells: sum(ms.map((m) => m.tablesWithCells)), withRegion: sum(ms.map((m) => m.tablesWithRegion)), captionLocated: sum(ms.map((m) => m.capLocated)), captionNear: sum(ms.map((m) => m.capNear)), captionRecall: sum(ms.map((m) => m.tablesWithRegion)) > 0 ? ratio(sum(ms.map((m) => m.capNear)), sum(ms.map((m) => m.capLocated))) : null },
    figures: { captionLocated: sum(ms.map((m) => m.figCapLocated)), captionNear: sum(ms.map((m) => m.figCapNear)), captionRecall: sum(ms.map((m) => m.figuresWithRegion)) > 0 ? ratio(sum(ms.map((m) => m.figCapNear)), sum(ms.map((m) => m.figCapLocated))) : null, expected: exp("expectedFigures"), detected: sum(ms.map((m) => m.figures)), beyondExpected: sum(withRef.map((m) => Math.max(0, m.figures - m.expectedFigures))), recall: recall("figures", "expectedFigures"), withRegion: sum(ms.map((m) => m.figuresWithRegion)) },
    formulas: { expected: exp("expectedEquations"), detected: sum(ms.map((m) => m.formulas)), withText: sum(ms.map((m) => m.formulasWithText)), recall: ratio(sum(withRef.map((m) => Math.min(m.formulasWithText, m.expectedEquations))), exp("expectedEquations")) },
    sections: { headings: sum(ms.map((m) => m.headings)), numbered: sum(ms.map((m) => m.numbered)), valid: sum(ms.map((m) => m.valid)), validShare: ratio(sum(ms.map((m) => m.valid)), sum(ms.map((m) => m.numbered))) },
    regions: { blocks: sum(ms.map((m) => m.blocks)), withRegion: sum(ms.map((m) => m.blocksWithRegion)), inside: sum(ms.map((m) => m.blocksInside)), shareWithRegion: ratio(sum(ms.map((m) => m.blocksWithRegion)), sum(ms.map((m) => m.blocks))), shareInside: ratio(sum(ms.map((m) => m.blocksInside)), sum(ms.map((m) => m.blocks))) },
    references: refs.length ? { count: sum(refs.map((m) => m.references)), withDoi: sum(refs.map((m) => m.referencesWithDoi)) } : null,
    cost: { medianSeconds: median(nonNull("seconds")), totalSeconds: nonNull("seconds").length ? sum(nonNull("seconds")) : null, secondsPapers: nonNull("seconds").length, maxRssMb: nonNull("maxRssMb").length ? Math.max(...nonNull("maxRssMb")) : null },
    perPaper: Object.fromEntries(papers.map((id, i) => [id, ms[i]])),
  };
}

function agreement(es, papers) {
  const keys = (e, id) => new Set(data[e][id].headings.map((h) => headingKey(h.text)).filter(Boolean));
  const out = {};
  for (const a of es) for (const b of es) {
    if (a >= b) continue;
    const vals = papers.map((id) => (keys(a, id).size && keys(b, id).size ? jaccard(keys(a, id), keys(b, id)) : null)).filter((v) => v !== null);
    out[`${a} vs ${b}`] = mean(vals);
  }
  return out;
}

// ---------- retrieval ----------
const retMemo = new Map();
const retrievalFor = (engine, papers) => { const k = `${engine}|${papers.join(",")}`; if (!retMemo.has(k)) retMemo.set(k, retrievalRaw(engine, papers)); return retMemo.get(k); };
async function retrievalRaw(engine, papers) {
  const inputs = papers.map((id) => ({ sourceId: id, extracted: toExtractedText(data[engine][id]) }));
  const index = await buildRetrievalIndex(inputs);
  const inScope = new Set(papers);
  let positives = 0, skipped = 0, negatives = 0, noEvidence = 0;
  const hits = { 1: 0, 3: 0, 5: 0 };
  for (const q of queries) {
    const gold = q.gold.filter((s) => inScope.has(s));
    if (q.gold.length && !gold.length) { skipped += 1; continue; }
    const text = q.context ? `${queries.find((x) => x.id === q.context).query} ${q.query}` : q.query;
    const res = retrieve(index, text, { limit: 10 });
    if (!q.gold.length) { negatives += 1; if (res.status === "no_evidence") noEvidence += 1; continue; }
    positives += 1;
    const sources = [...new Set(res.hits.map((h) => h.sourceId))];
    const rank = sources.findIndex((s) => gold.includes(s)) + 1;
    for (const n of [1, 3, 5]) if (rank && rank <= n) hits[n] += 1;
  }
  return { positives, skipped, negatives, noEvidence, top1: hits[1], top3: hits[3], top5: hits[5] };
}

// ---------- formatting ----------
const pct = (v) => (v === null || v === undefined ? "n/a" : `${(v * 100).toFixed(1)}%`);
const fix = (v, d = 1) => (v === null || v === undefined ? "n/a" : v.toFixed(d));
const md = (head, rows, left = false) => [`| ${head.join(" | ")} |`, `|${head.map((_, i) => (i && !left ? " ---: " : " --- ")).join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const label = (e) => (e === BASELINE ? `${e} (baseline)` : e === COMPOSITE ? `${e} (bundled composite, 4 members)` : e === PURE ? `${e} (pure JS/WASM composite, pdfjs + pdf-oxide)` : AUX.includes(e) ? `${e}` : REFERENCES.includes(e) ? `${e} (reference, not a member)` : e);

function best(es, metric, { exclude = [], lowest = false } = {}) {
  const cands = es.filter((e) => !exclude.includes(e)).map((e) => [e, metric(e)]).filter(([, v]) => v !== null && v !== undefined);
  if (!cands.length) return "no engine has a value";
  const top = (lowest ? Math.min : Math.max)(...cands.map(([, v]) => v));
  const winners = cands.filter(([, v]) => Math.abs(v - top) < 1e-9).map(([e]) => e);
  return `${winners.join(", ")}${winners.length > 1 ? " (tie)" : ""}${cands.length === 1 ? " (only engine with a value)" : ""}`;
}

// ---------- scopes ----------
const sets = Object.fromEntries(engines.map((e) => [e, new Set(Object.keys(data[e]))]));
const intersect = (es) => [...sets[es[0]]].filter((id) => es.every((e) => sets[e].has(id))).sort();
const scopes = [{ name: "All engines", engines, papers: intersect(engines) }];
const largest = Math.max(...engines.map((e) => sets[e].size));
const wide = engines.filter((e) => sets[e].size >= 0.8 * largest);
if (wide.length !== engines.length || intersect(wide).length !== scopes[0].papers.length) scopes.push({ name: "Engines with at least 80% of the largest paper set", engines: wide, papers: intersect(wide) });

const out = [];
const json = { generatedAt: new Date().toISOString(), baseline: BASELINE, engines: Object.fromEntries(engines.map((e) => [e, { papers: sets[e].size, version: Object.values(data[e])[0].engineVersion }])), scopes: [] };
const w = (s = "") => out.push(s);

w("# PDF processors compared per purpose");
w();
w(`Generated ${json.generatedAt} by \`node report.mjs\` from \`cache/\`.`);
w();
w("## Limits (read first)");
w();
w(`- **Few papers.** Papers per engine: ${engines.map((e) => `${e} ${sets[e].size}`).join(", ")}. A comparison only uses papers every compared engine has: ${scopes.map((s) => `"${s.name}" = ${s.papers.length} papers`).join("; ")}. Small n: differences of a few points are noise.`);
w(`- **Proxies, not gold.** Nothing was labelled by hand. The baseline is \`${BASELINE}\` text: expected tables, figures and equations are counted from it (\`Table N\` / \`Fig. N\` at line start, \`(N)\` at line end, distinct numbers), so a caption mentioned at a line start counts and a numbered chapter repeated in a long document is under-counted. Recall is capped at 100% (min(detected, expected)), so extra detections do not raise it: detected totals are shown beside it. Heading agreement between engines is agreement, not accuracy.`);
w(`- **The baseline covers itself.** ${BASELINE} text is the coverage reference, so its coverage is 100% by construction and it is excluded from every "best" rule on coverage. Coverage is a share of distinct words (length >= 4, lower-cased, line-end hyphens joined); it also penalises an engine for dropping running headers or the reference list on purpose, hence the second row without the reference list.`);
w("- **Same machine, timings are indicative.** Timings were taken while other jobs ran on the same machine. Docling seconds come from earlier CPU runs of `docling-run.sh`, GROBID seconds are not known (stored TEI), pdf_oxide runs in-process as WASM, poppler as child processes; peak memory is the process peak (cumulative over a run) and is not comparable with child processes or Docling.");
const missing = engines.map((e) => [e, Object.keys(data[BASELINE]).filter((id) => !sets[e].has(id))]).filter(([, ids]) => ids.length);
w(`- **Papers missing per engine** (not run, or no stored output): ${missing.length ? missing.map(([e, ids]) => `${e}: ${ids.length > 4 ? `${ids.length} papers` : ids.join(", ")}`).join("; ") : "none"}.`);
const caps = engines.filter((e) => e !== BASELINE).map((e) => [e, Object.values(data[e])]).map(([e, rs]) => `${e} ${["tables", "figures", "formulas"].filter((k) => rs.some((r) => r[k].length)).join("/") || "text only"}`);
w(`- **What each adapter detects at all** (any detection in the cache): ${caps.join("; ")}. An engine that detects none of a kind scores 0 there because the processor, or the wrapper over it, offers none, not because it failed.`);
{
  const tr = engines.map((e) => { const rs = Object.values(data[e]); return [e, sum(rs.map((r) => r.tables.length)), sum(rs.map((r) => r.tables.filter((t) => t.region).length))]; });
  w(`- **Caption-proximity recall for tables** (expected \`Table N\` captions located as the start of a pdfjs block, within ${rulesFile.captionProximityLines} text lines of a detected table region on the same page) guards the count-only recall. Table regions per engine (with region / detected): ${tr.map(([e, n, g]) => `${e} ${g}/${n}`).join("; ")}. **n/a** for engines without table regions (${tr.filter(([, , g]) => g === 0).map(([e]) => e).join(", ")}); pdf-inspector has regions on only part of its tables, so its figure is a lower bound. Line height is the paper's median pdfjs block height under 20 pt, an approximation.`);
  w(`- **The ensemble is the bundled low-fidelity reader**, a fusion of ${rulesFile.members.join(", ")} (see "Does the fusion beat its members?"); ${rulesFile.referenceEngines.join(" and ")} are on-demand high-fidelity plugins and appear only as comparison columns.`);
}
const insp = Object.values(data["pdf-inspector"] ?? {});
if (insp.length) w(`- **pdf-inspector page classification:** ${Object.entries(insp.reduce((m, r) => ({ ...m, [r.classification.pdfType]: (m[r.classification.pdfType] ?? 0) + 1 }), {})).map(([k, v]) => `${v} papers ${k}`).join(", ")}; pages needing OCR: ${sum(insp.map((r) => r.classification.pagesNeedingOcr.length))}.`);
w("- **Adapter choices matter.** pdf_oxide blocks come from its markdown (regions by aligning text to its spans); a block keeps only its first region; pdf-inspector regions are likewise aligned from its positioned items; pdfjs and unpdf are this harness's own heuristics over plain pdf.js text (unpdf has no boxes at all); liteparse uses its own layout blocks and boxes; Docling reads exported JSON; GROBID reads the library's stored TEI through `grobidTeiText`, and its figure and table counts come from the TEI itself (so figures without a caption count, unlike the library's blocks).");
w();

for (const scope of scopes) {
  const es = scope.engines;
  const A = Object.fromEntries(es.map((e) => [e, aggregate(e, scope.papers)]));
  const sec = { name: scope.name, engines: es, papers: scope.papers, metrics: Object.fromEntries(es.map((e) => [e, { ...A[e], perPaper: undefined }])), perPaper: Object.fromEntries(es.map((e) => [e, A[e].perPaper])), agreement: agreement(es, scope.papers) };
  json.scopes.push(sec);
  w(`## Scope: ${scope.name} (${scope.papers.length} papers)`);
  w();
  w(`Engines: ${es.join(", ")}. Papers: ${scope.papers.join(", ")}.`);
  w();
  const head = ["", ...es.map(label)];
  const row = (name, f) => [name, ...es.map((e) => f(A[e], e))];

  w("### Text coverage");
  w();
  w(md(head, [
    row("Baseline words found, all text", (a, e) => (e === BASELINE ? "100% (reference)" : pct(a.coverAll))),
    row("Baseline words found, without the reference list", (a, e) => (e === BASELINE ? "100% (reference)" : pct(a.coverBody))),
    row("Word volume vs baseline", (a) => pct(a.volume)),
    row("Duplicated blocks (share of characters)", (a) => pct(a.dupBlocks)),
    row("Repeated 8-grams (share)", (a) => pct(a.repeated8)),
  ]));
  w();
  w("### Tables");
  w();
  w(md(head, [
    row("Expected (distinct `Table N` captions in baseline)", (a) => String(a.tables.expected)),
    row("Detected", (a) => String(a.tables.detected)),
    row("Recall = min(detected, expected) / expected (`low`: fewer than a third of the expected tables detected)", (a) => `${pct(a.tables.recall)}${a.tables.detected < a.tables.expected / 3 ? " **low**" : ""}`),
    row("Detected beyond expected, per paper (false-positive proxy)", (a) => String(a.tables.beyondExpected)),
    row("Detected tables with rows >= 2 and cols >= 2", (a) => pct(a.tables.big)),
    row("Cell structure present", (a) => (a.tables.detected === 0 ? "no tables" : `${a.tables.withCells > 0 ? "yes" : "no"} (${a.tables.withCells}/${a.tables.detected} tables)`)),
    row("Region present", (a) => (a.tables.detected === 0 ? "no tables" : `${a.tables.withRegion > 0 ? "yes" : "no"} (${a.tables.withRegion}/${a.tables.detected})`)),
    row(`Caption-proximity recall: expected \`Table N\` captions within ${CAPTION_LINES} lines of a detected table region, same page (n/a: no table regions)`, (a) => (a.tables.captionRecall === null ? "n/a (no table regions)" : `${pct(a.tables.captionRecall)} (${a.tables.captionNear}/${a.tables.captionLocated})`)),
  ]));
  w();
  w("### Figures");
  w();
  w(md(head, [
    row("Expected (distinct `Fig. N` captions in baseline)", (a) => String(a.figures.expected)),
    row("Detected", (a) => String(a.figures.detected)),
    row("Recall = min(detected, expected) / expected", (a) => pct(a.figures.recall)),
    row("Detected beyond expected, per paper (false-positive proxy)", (a) => String(a.figures.beyondExpected)),
    row(`Caption-proximity recall: expected \`Fig. N\` captions within ${CAPTION_LINES} lines of a detected figure/image region, same page (n/a: no regions)`, (a) => (a.figures.captionRecall === null ? "n/a (no figure regions)" : `${pct(a.figures.captionRecall)} (${a.figures.captionNear}/${a.figures.captionLocated})`)),
    row("Region present", (a) => (a.figures.detected === 0 ? "no figures" : `${a.figures.withRegion > 0 ? "yes" : "no"} (${a.figures.withRegion}/${a.figures.detected})`)),
  ]));
  w();
  w("### Formulas");
  w();
  w(md(head, [
    row("Numbered equations `(N)` at line end in baseline", (a) => String(a.formulas.expected)),
    row("Formulas detected", (a) => String(a.formulas.detected)),
    row("Formulas with non-empty text", (a) => String(a.formulas.withText)),
    row("min(non-empty, numbered) / numbered", (a) => pct(a.formulas.recall)),
  ]));
  w();
  w("### Sections");
  w();
  w(md(head, [
    row("Headings", (a) => String(a.sections.headings)),
    row("Numbered headings (`1.`, `1.1.`, `2.3.1.`)", (a) => String(a.sections.numbered)),
    row("Numbered headings in strictly increasing order", (a) => String(a.sections.valid)),
    row("Share in increasing order", (a) => pct(a.sections.validShare)),
  ]));
  w();
  const withHeadings = es.filter((e) => scope.papers.some((id) => data[e][id].headings.length));
  if (withHeadings.length > 1) {
    w("Heading-text agreement (mean Jaccard of normalised heading text per paper; agreement, not accuracy):");
    w();
    w(md(["", ...withHeadings], withHeadings.map((a) => [a, ...withHeadings.map((b) => (a === b ? "-" : pct(sec.agreement[a < b ? `${a} vs ${b}` : `${b} vs ${a}`])))])));
    w();
  }
  w("### Regions");
  w();
  w(md(head, [
    row("Blocks with a region", (a) => pct(a.regions.shareWithRegion)),
    row("Blocks with a region inside the page (2 pt tolerance), of all blocks", (a) => pct(a.regions.shareInside)),
  ]));
  w();
  w("### References");
  w();
  if (es.some((e) => A[e].references)) {
    w(md(head, [
      row("References read", (a) => (a.references ? String(a.references.count) : "not evaluated")),
      row("With DOI", (a) => (a.references ? `${a.references.withDoi} (${pct(ratio(a.references.withDoi, a.references.count))})` : "not evaluated")),
    ]));
  } else w("Not evaluated: no adapter fills `references`.");
  w();
  w("### Retrieval");
  w();
  const R = {};
  for (const e of es) R[e] = await retrievalFor(e, scope.papers);
  sec.retrieval = R;
  const r0 = R[es[0]];
  w(`Index over the ${scope.papers.length} papers of this scope, ${queries.length} queries of \`experiments/rag-spike/queries-library.json\`; ${r0.skipped} queries skipped because their gold sources are outside the scope; ${r0.positives} positive and ${r0.negatives} negative queries used. Gold is a source id; a query counts when any gold source is among the first N distinct sources.`);
  w();
  w(md(head, [
    row("Found in top 1", (_, e) => `${R[e].top1}/${R[e].positives}`),
    row("Found in top 3", (_, e) => `${R[e].top3}/${R[e].positives}`),
    row("Found in top 5", (_, e) => `${R[e].top5}/${R[e].positives}`),
    row("no_evidence on negatives", (_, e) => `${R[e].noEvidence}/${R[e].negatives}`),
  ]));
  w();
  w("### Cost");
  w();
  w(md(head, [
    row("Seconds per paper, median", (a) => fix(a.cost.medianSeconds, 2)),
    row("Seconds, total", (a) => (a.cost.totalSeconds === null ? "n/a" : `${fix(a.cost.totalSeconds, 1)} (${a.cost.secondsPapers} papers)`)),
    row("Peak memory of the process (MB)", (a) => (a.cost.maxRssMb === null ? "n/a" : String(a.cost.maxRssMb))),
  ]));
  w();
  w("_Timings were taken while other jobs ran on the same machine._");
  w();

  w("### What each engine is best at");
  w();
  w("Rule: for each purpose the engine with the highest value of the named metric (lowest for cost); ties are listed, never broken; no value, no entry. Derived from the tables above, not a verdict: see the limits.");
  w();
  const rules = [
    ["Text coverage", "highest share of baseline words found, without the reference list (baseline excluded)", best(es, (e) => A[e].coverBody, { exclude: [BASELINE] })],
    ["Tables", "highest table recall", best(es, (e) => A[e].tables.recall)],
    ["Figures", "highest figure recall", best(es, (e) => A[e].figures.recall)],
    ["Formulas", "highest min(non-empty formulas, numbered equations) / numbered equations", best(es, (e) => A[e].formulas.recall)],
    ["Sections", "most numbered headings in strictly increasing order", best(es, (e) => A[e].sections.valid)],
    ["Regions", "highest share of blocks with an inside-page region", best(es, (e) => A[e].regions.shareInside)],
    ["References", "most references read (engines that fill them)", best(es, (e) => A[e].references?.count ?? null)],
    ["Retrieval", "most queries found in the top 5", best(es, (e) => R[e].top5)],
    ["Cost", "lowest median seconds per paper (engines with a timing)", best(es, (e) => A[e].cost.medianSeconds, { lowest: true })],
  ];
  sec.best = Object.fromEntries(rules.map(([p, rule, winners]) => [p, { rule, winners }]));
  w(md(["Purpose", "Rule", "Best"], rules.map(([p, rule, winners]) => [p, rule, winners.replace(new RegExp(`\\b${BASELINE}\\b`), label(BASELINE))]), true));
  w();
  w("### Per paper: coverage without the reference list, tables detected / expected");
  w();
  w(md(["paper", ...es.map(label)], scope.papers.map((id) => [id, ...es.map((e) => { const m = A[e].perPaper[id]; return `${e === BASELINE ? "ref" : pct(m.coverBody)}, ${m.tables}/${m.expectedTables}`; })])));
  w();
}


// ---------- Does the fusion beat its members? ----------
async function fusionSection(COMPOSITE, rulesFile) {
  if (!data[COMPOSITE]) return null;
  const members = rulesFile.members.filter((e) => data[e]);
  const refs = REFERENCES.filter((e) => data[e]);
  const papers = intersect([...members, COMPOSITE, BASELINE]);
  const ens = Object.values(data[COMPOSITE]).filter((r) => papers.includes(r.sourceId));
  const A = Object.fromEntries([...members, COMPOSITE].map((e) => [e, aggregate(e, papers)]));
  const R = Object.fromEntries(await Promise.all([...members, COMPOSITE].map(async (e) => [e, await retrievalFor(e, papers)])));
  const rk = rulesFile.purposes;
  const served = Object.keys(rk).filter((p) => rk[p].length);
  const notServed = Object.keys(rk).filter((p) => !rk[p].length);
  const ruleText = (p) => (rk[p].length ? `${p}: ${rk[p].join(" > ")}` : `${p}: no bundled source`);
  const EPS = 1e-9;
  const fsec = { papers, members, references: refs, rules: rulesFile, rows: [], reference: {} };
  (json.fusions ??= {})[COMPOSITE] = fsec;
  if (COMPOSITE === "ensemble") json.fusion = fsec;

  w(`## Does the fusion beat its members? ${COMPOSITE} (members: ${members.join(", ")})`);
  w();
  w(`The \`${COMPOSITE}\` is ${COMPOSITE === "ensemble" ? "the **bundled low-fidelity reader**" : "the **pure JS/WASM variant** of it (no native addons)"}: a composite over ${members.join(", ")} (Node-native, bundled), built by \`adapters/${COMPOSITE}.mjs\` from their cached results under the rules in \`${COMPOSITE === "ensemble" ? "fusion-rules.json" : "fusion-rules.pure.json"}\` (no engine is run). ${refs.join(" and ")} are **not members**: they are on-demand high-fidelity plugins, shown only as reference columns for "what a high-fidelity plugin adds". poppler is the text baseline, never a member.`);
  w();
  w(`Compared on the ${papers.length} papers all members and the ensemble have (${papers.join(", ")}). "Ensemble >= best member" is judged on the metric named in each row against the best of the four members only; the rule printed beside the row is the ranked source list that produced that part of the ensemble (\`first member with the purpose for the paper\`, agreement of 2+ members = high confidence, canonical text: \`${rulesFile.rules.text}\`).`);
  w();
  const rows = [
    // [purpose, metric label, rule, getter, higherIsBetter, formatter]
    ["Text", "coverage without the reference list", `text: ${rulesFile.rules.text} (canonical blocks)`, (e) => A[e].coverBody, true, pct],
    ["Regions", "share of blocks with an inside-page region", ruleText("regions"), (e) => A[e].regions.shareInside, true, pct],
    ["Tables", "table recall (count proxy)", ruleText("tables"), (e) => A[e].tables.recall, true, pct],
    ["Tables", `caption-proximity recall (within ${CAPTION_LINES} lines; engines with table regions)`, ruleText("tables"), (e) => A[e].tables.captionRecall, true, pct],
    ["Tables", "tables detected beyond expected (false-positive proxy, lower is better; members detecting none are left out)", ruleText("tables"), (e) => A[e].tables.beyondExpected, false, String],
    ["Tables", "tables with cell structure", ruleText("tables"), (e) => A[e].tables.withCells, true, String],
    ["Figures", "figure recall (count proxy)", ruleText("figures"), (e) => A[e].figures.recall, true, pct],
    ["Figures", `caption-proximity recall (\`Fig. N\` within ${CAPTION_LINES} lines of a figure region; ensemble figures need a caption by construction)`, ruleText("figures"), (e) => A[e].figures.captionRecall, true, pct],
    ["Figures", "figures detected beyond expected (lower is better)", ruleText("figures"), (e) => A[e].figures.beyondExpected, false, String],
    ["Headings", "numbered headings in increasing order", ruleText("headings"), (e) => A[e].sections.valid, true, String],
    ["Headings", "share in increasing order", ruleText("headings"), (e) => A[e].sections.validShare, true, pct],
    ["Retrieval", "queries found in top 5", "canonical blocks + heading kinds", (e) => R[e].top5, true, String],
    ["Retrieval", "queries found in top 1", "canonical blocks + heading kinds", (e) => R[e].top1, true, String],
    ["Cost", "median seconds per paper (ensemble = sum of its members', lower is better)", "all members run", (e) => A[e].cost.medianSeconds, false, (v) => fix(v, 2)],
  ];
  const tableRows = rows.map(([purpose, metric, rule, get, up, f]) => {
    // a lower-is-better count is only compared with members that detect something of the kind (zero detections is not precision)
    const detects = (e) => (purpose === "Tables" ? A[e].tables.detected : purpose === "Figures" ? A[e].figures.detected : 1) > 0;
    const vals = members.map((e) => [e, get(e)]).filter(([e, v]) => v !== null && v !== undefined && (up || detects(e)));
    const mine = get(COMPOSITE);
    const top = vals.length ? (up ? Math.max : Math.min)(...vals.map(([, v]) => v)) : null;
    const winners = vals.filter(([, v]) => top !== null && Math.abs(v - top) < EPS).map(([e]) => e);
    const same = vals.filter(([, v]) => mine !== null && mine !== undefined && Math.abs(v - mine) < EPS).map(([e]) => e);
    const ok = mine === null || mine === undefined || top === null ? null : up ? mine >= top - EPS : mine <= top + EPS;
    const verdict = ok === null ? "n/a" : ok ? "yes" : "**NO**";
    fsec.rows.push({ purpose, metric, rule, ensemble: mine, best: top, bestMembers: winners, equalsMembers: same, atLeastBest: ok });
    return [purpose, metric, rule, f(mine ?? null), vals.length ? `${f(top)} (${winners.join(", ")})` : "n/a", same.length ? same.join(", ") : "none", verdict];
  });
  w(md(["Purpose", "Metric", "Rule beside it", "Ensemble", "Best member", "Ensemble equals", ">= best member?"], tableRows, true));
  w();
  const lose = fsec.rows.filter((r) => r.atLeastBest === false);
  const tie = fsec.rows.filter((r) => r.atLeastBest && r.equalsMembers.length && Math.abs(r.ensemble - r.best) < EPS);
  const better = fsec.rows.filter((r) => r.atLeastBest && r.equalsMembers.length === 0);
  w("**Where the fusion does not help (computed from the table above):**");
  w();
  w(`- Strictly better than every member that has a value (a lower-is-better count can be a hollow win when recall is low, see its recall row): ${better.length ? better.map((r) => `${r.purpose} / ${r.metric}`).join("; ") : "none"}.`);
  w(`- Only equal to its best member (adds nothing over it): ${tie.map((r) => `${r.purpose} / ${r.metric} (= ${r.equalsMembers.join(", ")})`).join("; ") || "none"}.`);
  w(`- Worse than the best member: ${lose.map((r) => `${r.purpose} / ${r.metric} (${r.bestMembers.join(", ")})`).join("; ") || "none"}.`);
  w("- By construction the ensemble's blocks, regions and retrieval text are the canonical member's (`" + rulesFile.rules.text + "`); other members only annotate them. Retrieval can therefore differ from that member only through the heading kinds the fusion sets, and region quality cannot exceed the canonical member's own boxes.");
  w();

  // served-by, confidence, unaligned, degraded
  const tally = (f) => { const o = {}; for (const r of ens) { const k = f(r); o[k] = (o[k] ?? 0) + 1; } return o; };
  w("### Which member served each purpose");
  w();
  w("Rule: the first member of the ranked list that has an aligned element of the purpose for the paper; counts are papers.");
  w();
  const servedRows = served.map((p) => [p, rk[p].join(" > "), Object.entries(tally((r) => r.fusion.served[p] ?? "nobody")).map(([k, v]) => `${k} ${v}`).join(", ")]);
  fsec.servedBy = Object.fromEntries(served.map((p) => [p, tally((r) => r.fusion.served[p] ?? "nobody")]));
  w(md(["Purpose", "Ranked members", "Papers served by"], servedRows, true));
  w();
  w(`**Served by the bundled reader:** text, ${served.join(", ")}. **Not served by the bundled reader (needs a high-fidelity plugin, not a degradation):** ${notServed.join(", ")}.`);
  w();
  const refRows = [];
  for (const e of refs) {
    const ps = intersect([e, COMPOSITE, ...members]);
    const a = aggregate(e, ps);
    const b = aggregate(COMPOSITE, ps);
    fsec.reference[e] = { papers: ps, formulas: a.formulas, references: a.references, tables: a.tables, figures: a.figures, sections: a.sections, coverBody: a.coverBody, ensemble: { formulas: b.formulas, tables: b.tables, figures: b.figures, sections: b.sections, coverBody: b.coverBody } };
    refRows.push([`${e} (${ps.length} papers)`, `${a.formulas.detected} (${a.formulas.withText} with text) vs ensemble ${b.formulas.detected}`, a.references ? `${a.references.count} (${a.references.withDoi} with DOI) vs ensemble 0` : "not read vs ensemble 0", `${pct(a.tables.recall)} vs ensemble ${pct(b.tables.recall)}`, `${pct(a.figures.recall)} vs ensemble ${pct(b.figures.recall)}`, `${pct(a.coverBody)} vs ensemble ${pct(b.coverBody)}`]);
  }
  w("What a high-fidelity plugin adds (reference columns, **not members**; each on the papers it shares with the ensemble):");
  w();
  w(md(["Plugin", "Formulas detected", "References read", "Table recall", "Figure recall", "Coverage w/o refs"], refRows, true));
  w();

  w("### Confidence, unaligned contributions, degraded purposes");
  w();
  const countHigh = (xs) => [xs.filter((x) => x.confidence === "high").length, xs.length];
  const kinds = { blocks: ens.flatMap((r) => r.blocks), headings: ens.flatMap((r) => r.headings), tables: ens.flatMap((r) => r.tables), figures: ens.flatMap((r) => r.figures) };
  fsec.confidence = Object.fromEntries(Object.entries(kinds).map(([k, xs]) => { const [h, n] = countHigh(xs); return [k, { high: h, total: n }]; }));
  w(md(["Element", "Kept", "High confidence (2+ members)", "Low (1 member)"], Object.entries(fsec.confidence).map(([k, c]) => [k, String(c.total), `${c.high} (${pct(ratio(c.high, c.total))})`, String(c.total - c.high)]), true));
  w();
  const alt = {};
  for (const r of ens) for (const a of r.alternatives ?? []) { const k = `${a.purpose}/${a.source}`; alt[k] = (alt[k] ?? 0) + 1; }
  fsec.alternatives = alt;
  w("Note: figures are 100% high confidence because only captioned figures are kept and two engines reporting the same captioned image agree by caption number: that agreement says the caption is real, not that the box is right.");
  w();
  w(`Alternatives kept apart (aligned, not agreeing with the served source, \`preferred: false\`): ${Object.entries(alt).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}.`);
  w();
  const unal = {};
  for (const r of ens) for (const u of r.unaligned ?? []) { unal[u.source] ??= {}; unal[u.source][u.purpose] = (unal[u.source][u.purpose] ?? 0) + 1; }
  const purposesU = ["regions", "headings", "tables", "figures"];
  fsec.unaligned = unal;
  const totalIn = (m, p) => sum(ens.map((r) => (p === "regions" ? (data[m][r.sourceId]?.blocks.length ?? 0) : (data[m][r.sourceId]?.[p].length ?? 0))));
  w("Unaligned contributions per engine. Rule 2: block regions and headings attach to canonical blocks (region overlap, else a 0.8 text match); tables, figures and formulas are standalone elements keyed by page + region and are never forced onto a text block, so only an element with no region at all can be unaligned (when its text matches no block on the page). In brackets: of all the engine reported, and how many of those had no region:");
  w();
  const imgBy = {};
  for (const r of ens) for (const i of r.images ?? []) imgBy[i.source] = (imgBy[i.source] ?? 0) + 1;
  fsec.images = imgBy;
  const noRegion = (m, p) => sum(ens.map((r) => data[m][r.sourceId]?.[p].filter((x) => !x.region).length ?? 0));
  w(md(["Engine", ...purposesU, "images kept as `image` (no `Fig. N` caption; deduplicated across members, credited to the first)"], members.map((m) => [m, ...purposesU.map((p) => `${unal[m]?.[p] ?? 0} (of ${totalIn(m, p)}${p === "tables" || p === "figures" ? `; ${noRegion(m, p)} without a region` : ""})`), String(imgBy[m] ?? 0)]), false));
  w();
  const degr = tally((r) => (r.degraded.length ? r.degraded.join("+") : "none"));
  fsec.degraded = degr;
  w(`Degraded purposes (a member without a cache for the paper): ${Object.entries(degr).map(([k, v]) => `${k}: ${v} papers`).join(", ")}. Members missing per paper: ${tally((r) => r.fusion.missing.join("+") || "none") ? Object.entries(tally((r) => r.fusion.missing.join("+") || "none")).map(([k, v]) => `${k}: ${v}`).join(", ") : "none"}.`);
  w();
  const layoutShare = ratio(sum(ens.map((r) => r.blocks.filter((b) => b.layout?.source === rk.regions[0]).length)), sum(ens.map((r) => r.blocks.length)));
  fsec.layoutShare = layoutShare;
  w(`Region annotation: ${pct(layoutShare)} of the canonical blocks carry a layout annotation from ${rk.regions[0]} (the first-ranked regions source); the block's own region stays the canonical member's.`);
  w();
  return { A, R, members, papers, fsec };
}

const FS = {};
for (const c of COMPOSITES) {
  const rf = c === COMPOSITE ? rulesFile : pureRules;
  FS[c] = await fusionSection(c, rf);
}

const LOO_LP = "ensemble-no-liteparse", LOO_IN = "ensemble-no-inspector";
if (FS[COMPOSITE] && FS[PURE] && data[LOO_LP] && data[LOO_IN]) {
  const F = FS[COMPOSITE], P = FS[PURE];
  const papers = F.papers;
  const ag = (e) => aggregate(e, papers);
  const rtEngines = [COMPOSITE, PURE, LOO_LP, LOO_IN, ...F.members];
  const RT = Object.fromEntries(await Promise.all(rtEngines.map(async (e) => [e, await retrievalFor(e, papers)])));
  const pureMembers = pureRules.members.filter((m) => data[m]);
  const nativeMembers = NATIVE.filter((m) => data[m]);
  const rs = (c) => Object.values(data[c]).filter((r) => papers.includes(r.sourceId));
  const share = (c, f) => { const all = rs(c).flatMap((r) => r.blocks); return ratio(all.filter(f).length, all.length); };
  const highShare = (c, k) => { const xs = rs(c).flatMap((r) => r[k]); return ratio(xs.filter((x) => x.confidence === "high").length, xs.length); };
  const isComp = (e) => COMPOSITES.includes(e) || AUX.includes(e);
  const rows = [
    ["Regions", "blocks with an inside-page region", (e) => ag(e).regions.shareInside, true, pct],
    ["Regions", "blocks with a layout annotation from another member", (e) => (isComp(e) ? share(e, (b) => b.layout) : null), true, pct],
    ["Tables", "table recall (count proxy)", (e) => ag(e).tables.recall, true, pct],
    ["Tables", "caption-proximity recall", (e) => ag(e).tables.captionRecall, true, pct],
    ["Tables", "tables kept", (e) => ag(e).tables.detected, true, String],
    ["Tables", "tables beyond expected (lower is better)", (e) => ag(e).tables.beyondExpected, false, String],
    ["Tables", "tables with cell structure", (e) => ag(e).tables.withCells, true, String],
    ["Tables", "share of kept tables with high confidence", (e) => (isComp(e) ? highShare(e, "tables") : null), true, pct],
    ["Headings", "numbered headings in increasing order", (e) => ag(e).sections.valid, true, String],
    ["Headings", "share in increasing order", (e) => ag(e).sections.validShare, true, pct],
    ["Figures", "figure recall (count proxy)", (e) => ag(e).figures.recall, true, pct],
    ["Figures", "caption-proximity recall", (e) => ag(e).figures.captionRecall, true, pct],
    ["Figures", "figures kept", (e) => ag(e).figures.detected, true, String],
    ["Figures", "figures beyond expected (lower is better)", (e) => ag(e).figures.beyondExpected, false, String],
    ["Text", "coverage without the reference list", (e) => ag(e).coverBody, true, pct],
    ["Retrieval", "queries in top 5", (e) => RT[e].top5, true, String],
    ["Retrieval", "queries in top 1", (e) => RT[e].top1, true, String],
    ["Cost", "median seconds per paper (sum over members; lower is better)", (e) => ag(e).cost.medianSeconds, false, (v) => fix(v, 2)],
  ];
  const bestOf = (es, get, up) => { const c = es.map((e) => [e, get(e)]).filter(([, v]) => v !== null && v !== undefined); if (!c.length) return null; const t = (up ? Math.max : Math.min)(...c.map(([, v]) => v)); return { v: t, e: c.filter(([, v]) => Math.abs(v - t) < 1e-9).map(([e]) => e) }; };
  const delta = (get, up, f, from, to) => {
    const a = get(from), b = get(to);
    if (a === null || a === undefined || b === null || b === undefined) return { text: "n/a", verdict: "n/a", d: null };
    const d = b - a;
    const verdict = Math.abs(d) < 1e-9 ? "nothing" : (d > 0) === up ? "adds" : "**worse**";
    return { d, verdict, text: `${d > 0 ? "+" : ""}${f === pct ? `${(d * 100).toFixed(1)} pt` : f === String ? d : d.toFixed(2)} (${verdict})` };
  };
  const out2 = [];
  w(`## What do the native members buy? One at a time and together`);
  w();
  w(`Four composites on the same ${papers.length} papers, plus the two single-native leave-one-out variants. \`${PURE}\` = ${pureRules.members.join(" + ")} (pure JS/WASM); \`${LOO_LP}\` = ${data[LOO_LP] ? JSON.parse(readFileSync(join(here, "fusion-rules.no-liteparse.json"), "utf8")).members.join(" + ") : ""}; \`${LOO_IN}\` = ${JSON.parse(readFileSync(join(here, "fusion-rules.no-inspector.json"), "utf8")).members.join(" + ")}; \`${COMPOSITE}\` = ${rulesFile.members.join(" + ")}. The native addons are ${NATIVE.join(" and ")}. **liteparse adds** = ${COMPOSITE} minus ${LOO_LP}; **pdf-inspector adds** = ${COMPOSITE} minus ${LOO_IN}; **both** = ${COMPOSITE} minus ${PURE} (higher is better unless marked). Rankings: the leave-one-out files are the four-member ranking minus the removed member, so \`${LOO_IN}\` has no figure source (pdf-oxide is not ranked for figures in the four-member file) and \`${LOO_LP}\` takes tables from pdf-inspector alone; the pure lists put pdf-oxide as table and figure source. Part of any difference is therefore the ranking, not the engine.`);
  w();
  const body = rows.map(([purpose, metric, get, up, f]) => {
    const dl = delta(get, up, f, LOO_LP, COMPOSITE), di = delta(get, up, f, LOO_IN, COMPOSITE), db = delta(get, up, f, PURE, COMPOSITE);
    out2.push({ purpose, metric, values: Object.fromEntries([PURE, LOO_LP, LOO_IN, COMPOSITE].map((e) => [e, get(e) ?? null])), liteparseAdds: { delta: dl.d, verdict: dl.verdict }, inspectorAdds: { delta: di.d, verdict: di.verdict }, bothAdd: { delta: db.d, verdict: db.verdict }, bestPureMember: bestOf(pureMembers, get, up), bestNativeMember: bestOf(nativeMembers, get, up) });
    return [purpose, metric, ...[PURE, LOO_LP, LOO_IN, COMPOSITE].map((e) => f(get(e) ?? null)), dl.text, di.text, db.text];
  });
  (json.price ??= {}).rows = out2;
  w(md(["Purpose", "Metric", PURE, LOO_LP, LOO_IN, COMPOSITE, "liteparse adds", "pdf-inspector adds", "both add"], body, true));
  w();
  const names = (key, v) => out2.filter((r) => r[key].verdict === v).map((r) => `${r.purpose} / ${r.metric}`).join("; ") || "none";
  w("**What each native addon buys (computed from the table above):**");
  w();
  for (const [key, label] of [["liteparseAdds", "liteparse"], ["inspectorAdds", "pdf-inspector"], ["bothAdd", "both natives vs pure"]]) {
    w(`- ${label}: adds ${names(key, "adds")}. Nothing: ${names(key, "nothing")}. Worse: ${names(key, "**worse**")}.`);
  }
  w("- Block text, block regions and retrieval text are pdfjs's in every composite, so no native addon can change text coverage or the regions metric; they change layout annotations, headings, tables and figures.");
  w();
}

// ---------- Tuned rules on held-out papers ----------
const tunedPath = join(here, "fusion-rules.tuned.json"), routerPath = join(here, "fusion-rules.router.json");
if (existsSync(tunedPath) && existsSync(routerPath)) {
  const tune = await import("./tune-rules.mjs");
  const { fuse } = await import("./adapters/ensemble.mjs");
  const tunedFile = JSON.parse(readFileSync(tunedPath, "utf8"));
  const routerFile = JSON.parse(readFileSync(routerPath, "utf8"));
  const T = tunedFile.tuning;
  const members = tunedFile.members.filter((e) => data[e]);
  const halves = { A: T.halves.A.papers, B: T.halves.B.papers };
  const all = [...halves.A, ...halves.B].sort();
  // the metrics tune-rules.mjs ranks by must be the report's own: fail loudly when they diverge
  for (const e of members) {
    const m = tune.measure(data, e, all), a = aggregate(e, all);
    const pairs = [["text", m.text.primary, a.coverBody], ["regions", m.regions.primary, a.regions.shareInside], ["tables", m.tables.primary, a.tables.captionRecall], ["figures", m.figures.primary, a.figures.captionRecall]];
    for (const [k, x, y] of pairs) if ((x === null) !== (y === null) || (x !== null && Math.abs(x - y) > 1e-9)) throw new Error(`tune-rules.mjs and report.mjs disagree on ${e} ${k}: ${x} vs ${y}`);
  }
  const rulesFor = (file, half, id) => ({ ...file, id, rules: T.halves[half].rules, purposes: T.halves[half].purposes });
  // cross-fitted ensembles: a paper of half H is fused with the ranking derived on the other half
  const CV = { tuned: "ensemble-tuned@heldout", router: "ensemble-router@heldout" };
  data[CV.tuned] = {}; data[CV.router] = {};
  for (const H of ["A", "B"]) {
    const O = H === "A" ? "B" : "A";
    for (const id of halves[H]) {
      const results = Object.fromEntries(members.map((m) => [m, data[m][id]]));
      for (const [key, file] of [["tuned", tunedFile], ["router", routerFile]]) {
        const res = fuse(results, rulesFor(file, O, CV[key]));
        res.pageSizes = results[res.fusion.textFrom].pageSizes; // run.mjs adds it for cached results
        data[CV[key]][id] = res;
      }
    }
  }
  const cols = [...members, COMPOSITE, PURE, CV.tuned, CV.router];
  const colLabel = (e) => (e === CV.tuned ? "tuned (held-out)" : e === CV.router ? "router (held-out)" : e === COMPOSITE ? "untuned ensemble" : e === PURE ? "ensemble-pure" : e);
  const P = tune.PURPOSES;
  const rk = (half, p) => T.halves[half].purposes[p === "text" ? "regions" : p] && (p === "text" ? [T.halves[half].rules.text, ...T.halves[half].rules.textFallback] : T.halves[half].purposes[p]);
  const fmtV = (v, p) => (v === null || v === undefined ? "n/a" : p === "headings" ? String(v) : pct(v));
  const sets = { "half A (12 papers, ranking derived on B)": { papers: halves.A, from: "B" }, "half B (12 papers, ranking derived on A)": { papers: halves.B, from: "A" }, "all 24 papers, each judged with the ranking derived on the other half": { papers: all, from: null } };
  const tj = { rule: T.rule, metrics: T.metrics, halvesAgree: T.halvesAgree, rankings: { A: Object.fromEntries(P.map((p) => [p, rk("A", p)])), B: Object.fromEntries(P.map((p) => [p, rk("B", p)])) }, ties: { A: Object.fromEntries(P.map((p) => [p, T.halves.A.derived[p].ties])), B: Object.fromEntries(P.map((p) => [p, T.halves.B.derived[p].ties])) }, sets: {} };
  json.tuned = tj;
  w("## Tuned rules on held-out papers");
  w();
  w("The ranking of each purpose is derived from measured results by `tune-rules.mjs` (printed in its output and stored in `fusion-rules.tuned.json`). To avoid judging a rule on the data it was fitted on, the 24 papers are split by sorted source id, alternating (A = 1st, 3rd, ...; B = 2nd, 4th, ...); the ranking derived on one half is applied to the other, and every number below is on papers the ranking never saw. The `ensemble-tuned` / `ensemble-router` columns of the cache (derived on all 24 papers) are in-sample and are not used here. The router has the same ranking but no alignment, agreement or captions: each purpose is taken as is from the first-ranked member that has it (text and regions from the first-ranked text member).");
  w();
  w(`**Rule** (members ranked by the primary metric, then the secondary; members tied on both are listed as ties; a member without the capability is left out): ${P.map((p) => `${p}: ${T.metrics[p].primary}, then ${T.metrics[p].secondary}`).join("; ")}.`);
  w();
  w("**Derived rankings** (first = source of truth):");
  w();
  const tieText = (half, p) => { const t = T.halves[half].derived[p].ties; return t.length ? ` (ties: ${t.map((g) => g.join(" = ")).join("; ")})` : ""; };
  w(md(["Purpose", "Derived on half A", "Derived on half B", "Rankings identical?", "First-ranked identical?"], P.map((p) => [p, `${rk("A", p).join(" > ")}${tieText("A", p)}`, `${rk("B", p).join(" > ")}${tieText("B", p)}`, T.halvesAgree[p] ? "yes" : "**no**", rk("A", p)[0] === rk("B", p)[0] ? "yes" : "**no**"]), true));
  w();
  w(`Four-member untuned rule for comparison: text pdfjs; ${Object.entries(rulesFile.purposes).filter(([, v]) => v.length).map(([p, v]) => `${p} ${v.join(" > ")}`).join("; ")}.`);
  w();
  for (const [name, set] of Object.entries(sets)) {
    const M = Object.fromEntries(cols.map((e) => [e, tune.measure(data, e, set.papers)]));
    const sec = {};
    w(`### Held-out: ${name}`);
    w();
    w(md(["Purpose: primary metric (secondary)", ...cols.map(colLabel)], P.map((p) => [`${p}: ${T.metrics[p].primary.split(" (")[0].split(", summed")[0]}`, ...cols.map((e) => `${fmtV(M[e][p].primary, p)} (${p === "headings" ? pct(M[e][p].secondary) : pct(M[e][p].secondary)})`)]), true));
    w();
    const cmp = (a, b, p) => (a === null || b === null ? "n/a" : Math.abs(a - b) < 1e-9 ? "equal" : a > b ? "better" : "worse");
    const rows2 = P.map((p) => {
      const bestV = Math.max(...members.map((e) => M[e][p].primary ?? -Infinity));
      const bestE = members.filter((e) => (M[e][p].primary ?? -Infinity) === bestV);
      const t = M[CV.tuned][p].primary, r = M[CV.router][p].primary, u = M[COMPOSITE][p].primary;
      const vsBest = cmp(t, Number.isFinite(bestV) ? bestV : null, p);
      const ts = M[CV.tuned][p].secondary, rsec = M[CV.router][p].secondary;
      sec[p] = { tunedSecondary: ts, routerSecondary: rsec, tuned: t, router: r, untuned: u, pure: M[PURE][p].primary, best: Number.isFinite(bestV) ? bestV : null, bestMembers: bestE, tunedVsBest: vsBest, tunedVsRouter: cmp(t, r, p), tunedVsUntuned: cmp(t, u, p) };
      const rank = set.from ? rk(set.from, p) : null;
      return [p, rank ? rank.join(" > ") : "per paper, the other half's ranking", fmtV(t, p), fmtV(r, p), fmtV(u, p), fmtV(M[PURE][p].primary, p), Number.isFinite(bestV) ? `${fmtV(bestV, p)} (${bestE.join(", ")})` : "n/a", vsBest === "better" ? "**better**" : vsBest === "equal" ? "equal" : vsBest === "worse" ? "**worse**" : vsBest, cmp(t, r, p), `${pct(ts)} / ${pct(rsec)}`];
    });
    tj.sets[name] = sec;
    w(md(["Purpose", "Rule (ranking applied)", "Tuned", "Router", "Untuned ensemble", "ensemble-pure", "Best single member", "Tuned vs best member", "Tuned vs router (primary)", "Secondary: tuned / router"], rows2, true));
    w();
    if (set.papers === all) {
      const R = Object.fromEntries(await Promise.all(cols.map(async (e) => [e, await retrievalFor(e, all)])));
      tj.retrieval = Object.fromEntries(cols.map((e) => [e, { top1: R[e].top1, top5: R[e].top5, positives: R[e].positives }]));
      w(`Retrieval on all 24 papers (cross-fitted): ${cols.map((e) => `${colLabel(e)} top 5 ${R[e].top5}/${R[e].positives}, top 1 ${R[e].top1}/${R[e].positives}`).join("; ")}.`);
      w();
    }
  }
  const pooled = tj.sets[Object.keys(sets)[2]];
  const cats = (key, v) => P.filter((p) => pooled[p][key] === v);
  w("**Reading (computed from the all-24 held-out table):**");
  w();
  w(`- Tuned ensemble better than the best single member: ${cats("tunedVsBest", "better").join(", ") || "none"}; equal: ${cats("tunedVsBest", "equal").join(", ") || "none"}; worse: ${cats("tunedVsBest", "worse").join(", ") || "none"}.`);
  w(`- Tuned ensemble versus the router (same ranking, no alignment or agreement): better ${cats("tunedVsRouter", "better").join(", ") || "none"}; equal ${cats("tunedVsRouter", "equal").join(", ") || "none"}; worse ${cats("tunedVsRouter", "worse").join(", ") || "none"}. **Where the two are equal or the router is better, the fusion machinery (alignment, deduplication, caption filtering, agreement) adds nothing beyond using the best-ranked member per purpose.** Text and regions are the first-ranked member's blocks in both by construction.`);
  const secDiff = P.filter((p) => pooled[p].tunedSecondary !== null && pooled[p].routerSecondary !== null && Math.abs(pooled[p].tunedSecondary - pooled[p].routerSecondary) > 1e-9);
  w(`- Where the tuned ensemble and the router differ at all it is on the secondary (count) metric: ${secDiff.map((p) => `${p} ${pct(pooled[p].tunedSecondary)} tuned against ${pct(pooled[p].routerSecondary)} router`).join("; ") || "nowhere"}. For tables and figures the machinery drops elements that cannot be tied to a caption or that duplicate another member's. Detected beyond expected (false-positive proxy, lower is better) over the 24 papers: tables ${aggregate(CV.tuned, all).tables.beyondExpected} tuned against ${aggregate(CV.router, all).tables.beyondExpected} router, figures ${aggregate(CV.tuned, all).figures.beyondExpected} tuned against ${aggregate(CV.router, all).figures.beyondExpected} router (a router figure list holds every embedded image). So the one measurable benefit of the machinery is fewer extra figures; its price is lower count recall. The proxy cannot say whether the dropped elements were real.`);
  w("- Regions: the ensemble's block regions are its text member's own boxes, so it cannot reach the best regions member unless that member is also the text member.");
  w(`- Tuned versus the untuned four-member ensemble: better ${cats("tunedVsUntuned", "better").join(", ") || "none"}; equal ${cats("tunedVsUntuned", "equal").join(", ") || "none"}; worse ${cats("tunedVsUntuned", "worse").join(", ") || "none"}.`);
  w(`- Do the halves agree on the ranking? ${P.map((p) => `${p} ${T.halvesAgree[p] ? "yes" : "no"}`).join(", ")}. Where they do not, the ranking is not stable on 12 papers and the held-out comparison is the honest one.`);
  w();
}

// ---------- the bundled low-fidelity layout provider (slice 1), run for real ----------
if (data.lowfi) {
  const lfPapers = Object.keys(data.lowfi).sort();
  const everyPaper = Object.keys(data[BASELINE]).sort();
  const failed = everyPaper.filter((id) => !data.lowfi[id]);
  const refCols = ["ensemble-router", "ensemble-tuned", "ensemble", "pdfjs", "liteparse"].filter((e) => data[e]);
  const cols = ["lowfi", ...(data["lowfi-pdfjs-only"] ? ["lowfi-pdfjs-only"] : []), ...refCols];
  const A = Object.fromEntries(cols.map((e) => [e, aggregate(e, lfPapers)]));
  const A24 = Object.fromEntries(refCols.map((e) => [e, aggregate(e, everyPaper)]));
  const RT = Object.fromEntries(await Promise.all(cols.map(async (e) => [e, await retrievalFor(e, lfPapers)])));
  const RT24 = Object.fromEntries(await Promise.all(refCols.map(async (e) => [e, await retrievalFor(e, everyPaper)])));
  const lfRs = lfPapers.map((id) => data.lowfi[id]);
  const tc = (a) => `${pct(a.tables.captionRecall)} (${a.tables.captionNear}/${a.tables.captionLocated})`;
  const fc = (a) => `${pct(a.figures.captionRecall)} (${a.figures.captionNear}/${a.figures.captionLocated})`;
  const metrics = [
    ["Tables: caption-proximity recall", (a) => tc(a)],
    ["Tables: count recall (min(detected, expected) / expected)", (a) => pct(a.tables.recall)],
    ["Tables kept", (a) => String(a.tables.detected)],
    ["Tables beyond expected (lower is better)", (a) => String(a.tables.beyondExpected)],
    ["Tables with cell structure", (a) => String(a.tables.withCells)],
    ["Figures: caption-proximity recall", (a) => fc(a)],
    ["Figures: count recall", (a) => pct(a.figures.recall)],
    ["Figures kept", (a) => String(a.figures.detected)],
    ["Figures beyond expected (lower is better)", (a) => String(a.figures.beyondExpected)],
    ["Text: word coverage without the reference list", (a) => pct(a.coverBody)],
    ["Text: word coverage of all baseline words", (a) => pct(a.coverAll)],
    ["Regions: blocks with an inside-page region", (a) => pct(a.regions.shareInside)],
    ["Cost: median seconds per paper (sum over members for the composites)", (a) => fix(a.cost.medianSeconds, 2)],
  ];
  w("## Low-fidelity layout provider (slice 1)");
  w();
  w(`The bundled provider \`lowfi\` (\`packages/harness/src/lowfi-provider.ts\`: pdfjs-dist for text, headings and images; liteparse for tables and layout blocks; figures only with a \`Fig. N\` caption in reach) run for real through \`adapters/lowfi.mjs\`, which reads back the STORED raw output (\`pdf-layout@1\`) with the product parser. Papers: ${lfPapers.length} of ${everyPaper.length}${failed.length ? `; **${failed.join(", ")} not read**: the product's PDF limits (100 pages) stop it, exactly as they stop \`pdfjs-text@1\`` : ""}. Columns marked 24 are the same engine on all ${everyPaper.length} papers. \`ensemble-router\` and \`ensemble-tuned\` are the in-sample composites of the cache (derived on all 24 papers), \`ensemble\` the untuned four-member one.`);
  w();
  w(md(["Metric", ...cols.map((e) => `${e} (${lfPapers.length})`), ...refCols.map((e) => `${e} (24)`)], metrics.map(([name, f]) => [name, ...cols.map((e) => f(A[e])), ...refCols.map((e) => f(A24[e]))]), true));
  w();
  w(md(["Retrieval (harness index, 24 queries file)", ...cols.map((e) => `${e} (${lfPapers.length})`), ...refCols.map((e) => `${e} (24)`)], [["queries in top 5", ...cols.map((e) => `${RT[e].top5}/${RT[e].positives}`), ...refCols.map((e) => `${RT24[e].top5}/${RT24[e].positives}`)], ["queries in top 1", ...cols.map((e) => `${RT[e].top1}/${RT[e].positives}`), ...refCols.map((e) => `${RT24[e].top1}/${RT24[e].positives}`)]], true));
  w();
  const tablesOf = lfRs.flatMap((r) => r.tables);
  const imgs = lfRs.flatMap((r) => r.images ?? []);
  const degradedPapers = lfRs.filter((r) => (r.degraded ?? []).length);
  const rawBytes = lfRs.map((r) => r.notes?.rawBytes).filter((v) => typeof v === "number");
  json.lowfi = { papers: lfPapers, notRead: failed, columns: cols, refColumns: refCols, onLowfiPapers: Object.fromEntries(cols.map((e) => [e, { tableCaptionRecall: A[e].tables.captionRecall, tableCaptionNear: A[e].tables.captionNear, tableCaptionLocated: A[e].tables.captionLocated, tableCountRecall: A[e].tables.recall, tables: A[e].tables.detected, tablesBeyondExpected: A[e].tables.beyondExpected, figureCaptionRecall: A[e].figures.captionRecall, figureCaptionNear: A[e].figures.captionNear, figureCaptionLocated: A[e].figures.captionLocated, figures: A[e].figures.detected, figuresBeyondExpected: A[e].figures.beyondExpected, coverBody: A[e].coverBody, coverAll: A[e].coverAll, regionsInside: A[e].regions.shareInside, medianSeconds: A[e].cost.medianSeconds, top5: RT[e].top5, top1: RT[e].top1, positives: RT[e].positives }])), on24: Object.fromEntries(refCols.map((e) => [e, { tableCaptionRecall: A24[e].tables.captionRecall, figureCaptionRecall: A24[e].figures.captionRecall, coverBody: A24[e].coverBody, medianSeconds: A24[e].cost.medianSeconds, top5: RT24[e].top5, top1: RT24[e].top1 }])), lowfiOnly: { tablesHigh: tablesOf.filter((t) => t.confidence === "high").length, tablesLow: tablesOf.filter((t) => t.confidence === "low").length, imagesNotFigures: imgs.length, papersDegraded: degradedPapers.length, medianRawBytes: median(rawBytes), maxRawBytes: Math.max(...rawBytes) } };
  w(`**lowfi only:** ${tablesOf.length} tables kept, ${json.lowfi.lowfiOnly.tablesHigh} with a caption in reach (high confidence) and ${json.lowfi.lowfiOnly.tablesLow} without (low); ${imgs.length} embedded images dropped to low-confidence \`images\` because no \`Fig. N\` caption was in reach; ${degradedPapers.length} papers degraded; stored raw output median ${Math.round(median(rawBytes) / 1024)} KiB, largest ${Math.round(Math.max(...rawBytes) / 1024)} KiB.`);
  w();
}

writeFileSync(join(here, "report.md"), `${out.join("\n")}\n`);
writeFileSync(join(here, "report.json"), `${JSON.stringify(json, null, 1)}\n`);
console.log(out.join("\n"));

// ADR-0018 spike. Same chunks for every arm; gold is paper-level (queries.json).
// Arms: L0 the library's production retrieve (AND of all terms), L1 BM25 over an OR of the
// content terms, V vectors in LanceDB, H reciprocal-rank fusion of L1 and V.
import { readdirSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { buildRetrievalIndex, retrieve } from "../../packages/library/dist/retrieve.js";
import { pipeline, env } from "@huggingface/transformers";
import * as lancedb from "@lancedb/lancedb";

const LEXICAL_ONLY = process.env.LEXICAL_ONLY === "1";
const MODEL = process.env.MODEL ?? "Xenova/multilingual-e5-small";
const TXT = "private/txt";
const queries = JSON.parse(readFileSync("queries.json", "utf8"));
env.cacheDir = "private/models";

// ---- chunks -------------------------------------------------------------
const chunks = [];
for (const file of readdirSync(TXT).sort()) {
  const source = file.replace(/\.txt$/, "");
  const paragraphs = readFileSync(join(TXT, file), "utf8").split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  let buffer = "";
  let offset = 0;
  let start = 0;
  const flush = () => {
    if (buffer.length >= 150) chunks.push({ id: chunks.length, source, text: buffer, start, end: start + buffer.length });
    buffer = "";
  };
  for (const p of paragraphs) {
    if (buffer === "") start = offset;
    buffer = buffer === "" ? p : `${buffer} ${p}`;
    offset += p.length + 1;
    if (buffer.length >= 900) flush();
  }
  flush();
}
console.log(`chunks: ${chunks.length} from ${new Set(chunks.map((c) => c.source)).size} sources`);

const goldOf = (q) => (source) => q.gold.some((g) => source.startsWith(g));
const sourcesOf = (ranked) => [...new Set(ranked.map((c) => c.source))];

// ---- L0: production retrieve ---------------------------------------------
const t0 = performance.now();
const bySource = new Map();
for (const c of chunks) {
  if (!bySource.has(c.source)) bySource.set(c.source, []);
  bySource.get(c.source).push(c);
}
const inputs = [...bySource].map(([sourceId, list]) => ({
  sourceId,
  extracted: {
    status: "extracted",
    extractor: "spike-pdftotext",
    text: "",
    textHash: sourceId,
    blocks: list.map((c) => ({ kind: "paragraph", section: "", text: c.text, start: c.start, end: c.end })),
  },
}));
const l0Index = await buildRetrievalIndex(inputs);
const l0Build = performance.now() - t0;
const l0 = (q) => retrieve(l0Index, q, { limit: 100 }).hits.map((h) => ({ source: h.sourceId }));

// ---- L1: BM25, OR of content terms ----------------------------------------
const STOP = new Set("a an the of to in on for and or is are be by with from as at that this it its how do i can what which when where why does so not no only out into over than then them they their there these those have has had more most such we you your one two using used use between about without while".split(" "));
const t1 = performance.now();
const db = new DatabaseSync(":memory:");
db.exec("CREATE VIRTUAL TABLE b USING fts5(text, id UNINDEXED, tokenize='unicode61 remove_diacritics 2')");
const ins = db.prepare("INSERT INTO b(text,id) VALUES(?,?)");
for (const c of chunks) ins.run(c.text, c.id);
const l1Build = performance.now() - t1;
const l1 = (q, n = 100) => {
  const terms = [...new Set((q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => !STOP.has(t) && t.length > 1))];
  if (terms.length === 0) return [];
  const match = terms.map((t) => `"${t}"`).join(" OR ");
  return db.prepare("SELECT id FROM b WHERE b MATCH ? ORDER BY bm25(b) LIMIT ?").all(match, n).map((r) => chunks[Number(r.id)]);
};

// ---- V: embeddings in LanceDB ---------------------------------------------
let table;
let rows = [{ vector: [] }];
let vBuild = 0;
let embed;
let v = async () => [];
if (!LEXICAL_ONLY) {
rmSync("private/lance", { recursive: true, force: true });
const extractor = await pipeline("feature-extraction", MODEL, { dtype: "q8" });
const e5 = MODEL.includes("e5");
embed = async (texts, prefix) => {
  const out = await extractor(texts.map((t) => (e5 ? `${prefix}: ${t}` : t)), { pooling: "mean", normalize: true });
  return out.tolist();
};
const t2 = performance.now();
rows = [];
for (let i = 0; i < chunks.length; i += 32) {
  const batch = chunks.slice(i, i + 32);
  const vecs = await embed(batch.map((c) => c.text.slice(0, 2000)), "passage");
  batch.forEach((c, j) => rows.push({ id: c.id, vector: vecs[j] }));
  if (i % 640 === 0) console.log(`embedded ${i}/${chunks.length}`);
}
const lance = await lancedb.connect("private/lance");
table = await lance.createTable("chunks", rows);
vBuild = performance.now() - t2;
v = async (q, n = 100) => {
  const [vec] = await embed([q], "query");
  const res = await table.search(vec).distanceType("cosine").limit(n).toArray();
  return res.map((r) => chunks[Number(r.id)]);
};

// ---- H: RRF -----------------------------------------------------------------
const rrf = (...lists) => {
  const score = new Map();
  for (const list of lists) list.forEach((c, i) => score.set(c.id, (score.get(c.id) ?? 0) + 1 / (60 + i + 1)));
  return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => chunks[id]);
};
}
const sizeOf = (dir) => {
  let n = 0;
  for (const f of readdirSync(dir, { withFileTypes: true, recursive: true })) if (f.isFile()) n += statSync(join(f.parentPath, f.name)).size;
  return n;
};

// ---- evaluation ---------------------------------------------------------------
const arms = LEXICAL_ONLY
  ? { L0: async (q) => l0(q), L1: async (q) => l1(q) }
  : { L0: async (q) => l0(q), L1: async (q) => l1(q), V: v, H: async (q) => rrf(l1(q), await v(q)) };
const results = [];
for (const q of queries) {
  const isGold = goldOf(q);
  const row = { id: q.id, kind: q.kind, query: q.query, arms: {} };
  for (const [name, arm] of Object.entries(arms)) {
    const ranked = sourcesOf(await arm(q.query));
    const rank = ranked.findIndex(isGold) + 1;
    row.arms[name] = {
      firstGoldRank: rank === 0 ? null : rank,
      hit5: ranked.slice(0, 5).some(isGold),
      goldInTop10: q.gold.filter((g) => ranked.slice(0, 10).some((s) => s.startsWith(g))).length,
      returned: ranked.length,
    };
  }
  results.push(row);
}

const summary = {};
for (const kind of ["all", "paraphrase", "crosslingual", "keyword"]) {
  const rs = results.filter((r) => kind === "all" || r.kind === kind);
  summary[kind] = { n: rs.length };
  for (const name of Object.keys(arms)) {
    const hit5 = rs.filter((r) => r.arms[name].hit5).length;
    const mrr = rs.reduce((s, r) => s + (r.arms[name].firstGoldRank ? 1 / r.arms[name].firstGoldRank : 0), 0) / rs.length;
    const empty = rs.filter((r) => r.arms[name].returned === 0).length;
    summary[kind][name] = { hit5, mrr: Number(mrr.toFixed(3)), empty };
  }
}
const cost = {
  model: MODEL,
  chunks: chunks.length,
  l0BuildMs: Math.round(l0Build),
  l1BuildMs: Math.round(l1Build),
  vectorBuildMs: Math.round(vBuild),
  lanceBytes: LEXICAL_ONLY ? 0 : sizeOf("private/lance"),
  dim: rows[0].vector.length,
};
writeFileSync(LEXICAL_ONLY ? "results-lexical.json" : "results.json", `${JSON.stringify({ summary, cost, results }, null, 1)}\n`);
console.log(JSON.stringify({ summary, cost }, null, 1));

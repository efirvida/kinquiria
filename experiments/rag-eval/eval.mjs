// Retrieval metrics for every arm on the 26 queries. Usage: node eval.mjs   (writes data/eval.json)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { loadCorpus, withContext } from "./chunks.mjs";
import { contentTerms, lexicalIndex, loadExtra, loadQueries, loadQueriesEn, matchedTerms, rrf } from "./fusion.mjs";
import { auc, bestThreshold, convex, looErrors, mean, percentileRanks, termShare, vectorFirst, zscore } from "./signals.mjs";
import * as memory from "./stores/memory.mjs";

const ROOT = process.argv[2] ?? "/tmp/rag-ws/test";
const LIB = new URL("../../packages/library/dist", import.meta.url).pathname;
const CHUNKS = 30; // chunks per arm per query; sources are the distinct sources of this list, in order
const POOL = 100; // candidates per signal before fusion
const queries = loadQueries();
const { chunks, inputs, lib } = await loadCorpus(ROOT, LIB);
const stored = JSON.parse(readFileSync("data/chunks.json", "utf8"));
if (stored.length !== chunks.length || stored.some((c, i) => c.id !== chunks[i].id)) throw new Error("data/chunks.json is stale: run prep.mjs");

// ---- signals: each returns, per query, a ranked list of chunk indices (+ evidence for the no-evidence rule)
const lexL1 = lexicalIndex(chunks.map((c) => c.text));
const lexL2 = lexicalIndex(chunks.map(withContext));
const lexical = (index, texts) => (q) => {
  const { terms, hits } = index.search(q.text, POOL);
  const top = hits[0];
  const matched = top ? matchedTerms(texts[top.idx], terms) : 0;
  return { list: hits.map((h) => h.idx), top1: { matched, terms: terms.length, score: top?.score ?? 0 } };
};
const l1 = lexical(lexL1, chunks.map((c) => c.text));
const l2 = lexical(lexL2, chunks.map(withContext));

async function vectorSignal(tag) {
  const meta = JSON.parse(readFileSync(`data/vectors-${tag}.json`, "utf8"));
  const f32 = (p) => { const b = readFileSync(p); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
  const vecs = f32(`data/vectors-${tag}.f32`);
  const qv = f32(`data/queries-${tag}.f32`);
  const store = await memory.build({ dim: meta.dim, vectors: vecs });
  const out = [];
  for (let i = 0; i < queries.length; i++) {
    const hits = await store.search(qv.subarray(i * meta.dim, (i + 1) * meta.dim), POOL);
    out.push({ list: hits.map((h) => h.idx), top1: { cosine: hits[0].score } });
  }
  return { meta, out };
}
const vec = {};
for (const tag of ["e5", "e5nc", "minilm"]) if (existsSync(`data/vectors-${tag}.f32`)) vec[tag] = await vectorSignal(tag);

// ---- arms: ranked chunk lists
const arms = {}; // name -> per query {chunks:[{sourceId,kind,section,idx?}], signals}
const asChunks = (list) => list.slice(0, CHUNKS).map((idx) => ({ sourceId: chunks[idx].sourceId, kind: chunks[idx].kind, section: chunks[idx].section, idx }));

// L0: production retrieve over the same texts (blocks as extracted, not my chunks)
{
  const index = await lib.buildRetrievalIndex(inputs);
  arms.L0 = queries.map((q) => {
    const r = lib.retrieve(index, q.text, { limit: CHUNKS });
    const top = r.hits[0];
    return { chunks: r.hits.map((h) => ({ sourceId: h.sourceId, kind: h.kind, section: h.section })), signals: { lex: top ? { matched: top.matchedTerms, terms: top.queryTerms } : { matched: 0, terms: 0 } }, status: r.status };
  });
}
const lexArm = (fn) => queries.map((q) => { const s = fn(q); return { chunks: asChunks(s.list), signals: { lex: s.top1 } }; });
arms.L1 = lexArm(l1);
arms.L2 = lexArm(l2);
const fuse = (a, b, weights) => (q, i) => ({ chunks: asChunks(rrf([a(q, i).list, b(i).list], { k: 60, weights }).map((x) => x.id)), signals: { lex: a(q, i).top1, vec: b(i).top1 } });
const vsig = (tag) => (i) => vec[tag].out[i];
for (const tag of Object.keys(vec)) {
  const name = tag === "e5" ? "V" : tag === "e5nc" ? "V-ctxless" : `V-${tag}`;
  arms[name] = queries.map((q, i) => ({ chunks: asChunks(vec[tag].out[i].list), signals: { vec: vec[tag].out[i].top1 } }));
}
if (vec.e5) {
  arms.H = queries.map((q, i) => fuse(l2, vsig("e5"))(q, i));
  arms["H-wV2"] = queries.map((q, i) => fuse(l2, vsig("e5"), [1, 2])(q, i));
  arms["H-wL2"] = queries.map((q, i) => fuse(l2, vsig("e5"), [2, 1])(q, i));
}
if (vec.e5nc) arms["H-ctxless"] = queries.map((q, i) => fuse(l1, vsig("e5nc"))(q, i));
if (vec.minilm) arms["H-minilm"] = queries.map((q, i) => fuse(l2, vsig("minilm"))(q, i));

// ---- metrics
const pos = queries.filter((q) => q.gold.length);
const neg = queries.filter((q) => !q.gold.length);
function rankOf(res, q) {
  const sources = [...new Set(res.chunks.map((c) => c.sourceId))];
  const r = sources.findIndex((s) => q.gold.includes(s)) + 1;
  return { rank: r || null, sources };
}
// Gold sources with no text and no abstract cannot be found by any arm.
const sourcesInfo = JSON.parse(readFileSync("data/sources.json", "utf8"));
const reachable = (q) => q.gold.some((g) => sourcesInfo.find((s) => s.id === g)?.mode !== "none");

// No-evidence rules, printed with the report. Lexical: the top chunk holds >= 2 query content terms and >= 40% of them.
// Vector: top-1 cosine >= tau, tau = the lowest top-1 cosine over the positive queries of the same arm (a separability test: a
// tau fitted on the same set can only say whether any threshold separates them, and by what margin).
const LEX_RULE = { minTerms: 2, minFraction: 0.4 };
const lexSays = (s) => s.matched >= LEX_RULE.minTerms && s.terms > 0 && s.matched / s.terms >= LEX_RULE.minFraction; // true = evidence
function summarize(name, rows) {
  const ranks = pos.map((q) => rankOf(rows[queries.indexOf(q)], q).rank);
  const at = (n, qs = pos) => qs.filter((q) => { const r = ranks[pos.indexOf(q)]; return r && r <= n; }).length;
  const mrr = (qs = pos) => qs.reduce((t, q) => { const r = ranks[pos.indexOf(q)]; return t + (r && r <= 10 ? 1 / r : 0); }, 0) / qs.length;
  const kinds = [...new Set(pos.map((q) => q.kind))];
  const perKind = Object.fromEntries(kinds.map((k) => { const qs = pos.filter((q) => q.kind === k); return [k, { n: qs.length, top1: at(1, qs), top3: at(3, qs), top5: at(5, qs), mrr: mrr(qs) }]; }));
  const reach = pos.filter(reachable);
  const expect = Object.fromEntries(pos.filter((q) => q.expectKind).map((q) => {
    const top5 = rows[queries.indexOf(q)].chunks.slice(0, 5);
    return [q.id, { expectKind: q.expectKind, kindInTop5: top5.some((c) => c.kind === q.expectKind), kindFromGoldInTop5: top5.some((c) => c.kind === q.expectKind && q.gold.includes(c.sourceId)) }];
  }));
  return { n: pos.length, top1: at(1), top3: at(3), top5: at(5), mrr: mrr(), reachable: { n: reach.length, top5: at(5, reach), mrr: mrr(reach) }, perKind, expectKind: expect, ranks: Object.fromEntries(pos.map((q, i) => [q.id, ranks[i]])) };
}
const summary = Object.fromEntries(Object.entries(arms).map(([n, rows]) => [n, summarize(n, rows)]));

// No evidence
const noEvidence = {};
const posIdx = pos.map((q) => queries.indexOf(q));
const negIdx = neg.map((q) => queries.indexOf(q));
const tauOf = (rowsOf) => Math.min(...posIdx.map((i) => rowsOf[i].signals.vec.cosine));
const sep = (vals) => ({ minPositive: Math.min(...posIdx.map((i) => vals[i])), maxNegative: Math.max(...negIdx.map((i) => vals[i])) });
for (const [name, rows] of Object.entries(arms)) {
  const hasLex = rows[0].signals.lex, hasVec = rows[0].signals.vec;
  const tau = hasVec ? tauOf(rows) : null;
  const says = (i) => {
    const r = rows[i];
    const lex = hasLex ? lexSays(r.signals.lex) : false;
    const v = hasVec ? r.signals.vec.cosine >= tau : false;
    return lex || v; // evidence if any signal of the arm finds some
  };
  const declaredNone = (i) => !says(i);
  noEvidence[name] = {
    rule: [hasLex ? `lexical: >=${LEX_RULE.minTerms} query terms and >=${LEX_RULE.minFraction * 100}% of them in the top chunk` : null, hasVec ? `vector: top-1 cosine >= ${tau.toFixed(4)} (lowest positive top-1)` : null].filter(Boolean).join("; ") + (hasLex && hasVec ? "; no evidence only when BOTH say none" : ""),
    negativesCorrect: negIdx.filter(declaredNone).length,
    negatives: neg.length,
    positivesWronglyNone: posIdx.filter(declaredNone).length,
    positives: pos.length,
    positivesWronglyNoneByKind: Object.fromEntries([...new Set(pos.map((q) => q.kind))].map((k) => [k, `${posIdx.filter((i) => queries[i].kind === k && declaredNone(i)).length}/${pos.filter((q) => q.kind === k).length}`])),
    ...(hasLex ? { lexSeparation: sep(rows.map((r) => (r.signals.lex.terms ? r.signals.lex.matched / r.signals.lex.terms : 0))) } : {}),
    ...(hasVec ? { cosineSeparation: sep(rows.map((r) => r.signals.vec.cosine)) } : {}),
  };
  if (name === "L0") noEvidence[name].productionStatusNone = negIdx.filter((i) => rows[i].status === "no_evidence").length;
}

writeFileSync("data/eval.json", JSON.stringify({ chunks: chunks.length, chunksPerArm: CHUNKS, pool: POOL, lexRule: LEX_RULE, models: Object.fromEntries(Object.entries(vec).map(([k, v]) => [k, v.meta && { ...v.meta, ids: undefined }])), queries: queries.map((q) => ({ id: q.id, kind: q.kind, gold: q.gold, reachable: q.gold.length ? reachable(q) : null })), summary, noEvidence }, null, 1));
for (const [n, s] of Object.entries(summary)) console.log(n.padEnd(12), `top1/3/5 ${s.top1}/${s.top3}/${s.top5} of ${s.n}  mrr ${s.mrr.toFixed(3)}  | no-evidence neg ${noEvidence[n].negativesCorrect}/${neg.length} pos-wrong ${noEvidence[n].positivesWronglyNone}`);

// ======================================================================================================
// Follow-ups (data/followup.json): translated queries, no-evidence signals, hybrid weights.
// Uses the e5 corpus vectors as they are; only the new query texts were embedded (embed.mjs e5 --queries).
// ======================================================================================================
{
  const f32 = (p) => { const b = readFileSync(p); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
  const dim = vec.e5.meta.dim;
  const corpus = f32("data/vectors-e5.f32");
  const store = await memory.build({ dim, vectors: corpus });
  const reachableQ = (q) => (q.kind === "extra-pos" ? true : q.gold.length > 0 && reachable(q));
  const langs = {
    es: { orig: queries, extra: loadExtra("es"), qo: f32("data/queries-e5.f32"), qx: f32("data/queries-e5-extra-es.f32") },
    en: { orig: loadQueriesEn(), extra: loadExtra("en"), qo: f32("data/queries-e5-en.f32"), qx: f32("data/queries-e5-extra-en.f32") },
  };
  const ctxText = chunks.map(withContext);
  // Null sample for the z-score: 50 random chunks (seeded), the same for every query.
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const nullIdx = Array.from({ length: 50 }, () => Math.floor(rnd() * chunks.length));

  const prepare = async (qs, qv) => {
    const out = [];
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i], v = qv.subarray(i * dim, (i + 1) * dim);
      const vecHits = (await store.search(v, POOL)).map((h) => ({ id: h.idx, score: h.score }));
      const terms = contentTerms(q.text);
      const l1h = lexL1.search(q.text, POOL).hits.map((h) => ({ id: h.idx, score: h.score }));
      const l2h = lexL2.search(q.text, POOL).hits.map((h) => ({ id: h.idx, score: h.score }));
      const nullCos = nullIdx.map((j) => { let x = 0; for (let d = 0; d < dim; d++) x += corpus[j * dim + d] * v[d]; return x; });
      out.push({ q, terms, vec: vecHits, l1: l1h, l2: l2h, nullCos });
    }
    return out;
  };
  const P = {};
  for (const [lang, L] of Object.entries(langs)) {
    P[lang] = { orig: await prepare(L.orig, L.qo), extra: await prepare(L.extra, L.qx) };
  }

  // ---- metrics over ranked chunk-id lists
  const srcRank = (ids, q) => {
    const sources = [...new Set(ids.slice(0, CHUNKS).map((i) => chunks[i].sourceId))];
    return sources.findIndex((s) => q.gold.includes(s)) + 1 || null;
  };
  const metricsOf = (rows, listOf) => {
    const ranks = rows.map((r) => srcRank(listOf(r), r.q));
    const at = (n, idx = ranks.map((_, i) => i)) => idx.filter((i) => ranks[i] && ranks[i] <= n).length;
    const mrr = (idx = ranks.map((_, i) => i)) => idx.reduce((t, i) => t + (ranks[i] && ranks[i] <= 10 ? 1 / ranks[i] : 0), 0) / (idx.length || 1);
    const perKind = {};
    for (const k of [...new Set(rows.map((r) => r.q.kind))]) {
      const idx = ranks.map((_, i) => i).filter((i) => rows[i].q.kind === k);
      perKind[k] = { n: idx.length, top5: at(5, idx), mrr: mrr(idx) };
    }
    return { n: rows.length, top1: at(1), top3: at(3), top5: at(5), mrr: mrr(), perKind, ranks: Object.fromEntries(rows.map((r, i) => [r.q.id, ranks[i]])) };
  };
  const ids = (list) => list.map((h) => h.id);
  const posOrig = (lang) => P[lang].orig.filter((r) => r.q.gold.length);
  const follow = { chunksPerArm: CHUNKS, pool: POOL };

  // ---- 1. translated queries
  follow.translated = {};
  for (const lang of ["es", "en"]) {
    const rows = posOrig(lang);
    const arm = {
      L1: metricsOf(rows, (r) => ids(r.l1)),
      L2: metricsOf(rows, (r) => ids(r.l2)),
      V: metricsOf(rows, (r) => ids(r.vec)),
      H: metricsOf(rows, (r) => rrf([ids(r.l2), ids(r.vec)], { k: 60 }).map((x) => x.id)),
    };
    follow.translated[lang] = arm;
  }

  // ---- 2. no-evidence signals
  const SIGNALS = ["cosine", "margin-mean10", "margin-10th", "term-share-top5", "z-null", "combo", "lexical-top1"];
  follow.signals = { names: SIGNALS, null: nullIdx.length, populations: {} };
  const signalRows = (rows) => {
    const raw = rows.map((r) => {
      const s = r.vec.map((h) => h.score);
      const top5text = r.vec.slice(0, 5).map((h) => ctxText[h.id]);
      const lexTop = r.l2[0];
      return {
        cosine: s[0],
        "margin-mean10": s[0] - mean(s.slice(0, 10)),
        "margin-10th": s[0] - s[9],
        "term-share-top5": termShare(r.terms, top5text),
        "z-null": zscore(s[0], r.nullCos),
        "lexical-top1": lexTop && r.terms.length ? matchedTerms(ctxText[lexTop.id], r.terms) / r.terms.length : 0,
      };
    });
    // combo: mean of the percentile ranks (within this population, no labels used) of z-null and term-share-top5
    const pz = percentileRanks(raw.map((x) => x["z-null"])), pb = percentileRanks(raw.map((x) => x["term-share-top5"]));
    raw.forEach((x, i) => { x.combo = (pz[i] + pb[i]) / 2; });
    return raw;
  };
  for (const lang of ["es", "en"]) {
    for (const pop of ["original", "extended"]) {
      const rows = pop === "original" ? P[lang].orig : [...P[lang].orig, ...P[lang].extra];
      const isPos = rows.map((r) => reachableQ(r.q));
      const isNeg = rows.map((r) => r.q.gold.length === 0);
      const use = rows.map((_, i) => isPos[i] || isNeg[i]); // M01/M02 (gold has no text) are neither
      const keep = rows.filter((_, i) => use[i]);
      const sig = signalRows(keep);
      const pos = keep.map((r) => reachableQ(r.q));
      const out = { positives: pos.filter(Boolean).length, negatives: pos.filter((x) => !x).length, signals: {} };
      for (const name of SIGNALS) {
        const p = sig.filter((_, i) => pos[i]).map((x) => x[name]), n = sig.filter((_, i) => !pos[i]).map((x) => x[name]);
        out.signals[name] = { auc: auc(p, n), best: bestThreshold(p, n), loo: looErrors(p, n), posRange: [Math.min(...p), Math.max(...p)], negRange: [Math.min(...n), Math.max(...n)] };
      }
      out.values = keep.map((r, i) => ({ id: r.q.id, positive: pos[i], ...sig[i] }));
      follow.signals.populations[`${lang}-${pop}`] = out;
    }
  }

  // ---- 3. hybrid weights
  const METHODS = {
    V: (r) => ids(r.vec),
    "RRF V1 (=H)": (r) => rrf([ids(r.l2), ids(r.vec)], { k: 60 }).map((x) => x.id),
    "RRF V2": (r) => rrf([ids(r.l2), ids(r.vec)], { k: 60, weights: [1, 2] }).map((x) => x.id),
    "RRF V3": (r) => rrf([ids(r.l2), ids(r.vec)], { k: 60, weights: [1, 3] }).map((x) => x.id),
    "vector-first +0.02": (r) => vectorFirst(r.vec, ids(r.l2.slice(0, 30)), 0.02).map((x) => x.id),
    "vector-first +0.05": (r) => vectorFirst(r.vec, ids(r.l2.slice(0, 30)), 0.05).map((x) => x.id),
    "convex 0.5": (r) => convex(r.vec, r.l2, 0.5).map((x) => x.id),
    "convex 0.7": (r) => convex(r.vec, r.l2, 0.7).map((x) => x.id),
    "convex 0.9": (r) => convex(r.vec, r.l2, 0.9).map((x) => x.id),
  };
  follow.hybrid = { methods: Object.keys(METHODS), sets: {} };
  for (const lang of ["es", "en"]) {
    const sets = { original24: posOrig(lang), extra8: P[lang].extra.filter((r) => r.q.kind === "extra-pos") };
    for (const [setName, rows] of Object.entries(sets)) {
      const m = Object.fromEntries(Object.entries(METHODS).map(([name, fn]) => [name, metricsOf(rows, fn)]));
      for (const name of Object.keys(m)) {
        // queries whose source rank is strictly better / worse than V alone
        const better = (a, b) => (a ?? 99) < (b ?? 99);
        m[name].betterThanV = rows.filter((r) => better(m[name].ranks[r.q.id], m.V.ranks[r.q.id])).length;
        m[name].worseThanV = rows.filter((r) => better(m.V.ranks[r.q.id], m[name].ranks[r.q.id])).length;
      }
      follow.hybrid.sets[`${lang}-${setName}`] = m;
    }
  }
  writeFileSync("data/followup.json", JSON.stringify(follow, null, 1));
  console.log("\nfollow-ups written to data/followup.json");
}

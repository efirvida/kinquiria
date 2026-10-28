// Builds report.md and report.json from data/eval.json, data/bench.json and the embedding logs.
import { readFileSync, writeFileSync } from "node:fs";

const E = JSON.parse(readFileSync("data/eval.json", "utf8"));
const B = JSON.parse(readFileSync("data/bench.json", "utf8"));
const S = E.summary;
const N = E.noEvidence;
const f = (x, d = 3) => (x == null ? "–" : x.toFixed(d));
const mb = (b) => (b / 2 ** 20).toFixed(1);
const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const ARMS = ["L0", "L1", "L2", "V", "V-ctxless", "V-minilm", "H", "H-wV2", "H-wL2", "H-ctxless", "H-minilm"].filter((a) => S[a]);
const DESC = {
  L0: "production `retrieve` (FTS5 over the extracted blocks)",
  L1: "FTS5 over chunk text",
  L2: "FTS5 over `title › section › text`",
  V: "e5-small vectors of `passage: title › section › text`",
  "V-ctxless": "e5-small vectors of chunk text only",
  "V-minilm": "MiniLM-L12 multilingual vectors (with context)",
  H: "RRF k=60 of L2 + V",
  "H-wV2": "weighted RRF, L2 weight 1, V weight 2",
  "H-wL2": "weighted RRF, L2 weight 2, V weight 1",
  "H-ctxless": "RRF of L1 + V-ctxless (no context on either side)",
  "H-minilm": "RRF of L2 + V-minilm",
};
const kinds = ["es", "en", "table", "formula", "followup", "abstract-only"];

// ---- decision rule 1
const d1 = {
  top5: S.H.top5 - S.L2.top5,
  mrr: S.H.mrr - S.L2.mrr,
};
const vectorsAdopted = d1.top5 >= 2 || d1.mrr >= 0.05;
const bestHybrid = ["H", "H-wV2", "H-wL2", "H-ctxless", "H-minilm"].filter((a) => S[a]).sort((a, b) => S[b].top5 - S[a].top5 || S[b].mrr - S[a].mrr)[0];

// ---- decision rule 2
const runs = B.runs.filter((r) => !r.error);
const run = (s, x) => runs.find((r) => r.store === s && r.x === x);
const SIZES = [...new Set(runs.map((r) => r.x))];
const candidates = ["sqlite-blob", "sqlite-vec", "lancedb"];
const sameResults = (s) => runs.filter((r) => r.store === s).every((r) => r.overlapWithReference == null || r.overlapWithReference >= 0.99);
const ALL = ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win32-x64", "win32-arm64"];
const have = {
  "sqlite-blob": new Set(ALL), // node:sqlite ships with Node/Electron; no extra binary
  "sqlite-vec": new Set(Object.keys(B.packages["sqlite-vec"].platforms).map((p) => p.replace("sqlite-vec-", "").replace("windows-", "win32-")).map((p) => (p === "linux-x64" || p === "linux-arm64" || p === "darwin-x64" || p === "darwin-arm64" || p === "win32-x64" ? p : p))),
  lancedb: new Set(Object.keys(B.packages["@lancedb/lancedb"].platforms).map((p) => p.replace("@lancedb/lancedb-", "").replace(/-(gnu|musl|msvc)$/, "")).filter((p) => ALL.includes(p))),
};
const missing = (s, supported) => supported.filter((p) => !have[s].has(p));
const oneFile = { "sqlite-blob": true, "sqlite-vec": B.together.fts5AndVectorsInOneFile, lancedb: false };
const p50at = (s) => run(s, Math.max(...SIZES))?.p50;
const install = { "sqlite-blob": 0, "sqlite-vec": B.installBytes["sqlite-vec"], lancedb: B.installBytes.lancedb };
function decide(supported) {
  let pool = candidates.filter(sameResults);
  const steps = [];
  const keep = (name, score, better) => {
    const best = pool.map(score).reduce((a, b) => (better(a, b) ? a : b));
    pool = pool.filter((s) => score(s) === best);
    steps.push(`${name}: ${pool.join(", ")}`);
  };
  keep("(a) fewest supported platforms without a binary", (s) => missing(s, supported).length, (a, b) => a <= b);
  keep("(b) one file holds FTS5 and vectors", (s) => (oneFile[s] ? 0 : 1), (a, b) => a <= b);
  keep("(c) lowest p50 at the largest size", (s) => p50at(s), (a, b) => a <= b);
  keep("(d) smallest install", (s) => install[s], (a, b) => a <= b);
  return { winner: pool[0], steps };
}
const decAll = decide(ALL);
const decNoWinArm = decide(ALL.filter((p) => p !== "win32-arm64"));

const embed = (t) => JSON.parse(readFileSync(`data/vectors-${t}.json`, "utf8"));
const em = { e5: embed("e5"), e5nc: embed("e5nc"), minilm: embed("minilm") };

// ---- the document
const md = [];
const P = (...x) => md.push(...x, "");
P("# RAG evaluation: which database holds the derived retrieval index, and do vectors help", "", `Run ${B.date.slice(0, 10)} on Node ${B.node} (SQLite ${B.sqlite}), ${B.cpus} cores. Commands are in README.md. Raw numbers: report.json.`);

P("## Limits (read first)");
P(
  "- **One library of 40 sources, 26 queries written by an agent and not reviewed by the owner.** A difference of one or two queries is not evidence. Gold is the source, not the passage.",
  `- **The corpus is the app's test library copy:** 26 sources with text (23 GROBID \`grobid-tei@1\`, 3 JATS because they have no GROBID asset), 5 with only an abstract, 9 with neither. ${E.chunks} chunks.`,
  "- **M01 and M02 cannot be found by any arm:** their gold sources (S-0003, S-0020) have no text and no abstract in the library. They stay in the denominators; the table also gives the 21 reachable positives.",
  "- **20 of 24 positive queries are Spanish questions over mostly English papers** (12 `es`, T01, T02, E01, the 3 follow-ups and M01/M02; only Q13 to Q16 are English). This is the ADR-0029 use, but it is why lexical retrieval looks so weak here: the result says little about English-only queries (4 queries: see per-kind).",
  "- **Timings come from a machine shared with other jobs** (load average was 3 to 7 on 8 cores while these ran). Latencies are comparable between databases (same conditions), not absolute.",
  "- **10x and 100x sizes are synthetic:** the real vectors replicated with Gaussian noise (σ=" + B.sigma + " per dimension, renormalised). They test scale, not retrieval quality. The 200 benchmark queries are real chunk vectors plus noise.",
  "- L0 indexes the extracted blocks as production does; L1/L2/V/H index my chunks (≤1,200 characters, headings merged). Every arm returns 30 chunks per query; sources are the distinct sources of that list in order; MRR counts a source rank up to 10.",
);

P("## Retrieval, whole set");
P(
  table(
    ["arm", "what", "top-1", "top-3", "top-5", "MRR", "top-5 reachable (21)", "MRR reachable"],
    ARMS.map((a) => [`**${a}**`, DESC[a], S[a].top1, S[a].top3, S[a].top5, f(S[a].mrr), S[a].reachable.top5, f(S[a].reachable.mrr)]),
  ),
  "",
  "Sources found out of 24 positive queries (the 2 no-evidence queries are in their own section).",
);

P("## Retrieval per kind (top-5 found / n, MRR)");
P(table(["arm", ...kinds.map((k) => `${k} (${S.L0.perKind[k].n})`)], ARMS.map((a) => [`**${a}**`, ...kinds.map((k) => `${S[a].perKind[k].top5} / ${f(S[a].perKind[k].mrr, 2)}`)])));

P("### Expected block kind in the top 5 chunks (T01, T02: table; E01: formula)");
P(table(["arm", "T01 any / gold source", "T02 any / gold source", "E01 any / gold source"], ARMS.map((a) => [`**${a}**`, ...["T01", "T02", "E01"].map((q) => { const x = S[a].expectKind[q]; return `${x.kindInTop5 ? "yes" : "no"} / ${x.kindFromGoldInTop5 ? "yes" : "no"}`; })])));
if (S.L0.expectKind) P("L0 works on the extractor's blocks, so a table or formula block appears as such there too.");

P("## Context effect (the owner's idea: context, not tables or equations)");
const dlt = (a, b) => `${S[a].top5 - S[b].top5 >= 0 ? "+" : ""}${S[a].top5 - S[b].top5} top-5, ${S[a].mrr - S[b].mrr >= 0 ? "+" : ""}${f(S[a].mrr - S[b].mrr)} MRR`;
P(
  table(
    ["comparison", "difference (first minus second)", "reading"],
    [
      ["L2 against L1 (lexical, title › section added)", dlt("L2", "L1"), "Adding context to the indexed text changes lexical retrieval by this much."],
      ["V against V-ctxless (vectors, context added)", dlt("V", "V-ctxless"), "Adding context to the embedded text."],
      ["H against H-ctxless", dlt("H", "H-ctxless"), "Both sides with context against neither."],
    ],
  ),
  "",
  `On this set the context did **not** help: lexical retrieval is limited by language (see next section), not by missing section words, and the vectors did as well or better without it. Evidence is weak (24 queries); it does not refute the idea for English questions, where lexical has only ${S.L1.perKind.en.n} queries to show it.`,
);

P("## Cross-language Spanish effect");
P(
  table(["arm", "es (12) top-5", "es MRR", "en (4) top-5", "en MRR"], ARMS.map((a) => [`**${a}**`, S[a].perKind.es.top5, f(S[a].perKind.es.mrr, 2), S[a].perKind.en.top5, f(S[a].perKind.en.mrr, 2)])),
  "",
  `Spanish questions over English text: lexical (L0/L1/L2) finds ${S.L2.perKind.es.top5} of 12; vectors find ${S.V.perKind.es.top5} of 12 (e5) and ${S["V-minilm"].perKind.es.top5} of 12 (MiniLM). On the 4 English queries lexical and vectors find the same ${S.L2.perKind.en.top5} of 4. Lexical retrieval cannot cross the language gap except through numbers and proper names.`,
);

P("## No evidence (N01, N02) and false 'no evidence' on positives");
P(
  "Rules (fixed before looking at the arms' scores):",
  `- **Lexical signal:** evidence only if the top chunk contains at least ${E.lexRule.minTerms} of the query's content terms and at least ${E.lexRule.minFraction * 100}% of them.`,
  "- **Vector signal:** evidence only if the top-1 cosine is at least τ, with τ the lowest top-1 cosine over the 24 positives of the same arm. This favours the vectors (τ is fitted on the evaluation set): the question it answers is whether any threshold separates positives from negatives, and by what margin.",
  "- **Hybrid arms:** no evidence only when both signals say none.",
  "",
  table(
    ["arm", "negatives declared none (of 2)", "positives wrongly none (of 24)", "wrongly none by kind", "cosine: lowest positive / highest negative"],
    ARMS.map((a) => [`**${a}**`, N[a].negativesCorrect, N[a].positivesWronglyNone, Object.entries(N[a].positivesWronglyNoneByKind).filter(([, v]) => !v.startsWith("0/")).map(([k, v]) => `${k} ${v}`).join(", ") || "none", N[a].cosineSeparation ? `${f(N[a].cosineSeparation.minPositive, 4)} / ${f(N[a].cosineSeparation.maxNegative, 4)}` : "–"]),
  ),
  "",
  `Lexical arms answer "no evidence" for both negatives and also for ${N.L2.positivesWronglyNone} of 24 positives: their rule cannot tell a Spanish question over English text from an unanswerable one. Production \`retrieve\` itself returns \`no_evidence\` for ${N.L0.productionStatusNone} of 2 negatives (status, not the rule above). Vectors never say "none" for a positive, but with e5 the cosines of unanswerable and answerable queries overlap (see last column: a highest negative above or next to the lowest positive means no threshold separates them), so a vector arm needs a different no-evidence signal (for example requiring lexical agreement) before it can honour ADR-0007 decision 4.`,
);

P("## Models and embedding cost");
P(
  table(
    ["model", "dim", "chunks", "seconds / chunk", "minutes (total)", "per query ms", "text embedded"],
    [
      ["Xenova/multilingual-e5-small q8", em.e5.dim, em.e5.n, f(em.e5.secondsPerChunk), f(em.e5.secondsEmbeddingThisRun / 60, 1), f(em.e5.queryMs, 0), "title › section › text"],
      ["Xenova/multilingual-e5-small q8", em.e5nc.dim, em.e5nc.n, f(em.e5nc.secondsPerChunk), f(em.e5nc.secondsEmbeddingThisRun / 60, 1), f(em.e5nc.queryMs, 0), "text only"],
      ["Xenova/paraphrase-multilingual-MiniLM-L12-v2 q8", em.minilm.dim, em.minilm.n, f(em.minilm.secondsPerChunk), f(em.minilm.secondsEmbeddingThisRun / 60, 1), f(em.minilm.queryMs, 0), "title › section › text, truncated to 128 tokens"],
    ],
  ),
  "",
  `The earlier spike measured 38 minutes for 3,462 chunks (0.67 s/chunk); here e5 took ${f(em.e5.secondsEmbeddingThisRun / 60, 1)} minutes for ${em.e5.n} chunks (batch 32, longest first, 8 cores, shared machine), so a library 100 times larger would need about ${f((em.e5.secondsPerChunk * em.e5.n * 100) / 3600, 1)} hours on CPU. MiniLM (truncating at 128 tokens, which is part of why it is cheaper) was only ${f((1 - em.minilm.secondsPerChunk / em.e5.secondsPerChunk) * 100, 0)}% faster per chunk on this shared machine and found ${S["V-minilm"].top5} of 24 in the top 5 against ${S.V.top5} for e5 (MRR ${f(S["V-minilm"].mrr)} against ${f(S.V.mrr)}): on this set the two models are indistinguishable and the smaller one is no meaningful saving. **bge-m3 was not run:** a large model (about 570 million parameters), too slow on CPU for a disposable evaluation.`,
);

P("## Databases: operational measurements (same vectors, exact search)");
const dbRows = (x) => ["memory", "sqlite-blob", "sqlite-vec", "lancedb"].map((s) => { const r = run(s, x); return r ? [`**${s}**`, r.n, f(r.buildMs / 1000, 2), mb(r.fileBytes), f(r.p50, 2), f(r.p95, 2), r.queries, r.overlapWithReference == null ? "(reference)" : f(r.overlapWithReference, 3), Math.round(r.peakRssMB), f(r.addOnePaperMs, 0), r.addVisible ? "yes" : "NO"] : [`**${s}**`, "FAILED"]; });
for (const x of SIZES) {
  P(`### ${x === 1 ? "Real size (1x)" : `Synthetic ${x}x`}`);
  P(table(["store", "vectors", "build s", "file MB", "p50 ms", "p95 ms", "queries", "top-10 overlap with reference", "peak RSS MB", "add 80 vectors ms", "added visible"], dbRows(x)));
}
const r1 = (s) => run(s, 1);
P("### Rebuild from the records (ADR-0018 decision 3), real size");
P(table(["store", "delete file and rebuild from the vectors file, s", "answers after rebuild"], ["sqlite-blob", "sqlite-vec", "lancedb"].map((s) => [`**${s}**`, r1(s) ? f(r1(s).rebuildMs / 1000, 2) : "–", r1(s)?.rebuildWorks ? "yes" : "NO"])), "", "The rebuild reads the persisted Float32 file and writes the database again; it excludes embedding (which is the cost in the table above). Peak RSS includes the node process baseline and the vectors held in memory by the benchmark.");

P("### sqlite-vec holding FTS5 and vectors in one file");
P(`Built: yes, one file of ${mb(B.together.fileBytes)} MB with a \`vec0\` table and an FTS5 table. FTS5 queries over it are identical to a separate in-memory FTS5 index on ${B.together.lexicalQueriesIdenticalToSeparateIndex} queries.`);
P("### LanceDB with its own FTS");
P(B.lanceFts.works ? `Works: build with FTS index ${f(B.lanceFts.buildMsWithFts / 1000, 2)} s, ${mb(B.lanceFts.fileBytesWithFts)} MB; top-10 overlap with FTS5 (L2) ${f(B.lanceFts.top10OverlapWithFts5, 2)} (${B.lanceFts.note}). It would be a second lexical engine next to production FTS5, not the same one, so the lexical arm L2 is not reproducible there.` : `Did not work: ${B.lanceFts.error}`);

P("### Platform binaries, install size, licence");
const pk = B.packages;
const sv = pk["sqlite-vec"], ld = pk["@lancedb/lancedb"];
const platformRows = ALL.map((p) => [p, "built into node:sqlite", have["sqlite-vec"].has(p) ? "yes" : "**missing**", have.lancedb.has(p) ? "yes" : "**missing**"]);
P(table(["platform", "sqlite-blob", "sqlite-vec", "lancedb"], platformRows), "", `Read from the npm optionalDependencies of sqlite-vec@${sv.version} (${Object.keys(sv.platforms).join(", ")}) and @lancedb/lancedb@${ld.version} (${Object.keys(ld.platforms).join(", ")}). LanceDB has no macOS Intel binary; sqlite-vec has no Windows ARM binary and ships linux glibc only (no musl build). Whether the app ships on all six is not decided in the repository (ADR-0018 only names macOS Intel); the table assumes all six. sqlite-vec is a plain SQLite loadable extension (no Node ABI); LanceDB is an N-API module. Whether \`node:sqlite\` \`loadExtension\` works inside the Electron utility process was **not tested** here.`);
P(
  table(
    ["", "licence", "install on linux-x64 (package + binary [+ apache-arrow])", "largest platform package"],
    [
      ["node:sqlite BLOB", "none to add (SQLite public domain)", "0", "–"],
      ["sqlite-vec", String(sv.license).replace(/"/g, ""), `${mb(B.installBytes["sqlite-vec"])} MB`, `${mb(Math.max(...Object.values(sv.platforms).map((p) => p.unpackedBytes)))} MB`],
      ["lancedb", `${String(ld.license).replace(/"/g, "")} (apache-arrow ${String(pk["apache-arrow"].license).replace(/"/g, "")})`, `${mb(B.installBytes.lancedb)} MB`, `${mb(Math.max(...Object.values(ld.platforms).map((p) => p.unpackedBytes)))} MB`],
    ],
  ),
);

P("### When the extension or native module does not load");
const fb = B.fallback;
P(
  `- **sqlite-vec:** \`loadExtension\` on a bad path throws \`${String(fb.sqliteVec.extensionLoadError).slice(0, 120)}\`; the same file then still answers FTS5 queries (${fb.sqliteVec.lexicalAnswersWithoutExtension ? "yes" : "NO"}) and only the vector table is unusable (${fb.sqliteVec.vectorTableUnusableWithoutExtension ? "yes, as expected" : "no"}). The lexical fallback of ADR-0018 decision 4 therefore needs no second store.`,
  `- **LanceDB:** with the import of \`@lancedb/lancedb\` made to fail by a resolve hook (a simulation of a missing platform package, not the real macOS Intel case): loaded = ${fb.lancedbImportFailure.loaded}${fb.lancedbImportFailure.error ? `, error \`${fb.lancedbImportFailure.error.slice(0, 100)}\`` : ""}. FTS5 lives in a separate SQLite file, which is unaffected; the fallback works but only because the lexical index is a second, independent store.`,
  "- **sqlite-blob:** nothing can fail to load.",
);

P("## DECISION (produced by the printed rules)");
P(
  "### Rule 1: vectors are adopted only if H beats L2 on top-5 and MRR by at least 2 queries or 0.05 MRR on the whole set",
  `H against L2: top-5 ${S.H.top5} against ${S.L2.top5} (${d1.top5 >= 0 ? "+" : ""}${d1.top5} queries, threshold 2); MRR ${f(S.H.mrr)} against ${f(S.L2.mrr)} (${d1.mrr >= 0 ? "+" : ""}${f(d1.mrr)}, threshold 0.05).`,
  `**Result: ${vectorsAdopted ? "vectors ADOPTED" : "lexical with context only"}.**`,
  `What the rule does not say, from the same tables: V alone (top-5 ${S.V.top5}, MRR ${f(S.V.mrr)}) and the best hybrid by top-5 (${bestHybrid}: ${S[bestHybrid].top5}, ${f(S[bestHybrid].mrr)}) are about as good as each other, and fusing with lexical **lowered** MRR against vectors alone (H ${f(S.H.mrr)}, H-ctxless ${f(S["H-ctxless"].mrr)}, V ${f(S.V.mrr)}, V-ctxless ${f(S["V-ctxless"].mrr)}) most likely because the lexical list holds almost no useful hits for Spanish queries and RRF still gives it equal weight (the weighted variant H-wV2 recovers part of the loss; the cause was not isolated further). The gain is the cross-language one (Spanish over English) and nothing else was shown; on the 4 English queries vectors add nothing over lexical.`,
);
P(
  "### Rule 2: among databases that give the same results, choose by (a) no native binary missing on a supported platform, (b) one file holding FTS5 and vectors, (c) latency at the largest size, (d) install size",
  `Databases giving the same results as the reference (top-10 overlap ≥ 0.99 at every size): ${candidates.filter(sameResults).join(", ") || "none"}. \`memory\` is the reference, not a database (nothing persisted), so it is not a candidate.`,
  "",
  table(
    ["", "(a) platforms missing, of 6", "(b) FTS5 + vectors in one file", `(c) p50 ms at ${Math.max(...SIZES)}x (p95)`, "(d) install MB"],
    candidates.map((s) => [`**${s}**`, `${missing(s, ALL).length}${missing(s, ALL).length ? ` (${missing(s, ALL).join(", ")})` : ""}`, oneFile[s] ? "yes" : "no", `${f(p50at(s), 1)} (${f(run(s, Math.max(...SIZES))?.p95, 1)})`, mb(install[s])]),
  ),
  "",
  `Applying the rules in order with all six platforms supported: ${decAll.steps.join("; ")}. **Winner: ${decAll.winner}.**`,
  `Sensitivity (my assumption, not a repository decision): if Windows ARM is not a supported platform, ${decNoWinArm.steps.join("; ")}. **Winner: ${decNoWinArm.winner}.**`,
);
const largest = Math.max(...SIZES);
P(
  "### What the winner means in practice",
  `Top-10 overlap is 1.000 everywhere except sqlite-vec at 1x (${f(run("sqlite-vec", 1).overlapWithReference, 3)}) and 100x (${f(run("sqlite-vec", 100).overlapWithReference, 3)}): a few ids differ, probably near-tied scores ordered differently in float32 (not investigated), still above the 0.99 bar.`,
  `Real size (${run("memory", 1).n} chunks) p50: sqlite-blob ${f(run("sqlite-blob", 1).p50, 1)} ms, sqlite-vec ${f(run("sqlite-vec", 1).p50, 1)} ms, lancedb ${f(run("lancedb", 1).p50, 1)} ms. At ${largest}x (${run("memory", largest).n} chunks, about the scale of a library of ${40 * largest} sources): sqlite-blob ${f(run("sqlite-blob", largest).p50, 0)} ms, sqlite-vec ${f(run("sqlite-vec", largest).p50, 0)} ms, lancedb ${f(run("lancedb", largest).p50, 0)} ms. All are exact scans, so results are identical; the choice is operational. A BLOB scan is acceptable at the current size and degrades linearly; sqlite-vec scales the same way but in native code. LanceDB is the fastest at 100x but its peak memory is ${f(run("lancedb", largest).peakRssMB / run("sqlite-vec", largest).peakRssMB, 1)} times that of sqlite-vec (${Math.round(run("lancedb", largest).peakRssMB)} MB), its install is about 200 MB (${mb(B.installBytes.lancedbOptionalDependenciesIfInstalled)} MB more if its optional dependencies are installed, as npm does by default), FTS5 cannot live in its store, and it has no macOS Intel binary.`,
  "**Plain reading of the rule outcome:** the rules as written pick sqlite-blob because only it has a binary on every platform, so (a) decides before latency is looked at. That is a consequence of how (a) is weighted, not of speed: the BLOB scan is 4 times slower than sqlite-vec at the real size and 5 times slower at 100x. All three candidates are fast enough at the library's present size (about 2,500 chunks: tens of milliseconds). A design that keeps the vectors as BLOBs in the one SQLite file and uses `vec0` only when the extension loads would cover every platform and scale, but it was not built or measured here.",
  "**Strength of the evidence:** the retrieval conclusion rests on 24 agent-written queries, 20 of them Spanish over English papers, with one embedding model per arm: treat it as direction, not proof. The database conclusion rests on exact-search timings on a shared machine and on the npm package metadata, and is more solid, except that the synthetic 10x and 100x collections only test scale. Nothing here tests an approximate index (HNSW/IVF), concurrent writers, or Electron's embedded SQLite.",
);


// ======================================================================================================
// Follow-ups: translated queries, no-evidence signals, hybrid weights (data/followup.json, data/eval.json)
// ======================================================================================================
const F = JSON.parse(readFileSync("data/followup.json", "utf8"));
const extra = JSON.parse(readFileSync("queries-extra.json", "utf8")).queries;
const T = F.translated;

P("# Follow-ups on the same data");
P("No corpus re-embedding: the corpus vectors are the e5-small vectors above; only the new query texts were embedded (`node embed.mjs e5 --queries`). Same limits as above, and in addition: **the translations (`queries-en.json`) were written by the same agent that wrote the Spanish queries**, and the 16 extra queries (`queries-extra.json`: X01–X08 positives paraphrased from one chunk each, Y01–Y08 negatives) are **agent-written and unreviewed**; that the Y topics are absent from the library was not verified except through the retrieval results themselves.");
P(table(["id", "kind", "English text"], extra.map((q) => [q.id, q.kind === "extra-pos" ? `positive (${q.gold[0]})` : `negative, ${q.distance}-topic`, q.en])));

// ---- Translated queries
P("## Translated queries");
P("Rules: the same 24 positive queries; the Spanish ones replaced by my English translation (the 4 English ones are unchanged, follow-ups are prefixed with their English context query); arms evaluated exactly as before (30 chunks per query, source rank, MRR up to rank 10). `-es` is the original Spanish run, `-en` the translated run.");
const arms = ["L1", "L2", "V", "H"];
P(table(["arm", "top-1", "top-3", "top-5", "MRR"], ["es", "en"].flatMap((l) => arms.map((a) => [`**${a}-${l}**`, T[l][a].top1, T[l][a].top3, T[l][a].top5, f(T[l][a].mrr)]))));
const tk = ["es", "en", "table", "formula", "followup", "abstract-only"];
P("Per kind (top-5 found / n, MRR). In the English run the kind `es` means the 12 queries that were Spanish.");
P(table(["arm", ...tk.map((k) => `${k} (${T.es.L1.perKind[k].n})`)], ["es", "en"].flatMap((l) => arms.map((a) => [`**${a}-${l}**`, ...tk.map((k) => `${T[l][a].perKind[k].top5} / ${f(T[l][a].perKind[k].mrr, 2)}`)]))));
const gainV = T.es.V.top5 - T.es.L2.top5;
const recov = T.en.L2.top5 - T.es.L2.top5;
const mrrGain = T.es.V.mrr - T.es.L2.mrr, mrrRecov = T.en.L2.mrr - T.es.L2.mrr;
const missed = (arm) => Object.entries(arm.ranks).filter(([, r]) => !r || r > 5).map(([id]) => id);
const mEn = Object.fromEntries(arms.map((a) => [a, missed(T.en[a])]));
const plural = (n, w) => `${n} ${n === 1 ? w : w === "query" ? "queries" : `${w}s`}`;
P(
  `Reading: with the query translated, lexical L2 finds ${T.en.L2.top5} of 24 in the top 5 (was ${T.es.L2.top5}) and MRR ${f(T.en.L2.mrr)} (was ${f(T.es.L2.mrr)}). Vectors on the Spanish queries found ${T.es.V.top5} (MRR ${f(T.es.V.mrr)}). So a translation by the calling agent **recovers all of the vectors' gain** (${f((recov / gainV) * 100, 0)}% of the top-5 gain, ${f((mrrRecov / mrrGain) * 100, 0)}% of the MRR gain) **without vectors**: L2-en is even ${plural(T.en.L2.top5 - T.es.V.top5, "query")} and ${f(T.en.L2.mrr - T.es.V.mrr)} MRR above V on the Spanish text, a difference too small to mean anything. With English queries, vectors (V-en: ${T.en.V.top5}, MRR ${f(T.en.V.mrr)}) and the hybrid (H-en: ${T.en.H.top5}, ${f(T.en.H.mrr)}) find ${T.en.V.top5 === T.en.L2.top5 ? "the same number as L2-en" : `${plural(Math.abs(T.en.V.top5 - T.en.L2.top5), "query")} different from L2-en`} in the top 5 and are ${f(T.en.V.mrr - T.en.L2.mrr)} MRR above it: one query of difference is not evidence. Queries missed in the top 5 (English run): ${arms.map((a) => `${a}-en: ${mEn[a].join(", ")}`).join("; ")}.`,
  `Caveat: translating the queries myself, after having written them, is the best case for the translation route; a model that has to translate on its own, with terminology it has not seen, would do worse. In the English run L2 has the same top-5 count as L1 (${T.en.L2.top5} and ${T.en.L1.top5}) but MRR ${f(T.en.L2.mrr - T.en.L1.mrr)} higher (in the Spanish run L2 was below L1: ${f(T.es.L2.mrr)} against ${f(T.es.L1.mrr)}), so adding title and section to the lexical text may help ranking once the language matches (one set of 24, weak).`,
);

// ---- No-evidence signals
P("## No-evidence signals");
const SG = F.signals;
P(
  "Signals (all computed from the top of the e5 ranking, the lexical L2 index and a fixed null sample; none uses labels except the threshold search):",
  "- `cosine`: top-1 cosine (the signal that failed above).",
  "- `margin-mean10`: top-1 cosine minus the mean of the top-10 cosines. `margin-10th`: top-1 minus the 10th cosine.",
  "- `term-share-top5`: share of the query's content terms (the production stop-word list) that occur in the text of the vector top-5 chunks (with title and section). This is the lexical support of (b); it needs the query and corpus in one language, which is why it is also run on the English translations.",
  `- \`z-null\`: z-score of the top-1 cosine against the cosines of the same query with ${SG.null} random corpus chunks (a per-corpus null distribution, seeded).`,
  "- `combo`: mean of the percentile ranks of `z-null` and `term-share-top5` within the evaluated queries (unsupervised: no labels).",
  "- `lexical-top1`: share of query terms in the top-1 chunk of L2 (the lexical rule used earlier, as a baseline).",
  "",
  "Positives are the queries whose gold source has text (the reachable ones: M01, M02 and one more whose gold has no text are excluded, they are not 'answerable from this library'). **Original** population: the 21 reachable positives against **N01 and N02 only: two negatives cannot establish a threshold or a meaningful AUC**. **Extended** population: plus X01–X08 (8 positives) and Y01–Y08 (8 negatives), all agent-written. AUC is the probability that a random positive scores above a random negative (0.5 = no signal). The best rule is the threshold with the fewest errors on the same data, so it is optimistic; `LOO` is the number of errors when each query's threshold is fitted on the others. False reject = answerable query declared no-evidence; false accept = unanswerable query given evidence.",
);
const pops = ["es-original", "es-extended", "en-original", "en-extended"];
const popInfo = pops.map((p) => `${p} (${SG.populations[p].positives} pos / ${SG.populations[p].negatives} neg)`);
P("### AUC");
P(table(["signal", ...popInfo], SG.names.map((n) => [`**${n}**`, ...pops.map((p) => f(SG.populations[p].signals[n].auc, 2))])));
P("### Best threshold rule on the extended population (false reject / false accept; LOO errors)");
P(table(["signal", "language", "threshold", "false reject", "false accept", "errors", "LOO errors", "positives range", "negatives range"], ["es", "en"].flatMap((l) => SG.names.map((n) => { const s = SG.populations[`${l}-extended`].signals[n]; return [`**${n}**`, l, f(s.best.threshold, 3), `${s.best.falseReject} / ${SG.populations[`${l}-extended`].positives}`, `${s.best.falseAccept} / ${SG.populations[`${l}-extended`].negatives}`, s.best.errors, s.loo.errors, `${f(s.posRange[0], 3)} … ${f(s.posRange[1], 3)}`, `${f(s.negRange[0], 3)} … ${f(s.negRange[1], 3)}`]; }))));
const bestFor = (p) => SG.names.map((n) => ({ n, a: SG.populations[p].signals[n].auc, s: SG.populations[p].signals[n] })).sort((x, y) => y.a - x.a || x.s.best.errors - y.s.best.errors)[0];
const bEs = bestFor("es-extended"), bEn = bestFor("en-extended");
P(
  "### Reading",
  `- **Spanish queries (the real use):** the best signal on the extended population is \`${bEs.n}\` with AUC ${f(bEs.a, 2)}; its best rule still makes ${bEs.s.best.falseReject} false rejects and ${bEs.s.best.falseAccept} false accepts (${bEs.s.loo.errors} errors with leave-one-out). The lexical-support signals fall to about 0.6, because a Spanish query shares almost no terms with English chunks. None of the signals is good enough to gate answers on Spanish queries over this corpus: even the best rule lets half of the unanswerable queries through.`,
  `- **English queries:** the best is \`${bEn.n}\` with AUC ${f(bEn.a, 2)} (best rule ${bEn.s.best.falseReject} false rejects, ${bEn.s.best.falseAccept} false accepts, ${bEn.s.loo.errors} LOO errors). \`term-share-top5\` separates positives from negatives (AUC ${f(SG.populations["en-extended"].signals["term-share-top5"].auc, 2)}) and \`cosine\` alone is no longer useless (${f(SG.populations["en-extended"].signals.cosine.auc, 2)}), so the overlap of positive and negative cosines seen earlier is mostly the cross-language case; on English text the e5 cosine ranks answerable above unanswerable queries almost perfectly (ranges overlap only slightly: positives 0.833 to 0.939, negatives 0.795 to 0.860).`,
  "- The margins and the z-score against random chunks are weak (AUC mostly 0.5 to 0.75). A likely reason, not tested: they describe the query's own geometry (spread of its neighbours, distance from random text) and not whether the corpus holds an answer. Combining a vector score with lexical support (`combo`) did not beat its best part.",
  "- **Strength of evidence:** 10 negatives, written by one agent, on a corpus of 40 sources; two of the 10 are on the original population only. The thresholds are not transferable to another library or model. A threshold on `cosine` or `term-share-top5` is a hint to show 'weak evidence', not a gate.",
);

// ---- Hybrid weights
P("## Hybrid weights");
const H3 = F.hybrid;
P(
  "Methods (chunk level, L2 as the lexical list, e5 vectors; top-100 lists; 30 chunks returned):",
  "- `V`: vectors alone. `RRF V1` is H above; `RRF V2`, `RRF V3`: RRF k=60 with vector weight 2 and 3.",
  "- `vector-first +b`: only the vector top-30 is ranked; a chunk that is also in the lexical top-30 gets +b added to its cosine (b = 0.02 or 0.05; e5 cosines in a top-30 span about 0.05).",
  "- `convex λ`: λ·minmax(cosine) + (1−λ)·minmax(BM25), each normalised over its own top-100 list, a chunk missing from a list scores 0 there (λ = 0.5, 0.7, 0.9).",
  "The settings were chosen before the run and not tuned. Columns give top-5 found / MRR; (+x −y) = queries whose source rank is strictly better / worse than V alone.",
  "",
);
const sets = ["es-original24", "en-original24", "es-extra8", "en-extra8"];
P(table(["method", ...sets.map((s) => `${s} (${H3.sets[s].V.n})`)], H3.methods.map((m) => [`**${m}**`, ...sets.map((s) => { const x = H3.sets[s][m]; return `${x.top5} / ${f(x.mrr)}${m === "V" ? "" : ` (+${x.betterThanV} −${x.worseThanV})`}`; })])));
P("Rule: a method *beats V alone* in a language when, on both the 24 original positives and the 8 new ones, its top-5 is not lower and its MRR is higher; it is *supported* only if on each of the two sets it improves at least 2 more queries than it worsens (anything less is within the noise of this data).");
const verdict = ["es", "en"].map((l) => {
  const beat = H3.methods.filter((m) => m !== "V" && ["original24", "extra8"].every((set) => { const x = H3.sets[`${l}-${set}`][m], v = H3.sets[`${l}-${set}`].V; return x.top5 >= v.top5 && x.mrr > v.mrr; }));
  const supported = beat.filter((m) => ["original24", "extra8"].every((set) => { const x = H3.sets[`${l}-${set}`][m]; return x.betterThanV - x.worseThanV >= 2; }));
  return { l, beat, supported };
});
P(verdict.map((v) => `- **${v.l === "es" ? "Spanish queries" : "English queries"}:** beats V alone on both sets: ${v.beat.length ? v.beat.join(", ") : "none"}. Supported by the 2-query rule: ${v.supported.length ? v.supported.join(", ") : "none"}.`).join("\n"));
P(
  `Reading: on Spanish queries no hybrid beats vectors alone on both sets (RRF at equal weight finds the same ${H3.sets["es-original24"].V.top5} in the top 5 as V but is ${f(H3.sets["es-original24"].V.mrr - H3.sets["es-original24"]["RRF V1 (=H)"].mrr)} MRR lower; weights of 2 or 3, vector-first and convex at 0.7 recover part of the loss and convex 0.9 all of it, but none adds anything). On English queries the hybrids move MRR up (original: V ${f(H3.sets["en-original24"].V.mrr)}, best hybrid ${f(Math.max(...H3.methods.map((m) => H3.sets["en-original24"][m].mrr)))}; the 8 new queries: V ${H3.sets["en-extra8"].V.top5} of 8, hybrids ${Math.max(...H3.methods.map((m) => H3.sets["en-extra8"][m].top5))} of 8), by one or two queries at a time. **That is not evidence** with 24 and 8 queries written by one agent; it is a hint that lexical support helps when the query is in the corpus language (English here) and does not hurt at vector weight 2 or more; on Spanish queries the same weights are neutral to slightly worse than V alone.`,
);

P("## Follow-up verdicts (printed)");
const sup = (l) => verdict.find((v) => v.l === l).supported;
P(
  `1. **Translation:** a query translated by the caller recovers all of the vectors' gain with lexical retrieval only (L2-en ${T.en.L2.top5}/24 and MRR ${f(T.en.L2.mrr)} against V on the Spanish text ${T.es.V.top5}/24 and ${f(T.es.V.mrr)}); on English queries vectors find ${T.en.V.top5 === T.en.L2.top5 ? "no more queries in the top 5" : `${T.en.V.top5 - T.en.L2.top5} query difference in the top 5`} than L2 (MRR ${f(T.en.V.mrr)} against ${f(T.en.L2.mrr)}). Best case: author-written translations of author-written queries.`,
  `2. **No-evidence:** on Spanish queries over this English corpus no signal gates reliably (best AUC ${f(bEs.a, 2)} for \`${bEs.n}\`, ${plural(bEs.s.best.falseAccept, "false accept")} of ${SG.populations["es-extended"].negatives} negatives at its best threshold). On English queries \`${bEn.n}\` reaches AUC ${f(bEn.a, 2)} with ${plural(bEn.s.best.falseReject, "false reject")} and ${plural(bEn.s.best.falseAccept, "false accept")} at its best threshold (${bEn.s.loo.errors} errors of 39 with leave-one-out); \`term-share-top5\` is close. Thresholds were fitted on the same 40 agent-written queries.`,
  `3. **Hybrid weights:** on Spanish queries no variant beats vectors alone on both sets. On English queries ${sup("en").length ? sup("en").join(", ") : "none"} pass the 2-query bar on both sets (a low bar: 2 of 24 and 2 of 8 queries); every other difference is one query or less. Verdict: vectors alone are as good as any hybrid tried on Spanish queries, and a vector-weighted hybrid is a possible small gain on English queries, not shown.`,
);

writeFileSync("report.md", md.join("\n") + "\n");
writeFileSync("report.json", JSON.stringify({ eval: E, followup: F, bench: B, embedding: em, decision: { rule1: { ...d1, vectorsAdopted, bestHybrid }, rule2: { all: decAll, withoutWin32Arm: decNoWinArm } } }, null, 1));
console.log(md.join("\n"));

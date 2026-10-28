// End-to-end evaluation of the app's real retrieval path (ADR-0018 decisions 8 to 11) over a COPY of the test library.
// Not part of `pnpm test`: it loads the real e5 model (from the local cache, allowDownload false) and embeds every
// chunk once (about 8 minutes on 8 cores), into an index file that persists, so a second run only evaluates.
//
//   pnpm -r build                                  (the script imports the built packages)
//   node tests/live/retrieval-eval.mjs [--ws /tmp/rag-eval-ws] [--fresh] [--no-embed]
//
// It runs the same function the tools call, `retrieveFromLibraryIndexed`, in four modes: lexical with the Spanish
// question only; lexical with `queries` = [English translation] (what the agent is told to do); vectors with the
// Spanish question only; vectors with both. It writes experiments/rag-eval/e2e-report.md.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const here = new URL(".", import.meta.url).pathname;
const repo = join(here, "../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const workspace = arg("--ws", "/tmp/rag-eval-ws");
const libraryRoot = "test";
const reportPath = arg("--report", join(repo, "experiments/rag-eval/e2e-report.md"));
const modelCache = join(repo, "experiments/rag-spike/private/models");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const harness = await import(pathToFileURL(join(repo, "packages/harness/dist/index.js")).href);
const library = await import(pathToFileURL(join(repo, "packages/library/dist/index.js")).href);
const { retrieveFromLibraryIndexed, embedLibraryIndex, retrievalIndexPath, createTransformersEmbedder } = harness;

// ---- the library copy
let textSource = "";
if (!existsSync(join(workspace, libraryRoot))) {
  const from = ["/tmp/rag-ws/test", join(homedir(), "gs-demo/user-data/libraries/test")].find((p) => existsSync(p));
  if (from === undefined) throw new Error("no test library to copy: /tmp/rag-ws/test and ~/gs-demo/user-data/libraries/test are both missing");
  mkdirSync(workspace, { recursive: true });
  execFileSync("cp", ["-a", from, join(workspace, libraryRoot)]);
  textSource = from;
  log(`copied ${from} to ${join(workspace, libraryRoot)}`);
}
const indexPath = retrievalIndexPath(workspace, libraryRoot);
if (process.argv.includes("--fresh")) for (const s of ["", "-journal"]) rmSync(indexPath + s, { force: true });

// ---- the model: from the experiments' node_modules (the harness has no dependency on it), cache only
const expRequire = createRequire(join(repo, "experiments/rag-eval/package.json"));
const embedder = createTransformersEmbedder({
  cacheDir: modelCache,
  allowDownload: false,
  load: () => import(pathToFileURL(expRequire.resolve("@huggingface/transformers")).href),
});
const availability = await embedder.availability();
log(`embedder ${embedder.id}:`, JSON.stringify(availability));
if (!availability.available) throw new Error(`the embedder is not available: ${availability.reason}`);

// ---- queries (the loaders of experiments/rag-eval/fusion.mjs, reproduced: follow-ups carry their context)
const readJson = (p) => JSON.parse(readFileSync(join(repo, p), "utf8"));
const base = readJson("experiments/rag-spike/queries-library.json");
const en = readJson("experiments/rag-eval/queries-en.json").queries;
const extra = readJson("experiments/rag-eval/queries-extra.json").queries;
const queries = [
  ...base.map((q) => {
    const e = en.find((x) => x.id === q.id);
    return {
      id: q.id,
      kind: q.kind,
      gold: q.gold,
      group: "base",
      es: q.context ? `${base.find((x) => x.id === q.context).query} ${q.query}` : q.query,
      en: e.context ? `${en.find((x) => x.id === e.context).query} ${e.query}` : e.query,
    };
  }),
  ...extra.map((q) => ({ id: q.id, kind: q.kind, gold: q.gold, group: "extra", es: q.es, en: q.en })),
];

// ---- the index: build it (cold), then embed what lacks a vector
const request = (q, both) => ({ workspace, libraryRoot, query: q.es, ...(both ? { queries: [q.en] } : {}), limit: 30 });
const coldIndex = !existsSync(indexPath);
let t = performance.now();
const first = await retrieveFromLibraryIndexed(request(queries[0], false), { provider: null });
const coldMs = performance.now() - t;
t = performance.now();
await retrieveFromLibraryIndexed(request(queries[0], false), { provider: null });
const warmMs = performance.now() - t;
log(`lexical call: ${coldIndex ? `cold (index built) ${coldMs.toFixed(0)} ms, ` : "index existed, "}warm ${warmMs.toFixed(0)} ms; status ${first.status}`);

const db = new DatabaseSync(indexPath, { readOnly: true });
const stat = (sql) => db.prepare(sql).get();
const chunkCount = stat("SELECT count(*) AS n FROM chunks").n;
const indexedSources = new Set(db.prepare("SELECT source_id FROM sources").all().map((r) => r.source_id));
const extractors = db.prepare("SELECT extractor, abstract_only, count(*) AS n FROM sources GROUP BY 1, 2 ORDER BY 3 DESC").all().map((r) => ({ ...r }));
const abstractOnlySources = db.prepare("SELECT source_id FROM sources WHERE abstract_only = 1 ORDER BY 1").all().map((r) => r.source_id);
const sourceTotal = library.loadCatalogState(join(workspace, libraryRoot)).state.sources.length;
db.close();

let embedSeconds;
if (!process.argv.includes("--no-embed")) {
  const started = performance.now();
  let last = 0;
  const report = await embedLibraryIndex({ workspace, libraryRoot }, embedder, {
    batchSize: 32,
    onProgress: ({ embedded, total }) => {
      if (performance.now() - last > 15000 || embedded === total) {
        last = performance.now();
        log(`embedded ${embedded}/${total}  elapsed ${((performance.now() - started) / 60000).toFixed(1)} min`);
      }
    },
  });
  embedSeconds = (performance.now() - started) / 1000;
  log(`embedding done: ${report.embedded} embedded now, ${report.remaining} remaining, ${embedSeconds.toFixed(0)} s`);
}

// Timings of the run that built and embedded the index are kept for the runs that only evaluate.
const metaFile = join(workspace, "e2e-meta.json");
const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
if (coldIndex) meta.coldMs = coldMs;
if (embedSeconds !== undefined && embedSeconds > 5) meta.embedSeconds = embedSeconds;
writeFileSync(metaFile, JSON.stringify(meta));

// ---- the four modes
const MODES = [
  { id: "lex-es", label: "lexical, Spanish only", both: false, vectors: false },
  { id: "lex-both", label: "lexical, queries = [Spanish, English]", both: true, vectors: false },
  { id: "vec-es", label: "vectors + lexical, Spanish only", both: false, vectors: true },
  { id: "vec-both", label: "vectors + lexical, both", both: true, vectors: true },
];
const results = {};
for (const mode of MODES) {
  const rows = [];
  const times = [];
  for (const q of queries) {
    const t0 = performance.now();
    const r = await retrieveFromLibraryIndexed(request(q, mode.both), { provider: mode.vectors ? embedder : null });
    times.push(performance.now() - t0);
    const sources = [...new Set(r.hits.map((h) => h.sourceId))];
    rows.push({
      id: q.id,
      status: r.status,
      sources,
      topVectorScore: r.topVectorScore ?? null,
      floor: r.noEvidenceFloor ?? null,
      engine: r.vectorEngine,
      topWeak: r.hits[0]?.weak ?? null,
      weakCount: r.hits.filter((h) => h.weak).length,
      hits: r.hits.length,
      degraded: r.degraded.map((d) => d.reason),
    });
  }
  times.sort((a, b) => a - b);
  results[mode.id] = { rows, medianMs: times[Math.floor(times.length / 2)], maxMs: times.at(-1) };
  log(`${mode.id}: median ${results[mode.id].medianMs.toFixed(0)} ms per query`);
}
writeFileSync(join(workspace, "e2e-results.json"), JSON.stringify({ results, queries }, null, 1));

// ---- metrics
const reachable = (q) => q.gold.some((g) => indexedSources.has(g));
const positives = queries.filter((q) => q.gold.length > 0);
const answerable = positives.filter(reachable);
const negatives = queries.filter((q) => q.gold.length === 0);
const rankOf = (q, row) => {
  const i = row.sources.findIndex((s) => q.gold.includes(s));
  return i < 0 ? Infinity : i + 1;
};
function retrieval(mode, qs) {
  const rows = results[mode].rows;
  const ranks = qs.map((q) => rankOf(q, rows[queries.indexOf(q)]));
  const within = (k) => ranks.filter((r) => r <= k).length;
  const mrr = ranks.reduce((s, r) => s + (r <= 10 ? 1 / r : 0), 0) / qs.length;
  return { top1: within(1), top3: within(3), top5: within(5), mrr, n: qs.length };
}
const basePos = positives.filter((q) => q.group === "base");
const baseReach = basePos.filter(reachable);
const extraPos = positives.filter((q) => q.group === "extra");
const fmt = (m) => `${m.top1} / ${m.top3} / ${m.top5} of ${m.n}, MRR ${m.mrr.toFixed(3)}`;

function evidence(mode, floorOverride) {
  const rows = results[mode].rows;
  const lexRows = results[mode.endsWith("both") ? "lex-both" : "lex-es"].rows;
  const decide = (q) => {
    const row = rows[queries.indexOf(q)];
    if (floorOverride === undefined || !mode.startsWith("vec")) return row.status;
    // The rule of retrieveFromIndex with another floor: lexical support is a lexical-mode hit; vectors need cosine >= floor.
    const lexicalSupport = lexRows[queries.indexOf(q)].hits > 0;
    return lexicalSupport || (row.topVectorScore !== null && row.topVectorScore >= floorOverride) ? "ok" : "no_evidence";
  };
  const falseReject = answerable.filter((q) => decide(q) === "no_evidence");
  const falseAccept = negatives.filter((q) => decide(q) === "ok");
  const weakOf = (qs) => qs.filter((q) => results[mode].rows[queries.indexOf(q)].topWeak === true).length;
  return { falseReject, falseAccept, weakAnswerable: weakOf(answerable), weakNegatives: weakOf(negatives.filter((q) => results[mode].rows[queries.indexOf(q)].hits > 0)) };
}

const cos = (qs, mode) => qs.map((q) => results[mode].rows[queries.indexOf(q)].topVectorScore).filter((v) => v !== null);
const lexSupport = (mode, q) => results[mode.endsWith("both") ? "lex-both" : "lex-es"].rows[queries.indexOf(q)].hits > 0;
const floorInForce = results["vec-es"].rows.find((r) => r.floor !== null)?.floor ?? null;

let out = "";
const say = (s = "") => {
  out += `${s}\n`;
};
say("# End-to-end retrieval evaluation: the app's tool path on the app's test library");
say();
say(`Generated by \`tests/live/retrieval-eval.mjs\` on ${new Date().toISOString().slice(0, 10)} (Node ${process.version}, ${process.arch}). Do not edit by hand: run it again.`);
say();
say("## Limits (read first)");
say();
say("- **One library of 40 sources, 42 queries written by one agent** (26 of `experiments/rag-spike/queries-library.json`, 16 extra of `experiments/rag-eval/queries-extra.json`), not reviewed by the owner. A difference of one or two queries is not evidence.");
say("- **The English translations were written by the same agent that wrote the Spanish questions** and who knew the library: they are better than what an agent translating a stranger's question will do. The 'both' modes measure the upper end of what the `queries` contract can give.");
say("- 20 of the 24 base positives are Spanish questions over mostly English papers (the real use, ADR-0029); only 4 are English.");
say("- Gold is the source, not the passage. Negatives (N01, N02, Y01 to Y08) are topics absent from the library by the agent's judgement and by the retrieval results themselves, not verified by a person.");
say("- **The no-evidence floor is calibrated on these same queries**, so its false-reject count here is optimistic: it says the rule is consistent with this data, not that it generalises.");
say("- Retrieval quality is the one of the tool path (`retrieveFromLibraryIndexed`, chunk text only, 30 hits, at most 3 chunks per source), not of the rag-eval arms (which embedded `title › section › text`); the numbers are not expected to be identical.");
say("- Latencies are from a machine shared with other work.");
say();
say("## The corpus");
say();
say(`- Library copy: \`${join(workspace, libraryRoot)}\`${textSource === "" ? " (already present)" : `, copied from \`${textSource}\``}. Index file: \`${indexPath}\` (${chunkCount} chunks).`);
say(`- ${sourceTotal} sources in the catalogue, ${indexedSources.size} searchable. By extractor: ${extractors.map((e) => `${e.n} × \`${e.extractor}\`${e.abstract_only ? " (abstract only)" : ""}`).join(", ")}.`);
say(`- Abstract-only sources now visible (invisible to the old tool): ${abstractOnlySources.length === 0 ? "none" : abstractOnlySources.join(", ")}.`);
say(`- Positives: ${basePos.length} base (${baseReach.length} reachable: their gold has text or an abstract), ${extraPos.length} extra. Negatives: ${negatives.length}. Answerable (reachable base + extra positives): ${answerable.length}.`);
if (meta.embedSeconds !== undefined) say(`- Embedding of all ${chunkCount} chunks (e5-small q8, 8 cores, from the run that built the index): ${meta.embedSeconds.toFixed(0)} s.`);
say(`- Index: cold build + first lexical call ${meta.coldMs === undefined ? "not measured" : `${meta.coldMs.toFixed(0)} ms`}; a warm lexical call on an unchanged library ${warmMs.toFixed(0)} ms.`);
say();
say("## Retrieval: source found within top 1 / 3 / 5");
say();
say("| mode | base positives | base reachable | extra positives | median ms / query |");
say("| --- | --- | --- | --- | --- |");
for (const mode of MODES) {
  say(`| **${mode.label}** | ${fmt(retrieval(mode.id, basePos))} | ${fmt(retrieval(mode.id, baseReach))} | ${fmt(retrieval(mode.id, extraPos))} | ${results[mode.id].medianMs.toFixed(0)} |`);
}
say();
say("Per kind, top-5 found (base positives):");
say();
const kinds = [...new Set(basePos.map((q) => q.kind))];
say(`| mode | ${kinds.map((k) => `${k} (${basePos.filter((q) => q.kind === k).length})`).join(" | ")} |`);
say(`| --- | ${kinds.map(() => "---").join(" | ")} |`);
for (const mode of MODES) say(`| **${mode.id}** | ${kinds.map((k) => retrieval(mode.id, basePos.filter((q) => q.kind === k)).top5).join(" | ")} |`);
say();
say("## No-evidence behaviour (rule and floor in force)");
say();
say(`Floor in force: ${floorInForce ?? "none"}. False reject = an answerable query (${answerable.length}) declared \`no_evidence\`; false accept = an unanswerable query (${negatives.length}) answered \`ok\`. \`weak\` is the flag of the top hit: a lead to check, not support.`);
say();
say("| mode | false rejects | false accepts | top hit weak: answerable | top hit weak: negatives with hits |");
say("| --- | --- | --- | --- | --- |");
for (const mode of MODES) {
  const e = evidence(mode.id);
  say(`| **${mode.label}** | ${e.falseReject.length}${e.falseReject.length ? ` (${e.falseReject.map((q) => q.id).join(", ")})` : ""} | ${e.falseAccept.length}${e.falseAccept.length ? ` (${e.falseAccept.map((q) => q.id).join(", ")})` : ""} | ${e.weakAnswerable} of ${answerable.length} | ${e.weakNegatives} of ${negatives.filter((q) => results[mode.id].rows[queries.indexOf(q)].hits > 0).length} |`);
}
say();
say("## Floor calibration (vector modes)");
say();
say("Top-1 cosine of the vector ranking, per query. The rule is: `no_evidence` iff no lexical support (no hit at all in the lexical-only run of the same formulations) AND top cosine under the floor.");
say();
for (const mode of ["vec-es", "vec-both"]) {
  const pos = cos(answerable, mode);
  const neg = cos(negatives, mode);
  const unsupported = answerable.filter((q) => !lexSupport(mode, q));
  say(`- **${mode}**: answerable ${Math.min(...pos).toFixed(4)} … ${Math.max(...pos).toFixed(4)}; unanswerable ${Math.min(...neg).toFixed(4)} … ${Math.max(...neg).toFixed(4)}. Answerable queries WITHOUT lexical support (the only ones the floor can reject): ${unsupported.length === 0 ? "none" : unsupported.map((q) => `${q.id} (${results[mode].rows[queries.indexOf(q)].topVectorScore?.toFixed(4)})`).join(", ")}. Negatives with no lexical support: ${negatives.filter((q) => !lexSupport(mode, q)).map((q) => q.id).join(", ") || "none"}.`);
}
say();
const floors = [0.7, 0.75, 0.78, 0.7875, 0.79, 0.8, 0.81, 0.82, 0.83, 0.84, 0.851, 0.87, 0.9];
say("Sweep of the floor under the rule (false rejects / false accepts):");
say();
say(`| floor | ${["vec-es", "vec-both"].map((m) => `${m} FR / FA`).join(" | ")} |`);
say("| --- | --- | --- |");
for (const f of floors) {
  say(`| ${f} | ${["vec-es", "vec-both"].map((m) => { const e = evidence(m, f); return `${e.falseReject.length} / ${e.falseAccept.length}`; }).join(" | ")} |`);
}
say();
const lowest = Math.min(...["vec-es", "vec-both"].flatMap((m) => answerable.filter((q) => !lexSupport(m, q)).map((q) => results[m].rows[queries.indexOf(q)].topVectorScore).filter((v) => v !== null)), Infinity);
say("**Policy (asymmetric).** A weak lead costs the agent one look; denying evidence that exists costs the answer. The floor is therefore the highest round value with zero false rejects on every answerable query in every vector mode, the false accepts that follow are accepted, and a hit between the floor and `WEAK_BELOW` (the old English-calibrated 0.851) comes back `ok` with `weak: true`. Without vectors `no_evidence` remains only when no word of any formulation occurs in the library.");
say();
say(`Highest floor with zero false rejects over both vector modes: ${Number.isFinite(lowest) ? `${lowest.toFixed(4)} (the lowest cosine of an answerable query that has no lexical support)` : "any: every answerable query has lexical support, so the floor never rejects one here"}.`);
say();
say("## Against experiments/rag-eval/report.md");
say();
say("The earlier report (rag-eval arms, chunk text with title and section, 24 base positives): vectors on Spanish questions found 19 of 24 in the top 5 (top-1 16, MRR 0.706 with context, 20 and 0.764 without); lexical on the English translations found 20 of 24; lexical on Spanish 6 of 24.");
say();
const cmp = (id, text) => `- ${text}: this run ${retrieval(id, basePos).top5} of ${basePos.length} (top-1 ${retrieval(id, basePos).top1}, MRR ${retrieval(id, basePos).mrr.toFixed(3)}).`;
say(cmp("lex-es", "lexical, Spanish (earlier: 6)"));
say(cmp("lex-both", "lexical, Spanish + English (earlier: 20 for English alone)"));
say(cmp("vec-es", "vectors, Spanish (earlier: 19, 20 without context)"));
say(cmp("vec-both", "vectors, both (not measured earlier)"));
say();
say("## Reading");
say();
{
  const m = (id, qs = basePos) => retrieval(id, qs);
  const eS = evidence("vec-es");
  const eB = evidence("vec-both");
  const negHits = (id) => negatives.filter((q) => results[id].rows[queries.indexOf(q)].hits > 0).length;
  say(`- **The queries contract works for words.** Lexical retrieval goes from ${m("lex-es").top5} to ${m("lex-both").top5} of ${basePos.length} in the top 5 when the English translation is passed in \`queries\` (${m("lex-es", extraPos).top5} to ${m("lex-both", extraPos).top5} of ${extraPos.length} on the extra positives), as rag-eval measured for the English text alone (20). The caveat of the limits applies: the translations are the best case.`);
  say(`- **Vectors without any translation get as far**: ${m("vec-es").top5} of ${basePos.length} in the top 5 (earlier 19 and 20), top-1 ${m("vec-es").top1}, MRR ${m("vec-es").mrr.toFixed(3)}. Adding the translation to vectors changes the base set little (top-5 ${m("vec-es").top5} to ${m("vec-both").top5}, top-1 ${m("vec-es").top1} to ${m("vec-both").top1}, MRR ${m("vec-es").mrr.toFixed(3)} to ${m("vec-both").mrr.toFixed(3)}: one query) but a lot on the extra positives (top-1 ${m("vec-es", extraPos).top1} to ${m("vec-both", extraPos).top1} of ${extraPos.length}, MRR ${m("vec-es", extraPos).mrr.toFixed(3)} to ${m("vec-both", extraPos).mrr.toFixed(3)}). Both signals together are the only mode that finds every reachable base positive in the top 5 (${m("vec-both", baseReach).top5} of ${baseReach.length}).`);
  say(`- **Where the earlier numbers do not reproduce exactly:** vectors on Spanish top-1 is ${m("vec-es").top1} here against 16 (with context) and 17 (without) in rag-eval, and MRR ${m("vec-es").mrr.toFixed(3)} against 0.706 and 0.764; the tool path fuses the lexical rank into the vector ranking (weight 0.1) and caps a source at 3 chunks; the rag-eval vector arms were not fused (V-ctxless embedded the same chunk text, V added title and section); and a one-query difference is within the noise of 24 queries. The top-5 counts agree within one query.`);
  say(`- **The floor rejects nothing here, on purpose.** With floor ${floorInForce}: false rejects ${eS.falseReject.length} (Spanish only) and ${eB.falseReject.length} (both); false accepts ${eS.falseAccept.length} and ${eB.falseAccept.length} of ${negatives.length}. No unanswerable query has a top cosine under the floor (lowest ${Math.min(...cos(negatives, "vec-es")).toFixed(4)}); the lowest answerable one without lexical support is ${lowest.toFixed(4)}. Cosine alone cannot separate the two populations on Spanish queries (ranges overlap), which is why the floor is a backstop and the work is done by \`weak\`.`);
  say(`- **\`weak\` is the signal that remains.** Top hit weak, answerable vs negatives with hits: Spanish only ${eS.weakAnswerable} of ${answerable.length} vs ${eS.weakNegatives} of ${negHits("vec-es")}; with the translation ${eB.weakAnswerable} of ${answerable.length} vs ${eB.weakNegatives} of ${negHits("vec-both")}. With the translation \`weak\` separates well on this data; with the Spanish question alone it flags most answerable queries as leads too (the words do not match across languages), which is the honest reading: the agent must check those hits, and the brief says so.`);
  say("- **Lexical only, without vectors** (the state when the model is not installed): with the Spanish question alone, `no_evidence` is declared for the queries that share no word with the library; most of them are answerable (false rejects above). That is the degraded case the tool descriptions tell the agent to avoid by passing the translation: with it, false rejects fall to 0.");
}
say();
say("## Per query (top-5 hit? rank of the first gold source; `-` = not in the 30 hits)");
say();
say("| id | kind | gold | lex-es | lex-both | vec-es | vec-both | cos vec-es | cos vec-both |");
say("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const q of queries) {
  const r = (m) => {
    const row = results[m].rows[queries.indexOf(q)];
    if (q.gold.length === 0) return row.status === "ok" ? "accept" : "no_ev";
    const k = rankOf(q, row);
    return `${Number.isFinite(k) ? k : "-"}${row.status === "no_evidence" ? " NO_EV" : ""}`;
  };
  const c = (m) => results[m].rows[queries.indexOf(q)].topVectorScore?.toFixed(3) ?? "";
  say(`| ${q.id} | ${q.kind} | ${q.gold.join(" ") || "—"}${q.gold.length && !reachable(q) ? " (no text)" : ""} | ${r("lex-es")} | ${r("lex-both")} | ${r("vec-es")} | ${r("vec-both")} | ${c("vec-es")} | ${c("vec-both")} |`);
}
say();
mkdirSync(dirname(reportPath), { recursive: true });
writeFileSync(reportPath, out);
log(`wrote ${reportPath}`);

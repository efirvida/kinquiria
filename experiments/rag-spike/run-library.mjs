// Measures the app's retrieval over a library root. Index built once, as retrieve-tool does.
import { readFileSync } from "node:fs";
import { buildRetrievalIndex, retrieve, loadCatalogState, extractTextAsync, readAsset } from "../../packages/library/dist/index.js";
import { registerPdfExtractor } from "../../packages/harness/dist/acquire-tools.js";
const [root, queriesFile = "queries-library.json"] = process.argv.slice(2);
const queries = JSON.parse(readFileSync(queriesFile, "utf8"));
const { state } = loadCatalogState(root);
const restore = registerPdfExtractor();
const inputs = [];
for (const source of state.sources) {
  const versions = state.versions.filter((v) => v.sourceId === source.id).map((v) => v.id).sort().reverse();
  let input = { sourceId: source.id };
  for (const vid of versions) {
    const assets = state.assets.filter((a) => a.sourceVersionId === vid);
    const text = assets.find((a) => a.mediaType === "text/plain" && a.derivedFrom !== undefined); // retrieve-tool takes the TEI here (bug), see README
    const original = assets.find((a) => a.byteHash === text?.derivedFrom);
    if (!text || !original) continue;
    const x = await extractTextAsync(original.mediaType, readAsset(root, original.byteHash));
    if (x.status !== "extracted" || x.textHash !== text.byteHash) continue;
    input = { sourceId: source.id, extracted: x };
    break;
  }
  inputs.push(input);
}
console.log("extractors:", JSON.stringify(inputs.reduce((m, i) => { const k = i.extracted?.extractor ?? "none"; m[k] = (m[k] ?? 0) + 1; return m; }, {})));
const t0 = performance.now();
const index = await buildRetrievalIndex(inputs);
console.log(`index: ${inputs.length} sources, ${inputs.filter((i) => i.extracted).length} with text, built in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
const rows = [];
for (const q of queries) {
  const text = q.context ? `${queries.find((x) => x.id === q.context).query} ${q.query}` : q.query;
  const r = retrieve(index, text, { limit: 10 });
  const sources = [...new Set(r.hits.map((h) => h.sourceId))];
  const rank = sources.findIndex((s) => q.gold.includes(s)) + 1;
  const top = r.hits[0];
  rows.push({ id: q.id, kind: q.kind, status: r.status, rank: rank || null, top5: sources.slice(0, 5), topKind: top?.kind, kinds: [...new Set(r.hits.map((h) => h.kind))], degraded: r.degraded.map((d) => `${d.reason}:${d.sourceIds.length}`) });
}
restore();
for (const r of rows) console.log(r.id.padEnd(4), r.kind.padEnd(13), r.status.padEnd(11), `rank=${r.rank ?? "-"}`.padEnd(8), r.top5.join(","), "|", r.topKind, "|", r.degraded.join(" "));
const pos = rows.filter((r) => queries.find((q) => q.id === r.id).gold.length);
const hit = (n) => pos.filter((r) => r.rank && r.rank <= n).length;
console.log(`\nfound in top1/3/5: ${hit(1)}/${hit(3)}/${hit(5)} of ${pos.length}; no_evidence on negatives: ${rows.filter((r) => !queries.find((q) => q.id === r.id).gold.length && r.status === "no_evidence").length}/${rows.length - pos.length}`);

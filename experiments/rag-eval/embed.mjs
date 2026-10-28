// Embeds every chunk (title › section › text) and the 26 queries ONCE; every store reuses data/vectors-<tag>.f32.
// Usage: node embed.mjs <e5|e5nc|minilm> [--limit N] [--force]   (resumable: data/vectors-<tag>.part holds finished batches)
//        node embed.mjs <tag> --queries    embeds only the English and extra query texts into NEW files (never the corpus)
// An existing vectors file is never overwritten without --force.
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { env, pipeline } from "@huggingface/transformers";
import { MODELS, withContext } from "./chunks.mjs";
import { loadExtra, loadQueries, loadQueriesEn } from "./fusion.mjs";

const tag = process.argv[2] ?? "e5";
const limit = process.argv.includes("--limit") ? Number(process.argv[process.argv.indexOf("--limit") + 1]) : Infinity;
const M = MODELS[tag];
env.cacheDir = new URL("./private/models", import.meta.url).pathname;
const BATCH = 32;
const force = process.argv.includes("--force");
const queriesOnly = process.argv.includes("--queries");
const refuse = (files) => {
  const there = files.filter((f) => existsSync(f));
  if (there.length && !force) {
    console.error(`refusing to overwrite ${there.join(", ")} (use --force)`);
    process.exit(1);
  }
};
if (!queriesOnly) refuse([`data/vectors-${tag}.f32`, `data/vectors-${tag}.json`, `data/queries-${tag}.f32`]);
const chunks = JSON.parse(readFileSync("data/chunks.json", "utf8")).slice(0, limit);
const texts = chunks.map((c) => M.passage + (M.context ? withContext(c) : c.text));
// Longest first: batches have similar lengths (little padding); the order is deterministic so a run can resume.
const order = texts.map((_, i) => i).sort((a, b) => texts[b].length - texts[a].length || a - b);
const part = `data/vectors-${tag}.part`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const t0 = performance.now();
const extractor = await pipeline("feature-extraction", M.id, { dtype: "q8" });
log(`model ${M.id} loaded in ${((performance.now() - t0) / 1000).toFixed(1)}s; ${chunks.length} chunks`);
const embed = async (list) => {
  const out = await extractor(list, { pooling: "mean", normalize: true, truncation: true, max_length: M.maxLength });
  return { data: out.data, dim: out.dims[1] };
};
if (queriesOnly) {
  const sets = { en: loadQueriesEn(), "extra-es": loadExtra("es"), "extra-en": loadExtra("en") };
  refuse(Object.keys(sets).map((k) => `data/queries-${tag}-${k}.f32`));
  for (const [k, qs] of Object.entries(sets)) {
    const first = await embed([M.query + qs[0].text]);
    const out = new Float32Array(qs.length * first.dim);
    for (let i = 0; i < qs.length; i++) out.set((await embed([M.query + qs[i].text])).data, i * first.dim);
    writeFileSync(`data/queries-${tag}-${k}.f32`, Buffer.from(out.buffer));
    log(`wrote data/queries-${tag}-${k}.f32 (${qs.length} queries)`);
  }
  process.exit(0);
}
const probe = await embed(["probe"]);
const dim = probe.dim;
let done = existsSync(part) ? statSync(part).size / (dim * 4) : 0;
log(`dim ${dim}; resuming at ${done}`);
const t1 = performance.now();
const start = done;
for (let i = done; i < order.length; i += BATCH) {
  const idx = order.slice(i, i + BATCH);
  const { data } = await embed(idx.map((j) => texts[j]));
  appendFileSync(part, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  done = Math.min(i + BATCH, order.length);
  if (((i / BATCH) | 0) % 5 === 0 || done === order.length) {
    const el = (performance.now() - t1) / 1000;
    log(`embedded ${done}/${order.length}  ${(el / Math.max(1, done - start)).toFixed(3)} s/chunk  elapsed ${(el / 60).toFixed(1)} min`);
  }
}
const seconds = (performance.now() - t1) / 1000;
// Restore the chunk order.
const sorted = new Float32Array(new Uint8Array(readFileSync(part)).buffer);
const final = new Float32Array(order.length * dim);
order.forEach((j, pos) => final.set(sorted.subarray(pos * dim, (pos + 1) * dim), j * dim));
writeFileSync(`data/vectors-${tag}.f32`, Buffer.from(final.buffer));
// Queries.
const qs = loadQueries();
const tq = performance.now();
const qv = new Float32Array(qs.length * dim);
for (let i = 0; i < qs.length; i++) qv.set((await embed([M.query + qs[i].text])).data, i * dim);
writeFileSync(`data/queries-${tag}.f32`, Buffer.from(qv.buffer));
writeFileSync(
  `data/vectors-${tag}.json`,
  JSON.stringify({ model: M.id, dtype: "q8", dim, n: order.length, batch: BATCH, secondsEmbeddingThisRun: seconds, chunksThisRun: order.length - start, secondsPerChunk: seconds / Math.max(1, order.length - start), resumed: start > 0, queryMs: (performance.now() - tq) / qs.length, ids: chunks.map((c) => c.id) }),
);
log(`done: ${order.length} chunks, ${(seconds / 60).toFixed(1)} min this run`);

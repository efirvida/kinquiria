// Operational benchmark of the databases on the SAME vectors. Usage:
//   node bench-stores.mjs                      orchestrates everything, writes data/bench.json
//   node bench-stores.mjs --one <store> <x>    one store at one size in this process (peak memory is per process)
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadCorpus, withContext } from "./chunks.mjs";
import { contentTerms, lexicalIndex, loadQueries } from "./fusion.mjs";
import * as memory from "./stores/memory.mjs";

const TAG = "e5";
const STORES = ["memory", "sqlite-blob", "sqlite-vec", "lancedb"];
const SIZES = [1, 10, 100];
const NQ = Number(process.env.NQ ?? 200);
const SIGMA = 0.005; // synthetic copies: v + N(0, SIGMA) per dimension, renormalised
const K = 10;
const PAPER = 80; // chunks of one paper, for the incremental add (about the median chunks per source)

const meta = JSON.parse(readFileSync(`data/vectors-${TAG}.json`, "utf8"));
const dim = meta.dim;
const f32 = (p) => { const b = readFileSync(p); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r()); }
function normalize(v) { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n); for (let i = 0; i < v.length; i++) v[i] /= n; return v; }
/** x times the real vectors; copy 0 is the original, the others carry small noise. */
function synth(real, x) {
  if (x === 1) return real;
  const out = new Float32Array(real.length * x);
  out.set(real);
  const r = rng(7);
  for (let c = 1; c < x; c++) for (let j = 0; j < real.length; j++) out[c * real.length + j] = real[j] + SIGMA * gauss(r);
  for (let i = real.length / dim; i < out.length / dim; i++) normalize(out.subarray(i * dim, (i + 1) * dim));
  return out;
}
/** 200 in-distribution queries: real chunk vectors with noise, seeded. */
function benchQueries(real) {
  const r = rng(11), n = real.length / dim, qs = [];
  for (let i = 0; i < NQ; i++) { const k = Math.floor(r() * n); qs.push(Float32Array.from(real.subarray(k * dim, (k + 1) * dim))); }
  const r2 = rng(13);
  return qs.map((v) => { for (let j = 0; j < dim; j++) v[j] += 0.01 * gauss(r2); return normalize(v); });
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const dirOf = (store, x) => `data/bench/${store}-${x}x${store === "lancedb" ? ".lance" : ".sqlite"}`;

async function loadStore(name) { return import(`./stores/${name}.mjs`); }

async function one(storeName, x) {
  mkdirSync("data/bench", { recursive: true });
  const real = f32(`data/vectors-${TAG}.f32`);
  const vectors = synth(real, x);
  const qs = benchQueries(real);
  const mod = await loadStore(storeName);
  const base = process.memoryUsage().rss;
  const path = dirOf(storeName, x);
  const t0 = performance.now();
  const store = await mod.build({ dim, vectors, path });
  const buildMs = performance.now() - t0;
  const rssAfterBuild = process.memoryUsage().rss;
  // latency over NQ queries; a store that would need more than ~5 minutes runs fewer (and says so)
  const lat = [], tops = [];
  let ran = 0;
  for (let i = 0; i < qs.length; i++) {
    const t = performance.now();
    const hits = await store.search(qs[i], K);
    lat.push(performance.now() - t);
    tops.push(hits.map((h) => h.idx));
    ran++;
    if (i === 4 && (lat.reduce((a, b) => a + b, 0) / 5) * NQ > 300000) { qs.length = Math.max(20, Math.floor(300000 / (lat.reduce((a, b) => a + b, 0) / 5))); }
  }
  const rssAfterQueries = process.memoryUsage().rss;
  // top-10 overlap with the reference (memory store results saved by the reference run)
  let overlap = null;
  const refFile = `data/bench/ref-${x}x.json`;
  if (storeName !== "memory" && existsSync(refFile)) {
    const ref = JSON.parse(readFileSync(refFile, "utf8"));
    overlap = tops.reduce((t, top, i) => t + top.filter((id) => ref[i].includes(id)).length / K, 0) / tops.length;
  }
  if (storeName === "memory") writeFileSync(refFile, JSON.stringify(tops));
  // incremental add: one paper's worth of vectors, then a self-query must find the first of them at rank 1
  const extra = Float32Array.from(real.subarray(0, PAPER * dim));
  for (let i = 0; i < extra.length; i++) extra[i] += 0.003 * (((i * 2654435761) % 1000) / 1000 - 0.5);
  for (let i = 0; i < PAPER; i++) normalize(extra.subarray(i * dim, (i + 1) * dim));
  const tAdd = performance.now();
  await store.add(extra);
  const addMs = performance.now() - tAdd;
  const found = (await store.search(extra.subarray(0, dim), 3)).map((h) => h.idx);
  const addVisible = found.includes(vectors.length / dim);
  const fileBytes = store.size();
  await store.close();
  const result = { store: storeName, x, n: vectors.length / dim, buildMs, fileBytes, queries: ran, p50: pct(lat, 0.5), p95: pct(lat, 0.95), mean: lat.reduce((a, b) => a + b, 0) / lat.length, overlapWithReference: overlap, rssBaseMB: base / 2 ** 20, rssAfterBuildMB: rssAfterBuild / 2 ** 20, rssAfterQueriesMB: rssAfterQueries / 2 ** 20, peakRssMB: process.resourceUsage().maxRSS / 1024, addOnePaperMs: addMs, addVisible };
  // rebuild from the records (ADR-0018 decision 3): delete the derived file, build again from the stored vectors file
  if (x === 1) {
    for (const s of ["", "-wal", "-shm"]) if (existsSync(path + s)) rmSync(path + s, { recursive: true });
    const t = performance.now();
    const again = await mod.build({ dim, vectors: f32(`data/vectors-${TAG}.f32`), path });
    const hits = await again.search(real.subarray(0, dim), 1);
    result.rebuildMs = performance.now() - t;
    result.rebuildWorks = hits[0].idx === 0;
    await again.close();
  }
  console.log(JSON.stringify(result));
}

// ---- extra checks run in this process
async function sqliteVecTogether() {
  const L = await import(new URL("../../packages/library/dist/index.js", import.meta.url).href);
  const H = await import(new URL("../../packages/harness/dist/acquire-tools.js", import.meta.url).href);
  const { chunks } = await loadCorpus("/tmp/rag-ws/test", new URL("../../packages/library/dist", import.meta.url).pathname);
  const real = f32(`data/vectors-${TAG}.f32`);
  const texts = chunks.map(withContext);
  const mod = await loadStore("sqlite-vec");
  const path = "data/bench/together.sqlite";
  const store = await mod.build({ dim, vectors: real, path, chunks, lexicalText: withContext });
  const ref = lexicalIndex(texts);
  let same = 0, total = 0;
  const sel = store.db.prepare("SELECT rowid, bm25(fts) AS r FROM fts WHERE fts MATCH ? ORDER BY r, rowid LIMIT 10");
  for (const q of loadQueries()) {
    const terms = contentTerms(q.text);
    if (!terms.length) continue;
    const a = ref.search(q.text, 10).hits.map((h) => h.idx);
    const b = sel.all(terms.map((t) => `"${t}"`).join(" OR ")).map((r) => Number(r.rowid) - 1);
    total++;
    if (JSON.stringify(a) === JSON.stringify(b)) same++;
  }
  const bytes = store.size();
  await store.close();
  void L; void H;
  return { fts5AndVectorsInOneFile: true, fileBytes: bytes, lexicalQueriesIdenticalToSeparateIndex: `${same}/${total}` };
}

async function lanceFts() {
  const { chunks } = await loadCorpus("/tmp/rag-ws/test", new URL("../../packages/library/dist", import.meta.url).pathname);
  const real = f32(`data/vectors-${TAG}.f32`);
  const mod = await loadStore("lancedb");
  try {
    const t = performance.now();
    const store = await mod.build({ dim, vectors: real, path: "data/bench/lance-fts.lance", texts: chunks.map(withContext) });
    const buildMs = performance.now() - t;
    const ref = lexicalIndex(chunks.map(withContext));
    let overlap = 0, n = 0;
    for (const q of loadQueries()) {
      const a = ref.search(q.text, 10).hits.map((h) => h.idx);
      let b = [];
      try { b = (await store.fts(q.text, 10)).map((h) => h.idx); } catch (e) { b = []; }
      if (a.length) { n++; overlap += a.filter((i) => b.includes(i)).length / Math.min(10, a.length); }
    }
    const bytes = store.size();
    await store.close();
    return { works: true, buildMsWithFts: buildMs, fileBytesWithFts: bytes, top10OverlapWithFts5: overlap / n, note: "Lance FTS uses its own tokenizer and ranking, so the lists differ from FTS5 by construction" };
  } catch (e) {
    return { works: false, error: String(e.message ?? e) };
  }
}

async function fallbackSqliteVec() {
  const mod = await loadStore("sqlite-vec");
  const path = "data/bench/together.sqlite"; // built by sqliteVecTogether
  const { db, vecError } = mod.open(path, "/nonexistent/vec0");
  let lexicalAnswers = false;
  try { lexicalAnswers = db.prepare("SELECT count(*) AS c FROM fts WHERE fts MATCH ?").get('"turbine"').c > 0; } catch {}
  let vecQueryFails = false;
  try { db.prepare("SELECT rowid FROM vec LIMIT 1").get(); } catch { vecQueryFails = true; }
  db.close();
  return { extensionLoadError: vecError, lexicalAnswersWithoutExtension: lexicalAnswers, vectorTableUnusableWithoutExtension: vecQueryFails };
}

function packages() {
  const npm = (...a) => { try { return JSON.parse(execFileSync("npm", a, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; } };
  const out = {};
  for (const [pkg, ver] of [["sqlite-vec", "0.1.9"], ["@lancedb/lancedb", "0.40.0"]]) {
    const opt = npm("view", `${pkg}@${ver}`, "optionalDependencies", "--json") ?? {};
    const platforms = {};
    for (const [p, v] of Object.entries(opt)) {
      if (!/sqlite-vec-|lancedb-/.test(p) || /openai|transformers/.test(p)) continue;
      platforms[p] = { unpackedBytes: npm("view", `${p}@${v}`, "dist.unpackedSize", "--json"), license: npm("view", `${p}@${v}`, "license", "--json") };
    }
    out[pkg] = { version: ver, license: npm("view", `${pkg}@${ver}`, "license", "--json"), unpackedBytes: npm("view", `${pkg}@${ver}`, "dist.unpackedSize", "--json"), platforms };
  }
  out["apache-arrow"] = { license: npm("view", "apache-arrow@18.1.0", "license", "--json"), unpackedBytes: npm("view", "apache-arrow@18.1.0", "dist.unpackedSize", "--json") };
  return out;
}

const du = (...p) => execFileSync("du", ["-sb", ...p], { encoding: "utf8" }).trim().split("\n").reduce((t, l) => t + Number(l.split("\t")[0]), 0);

function installSizes() {
  // lancedb ships its optional dependencies (a second transformers, onnxruntime, openai) in its own node_modules: not counted, not needed.
  const nested = Number(execFileSync("du", ["-sb", "node_modules/@lancedb/lancedb/node_modules"], { encoding: "utf8" }).split("\t")[0]);
  return {
    "sqlite-vec": du("node_modules/sqlite-vec", "node_modules/sqlite-vec-linux-x64"),
    lancedb: du("node_modules/@lancedb/lancedb", "node_modules/@lancedb/lancedb-linux-x64-gnu", "node_modules/apache-arrow") - nested,
    lancedbOptionalDependenciesIfInstalled: nested,
    "node:sqlite": 0,
  };
}

if (process.argv[2] === "--install-sizes") {
  const out = JSON.parse(readFileSync("data/bench.json", "utf8"));
  out.installBytes = installSizes();
  if (out.lanceFts?.note) out.lanceFts.note = "Lance FTS uses its own tokenizer and ranking, so the lists differ from FTS5 by construction";
  writeFileSync("data/bench.json", JSON.stringify(out, null, 1));
  console.log(out.installBytes);
} else if (process.argv[2] === "--one") {
  await one(process.argv[3], Number(process.argv[4]));
} else if (process.argv[2] === "--hook-fail") {
  // child: simulate the native package failing to load, via a resolve hook
  const { register } = await import("node:module");
  register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n){ if (s==='@lancedb/lancedb') { const e=new Error("Cannot find module '@lancedb/lancedb-linux-x64-gnu' (simulated)"); e.code='MODULE_NOT_FOUND'; throw e; } return n(s,c); }`));
  try { await import("@lancedb/lancedb"); console.log(JSON.stringify({ loaded: true })); } catch (e) { console.log(JSON.stringify({ loaded: false, error: e.message })); }
} else {
  mkdirSync("data/bench", { recursive: true });
  const runs = [];
  for (const x of SIZES) {
    for (const s of STORES) {
      console.error(`bench ${s} ${x}x`);
      const r = spawnSync("node", [import.meta.filename, "--one", s, String(x)], { encoding: "utf8", maxBuffer: 1 << 28 });
      const line = r.stdout.trim().split("\n").at(-1);
      try { runs.push(JSON.parse(line)); } catch { runs.push({ store: s, x, error: (r.stderr || r.stdout).slice(-400) }); console.error("FAILED", s, x, (r.stderr || "").slice(-300)); }
    }
  }
  const hook = JSON.parse(spawnSync("node", [import.meta.filename, "--hook-fail"], { encoding: "utf8" }).stdout.trim().split("\n").at(-1));
  const together = await sqliteVecTogether();
  const fallback = { sqliteVec: await fallbackSqliteVec(), lancedbImportFailure: hook };
  const lance = await lanceFts();
  const installBytes = installSizes();

  const out = { date: new Date().toISOString(), node: process.version, sqlite: (await import("node:sqlite")).DatabaseSync && execFileSync("node", ["-p", "process.versions.sqlite"], { encoding: "utf8" }).trim(), cpus: (await import("node:os")).cpus().length, loadavg: (await import("node:os")).loadavg(), queriesPerRun: NQ, sigma: SIGMA, runs, together, fallback, lanceFts: lance, installBytes, packages: packages() };
  writeFileSync("data/bench.json", JSON.stringify(out, null, 1));
  for (const r of runs) console.log(r.error ? `${r.store} ${r.x}x FAILED` : `${r.store.padEnd(12)} ${String(r.x).padStart(3)}x n=${r.n} build ${(r.buildMs / 1000).toFixed(1)}s size ${(r.fileBytes / 2 ** 20).toFixed(1)}MB p50 ${r.p50.toFixed(1)} p95 ${r.p95.toFixed(1)}ms overlap ${r.overlapWithReference} peak ${r.peakRssMB.toFixed(0)}MB add ${r.addOnePaperMs.toFixed(0)}ms`);
}

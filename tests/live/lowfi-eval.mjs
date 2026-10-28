// Throwaway measurement of the bundled low-fidelity layout provider (slice 1 of ADR-0032 decision 6). Not part of `pnpm test`.
// Same method as chunk-merge-eval.mjs: lexical top-5 of the 24 base positive queries, Spanish only and with `queries` =
// [Spanish, English], over (a) the pdfjs-text@1 texts, (b) the `pdf-layout-json@1` texts the lowfi provider's STORED raw output
// gives (liteparse + pdfjs), (c) the GROBID texts of a COPY of the library. The three run on the same build, same queries.
// The lowfi raw outputs are cached under --raw (default /tmp/lowfi-raw) so a rerun does not read the 23 PDFs again.
//
//   pnpm -r build && node tests/live/lowfi-eval.mjs [--pdfs /tmp/oxide-pdfs] [--ws /tmp/rag-eval-ws] [--raw /tmp/lowfi-raw]
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repo = join(new URL(".", import.meta.url).pathname, "../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const pdfDir = arg("--pdfs", "/tmp/oxide-pdfs");
const workspace = arg("--ws", "/tmp/rag-eval-ws");
const rawDir = arg("--raw", "/tmp/lowfi-raw");
const library = await import(pathToFileURL(join(repo, "packages/library/dist/index.js")).href);
const harness = await import(pathToFileURL(join(repo, "packages/harness/dist/index.js")).href);
const { extractTextAsync, openRetrievalIndex, syncRetrievalIndex, retrieveFromIndex } = library;

const { queries } = JSON.parse(readFileSync(join(workspace, "e2e-results.json"), "utf8"));
const work = mkdtempSync(join(tmpdir(), "chunk-merge-eval-"));

function score(label, indexedIds, search) {
  return (async () => {
    const out = {};
    for (const mode of ["es", "both"]) {
      const rows = [];
      for (const q of queries.filter((x) => x.group === "base" && x.gold.length > 0)) {
        const sources = await search(mode === "es" ? [q.es] : [q.es, q.en]);
        const rank = sources(q).findIndex((s) => q.gold.includes(s)) + 1 || Infinity;
        rows.push({ id: q.id, rank });
      }
      out[mode] = {
        n: rows.length,
        top1: rows.filter((r) => r.rank <= 1).length,
        top5: rows.filter((r) => r.rank <= 5).length,
        misses: rows.filter((r) => r.rank > 5).map((r) => r.id).join(","),
      };
    }
    console.log(label, JSON.stringify(out));
  })();
}

// ---- (a) pdfjs
const restore = harness.registerPdfExtractor();
const inputs = [];
for (const f of readdirSync(pdfDir).filter((x) => x.endsWith(".pdf")).sort()) {
  const extracted = await extractTextAsync("application/pdf", readFileSync(join(pdfDir, f)));
  if (extracted.status === "extracted") inputs.push({ sourceId: f.replace(".pdf", ""), extracted });
}
restore();
const pdfIndex = await openRetrievalIndex(join(work, "pdfjs.sqlite"), { sqliteVec: false });
syncRetrievalIndex(pdfIndex, inputs);
const chunkCount = pdfIndex.database.prepare("SELECT count(*) AS n FROM chunks").get().n;
console.log(`pdfjs: ${inputs.length} papers, ${chunkCount} chunks, chunker ${library.CHUNKER_VERSION}`);
await score("pdfjs", null, async (qs) => {
  const r = await retrieveFromIndex(pdfIndex, { queries: qs, limit: 30 });
  const sources = [...new Set(r.hits.map((h) => h.sourceId))];
  return () => sources;
});
pdfIndex.close();

// ---- (b) lowfi: the stored raw output, read back by id with no engine involved
mkdirSync(rawDir, { recursive: true });
const undoLayout = harness.registerPdfLayoutExtractor();
const lowfiInputs = [];
const lowfiSeconds = [];
for (const f of readdirSync(pdfDir).filter((x) => x.endsWith(".pdf")).sort()) {
  const id = f.replace(".pdf", "");
  const cached = join(rawDir, `${id}.json`);
  let bytes;
  if (existsSync(cached)) bytes = readFileSync(cached);
  else {
    const t0 = performance.now();
    const result = await harness.lowFidelityProvider.structure(readFileSync(join(pdfDir, f)));
    if (result.status !== "ok") { console.log(`lowfi: ${id} not read: ${result.detail}`); continue; }
    lowfiSeconds.push((performance.now() - t0) / 1000);
    bytes = result.raw.bytes;
    writeFileSync(cached, bytes);
  }
  const extracted = await library.extractTextWithAsync(harness.PDF_LAYOUT_EXTRACTOR_ID, library.ASSET_MEDIA_TYPE.pdfLayout, bytes);
  if (extracted.status === "extracted") lowfiInputs.push({ sourceId: id, extracted });
  else console.log(`lowfi: ${id} unreadable: ${extracted.reason}`);
}
undoLayout();
const lowfiIndex = await openRetrievalIndex(join(work, "lowfi.sqlite"), { sqliteVec: false });
syncRetrievalIndex(lowfiIndex, lowfiInputs);
const lowfiChunks = lowfiIndex.database.prepare("SELECT count(*) AS n FROM chunks").get().n;
const kinds = {};
for (const i of lowfiInputs) for (const b of i.extracted.blocks) kinds[b.kind] = (kinds[b.kind] ?? 0) + 1;
console.log(`lowfi: ${lowfiInputs.length} papers, ${lowfiChunks} chunks, blocks by kind ${JSON.stringify(kinds)}${lowfiSeconds.length ? `, ${lowfiSeconds.length} read now in ${lowfiSeconds.reduce((a, b) => a + b, 0).toFixed(0)} s` : ", all from the raw cache"}`);
await score("lowfi", null, async (qs) => {
  const r = await retrieveFromIndex(lowfiIndex, { queries: qs, limit: 30 });
  const sources = [...new Set(r.hits.map((h) => h.sourceId))];
  return () => sources;
});
lowfiIndex.close();

// ---- (c) GROBID texts of a copy of the library
const copy = join(work, "ws");
execFileSync("mkdir", ["-p", copy]);
execFileSync("cp", ["-a", join(workspace, "test"), join(copy, "test")]);
if (!existsSync(join(copy, "test"))) throw new Error("copy failed");
const indexPath = join(work, "grobid.sqlite");
await score("grobid", null, async (qs) => {
  const r = await harness.retrieveFromLibraryIndexed(
    { workspace: copy, libraryRoot: "test", query: qs[0], ...(qs.length > 1 ? { queries: qs.slice(1) } : {}), limit: 30 },
    { provider: null, indexPath },
  );
  const sources = [...new Set(r.hits.map((h) => h.sourceId))];
  return () => sources;
});
const { DatabaseSync } = await import("node:sqlite");
const db = new DatabaseSync(indexPath, { readOnly: true });
console.log(`grobid: ${db.prepare("SELECT count(*) AS n FROM chunks").get().n} chunks, extractors`, JSON.stringify(db.prepare("SELECT extractor, count(*) AS n FROM sources GROUP BY 1").all().map((r) => ({ ...r }))));
db.close();
rmSync(work, { recursive: true, force: true });

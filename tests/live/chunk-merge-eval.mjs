// Throwaway measurement of the chunker's merge of small blocks (chunks@2). Not part of `pnpm test`, not product code.
// Lexical top-5 of the 24 base positive queries, Spanish only and with `queries` = [Spanish, English], over
//   (a) the pdfjs-text@1 texts of the PDFs in /tmp/oxide-pdfs, in a temporary index;
//   (b) the GROBID texts of a COPY of the library (/tmp/rag-eval-ws), through retrieveFromLibraryIndexed, lexical only.
// It measures whatever chunker the built packages hold: run it on a build with the merge, then on a build with
// `targetChars ?? 0` patched into packages/library/dist/retrieval-chunks.js (no merge), and compare.
//
//   pnpm -r build && node tests/live/chunk-merge-eval.mjs [--pdfs /tmp/oxide-pdfs] [--ws /tmp/rag-eval-ws]
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repo = join(new URL(".", import.meta.url).pathname, "../..");
const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
const pdfDir = arg("--pdfs", "/tmp/oxide-pdfs");
const workspace = arg("--ws", "/tmp/rag-eval-ws");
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

// ---- (b) GROBID texts of a copy of the library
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

// Corpus preparation: one Chunk per block, capped at ~1,200 characters on sentence boundaries.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

export const CAP = 1200;
export const MIN_CHARS = 40;
const KEEP_SHORT = new Set(["table", "formula"]);

/** Pieces of `text` of at most `cap` characters, cut after sentence ends (or lines, or spaces), with their offsets. */
export function splitText(text, cap = CAP) {
  if (text.length <= cap) return [{ text, offset: 0 }];
  const units = [];
  const boundary = /(?<=[.!?;:])\s+(?=[\p{Lu}\p{N}¿¡"“(\[])|\n+/gu;
  let last = 0;
  for (let m = boundary.exec(text); m; m = boundary.exec(text)) {
    units.push([last, m.index]);
    last = m.index + m[0].length;
  }
  units.push([last, text.length]);
  // A unit longer than the cap is cut at the last space before it.
  const flat = [];
  for (const [s, e] of units) {
    let start = s;
    while (e - start > cap) {
      let cut = text.lastIndexOf(" ", start + cap);
      if (cut <= start) cut = start + cap;
      flat.push([start, cut]);
      start = cut;
      while (start < e && /\s/.test(text[start])) start++;
    }
    if (start < e) flat.push([start, e]);
  }
  const pieces = [];
  let cur = null;
  for (const [s, e] of flat) {
    if (cur && e - cur[0] <= cap) cur[1] = e;
    else {
      if (cur) pieces.push(cur);
      cur = [s, e];
    }
  }
  if (cur) pieces.push(cur);
  return pieces.map(([s, e]) => ({ text: text.slice(s, e), offset: s }));
}

/**
 * Chunks of one text. `blocks` carry kind, section, text, start, end, regions (TextBlock).
 * A heading is merged into the paragraph that follows it; a title block is not a chunk (the title is context).
 */
export function chunkBlocks(blocks, meta) {
  const out = [];
  let heading = null;
  for (const b of blocks) {
    if (b.kind === "title") continue;
    if (b.kind === "heading") {
      heading = b;
      continue;
    }
    const pending = heading;
    heading = null;
    if (b.text.length < MIN_CHARS && !KEEP_SHORT.has(b.kind)) continue;
    // Separator between blocks is "\n\n", so the merged span is exactly the stored text from heading.start.
    const merged = pending && b.kind === "paragraph" && b.start - pending.end <= 2;
    const text = merged ? `${pending.text}\n\n${b.text}` : b.text;
    const start = merged ? pending.start : b.start;
    for (const piece of splitText(text)) {
      out.push({
        sourceId: meta.sourceId,
        textAsset: meta.textAsset,
        start: start + piece.offset,
        end: start + piece.offset + piece.text.length,
        blockStart: b.start,
        blockEnd: b.end,
        kind: b.kind,
        section: b.section ?? "",
        regions: b.regions ?? null,
        title: meta.title,
        abstractOnly: meta.abstractOnly === true,
        text: piece.text,
      });
    }
  }
  return out.map((c, i) => ({ id: `${meta.sourceId}#${meta.textAsset.slice(7, 15)}#${i}`, ...c }));
}

/** Text that is indexed by the context arms and embedded by V. */
export const withContext = (c) => `${c.title} › ${c.section || c.kind} › ${c.text}`;

const hash = (s) => `sha256:${createHash("sha256").update(s).digest("hex")}`;

/** Load the library copy: GROBID text per source (as run-library.mjs finds it) and abstracts for sources without text. */
export async function loadCorpus(root, libDist) {
  const L = await import(pathToFileURL(`${libDist}/index.js`).href);
  const H = await import(pathToFileURL(`${libDist}/../../harness/dist/acquire-tools.js`).href);
  const restore = H.registerPdfExtractor();
  const { state } = L.loadCatalogState(root);
  const chunks = [];
  const inputs = []; // IndexInput for the production arm (L0)
  const sources = [];
  for (const source of state.sources) {
    const versions = state.versions.filter((v) => v.sourceId === source.id).sort((a, b) => (a.id < b.id ? 1 : -1));
    const title = versions.find((v) => v.title)?.title ?? source.id;
    let input = null;
    let mode = "grobid";
    for (const v of versions) {
      const assets = state.assets.filter((a) => a.sourceVersionId === v.id);
      // GROBID text first; any other derived text only when a source has no GROBID text (as run-library.mjs takes the first).
      const derived = assets.filter((a) => a.mediaType === "text/plain" && a.derivedFrom);
      const text = derived.find((a) => a.extractor === "grobid-tei@1") ?? (versions.some((w) => state.assets.some((a) => a.sourceVersionId === w.id && a.extractor === "grobid-tei@1")) ? undefined : derived[0]);
      const original = text && assets.find((a) => a.byteHash === text.derivedFrom);
      if (!original) continue;
      const x = await L.extractTextAsync(original.mediaType, L.readAsset(root, original.byteHash));
      if (x.status !== "extracted" || x.textHash !== text.byteHash) continue;
      input = { sourceId: source.id, extracted: x };
      chunks.push(...chunkBlocks(x.blocks, { sourceId: source.id, textAsset: x.textHash, title }));
      mode = x.extractor === "grobid-tei@1" ? "grobid" : x.extractor;
      break;
    }
    if (!input) {
      const v = versions.find((v) => v.abstract && v.abstract.trim());
      if (v) {
        const t = v.abstract.trim();
        const x = {
          status: "extracted",
          extractor: "abstract",
          text: t,
          textHash: hash(t),
          blocks: [{ kind: "abstract", section: "Abstract", text: t, start: 0, end: t.length }],
        };
        input = { sourceId: source.id, extracted: x, abstractOnly: true };
        chunks.push(...chunkBlocks(x.blocks, { sourceId: source.id, textAsset: x.textHash, title, abstractOnly: true }));
        mode = "abstract-only";
      } else {
        input = { sourceId: source.id };
        mode = "none";
      }
    }
    inputs.push(input);
    sources.push({ id: source.id, title, mode });
  }
  restore();
  return { chunks, inputs, sources, lib: L };
}

/** Embedding models of the evaluation. */
export const MODELS = {
  e5: { id: "Xenova/multilingual-e5-small", passage: "passage: ", query: "query: ", maxLength: 512, context: true },
  // Same model, chunk text only (no title › section): isolates the context effect on the vector side.
  e5nc: { id: "Xenova/multilingual-e5-small", passage: "passage: ", query: "query: ", maxLength: 512, context: false },
  minilm: { id: "Xenova/paraphrase-multilingual-MiniLM-L12-v2", passage: "", query: "", maxLength: 128, context: true },
};

// `node chunks.mjs [libraryRoot]` writes data/chunks.json and data/sources.json from the library copy.
if (import.meta.main) {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const root = process.argv[2] ?? "/tmp/rag-ws/test";
  const dist = new URL("../../packages/library/dist", import.meta.url).pathname;
  const { chunks, sources } = await loadCorpus(root, dist);
  mkdirSync("data", { recursive: true });
  writeFileSync("data/chunks.json", JSON.stringify(chunks));
  writeFileSync("data/sources.json", JSON.stringify(sources, null, 1));
  const by = (k, a) => a.reduce((m, x) => ((m[x[k]] = (m[x[k]] ?? 0) + 1), m), {});
  console.log("sources", by("mode", sources), "chunks", chunks.length, by("kind", chunks));
  const len = chunks.map((c) => c.text.length).sort((a, b) => a - b);
  console.log("chars min/median/max", len[0], len[len.length >> 1], len.at(-1), "total", len.reduce((a, b) => a + b, 0));
}

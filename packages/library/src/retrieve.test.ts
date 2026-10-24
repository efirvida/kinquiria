import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { validateLocator } from "@gentle-science/core";
import {
  ASSET_MEDIA_TYPE,
  buildRetrievalIndex,
  type ExtractedText,
  extractText,
  type IndexInput,
  retrieve,
} from "./index.js";

const html = (body: string) =>
  extractText(ASSET_MEDIA_TYPE.html, Buffer.from(`<html><body>${body}</body></html>`));

const full = (sourceId: string, body: string): IndexInput => {
  const extracted = html(body);
  assert.equal(extracted.status, "extracted");
  return { sourceId, extracted: extracted as Extract<ExtractedText, { status: "extracted" }> };
};

const docs: IndexInput[] = [
  full(
    "S-1",
    "<h1>Mesh methods</h1><p>The finite element method discretises a domain into a mesh.</p><p>Adaptive refinement reduces error near singularities.</p>",
  ),
  full(
    "S-2",
    "<p>Spectral methods use global basis functions.</p><p>Mesh generation is not needed here.</p>",
  ),
  {
    sourceId: "S-3",
    abstractOnly: true,
    extracted: extractText(
      ASSET_MEDIA_TYPE.jats,
      Buffer.from(
        "<article><front><article-meta><abstract><p>A short abstract about mesh adaptivity.</p></abstract></article-meta></front></article>",
      ),
    ) as Extract<ExtractedText, { status: "extracted" }>,
  },
  { sourceId: "S-4" },
];

describe("retrieve", () => {
  let index: Awaited<ReturnType<typeof buildRetrievalIndex>>;
  before(async () => {
    index = await buildRetrievalIndex(docs);
  });

  it("returns hits that carry source, text asset, extractor, a valid locator and the matched span", () => {
    const result = retrieve(index, "finite element");
    assert.equal(result.status, "ok");
    const hit = result.hits[0];
    assert.equal(hit?.sourceId, "S-1");
    assert.match(hit?.textAssetId ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.equal(hit?.extractor, "html-text@1");
    assert.deepEqual(validateLocator(hit?.locator), []);
    assert.match(hit?.text ?? "", /finite element method/);
    assert.deepEqual(hit?.signals, ["bm25"]);
  });

  it("locates the hit by character range over the extracted text", () => {
    const hit = retrieve(index, "spectral").hits[0];
    const selector = hit?.locator.selectors[0] as { value: string };
    const [start, end] = selector.value.replace("char=", "").split(",").map(Number);
    const original = docs.find((d) => d.sourceId === "S-2")?.extracted;
    assert.equal(original?.text.slice(start, end), hit?.text);
  });

  it("says no_evidence, never an invented hit, when nothing matches", () => {
    const result = retrieve(index, "quantum chromodynamics");
    assert.equal(result.status, "no_evidence");
    assert.deepEqual(result.hits, []);
  });

  it("flags abstract-only hits as degraded, and lists sources with no text", () => {
    const result = retrieve(index, "adaptivity");
    assert.equal(result.hits[0]?.sourceId, "S-3");
    assert.equal(result.hits[0]?.degraded, "abstract-only");
    assert.deepEqual(result.degraded, [{ reason: "no extracted text", sourceIds: ["S-4"] }]);
    assert.equal(
      retrieve(index, "mesh").hits.find((h) => h.sourceId === "S-1")?.degraded,
      undefined,
    );
  });

  it("restricts to a scope and treats query punctuation as text, not as syntax", () => {
    const scoped = retrieve(index, "mesh", { sourceIds: ["S-2"] });
    assert.deepEqual([...new Set(scoped.hits.map((h) => h.sourceId))], ["S-2"]);
    assert.doesNotThrow(() => retrieve(index, 'mesh" OR NOT (*'));
    assert.equal(retrieve(index, "   ").status, "no_evidence");
  });

  it("is deterministic and the index rebuilds identically from the same inputs", async () => {
    const again = await buildRetrievalIndex([...docs].reverse());
    assert.deepEqual(retrieve(again, "mesh"), retrieve(index, "mesh"));
  });

  it("respects the limit", () => {
    assert.equal(retrieve(index, "mesh", { limit: 1 }).hits.length, 1);
  });
});

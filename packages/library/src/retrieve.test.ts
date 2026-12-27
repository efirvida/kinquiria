import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { validateLocator } from "@kinquiria/core";
import {
  ASSET_MEDIA_TYPE,
  type ExtractedText,
  extractText,
  type IndexInput,
  openRetrievalIndex,
  type PersistedRetrievalIndex,
  retrieveFromIndex,
  snippet,
  syncRetrievalIndex,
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

const home = mkdtempSync(join(tmpdir(), "retrieve-"));
const open: PersistedRetrievalIndex[] = [];
after(() => {
  for (const index of open) index.close();
  rmSync(home, { recursive: true, force: true });
});
async function indexOf(inputs: readonly IndexInput[]): Promise<PersistedRetrievalIndex> {
  const index = await openRetrievalIndex(join(home, `${open.length}.sqlite`));
  open.push(index);
  syncRetrievalIndex(index, inputs);
  return index;
}
const retrieve = (
  index: PersistedRetrievalIndex,
  query: string,
  options: { limit?: number; sourceIds?: readonly string[]; match?: "any" | "all" } = {},
) => retrieveFromIndex(index, { queries: [query], ...options });

describe("retrieve", () => {
  let index: PersistedRetrievalIndex;
  before(async () => {
    index = await indexOf(docs);
  });

  it("returns hits that carry source, text asset, extractor, a valid locator and the matched span", async () => {
    const result = await retrieve(index, "finite element");
    assert.equal(result.status, "ok");
    const hit = result.hits[0];
    assert.equal(hit?.sourceId, "S-1");
    assert.match(hit?.textAssetId ?? "", /^sha256:[0-9a-f]{64}$/);
    assert.equal(hit?.extractor, "html-text@2");
    assert.deepEqual(validateLocator(hit?.locator), []);
    assert.match(hit?.text ?? "", /finite element method/);
    assert.deepEqual(hit?.signals, ["lexical"]);
  });

  it("locates the hit by character range over the extracted text", async () => {
    const hit = (await retrieve(index, "spectral")).hits[0];
    const selector = hit?.locator.selectors[0] as { value: string };
    const [start, end] = selector.value.replace("char=", "").split(",").map(Number);
    const original = docs.find((d) => d.sourceId === "S-2")?.extracted;
    assert.equal(original?.text.slice(start, end), hit?.text);
  });

  it("says no_evidence, never an invented hit, when nothing matches", async () => {
    const result = await retrieve(index, "quantum chromodynamics");
    assert.equal(result.status, "no_evidence");
    assert.deepEqual(result.hits, []);
  });

  it("flags abstract-only hits as degraded, and lists sources with no text", async () => {
    const result = await retrieve(index, "adaptivity");
    assert.equal(result.hits[0]?.sourceId, "S-3");
    assert.equal(result.hits[0]?.degraded, "abstract-only");
    assert.deepEqual(result.degraded, [
      { reason: "no extracted text", sourceIds: ["S-4"] },
      { reason: "abstract only", sourceIds: ["S-3"] },
    ]);
    assert.equal(
      (await retrieve(index, "mesh")).hits.find((h) => h.sourceId === "S-1")?.degraded,
      undefined,
    );
  });

  it("restricts to a scope and treats query punctuation as text, not as syntax", async () => {
    const scoped = await retrieve(index, "mesh", { sourceIds: ["S-2"] });
    assert.deepEqual([...new Set(scoped.hits.map((h) => h.sourceId))], ["S-2"]);
    await assert.doesNotReject(retrieve(index, 'mesh" OR NOT (*'));
    assert.equal((await retrieve(index, "   ")).status, "no_evidence");
  });

  it("is deterministic and the index rebuilds identically from the same inputs", async () => {
    const again = await indexOf([...docs].reverse());
    assert.deepEqual(await retrieve(again, "mesh"), await retrieve(index, "mesh"));
  });

  for (const [name, body, query] of [
    [
      "middle",
      `${"before ".repeat(50)}MESH ${"between ".repeat(50)}refinement ${"after ".repeat(40)}`.trimEnd(),
      "mesh",
    ],
    ["beginning", `mesh ${"after ".repeat(100)}`.trimEnd(), "mesh"],
    ["end", `${"before ".repeat(100)}mesh`, "mesh"],
    ["exactly 400 characters", `mesh ${"x".repeat(395)}`, "mesh"],
    ["short sentence", "A fine mesh method.", "mesh"],
  ] as const) {
    it(`gives the passage whole, and a part of it with the words that are sought: ${name}`, async () => {
      const input = full("S-long", `<p>Neighbouring block.</p><p>${body}</p><p>Other block.</p>`);
      const local = await indexOf([input]);
      const hit = (await retrieve(local, query)).hits[0];
      assert.ok(hit);
      assert.equal(hit.text, body);
      assert.deepEqual(validateLocator(hit.locator), []);
      const [start, end] = (hit.locator.selectors[0] as { value: string }).value
        .slice(5)
        .split(",")
        .map(Number);
      assert.equal(input.extracted?.text.slice(start, end), body);
      assert.deepEqual(hit.block, { start, end });
      const shown = snippet(hit.text, query);
      assert.ok(shown.text.length <= 400, `length: ${shown.text.length}`);
      assert.match(shown.text, /mesh/i);
      assert.equal(body.slice(shown.start, shown.end), shown.text);
      assert.match(` ${body} `.slice(shown.start, shown.end + 2), /^\s[\s\S]*\s$/);
      if (body.length <= 400) assert.equal(shown.text, body);
    });
  }

  it("shows the part that has the most of the words, not the first that has one", () => {
    const text = `The mesh is here. ${"Filling words. ".repeat(40)}The fatigue limit of the mesh is 12 MPa. ${"More of them. ".repeat(40)}`;
    assert.match(
      snippet(text, "the fatigue limit is 12 MPa", 120).text,
      /fatigue limit of the mesh is 12 MPa/,
    );
    assert.equal(snippet(text, "nada en común", 120).start, 0);
  });

  it("ranks by any content term: a question that shares only some words still finds the passage", async () => {
    const result = await retrieve(index, "How is a mesh refined near singularities?");
    assert.equal(result.status, "ok");
    assert.equal(result.hits[0]?.sourceId, "S-1");
    assert.match(result.hits[0]?.text ?? "", /Adaptive refinement/);
  });

  it("reports how many of the query's content terms a hit matched, so a weak hit reads as weak", async () => {
    const hit = (await retrieve(index, "adaptive refinement quantum")).hits[0];
    assert.equal(hit?.queryTerms, 3);
    assert.equal(hit?.matchedTerms, 2);
    const exact = (await retrieve(index, "finite element")).hits[0];
    assert.deepEqual([exact?.matchedTerms, exact?.queryTerms], [2, 2]);
  });

  it("drops English and Spanish stop words, and says no_evidence for a query made only of them", async () => {
    assert.equal((await retrieve(index, "the of and a")).status, "no_evidence");
    assert.equal((await retrieve(index, "de la que el")).status, "no_evidence");
    assert.equal((await retrieve(index, "the spectral of the")).hits[0]?.queryTerms, 1);
  });

  it('keeps the strict mode: match "all" requires every term in one block', async () => {
    assert.equal(
      (await retrieve(index, "adaptive refinement quantum", { match: "all" })).status,
      "no_evidence",
    );
    const strict = await retrieve(index, "the adaptive refinement", { match: "all" });
    assert.equal(strict.hits[0]?.sourceId, "S-1");
    assert.equal(strict.hits[0]?.queryTerms, 2);
  });

  it("respects the limit", async () => {
    assert.equal((await retrieve(index, "mesh", { limit: 1 })).hits.length, 1);
  });

  it("returns the regions of a formula or table block, and none for text without coordinates", async () => {
    const tei = extractText(
      ASSET_MEDIA_TYPE.tei,
      readFileSync(new URL("../src/grobid-fulltext.fixture.tei.xml", import.meta.url)),
    );
    assert.equal(tei.status, "extracted");
    if (tei.status !== "extracted") return;
    const withRegions = await indexOf([
      { sourceId: "T-1", extracted: tei },
      { ...full("H-1", "<p>Runs and load ratios in prose.</p>"), abstractOnly: true },
    ]);
    const table = (
      await retrieve(withRegions, "runs load ratios", { sourceIds: ["T-1"] })
    ).hits.find((hit) => hit.kind === "table");
    assert.deepEqual(table?.regions, [{ page: 3, x: 72, y: 400, width: 400, height: 120 }]);
    const prose = (await retrieve(withRegions, "prose", { sourceIds: ["H-1"] })).hits[0];
    assert.equal(prose?.degraded, "abstract-only");
    assert.equal(prose?.regions, undefined);
  });
});

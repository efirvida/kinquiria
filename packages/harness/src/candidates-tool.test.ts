import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type HttpResponse, recordedHttp } from "@gentle-science/discovery";
import {
  admitImport,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  referenceTree,
} from "@gentle-science/library";
import { acceptCandidate, enrichReferences, listCandidates } from "./index.js";

const TS = "2026-10-24T12:00:00.000Z";
const json = (message: unknown): HttpResponse => ({
  status: 200,
  headers: {},
  body: JSON.stringify({ status: "ok", message }),
});
const REFS = [
  { key: "r1", DOI: "10.1000/B", "article-title": "Adaptive meshes" },
  {
    key: "r2",
    DOI: "10.1000/zzz",
    unstructured: "Zed, Z. (2001). A forgotten paper. J. Old 3, 1-9.",
  },
  { key: "r3", unstructured: "Nobody, N. (1999). Reference with no identifier." },
];
const ZZZ = {
  DOI: "10.1000/zzz",
  type: "journal-article",
  title: ["A forgotten paper"],
  author: [{ given: "Z.", family: "Zed" }],
  issued: { "date-parts": [[2001]] },
  "container-title": ["J. Old"],
};

let library: string;
beforeEach(async () => {
  library = mkdtempSync(join(tmpdir(), "candidates-"));
  const ingested = ingestBibtex(
    "@article{a,\n title = {Meshes},\n doi = {10.1000/a},\n author = {Lovelace, A.},\n year = 2015\n}\n@article{b,\n title = {Adaptive meshes},\n doi = {10.1000/b},\n author = {Babbage, C.},\n year = 2010\n}\n",
  );
  const out = await admitImport({
    root: library,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(library),
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(out.accepted, true);
  const enriched = await enrichReferences(
    { workspace: library, libraryRoot: ".", sourceId: "S-0001", requestBudget: 2 },
    {
      env: {},
      http: recordedHttp({ "api.crossref.org": json({ DOI: "10.1000/a", reference: REFS }) }),
      now: () => new Date(TS),
    },
  );
  assert.equal(enriched.status, "enriched");
});
afterEach(() => rmSync(library, { recursive: true, force: true }));

const person = (answer: boolean) => {
  const asked: string[] = [];
  return {
    asked,
    ui: {
      hasUI: true,
      confirm: async (_title: string, message: string) => {
        asked.push(message);
        return answer;
      },
    },
  };
};
const crossref = (message: unknown, status = 200): Record<string, HttpResponse> => ({
  "api.crossref.org": status === 200 ? json(message) : { status, headers: {}, body: "" },
});
const accept = (
  ui: ReturnType<typeof person>["ui"],
  rec: Record<string, HttpResponse>,
  extra: Record<string, unknown> = {},
) =>
  acceptCandidate(
    {
      workspace: library,
      libraryRoot: ".",
      doi: "10.1000/zzz",
      requestBudget: 2,
      ...extra,
    } as never,
    { ui, env: {}, http: recordedHttp(rec), now: () => new Date(TS) },
  );

function libraryBytes(directory = library): unknown {
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((entry) => [
      entry.name,
      entry.isDirectory()
        ? libraryBytes(join(directory, entry.name))
        : readFileSync(join(directory, entry.name)).toString("hex"),
    ]);
}

async function enrich(sourceId: string, doi: string, dois: readonly string[]) {
  const result = await enrichReferences(
    { workspace: library, libraryRoot: ".", sourceId, requestBudget: 2 },
    {
      env: {},
      http: recordedHttp(
        crossref({
          DOI: doi,
          reference: dois.map((DOI, index) => ({
            key: `r${index}`,
            DOI,
            "article-title": `Reference ${index}`,
          })),
        }),
      ),
      now: () => new Date(TS),
    },
  );
  assert.equal(result.status, "enriched");
}

async function importText(text: string) {
  const ingested = ingestBibtex(text);
  const outcome = await admitImport({
    root: library,
    importId: `I-${String(loadCatalogState(library).state.imports.length + 1).padStart(4, "0")}`,
    format: ingested.format,
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(library),
    actor: { id: "a" },
    ts: TS,
  });
  assert.equal(outcome.accepted, true, JSON.stringify(outcome.problems));
}

describe("listCandidates", () => {
  it("ranks overlapping references by distinct library sources, with DOI ties and unknown origins last", async () => {
    await importText("@article{c, title={Third source}, doi={10.1000/c}}");
    await importText("@misc{legacy, note={doi:10.1000/000-unknown }}");
    await enrich("S-0001", "10.1000/a", [
      "10.1000/top",
      "10.1000/top",
      "10.1000/two",
      "10.1000/one-b",
      "10.1000/one-a",
    ]);
    await enrich("S-0002", "10.1000/b", ["10.1000/top", "10.1000/two"]);
    await enrich("S-0003", "10.1000/c", ["10.1000/top"]);
    const before = libraryBytes();
    const result = await listCandidates({ workspace: library, libraryRoot: "." });
    assert.deepEqual(
      result.candidates.map((candidate) => ({
        doi: candidate.doi,
        citedBy: Reflect.get(candidate, "citedBy"),
        citedByCount: Reflect.get(candidate, "citedByCount"),
      })),
      [
        { doi: "10.1000/top", citedBy: ["S-0001", "S-0002", "S-0003"], citedByCount: 3 },
        { doi: "10.1000/two", citedBy: ["S-0001", "S-0002"], citedByCount: 2 },
        { doi: "10.1000/one-a", citedBy: ["S-0001"], citedByCount: 1 },
        { doi: "10.1000/one-b", citedBy: ["S-0001"], citedByCount: 1 },
        { doi: "10.1000/zzz", citedBy: ["S-0001"], citedByCount: 1 },
        { doi: "10.1000/000-unknown", citedBy: [], citedByCount: 0 },
      ],
    );
    assert.equal(result.candidates[0]?.pendingIds.length, 4);
    assert.equal(result.withoutIdentifier, 1);
    assert.equal(result.omitted, 0);
    const limited = await listCandidates({ workspace: library, libraryRoot: ".", limit: 2 });
    assert.deepEqual(limited.candidates, result.candidates.slice(0, 2));
    assert.equal(limited.omitted, 4);
    assert.equal(limited.withoutIdentifier, 1);
    assert.deepEqual(libraryBytes(), before);
  });

  it("applies the 200 cap after ranking, preserving default limit and omitted counts", async () => {
    await enrich("S-0001", "10.1000/a", [
      ...Array.from(
        { length: 201 },
        (_, index) => `10.1000/filler-${String(index).padStart(3, "0")}`,
      ),
      "10.1000/zz-top",
    ]);
    await enrich("S-0002", "10.1000/b", ["10.1000/zz-top"]);
    const before = libraryBytes();
    const capped = await listCandidates({ workspace: library, libraryRoot: ".", limit: 999 });
    assert.equal(capped.candidates.length, 200);
    assert.equal(capped.candidates[0]?.doi, "10.1000/zz-top");
    assert.equal(Reflect.get(capped.candidates[0] ?? {}, "citedByCount"), 2);
    assert.equal(capped.candidates[199]?.doi, "10.1000/filler-198");
    assert.equal(capped.omitted, 3);
    assert.equal(capped.withoutIdentifier, 1);
    const defaults = await listCandidates({ workspace: library, libraryRoot: "." });
    assert.deepEqual(defaults.candidates, capped.candidates.slice(0, 100));
    assert.equal(defaults.omitted, 103);
    assert.equal(defaults.withoutIdentifier, 1);
    assert.deepEqual(libraryBytes(), before);
  });

  for (const [rawText, doi] of [
    ["doi:10.1016/0021-9991(90)90232-8", "10.1016/0021-9991(90)90232-8"],
    ["(see doi:10.1000/ABC)", "10.1000/abc"],
    ["doi:10.1000/abc.", "10.1000/abc"],
    ["doi:10.1000/abc,;:", "10.1000/abc"],
    ["(doi:10.1000/a(b(c))).", "10.1000/a(b(c))"],
    ["doi:10.1000/ends(in)", "10.1000/ends(in)"],
  ]) {
    it(`extracts the complete DOI from ${rawText}`, async () => {
      const enriched = await enrichReferences(
        { workspace: library, libraryRoot: ".", sourceId: "S-0001", requestBudget: 2 },
        {
          env: {},
          http: recordedHttp(
            crossref({
              DOI: "10.1000/a",
              reference: [
                ...REFS,
                { key: "extra", unstructured: rawText, "article-title": "DOI regression" },
              ],
            }),
          ),
          now: () => new Date(TS),
        },
      );
      assert.equal(enriched.status, "enriched");
      const before = JSON.stringify(loadCatalogState(library).state);
      const result = await listCandidates({ workspace: library, libraryRoot: "." });
      assert.deepEqual(
        result.candidates.map((c) => c.doi),
        [doi, "10.1000/zzz"].sort(),
      );
      assert.equal(result.withoutIdentifier, 1);
      assert.equal(result.omitted, 0);
      assert.equal(JSON.stringify(loadCatalogState(library).state), before);
    });
  }

  it("lists pending references that carry a DOI, once each, and counts those that cannot be followed", async () => {
    const result = await listCandidates({ workspace: library, libraryRoot: "." });
    assert.deepEqual(
      result.candidates.map((c) => c.doi),
      ["10.1000/zzz"],
    );
    assert.match(result.candidates[0]?.rawText ?? "", /A forgotten paper/);
    assert.equal(result.withoutIdentifier, 1);
  });

  it("is read-only and refuses a library outside the workspace", async () => {
    const before = JSON.stringify(loadCatalogState(library).state);
    await listCandidates({ workspace: library, libraryRoot: "." });
    assert.equal(JSON.stringify(loadCatalogState(library).state), before);
    await assert.rejects(
      listCandidates({ workspace: library, libraryRoot: ".." }),
      /inside caller workspace/,
    );
  });
});

describe("acceptCandidate", () => {
  it("shows the person what Crossref says it is, and admits it as a source only on a yes", async () => {
    const { asked, ui } = person(true);
    const result = await accept(ui, crossref(ZZZ));
    assert.equal(result.status, "accepted");
    assert.match(asked[0] ?? "", /A forgotten paper/);
    assert.match(asked[0] ?? "", /10\.1000\/zzz/);
    assert.equal(loadCatalogState(library).state.sources.length, 3);
  });

  it("then the citing source can be connected to it by enriching again", async () => {
    await accept(person(true).ui, crossref(ZZZ));
    await enrichReferences(
      { workspace: library, libraryRoot: ".", sourceId: "S-0001", requestBudget: 2 },
      {
        env: {},
        http: recordedHttp({ "api.crossref.org": json({ DOI: "10.1000/a", reference: REFS }) }),
        now: () => new Date(TS),
      },
    );
    const { state } = loadCatalogState(library);
    const tree = referenceTree({ edges: state.edges, versions: state.versions }, "S-0001", {
      direction: "references",
    });
    assert.deepEqual(tree.nodes.map((n) => n.sourceId).sort(), ["S-0002", "S-0003"]);
  });

  it("changes nothing when declined, and refuses without a person", async () => {
    assert.equal((await accept(person(false).ui, crossref(ZZZ))).status, "declined");
    assert.equal(loadCatalogState(library).state.sources.length, 2);
    await assert.rejects(
      accept({ hasUI: false, confirm: async () => false }, crossref(ZZZ)),
      /needs a person/,
    );
  });

  it("does not ask the person about a DOI Crossref does not know, and is a replay when it is already a source", async () => {
    const unknown = person(true);
    const missing = await accept(unknown.ui, crossref(null, 404));
    assert.equal(missing.status, "not_found");
    assert.equal(unknown.asked.length, 0);
    const already = await accept(
      person(true).ui,
      crossref({ ...ZZZ, DOI: "10.1000/b", title: ["Adaptive meshes"] }),
      { doi: "10.1000/b" },
    );
    assert.equal(already.status, "already_a_source");
    assert.equal(loadCatalogState(library).state.sources.length, 2);
  });
});

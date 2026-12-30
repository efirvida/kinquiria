import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  admitImport,
  applyEnrichment,
  enrichmentOf,
  ingestBibtex,
  loadCatalogState,
  loadLibraryState,
  recordSourceEdit,
  sourceFieldsInForce,
} from "./index.js";

const ts = "2026-12-18T10:00:00Z";
const later = "2026-12-19T10:00:00Z";
const actor = { id: "app:enrichment" };
const person = { id: "human:test" };

/** One article with a DOI and no abstract, as a bare .bib entry arrives. */
async function library(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "enrichments-"));
  const ingested = ingestBibtex(
    `@article{a, title={Original title}, author={Lovelace, Ada}, year={2019}, doi={10.1234/abc}}`,
  );
  const admitted = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: loadLibraryState(root),
    actor: person,
    ts,
  });
  assert.equal(admitted.accepted, true);
  return root;
}

const answer = {
  provider: "crossref",
  fields: {
    title: "A different title",
    year: "2020",
    abstract: "An abstract.",
    container: "Journal of Meshes",
  },
  coverage: [{ provider: "crossref", outcome: "answered" as const }],
};

test("an entry nothing has enriched says it is not enriched, without a reason", async () => {
  const root = await library();
  try {
    const { state } = loadCatalogState(root);
    assert.deepEqual(enrichmentOf(state.enrichments, "S-0001"), { status: "not_enriched" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("enrichment records the database, the date and the fields it filled, and only those", async () => {
  const root = await library();
  try {
    const sourceFile = join(root, "library", "sources", "S-0001.json");
    const original = readFileSync(sourceFile, "utf8");
    const done = await applyEnrichment(root, { sourceId: "S-0001", actor, ts, answer });
    assert.deepEqual(done, {
      status: "enriched",
      recordId: "EN-0001",
      filled: ["abstract", "container"],
      problems: [],
    });
    const { state } = loadCatalogState(root);
    assert.deepEqual(enrichmentOf(state.enrichments, "S-0001"), {
      status: "enriched",
      provider: "crossref",
      at: ts,
      fields: ["abstract", "container"],
    });
    // The answer's title and year differ from what the entry says; what was supplied stays.
    const fields = sourceFieldsInForce(state, "S-0001");
    assert.equal(fields.title, "Original title");
    assert.equal(fields.year, "2019");
    assert.equal(fields.abstract, "An abstract.");
    assert.equal(fields.container, "Journal of Meshes");
    assert.equal(readFileSync(sourceFile, "utf8"), original, "the imported record is untouched");
    assert.equal(state.sourceEdits.length, 0, "an enrichment is never a person's edit");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("enrichment never fills a field a person edited or cleared, and a later edit wins", async () => {
  const root = await library();
  try {
    const edited = await recordSourceEdit(root, {
      sourceId: "S-0001",
      actor: person,
      ts,
      changes: [
        { field: "abstract", from: null, to: "My own abstract." },
        { field: "year", from: "2019", to: null },
      ],
    });
    assert.equal(edited.accepted, true);
    const done = await applyEnrichment(root, { sourceId: "S-0001", actor, ts: later, answer });
    assert.deepEqual(done.filled, ["container"]);
    let fields = sourceFieldsInForce(loadCatalogState(root).state, "S-0001");
    assert.equal(fields.abstract, "My own abstract.");
    assert.equal(fields.year, undefined, "a cleared year stays cleared");
    assert.equal(fields.container, "Journal of Meshes");
    // An edit made after the enrichment is on top of what it filled.
    await recordSourceEdit(root, {
      sourceId: "S-0001",
      actor: person,
      ts: later,
      changes: [{ field: "container", from: "Journal of Meshes", to: "My Journal" }],
    });
    fields = sourceFieldsInForce(loadCatalogState(root).state, "S-0001");
    assert.equal(fields.container, "My Journal");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("running it again changes nothing already recorded", async () => {
  const root = await library();
  try {
    await applyEnrichment(root, { sourceId: "S-0001", actor, ts, answer });
    const again = await applyEnrichment(root, { sourceId: "S-0001", actor, ts: later, answer });
    assert.deepEqual(again, { status: "unchanged", filled: [], problems: [] });
    assert.deepEqual(readdirSync(join(root, "library", "enrichments")), ["EN-0001.json"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a database that answered with nothing to fill is still recorded once", async () => {
  const root = await library();
  try {
    const bare = { ...answer, fields: { title: "x" } };
    const first = await applyEnrichment(root, { sourceId: "S-0001", actor, ts, answer: bare });
    assert.equal(first.status, "enriched");
    assert.deepEqual(first.filled, []);
    const state = enrichmentOf(loadCatalogState(root).state.enrichments, "S-0001");
    assert.deepEqual(state, { status: "enriched", provider: "crossref", at: ts, fields: [] });
    const second = await applyEnrichment(root, {
      sourceId: "S-0001",
      actor,
      ts: later,
      answer: bare,
    });
    assert.equal(second.status, "unchanged");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a database that failed leaves the entry not enriched, with the reason", async () => {
  const root = await library();
  try {
    const failed = await applyEnrichment(root, {
      sourceId: "S-0001",
      actor,
      ts,
      answer: {
        fields: {},
        reason: "Crossref: HTTP 503",
        coverage: [{ provider: "crossref", outcome: "failed", detail: "HTTP 503" }],
      },
    });
    assert.equal(failed.status, "failed");
    const { state } = loadCatalogState(root);
    assert.deepEqual(enrichmentOf(state.enrichments, "S-0001"), {
      status: "not_enriched",
      reason: "Crossref: HTTP 503",
      triedAt: ts,
    });
    assert.equal(sourceFieldsInForce(state, "S-0001").abstract, undefined);
    // A later success replaces the state; the failed attempt stays on disk.
    await applyEnrichment(root, { sourceId: "S-0001", actor, ts: later, answer });
    const after = enrichmentOf(loadCatalogState(root).state.enrichments, "S-0001");
    assert.equal(after.status, "enriched");
    assert.equal(readdirSync(join(root, "library", "enrichments")).length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unknown source is refused and nothing is written", async () => {
  const root = await library();
  try {
    const done = await applyEnrichment(root, { sourceId: "S-9999", actor, ts, answer });
    assert.equal(done.status, "failed");
    assert.match(done.problems.join(" "), /S-9999/);
    assert.equal(loadCatalogState(root).state.enrichments.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the ORCID and the affiliations of the author it names are filled where the entry has none", async () => {
  const root = await library();
  try {
    const people = [
      {
        position: 1,
        name: "Ada Lovelace",
        orcid: "https://orcid.org/0000-0002-1825-0097",
        openalex: "A5001",
        affiliations: [{ text: "Analytical Institute" }],
      },
      { position: 2, name: "Nobody Here", orcid: "0000-0001-5109-3700" },
    ];
    const draft = { sourceId: "S-0001", actor, ts, answer: { ...answer, people } };
    assert.equal((await applyEnrichment(root, draft)).people, 1);
    const { state } = loadCatalogState(root);
    assert.deepEqual(
      state.authors.map(({ orcids }) => orcids.map(({ value, origin }) => [value, origin])),
      [[["0000-0002-1825-0097", "enrichment:EN-0001"]]],
    );
    assert.deepEqual(
      state.authors[0]?.providerIds?.map(({ value, origin }) => [value, origin]),
      [["A5001", "enrichment:EN-0001"]],
    );
    assert.deepEqual(state.authorships[0]?.affiliations, [{ text: "Analytical Institute" }]);
    assert.equal((await applyEnrichment(root, draft)).status, "unchanged");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("at that place another name is another person, and an ORCID with a wrong digit is none", async () => {
  const root = await library();
  try {
    for (const [name, orcid] of [
      ["Charles Babbage", "0000-0002-1825-0097"],
      ["Ada Lovelace", "0000-0002-1825-0098"],
    ] as const)
      await applyEnrichment(root, {
        sourceId: "S-0001",
        actor,
        ts,
        answer: { ...answer, people: [{ position: 1, name, orcid }] },
      });
    assert.deepEqual(
      loadCatalogState(root).state.authors.map(({ orcids }) => orcids),
      [[]],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the ORCID goes to the author as the person corrected the name, and a repeat writes nothing", async () => {
  const root = await library();
  try {
    let now = ["Lovelace, Ada"];
    const edit = async (to: string[]) => {
      const { accepted, problems } = await recordSourceEdit(root, {
        sourceId: "S-0001",
        actor: person,
        ts,
        changes: [{ field: "authors", from: now, to }],
      });
      assert.ok(accepted, problems.join());
      now = to;
    };
    await edit(["Ada Lovelase"]);
    await edit(["Ada Lovelace"]);
    const people = [
      {
        position: 1,
        name: "Ada Lovelace",
        orcid: "0000-0002-1825-0097",
        affiliations: [{ text: "Analytical Institute" }],
      },
    ];
    const draft = { sourceId: "S-0001", actor, ts, answer: { ...answer, people } };
    assert.equal((await applyEnrichment(root, draft)).people, 1);
    assert.equal((await applyEnrichment(root, draft)).status, "unchanged");
    const signed = () => {
      const { state } = loadCatalogState(root);
      const [first] = state.authorships;
      return [
        state.authors.find(({ id }) => id === first?.authorId)?.orcids[0]?.value,
        first?.affiliations?.[0]?.text,
      ];
    };
    assert.deepEqual(signed(), ["0000-0002-1825-0097", "Analytical Institute"]);
    // A list that is changed after keeps what was said of who is still in it.
    await edit(["Ada Lovelace", "Charles Babbage"]);
    assert.deepEqual(signed(), ["0000-0002-1825-0097", "Analytical Institute"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

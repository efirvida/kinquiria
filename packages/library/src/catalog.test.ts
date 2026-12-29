/**
 * Catalog — ADR-0005.
 *
 * Queries read a projection built from the committed library files, never paper
 * text or prose. The projection is rebuildable: opening the same library twice
 * produces the same snapshot. A file that cannot be read is reported and does
 * not take the rest of the library down with it.
 */

import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync as read,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { FRAGMENT_SPEC } from "@kinquiria/core";
import { ingestExtractedReferences } from "./adapters.js";
import { admitImport, admitReferences } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog } from "./catalog.js";

const ACTOR = { id: "agent-1" };
const TS = "2026-10-17T12:00:00.000Z";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gentle-catalog-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function seed() {
  const bibtex = [
    "@article{cited,\n  title = {The Cited Work},\n  doi = {10.1000/cited},\n  author = {Jeon, H. M. and Lee, Y.},\n  year = 2015,\n  keywords = {finite elements; plates}\n}\n",
    "@article{citing,\n  title = {The Citing Work},\n  doi = {10.1000/citing},\n  author = {Doe, J.},\n  year = 2024\n}\n",
  ].join("\n");
  const ingested = ingestBibtex(bibtex);
  const works = await admitImport({
    root,
    importId: "I-0001",
    format: "bibtex",
    adapterVersion: ingested.adapterVersion,
    payloadHash: ingested.payloadHash,
    entries: ingested.entries,
    state: { sources: [] },
    actor: ACTOR,
    ts: TS,
  });
  assert.equal(works.accepted, true, JSON.stringify(works.problems));

  const references = ingestExtractedReferences(
    JSON.stringify({
      document: "citing",
      references: [
        {
          position: 2,
          rawText: "Jeon, H. M., Lee, Y. (2015). The cited work.",
          doi: "https://doi.org/10.1000/CITED",
        },
        { position: 5, rawText: "An unidentified reference." },
      ],
    }),
  );
  const refs = await admitReferences({
    root,
    importId: "I-0002",
    format: "extracted-references",
    adapterVersion: references.adapterVersion,
    payloadHash: references.payloadHash,
    entries: references.entries,
    state: {
      sources: readdirSync(join(root, "library", "sources")).map((file) => ({
        source: JSON.parse(read(join(root, "library", "sources", file), "utf8")),
      })),
    },
    citingVersionId: "V-0002",
    locatorOf: () => ({
      assetId: `sha256:${"d".repeat(64)}`,
      selectors: [
        {
          type: "FragmentSelector" as const,
          conformsTo: FRAGMENT_SPEC.pdf,
          value: "page=12&viewrect=0,0,10,10",
        },
      ],
    }),
    actor: ACTOR,
    ts: TS,
  });
  assert.equal(refs.accepted, true, JSON.stringify(refs.problems));
}

describe("catalog projection", () => {
  it("reads sources, versions and provenance from the committed files", async () => {
    await seed();
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(catalog.problems, []);

    const source = catalog.source("S-0001");
    assert.equal(source?.title, "The Cited Work");
    assert.deepEqual(
      catalog
        .versionsOf("S-0001")
        .map((version) => [version.id, version.versionKind, version.issued]),
      [["V-0001", "publication", "2015"]],
    );

    const provenance = catalog.provenance("S-0001");
    assert.deepEqual(provenance?.assertions, [
      { scheme: "doi", value: "10.1000/cited", origin: "I-0001@0" },
      { scheme: "doi", value: "10.1000/cited", origin: "I-0002@2" },
    ]);
    assert.deepEqual(provenance?.versions, [
      { id: "V-0001", versionKind: "publication", issued: "2015", assetIds: [] },
    ]);
    assert.deepEqual(
      provenance?.authorships.map((authorship) => [authorship.position, authorship.displayName]),
      [
        [1, "H. M. Jeon"],
        [2, "Y. Lee"],
      ],
    );
    assert.deepEqual(provenance?.importIds, ["I-0001", "I-0002"]);
  });

  it("answers outgoing and incoming citations from edges, not from prose", async () => {
    await seed();
    const catalog = LibraryCatalog.open(root);

    const outgoing = catalog.outgoingCitations("V-0002");
    assert.equal(outgoing.length, 1);
    assert.equal(outgoing[0]?.edge.id, "E-0001");
    assert.equal(outgoing[0]?.citedSourceId, "S-0001");
    assert.equal(outgoing[0]?.citedTitle, "The Cited Work");
    assert.deepEqual(
      outgoing[0]?.mentions.map((mention) => mention.position),
      [2],
    );

    const incoming = catalog.incomingCitations("S-0001");
    assert.deepEqual(
      incoming.map((view) => [view.edge.id, view.citingVersionId]),
      [["E-0001", "V-0002"]],
    );
    assert.deepEqual(catalog.incomingCitations("S-0002"), []);
  });

  it("keeps unresolved references visible as pending records", async () => {
    await seed();
    const catalog = LibraryCatalog.open(root);
    const pending = catalog.pendingReferences();
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.reason, "no-identifier-match");
    assert.equal(pending[0]?.position, 5);
    assert.deepEqual(catalog.unresolvedMentions(), []);
  });

  it("resolves a source by normalized identifier, author key and keyword label", async () => {
    await seed();
    const catalog = LibraryCatalog.open(root);

    assert.deepEqual(
      catalog.byIdentifier("doi", "https://doi.org/10.1000/CITED").map((source) => source.id),
      ["S-0001"],
    );
    assert.deepEqual(
      catalog.byAuthor("H. M. Jeon").map((source) => source.id),
      ["S-0001"],
    );
    assert.deepEqual(
      catalog.byKeyword("finite-elements").map((source) => source.id),
      ["S-0001"],
    );
    assert.deepEqual(
      catalog.byKeyword("unrelated").map((source) => source.id),
      [],
    );
  });

  it("does not expand keyword synonyms implicitly", async () => {
    await seed();
    const catalog = LibraryCatalog.open(root);
    assert.deepEqual(
      catalog.byKeyword("shells").map((source) => source.id),
      [],
    );
  });

  it("rebuilds to the same snapshot and reports a corrupt file without dropping the rest", async () => {
    await seed();
    const first = LibraryCatalog.open(root);
    const second = LibraryCatalog.open(root);
    assert.equal(first.snapshot(), second.snapshot());

    writeFileSync(join(root, "library", "sources", "S-0002.json"), "{ not json");
    // An edit by another program is seen when the watcher's event arrives.
    let third = LibraryCatalog.open(root);
    for (let waited = 0; third.problems.length === 0 && waited < 10_000; waited += 100) {
      await new Promise((done) => setTimeout(done, 100));
      third = LibraryCatalog.open(root);
    }
    assert.equal(third.problems.length, 1);
    assert.match(third.problems[0] ?? "", /S-0002\.json/);
    assert.equal(third.source("S-0001")?.title, "The Cited Work");
    assert.equal(third.source("S-0002"), undefined);

    const source = JSON.parse(
      readFileSync(join(root, "library", "sources", "S-0001.json"), "utf8"),
    ) as unknown;
    assert.ok(source !== null);
  });
});

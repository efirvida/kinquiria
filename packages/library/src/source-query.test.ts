import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { admitImport } from "./admission.js";
import { ingestBibtex } from "./bibtex.js";
import { LibraryCatalog } from "./catalog.js";
import {
  guardedSourceStore,
  MemorySourceStore,
  SOURCE_QUERY_LIMITS,
  type SourceStore,
  type SourceView,
  sourceViews,
} from "./source-query.js";
import {
  CONFORMANCE_CASES,
  CONFORMANCE_REFUSALS,
  CONFORMANCE_VIEWS,
} from "./source-query-conformance.js";

/** Every engine runs this, unchanged. A future SQLite engine adds one line below. */
const ENGINES: Record<string, () => SourceStore> = {
  memory: () => guardedSourceStore(new MemorySourceStore(CONFORMANCE_VIEWS)),
};

for (const [engine, make] of Object.entries(ENGINES))
  describe(`library query port conformance: ${engine} (ADR-0027)`, () => {
    for (const c of CONFORMANCE_CASES)
      it(c.name, () => {
        const result = make().query(c.query);
        assert.equal(result.total, c.expect.total);
        if (c.expect.ids)
          assert.deepEqual(
            result.rows?.map((r) => r.sourceId),
            c.expect.ids,
          );
        if (c.expect.groups) assert.deepEqual(result.groups, c.expect.groups);
      });
    for (const r of CONFORMANCE_REFUSALS)
      it(`refuses ${JSON.stringify(r.query)}, naming the fields`, () => {
        assert.throws(
          () => make().query(r.query as never),
          (e: Error) => r.message.test(e.message) && /Fields: qualifiedRef/.test(e.message),
        );
      });
    it("caps the page whatever the caller asks", () => {
      const many = guardedSourceStore(
        new MemorySourceStore(
          Array.from({ length: 300 }, (_, i) => ({
            ...(CONFORMANCE_VIEWS[0] as SourceView),
            sourceId: `S-${i}`,
          })),
        ),
      );
      assert.equal(many.query({ limit: 1000 }).rows?.length, SOURCE_QUERY_LIMITS.maxLimit);
      assert.equal(many.query({}).rows?.length, SOURCE_QUERY_LIMITS.defaultLimit);
    });
    it("a caller with a paged screen may allow a bigger page than the agent", () => {
      const many = new MemorySourceStore(
        Array.from({ length: 600 }, (_, i) => ({
          ...(CONFORMANCE_VIEWS[0] as SourceView),
          sourceId: `S-${i}`,
        })),
      );
      assert.equal(
        guardedSourceStore(many, { maxLimit: 500 }).query({ limit: 1000 }).rows?.length,
        500,
      );
    });
    it("projects only the fields asked for", () => {
      assert.deepEqual(
        make().query({ where: { sourceId: "S-2" }, fields: ["title", "year"] }).rows,
        [{ title: "Floating platform dynamics", year: 2023 }],
      );
    });
  });

describe("the source view is computed from the records", () => {
  it("gives title, ordered authors, year, venue, DOI and what is stored", async () => {
    const root = mkdtempSync(join(tmpdir(), "source-view-"));
    try {
      const ingested = ingestBibtex(
        "@article{a, title={Wake steering}, author={Gómez, Ana and Wei, Li}, year={2024}, journal={Wind Energy}, doi={10.1000/xyz}}\n@article{b, title={Floating platforms}, author={Wei, Li}, year={2023}, doi={10.1000/abc}}\n",
      );
      const admitted = await admitImport({
        root,
        importId: "I-0001",
        format: "bibtex",
        adapterVersion: ingested.adapterVersion,
        payloadHash: ingested.payloadHash,
        entries: ingested.entries.map((entry, i) => ({
          ...entry,
          fields: { ...entry.fields, sourceType: i === 0 ? "journal" : "repository" },
        })),
        state: { sources: [] },
        actor: { id: "agent-1" },
        ts: "2026-10-26T00:00:00.000Z",
      });
      assert.equal(admitted.accepted, true, JSON.stringify(admitted.problems));
      const views = sourceViews(LibraryCatalog.open(root), "thesis");
      const wake = views.find((v) => v.title === "Wake steering");
      assert.ok(wake);
      assert.equal(wake.qualifiedRef, `thesis:${wake.sourceId}`);
      assert.deepEqual(wake.authors.length, 2);
      assert.equal(wake.year, 2024);
      assert.equal(wake.venue, "Wind Energy");
      assert.equal(wake.doi, "10.1000/xyz");
      assert.equal(wake.hasPdf, false);
      assert.equal(wake.searchable, "not_indexed");
      assert.equal(wake.importedFrom, "<inline>"); // the import record's input name
      const store = guardedSourceStore(new MemorySourceStore(views));
      assert.equal(store.query({ where: { authors: { $contains: "wei" } } }).total, 2);
      // Hosting venue types must not split the document kind used by Bibliometrics.
      assert.equal(store.query({ where: { workKind: "article" } }).total, 2);
      assert.equal(store.query({ where: { workKind: "repository" } }).total, 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

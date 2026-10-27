import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createLibrary,
  hashText,
  type IngestedFields,
  LibraryCatalog,
} from "@gentle-science/library";
import { importWorks } from "./discover-import.js";
import {
  judge,
  listRuns,
  listSavedSearches,
  markImported,
  type NewRun,
  readJudgment,
  readRun,
  readSavedSearch,
  readWork,
  recordRun,
  removeSavedSearch,
  saveSavedSearch,
  saveWork,
  updateSavedSearch,
} from "./discover-store.js";

const ts = "2026-10-25T12:00:00.000Z";
function found(
  fields: IngestedFields,
  provider = "openalex",
): NewRun["queries"][number]["works"][number] {
  const raw = JSON.stringify(fields);
  return {
    ...fields,
    provider,
    entry: { position: 0, raw, rawHash: hashText(raw), fields, problems: [] },
    format: "provider-json",
    adapterVersion: "test",
    payloadHash: hashText(raw),
  };
}
function record(workspace: string, works: NewRun["queries"][number]["works"]) {
  return recordRun(workspace, {
    ts,
    origin: "person",
    queries: [{ query: "paper", providers: ["openalex", "crossref"], coverage: [], works }],
  });
}

test("runs merge provider fields and accounting while retaining first entry, imports and judgments", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-merge-"));
  try {
    const first = found({
      title: "A sufficiently long paper title",
      doi: "10.5555/merge",
      keywords: ["Alpha"],
      abstract: "Short",
      retracted: true,
    });
    const second = found(
      {
        title: "A sufficiently long paper title",
        doi: "https://doi.org/10.5555/MERGE",
        keywords: ["Beta"],
        abstract: "A much longer abstract",
        retracted: false,
      },
      "crossref",
    );
    const run = record(workspace, [first, second]);
    assert.equal(run.hits, 2);
    assert.equal(run.keys.length, 1);
    assert.deepEqual(run.queries[0]?.keys, run.keys);
    const key = run.keys[0] as string;
    const work = readWork(workspace, key);
    assert.deepEqual(work?.entry, first.entry);
    assert.equal(work?.payloadHash, first.payloadHash);
    assert.deepEqual(work?.providers, ["openalex", "crossref"]);
    assert.deepEqual(work?.fields?.keywords, ["Alpha", "Beta"]);
    assert.equal(work?.fields?.retracted, true);
    assert.equal(work?.abstract, "A much longer abstract");
    assert.equal(work?.foundBy.length, 2);
    markImported(workspace, key, { libraryId: "a", sourceId: "S-0001", ts });
    markImported(workspace, key, { libraryId: "b", sourceId: "S-0002", ts });
    const judged = judge(workspace, key, { by: "person", verdict: "relevant", ts });
    const before = readWork(workspace, key);
    assert.deepEqual(record(workspace, [second]).keys, [key]);
    assert.deepEqual(readWork(workspace, key)?.imported, before?.imported);
    assert.deepEqual(readWork(workspace, key)?.importedTo, before?.importedTo);
    assert.deepEqual(readJudgment(workspace, key), judged);
    const reached = saveWork(workspace, {
      ...second,
      key: "doi:10.5555/merge",
      foundBy: [],
      reachedBy: [{ expansionId: "E-0001" }],
    });
    assert.equal(reached.key, key);
    assert.deepEqual(reached.reachedBy, [{ expansionId: "E-0001" }]);
    assert.deepEqual(reached.entry, first.entry);
    assert.deepEqual(reached.foundBy, readWork(workspace, key)?.foundBy);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

for (const reverse of [false, true])
  test(`title aliases join with/without DOI and missing year (reverse=${reverse})`, async () => {
    const workspace = await mkdtemp(join(tmpdir(), "discover-alias-"));
    try {
      const pair = [
        found({ title: "An Éxample: paper title", year: "2024" }),
        found(
          { title: "An example paper title", doi: "10.5555/alias", arxiv: "2401.00001" },
          "crossref",
        ),
      ];
      if (reverse) pair.reverse();
      const first = record(workspace, [pair[0] as (typeof pair)[number]]);
      const second = record(workspace, [pair[1] as (typeof pair)[number]]);
      assert.deepEqual(second.keys, first.keys);
      assert.deepEqual(record(workspace, [found({ arxiv: "2401.00001v2" })]).keys, first.keys);
      assert.equal(readWork(workspace, first.keys[0] as string)?.doi, "10.5555/alias");
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

test("title aliases reject DOI conflicts, different years, short titles and ambiguous matches", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-conservative-"));
  try {
    for (const pair of [
      [
        { title: "A sufficiently long shared title", doi: "10.5555/a" },
        { title: "A sufficiently long shared title", doi: "10.5555/b" },
      ],
      [
        { title: "Another long shared paper title", year: "2023" },
        { title: "Another long shared paper title", year: "2024" },
      ],
      [{ title: "Short", doi: "10.5555/short" }, { title: "Short" }],
      [{ title: "Tiny" }, { title: "Tiny" }],
      [{}, {}],
    ]) {
      const run = record(
        workspace,
        pair.map((f, i) => found(f, i === 0 ? "openalex" : "crossref")),
      );
      assert.equal(run.hits, 2);
      assert.equal(run.keys.length, 2);
    }
    const ambiguous = record(workspace, [found({ title: "A sufficiently long shared title" })]);
    assert.equal(readWork(workspace, ambiguous.keys[0] as string)?.doi, undefined);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("importWorks admits combined keywords and abstract but keeps first raw provenance", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-admit-"));
  try {
    createLibrary({ root: join(workspace, "lib"), id: "papers", name: "Papers", ts });
    const first = found({
      title: "Combined discovery descriptors",
      doi: "10.5555/admit",
      keywords: ["alpha"],
    });
    const run = record(workspace, [
      first,
      found(
        {
          title: "Combined discovery descriptors",
          doi: "10.5555/admit",
          keywords: ["beta"],
          abstract: "Combined abstract",
        },
        "crossref",
      ),
    ]);
    const result = await importWorks({ workspace, libraryRoot: "lib", keys: run.keys });
    assert.deepEqual(result.problems, []);
    assert.equal(result.imported[0]?.action, "admitted");
    const state = LibraryCatalog.open(join(workspace, "lib")).state;
    assert.deepEqual(
      state.keywordLabels.map((k) => k.label),
      ["alpha", "beta"],
    );
    assert.equal(state.versions[0]?.abstract, "Combined abstract");
    assert.equal(state.imports[0]?.payloadHash, first.payloadHash);
    assert.equal(state.imports[0]?.entryRecords?.[0]?.rawText, first.entry.raw);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("saved searches persist options, rerun counts, removal and monotonic ids", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-saved-"));
  try {
    const input = {
      name: "Papers",
      query: "paper",
      providers: ["openalex"],
      yearFrom: 2020,
      yearTo: 2024,
      ts: "2026-10-25T12:00:00.000Z",
    };
    assert.deepEqual(listSavedSearches(workspace), []);
    const saved = saveSavedSearch(workspace, input);
    assert.deepEqual(saved, { id: "S-0001", ...input });
    assert.deepEqual(readSavedSearch(workspace, saved.id), saved);
    const updated = updateSavedSearch(workspace, saved.id, {
      lastRunId: "D-0001",
      count: 3,
      newCount: 2,
    });
    assert.deepEqual(updated, { ...saved, lastRunId: "D-0001", count: 3, newCount: 2 });
    assert.deepEqual(listSavedSearches(workspace), [updated]);
    assert.equal(readSavedSearch(workspace, "../../escape"), undefined);
    assert.equal(
      updateSavedSearch(workspace, "S-9999", { lastRunId: "D-0001", count: 0, newCount: 0 }),
      undefined,
    );
    assert.equal(removeSavedSearch(workspace, saved.id), true);
    assert.equal(readSavedSearch(workspace, saved.id), undefined);
    assert.deepEqual(listSavedSearches(workspace), []);
    assert.equal(removeSavedSearch(workspace, saved.id), false);
    assert.equal(saveSavedSearch(workspace, input).id, "S-0002");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("runs retain optional session labels and reject invalid labels before allocating ids", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-session-"));
  try {
    const input = { ts: "2026-10-25T12:00:00.000Z", origin: "agent" as const, queries: [] };
    const unlinked = recordRun(workspace, input);
    assert.equal("sessionId" in unlinked, false);
    for (const sessionId of ["", "s", "S1", "s1/../../other", "s1\n", 1, null]) {
      assert.throws(() => recordRun(workspace, { ...input, sessionId } as never), {
        message: "sessionId must match /^s\\d+$/",
      });
      assert.deepEqual(listRuns(workspace), [unlinked]);
    }
    const linked = recordRun(workspace, { ...input, sessionId: "s0123" });
    assert.equal(linked.id, "D-0002");
    assert.equal(readRun(workspace, linked.id)?.sessionId, "s0123");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

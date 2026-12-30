import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createLibrary, hashText, type IngestedFields, LibraryCatalog } from "@kinquiria/library";
import { noticeChanges } from "./discover-changes.js";
import { importWorks } from "./discover-import.js";
import {
  DISCOVER_DIRECTORY,
  findWork,
  joinedOrder,
  judge,
  listRuns,
  listSavedSearches,
  markImported,
  type NewRun,
  readJudgment,
  readRun,
  readSavedSearch,
  readWork,
  recordExpansion,
  recordRun,
  removeSavedSearch,
  type StoredWork,
  saveSavedSearch,
  saveWork,
  updateSavedSearch,
  workKey,
} from "./discover-store.js";

const legacyFile = (key: string): string =>
  createHash("sha256").update(key).digest("hex").slice(0, 24);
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

test("importWorks reports a work already in the library and a failed work without aborting the others", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-outcomes-"));
  try {
    createLibrary({ root: join(workspace, "lib"), id: "papers", name: "Papers", ts });
    const run = record(workspace, [
      found({ title: "First outcome paper title", doi: "10.5555/o1" }),
      found({ title: "Second outcome paper title", doi: "10.5555/o2" }),
    ]);
    const [first, second] = run.keys as [string, string];
    const once = await importWorks({ workspace, libraryRoot: "lib", keys: [first] });
    const sourceId = once.imported[0]?.sourceId;
    assert.ok(sourceId);
    const broken = readWork(workspace, second);
    assert.ok(broken);
    // a stored work whose entry cannot be admitted must not stop the rest
    const brokenKey = "doi:10.5555/broken";
    const path = join(workspace, DISCOVER_DIRECTORY, "works", `${legacyFile(brokenKey)}.json`);
    writeFileSync(path, JSON.stringify({ ...broken, key: brokenKey, entry: null, fields: null }));
    const again = await importWorks({
      workspace,
      libraryRoot: "lib",
      keys: [first, brokenKey, second],
    });
    const byKey = new Map((again.outcomes ?? []).map((o) => [o.key, o]));
    assert.equal(byKey.get(first)?.action, "already_in_library");
    assert.equal(byKey.get(first)?.sourceId, sourceId);
    assert.equal(byKey.get(brokenKey)?.action, "failed");
    assert.ok(byKey.get(brokenKey)?.reason);
    assert.equal(byKey.get(second)?.action, "admitted");
    assert.deepEqual(
      again.imported.map((entry) => entry.key),
      [second],
    );
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("an arXiv DOI and the bare arXiv id are one work, also against a store written with the old key", async () => {
  assert.equal(
    workKey({ doi: "10.48550/arXiv.2401.00001" }),
    workKey({ arxiv: "arXiv:2401.00001v2" }),
  );
  const workspace = await mkdtemp(join(tmpdir(), "discover-arxivkey-"));
  try {
    const a = record(workspace, [found({ title: "Short", doi: "10.48550/arXiv.2401.00001" })]);
    const b = record(workspace, [found({ title: "Tiny", arxiv: "2401.00001v1" }, "arxiv")]);
    assert.deepEqual(b.keys, a.keys);
    const seedRun = record(workspace, [found({ title: "Legacy seed work", doi: "10.5555/seed" })]);
    const seed = readWork(workspace, seedRun.keys[0] as string);
    assert.ok(seed);
    const oldKey = "doi:10.48550/arxiv.2401.00002";
    writeFileSync(
      join(workspace, DISCOVER_DIRECTORY, "works", `${legacyFile(oldKey)}.json`),
      JSON.stringify({
        ...seed,
        key: oldKey,
        doi: "10.48550/arXiv.2401.00002",
        title: "Legacy arXiv work",
        fields: { ...seed.fields, doi: "10.48550/arXiv.2401.00002", title: "Legacy arXiv work" },
      }),
    );
    assert.equal(readWork(workspace, oldKey)?.key, oldKey);
    assert.equal(readWork(workspace, "arxiv:2401.00002")?.key, oldKey);
    const again = record(workspace, [found({ title: "Legacy arXiv work", arxiv: "2401.00002" })]);
    assert.deepEqual(again.keys, [oldKey]);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("a store from before the aliases is read once, and its works are still recognised by their title", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-unindexed-"));
  try {
    const title = "An example paper with a long title";
    const first = record(workspace, [found({ title, doi: "10.5555/unindexed" })]);
    const aliases = join(workspace, DISCOVER_DIRECTORY, "aliases");
    await rm(aliases, { recursive: true });
    const other = record(workspace, [found({ title: "Something else altogether, also long" })]);
    assert.notDeepEqual(other.keys, first.keys);
    const again = record(workspace, [found({ title }, "arxiv")]);
    assert.deepEqual(again.keys, first.keys);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("run and expansion ids are taken with an exclusive create", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-ids-"));
  try {
    const make = () => recordExpansion(workspace, { seeds: [], direction: "both" } as never);
    const ids = new Set([make().id, make().id, make().id]);
    assert.equal(ids.size, 3);
    const taken = join(workspace, DISCOVER_DIRECTORY, "expansions", "E-0004.json");
    writeFileSync(taken, '{"mine":true}');
    assert.equal(make().id, "E-0005");
    assert.equal(readFileSync(taken, "utf8"), '{"mine":true}');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("openAccess and retracted that disagree between providers are kept as conflicts", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-conflict-"));
  try {
    const title = "Conflicting providers paper";
    const run = record(workspace, [
      found({ title, doi: "10.5555/c", openAccess: true, retracted: false }),
      found({ title, doi: "10.5555/c", openAccess: false, retracted: true }, "crossref"),
    ]);
    const work = readWork(workspace, run.keys[0] as string);
    assert.equal(work?.fields?.retracted, true);
    assert.deepEqual(work?.conflicts?.map((c) => c.field).sort(), ["openAccess", "retracted"]);
    const said = work?.conflicts?.find((c) => c.field === "retracted")?.said;
    assert.deepEqual(
      said?.map((s) => [s.provider, s.value]),
      [
        ["openalex", false],
        ["crossref", true],
      ],
    );
    const agree = record(workspace, [
      found({ title: "Agreeing providers paper", doi: "10.5555/d", openAccess: true }),
      found({ title: "Agreeing providers paper", doi: "10.5555/d", openAccess: true }, "crossref"),
    ]);
    assert.equal(readWork(workspace, agree.keys[0] as string)?.conflicts, undefined);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("a run keeps the DOI checks it was recorded with, and none when it had none", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-doi-checks-"));
  try {
    const checks = { requested: 4, cached: 1, checked: 2, skipped: 1, unverified: 1 };
    const withChecks = recordRun(workspace, {
      ts,
      origin: "person",
      doiChecks: checks,
      queries: [{ query: "paper", providers: ["openalex"], coverage: [], works: [] }],
    });
    assert.deepEqual(readRun(workspace, withChecks.id)?.doiChecks, checks);
    const without = record(workspace, []);
    assert.equal(readRun(workspace, without.id)?.doiChecks, undefined);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("the works of a run come in one order: what several answers give first, then the first of each", () => {
  const lists = [{ keys: ["a", "b", "both"] }, { keys: ["c", "both"] }, { keys: [] }];
  assert.deepEqual(joinedOrder(lists), ["both", "a", "c", "b"]);
  // Crossref gives what has any of the words: its first ones wait for those of the others.
  assert.deepEqual(
    joinedOrder([
      { provider: "crossref", keys: ["x", "y"] },
      { provider: "openalex", keys: ["a", "b"] },
    ]),
    ["a", "b", "x", "y"],
  );
  assert.deepEqual(joinedOrder([]), []);
});

test("what a source says of a work otherwise than before is kept, and shown as it says it now", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-changes-"));
  try {
    const preprint: IngestedFields = {
      title: "Crack growth in a long bonded joint",
      doi: "10.5555/changes",
      year: "2025",
      providerId: "W1",
    };
    const printed = { ...preprint, year: "2026", container: "Int. J. Fatigue" };
    const run = (day: number, ...works: NewRun["queries"][number]["works"]) => {
      const { keys } = recordRun(workspace, {
        ts: `2026-11-0${day}T12:00:00.000Z`,
        origin: "person",
        queries: [{ query: "crack", providers: ["openalex", "crossref"], coverage: [], works }],
      });
      return readWork(workspace, keys[0] as string);
    };
    const said = (work: ReturnType<typeof run>) =>
      work?.changes?.map(({ at, field, was, now }) => [at.slice(8, 10), field, was, now]);
    run(1, found(preprint));
    // Another source, other capitals, another record of the same source, or a value left out: nothing changed.
    run(2, found({ ...preprint, year: "2024", container: "arXiv" }, "crossref"));
    run(2, found({ ...preprint, title: "Crack Growth in a Long Bonded Joint." }));
    run(
      2,
      found({ ...preprint, title: "Crack growth, as deposited in a repository", providerId: "W2" }),
    );
    assert.equal(
      run(2, found({ title: "", doi: "10.5555/changes", providerId: "W1" }))?.changes,
      undefined,
    );

    const now = run(3, found(printed));
    assert.deepEqual(said(now), [
      ["03", "year", "2025", "2026"],
      ["03", "container", undefined, "Int. J. Fatigue"],
    ]);
    assert.equal(now?.year, "2026");
    // The journal on show is what Crossref gave, which has not changed it.
    assert.equal(now?.venue, "arXiv");
    // Said again it is no change; taken back by its journal, it is one.
    assert.equal(said(run(4, found(printed)))?.length, 2);
    const last = run(5, found({ ...printed, retracted: true }));
    assert.deepEqual(said(last)?.at(-1), ["05", "retracted", undefined, "true"]);
    // The first entry stays as the source gave it.
    assert.equal(last?.entry.fields.year, "2025");
    // Another reading of the same answers is not compared with this one.
    const read = {
      ...found({ ...printed, title: "Something else altogether" }),
      adapterVersion: "2",
    };
    assert.equal(said(run(6, read))?.length, 3);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("a published preprint is one work also when it comes by its citations, or was kept before DOIs were compared", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-published-"));
  try {
    const preprint = { title: "Crack growth in a joint", doi: "10.1101/a", providerId: "W1" };
    const { keys } = recordRun(workspace, {
      ts: "2026-11-01T12:00:00.000Z",
      origin: "person",
      queries: [
        { query: "crack", providers: ["openalex"], coverage: [], works: [found(preprint)] },
      ],
    });
    const key = keys[0] as string;
    const first = readWork(workspace, key) as StoredWork;
    const again = { ...found({ ...preprint, doi: "10.5555/b" }), key: "doi:10.5555/b" };
    const { said: _, fields: _own, ...rest } = first;
    const cited = saveWork(workspace, {
      ...rest,
      ...again,
      foundBy: [],
      reachedBy: [],
    } as StoredWork);
    assert.deepEqual([cited.key, cited.doi, cited.formerDois], [key, "10.5555/b", ["10.1101/a"]]);
    assert.equal(findWork(workspace, { title: "", doi: "10.5555/b" })?.key, key);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("a preprint that a journal published is the work it was, by the number its source gives it", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "discover-published-"));
  try {
    const run = (day: number, work: NewRun["queries"][number]["works"][number]) => {
      const { keys } = recordRun(workspace, {
        ts: `2026-11-0${day}T12:00:00.000Z`,
        origin: "person",
        queries: [{ query: "crack", providers: [work.provider], coverage: [], works: [work] }],
      });
      return readWork(workspace, keys[0] as string);
    };
    const preprint: IngestedFields = {
      title: "Crack growth in a long bonded joint",
      doi: "10.1101/2025.01.02.000001",
      year: "2025",
      providerId: "W1",
    };
    const first = run(1, found(preprint));
    const printed = {
      ...preprint,
      doi: "10.5555/journal",
      year: "2026",
      container: "Int. J. Fatigue",
    };
    const now = run(2, found(printed));
    assert.equal(now?.key, first?.key);
    assert.deepEqual(
      now?.changes?.map(({ field, was, now: after }) => [field, was, after]),
      [
        ["year", "2025", "2026"],
        ["container", undefined, "Int. J. Fatigue"],
      ],
    );
    assert.deepEqual(
      [now?.doi, now?.formerDois],
      ["10.5555/journal", ["10.1101/2025.01.02.000001"]],
    );
    // A source that goes back to the first one has said nothing new.
    assert.deepEqual(run(2, found(preprint))?.formerDois, ["10.1101/2025.01.02.000001"]);
    // Another source finds it by either DOI.
    for (const doi of ["10.5555/journal", "10.1101/2025.01.02.000001"])
      assert.equal(run(3, found({ title: "", doi }, "crossref"))?.key, first?.key);
    // A record that has the DOI of another work is that work, whatever its number was.
    const other = run(
      4,
      found({ title: "Another paper on bonded joints", doi: "10.5555/other" }, "crossref"),
    );
    assert.equal(run(5, found({ ...printed, doi: "10.5555/other" }))?.key, other?.key);

    // arXiv gives a corrected title with a new version of the same record.
    const paper = {
      title: "A title with a mistke in its words",
      arxiv: "2501.00001",
      providerId: "2501.00001v1",
    };
    const before = run(6, found(paper, "arxiv"));
    const after = run(
      7,
      found(
        { ...paper, title: "A title with a mistake in its words", providerId: "2501.00001v2" },
        "arxiv",
      ),
    );
    assert.equal(after?.key, before?.key);
    assert.equal(after?.changes?.[0]?.field, "title");
    assert.equal(after?.title, "A title with a mistake in its words");
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("a work already shown as retracted is not told as retracted since", () => {
  const entry = { fields: { title: "A", providerId: "W1" } };
  const source = { provider: "openalex", adapterVersion: "1" };
  const now = { title: "A", providerId: "W1", retracted: true };
  const noticed = (fields?: IngestedFields) =>
    noticeChanges({ ...source, entry, ...(fields && { fields }) }, source, now, "2026-11-02").fresh
      .length;
  assert.deepEqual([noticed(), noticed(now)], [1, 0]);
});

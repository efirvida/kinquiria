import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dayWords,
  foundByCitations,
  foundByRuns,
  linkedTitle,
  markOf,
  queriesOf,
  queryNumbers,
  recentSearches,
  shownWorks,
  toAdd,
  workMeta,
  yearsWords,
} from "../src/renderer/views/discover/found.ts";
import type {
  CitationsView,
  Expansion,
  Found,
  Run,
  RunResult,
  Saved,
  Session,
} from "../src/renderer/views/discover/types.ts";
import {
  type VocabularyTheme,
  type VocabularyWord,
  vocabularyLines,
} from "../src/renderer/views/discover/vocabulary-tree.ts";

const work = (key: string, more: object = {}) =>
  ({
    key,
    title: key,
    foundBy: [{ runId: "R1", query: 1, provider: "openalex" }],
    relevance: {},
    library: null,
    ...more,
  }) as unknown as Found;
const run = (id: string, more: object = {}) =>
  ({
    id,
    ts: "2026-12-20T10:00:00.000Z",
    queries: [
      {
        query: "a",
        providers: ["openalex", "crossref"],
        coverage: [
          { provider: "openalex", status: "ok", returned: 5, total: 9 },
          { provider: "crossref", status: "rate_limited", returned: 0 },
        ],
      },
      {
        query: "b",
        providers: ["openalex"],
        coverage: [{ provider: "openalex", status: "ok", returned: 2, total: 2 }],
      },
    ],
    found: 3,
    notAssessed: 1,
    ...more,
  }) as unknown as Run;
const result = (of: Run, results: readonly Found[], more: object = {}) =>
  ({ run: of, results, hidden: [], ...more }) as unknown as RunResult;

test("Discover the runs of one search are one list: a work is there once, its searches are numbered over all", () => {
  const second = run("R2");
  const again = work("w1", {
    foundBy: [
      { runId: "R1", query: 1, provider: "openalex" },
      { runId: "R2", query: 2, provider: "openalex" },
      { runId: "other", query: 1, provider: "openalex" },
    ],
  });
  const set = foundByRuns([
    result(run("R1"), [work("w1"), work("w2")]),
    result(second, [again], { hidden: [{ doi: "10.1/x" }] }),
  ]);
  assert.deepEqual(
    set.works.map(({ key }) => key),
    ["w1", "w2"],
  );
  assert.equal(set.hidden.length, 1);
  assert.deepEqual(queryNumbers(set.works[0] as Found, queriesOf([run("R1"), second])), [1, 4]);
});

test("Discover each source says what it has, what was read and why it did not answer", () => {
  const [openalex, crossref] = foundByRuns([result(run("R1"), [work("w1")])]).sources;
  assert.deepEqual(openalex, {
    id: "openalex",
    answered: true,
    kept: 1,
    total: 11,
    read: "The first 7 were read",
  });
  assert.deepEqual(crossref, {
    id: "crossref",
    answered: false,
    read: "Did not answer: it limited the requests",
  });
  const untried = run("R1", {
    queries: [
      {
        query: "a",
        providers: ["wos"],
        coverage: [
          {
            provider: "wos",
            status: "ok",
            returned: 0,
            total: 0,
            liveCheck: { status: "not_verified_live" },
          },
        ],
      },
    ],
  });
  assert.equal(
    foundByRuns([result(untried, [])]).sources[0]?.read,
    "All were read. This connection was never tried with a real key: it may miss works",
  );
  // The sum of some totals would be a wrong number, and a part that failed is said.
  const partial = run("R1", {
    queries: [
      { query: "a", providers: ["x"], coverage: [{ provider: "x", status: "ok", returned: 5 }] },
      {
        query: "b",
        providers: ["x"],
        coverage: [{ provider: "x", status: "failed", returned: 0 }],
      },
    ],
  });
  const [source] = foundByRuns([result(partial, [])]).sources;
  assert.equal(source?.total, undefined);
  assert.equal(source?.read, "5 were read. 1 of 2 searches: Did not answer");
});

test("Discover an earlier answer about citations says its day and that the last try failed", () => {
  const { notes, sources } = foundByCitations({
    works: [work("w1")],
    asOf: "2026-10-25T12:00:00.000Z",
    capped: 0,
    failures: [{ reason: "429" }, { reason: "429" }],
    outsideYears: 2,
    withoutDoi: 1,
    stale: true,
    failedReason: "429",
    providers: [{ id: "openalex", status: "out_of_budget", budget: 3 }],
  } as unknown as CitationsView);
  assert.equal(sources[0]?.read, "It stopped after the 3 requests it was given");
  assert.deepEqual(notes, [
    "This is what was known on October 25, 2026.",
    "The last try failed, so this is the earlier answer: 429",
    "1 of your works have no DOI and were not asked about.",
    "2 of your works could not be read: 429",
    "2 more are outside these years.",
  ]);
});

test("Discover a work has one state, and only relevant works that no library has are added", () => {
  const works = [
    work("a", { relevance: { verdict: "relevant" } }),
    work("b", { relevance: { verdict: "relevant" }, library: { libraryId: "l" } }),
    work("c", { relevance: { verdict: "not_relevant" } }),
    work("d"),
  ];
  assert.deepEqual(works.map(markOf), ["relevant", "relevant", "not", "none"]);
  assert.deepEqual(
    toAdd(works).map(({ key }) => key),
    ["a"],
  );
  assert.equal(shownWorks(works, "none").length, 1);
  assert.equal(shownWorks(works, "all").length, 4);
  assert.equal(
    workMeta(work("a", { authors: ["A", "B", "C"], year: "2023", venue: "V" })),
    "A et al. · 2023 · V",
  );
  assert.equal(workMeta(work("a", { authors: ["A", "B"] })), "A, B");
});

test("Discover the last searches: a session is one, the newest is first, whatever made it", () => {
  const runs = [
    run("R1", { sessionId: "s", question: "Which\n models?" }),
    run("R2", { sessionId: "s", question: "Which models?", ts: "2026-12-21T10:00:00.000Z" }),
    run("R3", { ts: "2026-12-19T10:00:00.000Z" }),
  ];
  const list = recentSearches(
    runs,
    [{ id: "s", run: { found: 5, screened: 2 } }] as unknown as Session[],
    [
      {
        id: "E1",
        ts: "2026-12-22T10:00:00.000Z",
        direction: "both",
        libraryId: "l",
        candidates: 9,
        undecided: 4,
      },
    ] as unknown as Expansion[],
    [
      { libraryId: "l", asOf: null, works: [] },
      { libraryId: "m", asOf: "2026-12-01T10:00:00.000Z", works: [work("w")] },
    ] as unknown as CitationsView[],
    (id) => (id === "l" ? "Thesis" : "Lab"),
  );
  assert.deepEqual(
    list.map(({ shown, title, found, toDecide }) => [shown.kind, title, found, toDecide]),
    [
      ["expansion", "Works that cite Thesis, and works it cites", 9, 4],
      ["session", "Which models?", 5, 3],
      ["run", "a", 3, 1],
      ["citations", "Works that cite Lab", 1, 1],
    ],
  );
  assert.equal(linkedTitle("references", "Thesis"), "Works that Thesis cites");
  assert.equal(linkedTitle("citations", "Thesis", "P-003"), "Works that cite those stating P-003");
});

test("Discover the last searches: one with a name is a row, of the run that it opens; the same words elsewhere are another", () => {
  const asked = (providers: readonly string[]) => ({
    queries: [{ query: "a", providers, coverage: [] }],
  });
  const list = recentSearches(
    [
      run("R1", { ...asked(["arxiv"]), found: 7 }),
      run("R2", { ...asked(["openalex", "arxiv"]), ts: "2026-12-21T10:00:00.000Z" }),
    ],
    [],
    [],
    [],
    () => "",
    [
      { id: "S1", name: "Mine", query: "a", providers: ["arxiv"], lastRunId: "R1" },
    ] as unknown as Saved[],
  );
  assert.deepEqual(
    list.map(({ shown, title, found }) => [shown.kind, title, found]),
    [
      ["run", "a", 3],
      ["saved", "Mine", 7],
    ],
  );
});

test("Discover days and years are said in words", () => {
  const now = new Date(2026, 11, 23, 12);
  const at = (y: number, m: number, d: number) => new Date(y, m, d, 23).toISOString();
  assert.equal(dayWords(at(2026, 11, 23), now), "today");
  assert.equal(dayWords(at(2026, 11, 22), now), "yesterday");
  assert.equal(dayWords(at(2026, 11, 19), now), "19 Dec");
  assert.equal(dayWords(at(2025, 11, 19), now), "19 Dec 2025");
  assert.equal(yearsWords(2015, 2026), "2015–2026");
  assert.equal(yearsWords(2015, undefined), "from 2015");
  assert.equal(yearsWords(undefined, undefined), undefined);
});

const word = (id: string, inProject = false, labels?: string[]): VocabularyWord => ({
  id,
  inProject,
  term: { name: id, kind: "keyword", ...(labels ? { labels } : {}) },
});
const theme = (
  id: string,
  words: readonly VocabularyWord[],
  below: readonly VocabularyTheme[] = [],
  inProject = false,
): VocabularyTheme => ({ id, inProject, term: { name: id, kind: "theme" }, words, below });
const tree = [
  theme("Models", [word("s-n curve", true)], [theme("Zones", [word("czm", false, ["cohesive"])])]),
  theme("Loads", [word("block")], [], true),
];
const all = [
  word("s-n curve", true),
  word("czm", false, ["cohesive"]),
  word("block"),
  word("steel", true),
  word("glass"),
];
const drawn = (project: boolean, typed: string, open: readonly string[] = []) => {
  const { themes, rest } = vocabularyLines(tree, all, { project, typed, open: new Set(open) });
  return [themes.map(({ id, depth }) => `${depth} ${id}`), rest.map(({ id }) => id)];
};

test("Discover the vocabulary beside the search: the project's part, all of it, or what is typed", () => {
  assert.deepEqual(drawn(false, ""), [
    ["0 Models", "0 Loads"],
    ["steel", "glass"],
  ]);
  assert.deepEqual(drawn(true, "", ["Models", "Loads"]), [
    ["0 Models", "1 s-n curve", "0 Loads", "1 block"],
    ["steel"],
  ]);
  // What is looked for is shown wherever it is, also by another form of it.
  assert.deepEqual(drawn(false, "cohes"), [["0 Models", "1 Zones", "2 czm"], []]);
  assert.deepEqual(drawn(false, "loads"), [["0 Loads", "1 block"], []]);
});

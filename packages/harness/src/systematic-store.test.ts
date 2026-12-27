import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hashText } from "@kinquiria/library";
import { type NewRun, recordRun, saveWork, workKey } from "./discover-store.js";
import {
  addWorks,
  attachRun,
  createSystematic,
  currentProtocol,
  decide,
  decisions,
  flowOf,
  listSystematic,
  type ProtocolText,
  readCells,
  readProtocols,
  readSystematic,
  rejectSuggestion,
  type SystematicReview,
  saveProtocol,
  setCell,
  settle,
  shownCell,
  stageKeys,
  standing,
  suggestion,
} from "./systematic-store.js";

const PROTOCOL: ProtocolText = {
  question: "Do cohesive-zone models predict the fatigue life of bonded joints?",
  criteria: [
    { id: "I1", kind: "include", text: "Studies fatigue of bonded joints" },
    { id: "E1", kind: "exclude", text: "Not about bonded joints" },
    { id: "E2", kind: "exclude", text: "No fatigue loading" },
  ],
  fields: [
    { id: "F1", name: "Material", kind: "text" },
    { id: "F2", name: "Specimens", kind: "number" },
    { id: "F3", name: "Model", kind: "choice", choices: ["Cycle-wise", "Block-wise"] },
  ],
  readers: "agent",
  search: { query: "cohesive zone fatigue", providers: ["openalex", "crossref"] },
};
const by = { by: "ana", now: new Date("2026-12-25T10:00:00.000Z") };
const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 11, minute));
const AGENT = { by: "agent", model: "test-model" } as const;
const PERSON = { by: "person" } as const;

function work(title: string, provider = "openalex"): NewRun["queries"][number]["works"][number] {
  const fields = { title, year: "2023" };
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
async function withReview(
  titles: readonly string[],
  check: (workspace: string, id: string, keys: readonly string[]) => void,
): Promise<void> {
  const workspace = await mkdtemp(join(tmpdir(), "systematic-"));
  try {
    const run = recordRun(workspace, {
      ts: by.now.toISOString(),
      origin: "person",
      queries: [
        {
          query: "cohesive zone fatigue",
          providers: ["openalex", "crossref"],
          coverage: [
            {
              provider: "openalex",
              status: "ok",
              returned: titles.length,
              kept: titles.length,
              total: 40,
            },
            { provider: "crossref", status: "failed", detail: "it limited the requests" },
          ],
          // The last work is found twice.
          works: [...titles.map((title) => work(title)), work(titles.at(-1) ?? "", "crossref")],
        },
      ],
    });
    const { id } = createSystematic(workspace, { name: "Cohesive zones", protocol: PROTOCOL }, by);
    attachRun(workspace, id, run.id);
    check(workspace, id, run.keys);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
const TITLES = [
  "A first work about joints",
  "A second work about bolts",
  "A third work about fatigue",
  "A fourth work found twice",
];

test("a review keeps its protocol in versions, and an id never changes what it means", () =>
  withReview(TITLES, (workspace, id) => {
    assert.deepEqual(
      listSystematic(workspace).map((one) => one.name),
      ["Cohesive zones"],
    );
    assert.equal(currentProtocol(workspace, id).version, 1);
    const next = saveProtocol(
      workspace,
      id,
      {
        ...PROTOCOL,
        criteria: [...PROTOCOL.criteria, { id: "E3", kind: "exclude", text: "No model" }],
      },
      by,
    );
    assert.equal(next.version, 2);
    assert.deepEqual(
      readProtocols(workspace, id).map((one) => one.criteria.length),
      [3, 4],
    );
    assert.throws(
      () =>
        saveProtocol(
          workspace,
          id,
          { ...PROTOCOL, criteria: [{ id: "E1", kind: "include", text: "x" }] },
          by,
        ),
      /not the id of a reason to include/,
    );
    assert.throws(
      () => saveProtocol(workspace, id, { ...PROTOCOL, question: " " }, by),
      /question/,
    );
    assert.throws(
      () =>
        saveProtocol(
          workspace,
          id,
          { ...PROTOCOL, fields: [{ id: "F1", name: "Model", kind: "choice" }] },
          by,
        ),
      /two answers/,
    );
  }));

test("only a person closes a work; an exclusion names its reason and its words", () =>
  withReview(TITLES, (workspace, id, [first = "", second = ""]) => {
    decide(
      workspace,
      id,
      "abstract",
      first,
      { outcome: "include", quote: "fatigue of joints" },
      AGENT,
      at(1),
    );
    const proposed = decisions(workspace, id, "abstract").get(first);
    assert.equal(standing(proposed), "todo");
    assert.equal(suggestion(proposed)?.verdict, "relevant");
    assert.throws(
      () =>
        decide(
          workspace,
          id,
          "abstract",
          second,
          { outcome: "exclude", quote: "bolts" },
          PERSON,
          at(2),
        ),
      /names one of the reasons to exclude/,
    );
    assert.throws(
      () =>
        decide(
          workspace,
          id,
          "abstract",
          second,
          { outcome: "exclude", criterion: "I1", quote: "bolts" },
          PERSON,
          at(2),
        ),
      /reasons to exclude/,
    );
    assert.throws(
      () =>
        decide(
          workspace,
          id,
          "abstract",
          second,
          { outcome: "exclude", criterion: "E1" },
          PERSON,
          at(2),
        ),
      /sentence that shows it/,
    );
    const excluded = decide(
      workspace,
      id,
      "abstract",
      second,
      { outcome: "exclude", criterion: "E1", quote: "bolted joints" },
      PERSON,
      at(2),
    );
    assert.equal(standing(excluded), "exclude");
    assert.equal(excluded.person?.version, 1);
    assert.throws(
      () =>
        decide(
          workspace,
          id,
          "abstract",
          "doi:10.1/not-here",
          { outcome: "include" },
          PERSON,
          at(3),
        ),
      /not one of this review/,
    );
    // A proposal the person does not take stays in the record, and the work still waits.
    rejectSuggestion(workspace, id, "abstract", first);
    const rejected = decisions(workspace, id, "abstract").get(first);
    assert.equal(suggestion(rejected), undefined);
    assert.equal(standing(rejected), "todo");
    assert.equal(rejected?.agent?.verdict, "relevant");
  }));

test("the agent reading after the person and saying otherwise is a disagreement until it is settled with a reason", () =>
  withReview(TITLES, (workspace, id, [first = "", second = ""]) => {
    decide(workspace, id, "abstract", first, { outcome: "include" }, PERSON, at(1));
    decide(
      workspace,
      id,
      "abstract",
      first,
      { outcome: "exclude", criterion: "E2", quote: "static tests" },
      AGENT,
      at(2),
    );
    assert.equal(standing(decisions(workspace, id, "abstract").get(first)), "conflict");
    assert.throws(() => settle(workspace, id, "abstract", first, "exclude", " ", at(3)), /Say why/);
    const settled = settle(
      workspace,
      id,
      "abstract",
      first,
      "exclude",
      "The tests are static.",
      at(3),
    );
    assert.equal(standing(settled), "exclude");
    assert.equal(settled.settled?.criterion, "E2");
    assert.equal(settled.person?.verdict, "relevant");
    assert.equal(settled.agent?.verdict, "not_relevant");
    // A person who decides after the proposal has seen it: no disagreement, and it counts as changed.
    decide(workspace, id, "abstract", second, { outcome: "include" }, AGENT, at(4));
    decide(workspace, id, "abstract", second, { outcome: "unclear" }, PERSON, at(5));
    assert.equal(standing(decisions(workspace, id, "abstract").get(second)), "unclear");
    assert.throws(
      () => settle(workspace, id, "abstract", second, "include", "why", at(6)),
      /no disagreement/,
    );
    assert.deepEqual(
      flowOf(workspace, { id, name: "", created: "", runIds: [] }, () => true).agent,
      { decisions: 2, changed: 1 },
    );
  }));

test("a work that one database gave twice is found twice too", () =>
  withReview(TITLES, (workspace, id) => {
    // A second search: the database says it gave three records, and they were two works.
    const again = recordRun(workspace, {
      ts: at(5).toISOString(),
      origin: "person",
      queries: [
        {
          query: "again",
          providers: ["openalex"],
          coverage: [{ provider: "openalex", status: "ok", returned: 3, kept: 3 }],
          works: [work("A fifth work"), work("A sixth work")],
        },
      ],
    });
    const review = attachRun(workspace, id, again.id);
    const flow = flowOf(workspace, review, () => false);
    // With the one that two databases gave in the first search, that is two.
    assert.deepEqual([flow.found, flow.different, flow.twice], [8, 6, 2]);
  }));

test("the flow is counted from the records: found, found twice, each stage and what could not be read", () =>
  withReview(TITLES, (workspace, id, [first = "", second = "", third = "", fourth = ""]) => {
    const [review] = listSystematic(workspace);
    assert.ok(review);
    decide(workspace, id, "abstract", first, { outcome: "include" }, PERSON, at(1));
    decide(
      workspace,
      id,
      "abstract",
      second,
      { outcome: "exclude", criterion: "E1", quote: "bolts" },
      PERSON,
      at(2),
    );
    decide(workspace, id, "abstract", third, { outcome: "include" }, PERSON, at(3));
    const hasText = (key: string) => key === first;
    assert.deepEqual(stageKeys(workspace, review, "full", hasText), {
      keys: [first],
      noText: [third],
    });
    assert.throws(
      () => decide(workspace, id, "full", second, { outcome: "include" }, PERSON, at(4)),
      /included by its title/,
    );
    decide(workspace, id, "full", first, { outcome: "include" }, PERSON, at(4));
    const flow = flowOf(workspace, review, hasText);
    assert.equal(flow.found, 5);
    assert.equal(flow.different, 4);
    assert.equal(flow.twice, 1);
    assert.deepEqual(flow.bySource, [{ provider: "openalex", kept: 4 }]);
    assert.deepEqual(flow.notRead, [{ provider: "openalex", returned: 4, total: 40 }]);
    assert.deepEqual(flow.silent, [{ provider: "crossref", detail: "it limited the requests" }]);
    assert.deepEqual(flow.abstract, {
      todo: 1,
      conflict: 0,
      unclear: 0,
      include: 2,
      exclude: 1,
      excludedBy: [{ criterion: "E1", count: 1 }],
    });
    assert.equal(flow.noText, 1);
    assert.deepEqual(flow.full, {
      todo: 0,
      conflict: 0,
      unclear: 0,
      include: 1,
      exclude: 0,
      excludedBy: [],
    });
    assert.equal(fourth !== "", true);
  }));

test("a value is kept with its words: proposed by the agent, confirmed, changed or not reported by the person", () =>
  withReview(TITLES, (workspace, id, [first = "", second = ""]) => {
    decide(workspace, id, "abstract", first, { outcome: "include" }, PERSON, at(1));
    assert.throws(
      () =>
        setCell(
          workspace,
          id,
          second,
          "F1",
          { state: "proposed", value: "Glass", quote: "glass" },
          AGENT,
          at(2),
        ),
      /works that were included/,
    );
    assert.throws(
      () => setCell(workspace, id, first, "F1", { state: "not_reported" }, PERSON, at(2)),
      /works that were included/,
    );
    decide(workspace, id, "full", first, { outcome: "include" }, PERSON, at(2));
    assert.throws(
      () => setCell(workspace, id, first, "F9", { state: "not_reported" }, PERSON, at(3)),
      /asks for no value/,
    );
    assert.throws(
      () =>
        setCell(workspace, id, first, "F1", { state: "proposed", value: "Glass" }, AGENT, at(3)),
      /sentence that shows it/,
    );
    assert.throws(
      () =>
        setCell(
          workspace,
          id,
          first,
          "F2",
          { state: "overridden", value: "many", quote: "many joints" },
          PERSON,
          at(3),
        ),
      /is a number/,
    );
    assert.throws(
      () =>
        setCell(
          workspace,
          id,
          first,
          "F3",
          { state: "overridden", value: "Other", quote: "x" },
          PERSON,
          at(3),
        ),
      /is one of/,
    );
    assert.throws(
      () => setCell(workspace, id, first, "F1", { state: "confirmed" }, PERSON, at(3)),
      /no suggested value/,
    );
    setCell(
      workspace,
      id,
      first,
      "F1",
      {
        state: "proposed",
        value: "Glass/epoxy",
        quote: "glass/epoxy adherends",
        page: 4,
        found: true,
      },
      AGENT,
      at(3),
    );
    setCell(
      workspace,
      id,
      first,
      "F2",
      { state: "proposed", value: "24", quote: "24 joints", page: 5, found: false },
      AGENT,
      at(3),
    );
    assert.equal(shownCell(readCells(workspace, id, first).cells.F1)?.shown, "proposed");
    assert.equal(shownCell(readCells(workspace, id, first).cells.F2)?.shown, "invalid");
    const confirmed = setCell(workspace, id, first, "F1", { state: "confirmed" }, PERSON, at(4))
      .cells.F1;
    assert.equal(shownCell(confirmed)?.shown, "confirmed");
    assert.equal(shownCell(confirmed)?.value, "Glass/epoxy");
    assert.equal(confirmed?.agent?.state, "proposed");
    const changed = setCell(
      workspace,
      id,
      first,
      "F2",
      { state: "overridden", value: "18", quote: "eighteen joints", page: 5, found: true },
      PERSON,
      at(5),
    ).cells.F2;
    assert.equal(shownCell(changed)?.shown, "changed");
    assert.equal(changed?.agent?.value, "24");
    assert.equal(
      shownCell(
        setCell(workspace, id, first, "F3", { state: "not_reported" }, PERSON, at(6)).cells.F3,
      )?.shown,
      "none",
    );
    assert.equal(second !== "", true);
  }));

test("works that no search found join the review once, are counted apart, and stop being so when a search finds them", () =>
  withReview(TITLES, (workspace, id, keys) => {
    const store = (title: string) => {
      const { provider, ...rest } = work(title, "library");
      return saveWork(workspace, { ...rest, provider, key: workKey(rest), foundBy: [] }).key;
    };
    const listed = store("A fifth work, from a list of references");
    const told = store("A sixth work that somebody suggested");
    assert.deepEqual(addWorks(workspace, id, [listed, keys[0] ?? ""], "references", by), [listed]);
    assert.deepEqual(addWorks(workspace, id, [told, listed], "person", by), [told]);
    assert.throws(() => addWorks(workspace, id, ["doi:10.1/none"], "other", by), /unknown work/);
    const flow = () =>
      flowOf(workspace, readSystematic(workspace, id) as SystematicReview, () => true);
    assert.deepEqual(flow().elsewhere, [
      { from: "references", count: 1 },
      { from: "person", count: 1 },
    ]);
    assert.deepEqual([flow().found, flow().different, flow().twice], [5, 6, 1]);
    // It is screened as the others.
    decide(workspace, id, "abstract", listed, { outcome: "include" }, PERSON, at(1));
    assert.equal(flow().abstract.include, 1);
    // A later search finds one of them: it is a work of the search, and keeps its decision.
    const again = recordRun(workspace, {
      ts: by.now.toISOString(),
      origin: "person",
      queries: [
        {
          query: "joints",
          providers: ["openalex"],
          coverage: [],
          works: [work("A fifth work, from a list of references")],
        },
      ],
    });
    attachRun(workspace, id, again.id);
    assert.deepEqual(flow().elsewhere, [{ from: "person", count: 1 }]);
    assert.deepEqual([flow().found, flow().different, flow().twice], [6, 6, 1]);
    assert.equal(flow().abstract.include, 1);
  }));

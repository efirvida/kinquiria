import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countsPhrase,
  type InferredView,
  joinsTerm,
  nextOf,
  type PeopleView,
  type ProposalView,
  pairEffect,
  pairOrigin,
  pairReason,
  passes,
  peoplePhrase,
  peopleReason,
  type QueueFilter,
  queueItems,
  titleOf,
} from "../src/renderer/views/library/review-queue.ts";
import type { ThemeProposalView } from "../src/renderer/views/library/theme-tree.ts";

const proposal = (overrides: Partial<ProposalView> = {}): ProposalView => ({
  id: "P-0001",
  kind: "same-concept",
  forms: ["fem", "finite element method"],
  labels: ["FEM", "finite element method"],
  sourceCounts: [17, 6],
  preferredLabel: "finite element method",
  origin: "acronym",
  evidence: "“FEM” spells the initials of “finite element method”",
  proposedBy: "procedure:keyword-groups",
  ts: "2026-10-28T10:00:00Z",
  state: "pending",
  examples: [],
  rules: [
    { form: "fem", label: "FEM" },
    { form: "finite element method", label: "finite element method" },
  ],
  ...overrides,
});

const inferred = (overrides: Partial<InferredView> = {}): InferredView => ({
  id: "KI-0001",
  libraryId: "thesis",
  label: "Stiffness degradation",
  normalForm: "stiffness degradation",
  ref: "thesis:S-0001",
  field: "abstract",
  quote: "joint compliance grows",
  model: "claude-haiku-5-5",
  ts: "2026-10-31T10:00:00Z",
  state: "pending",
  ...overrides,
});

const theme = (overrides: Partial<ThemeProposalView> = {}) =>
  ({ id: "TP-1", name: "Adhesive joints", state: "pending", ...overrides }) as ThemeProposalView;

test("the queue holds the pairs, the keywords and the themes, each in its state; what was withdrawn is not in it", () => {
  const items = queueItems(
    [
      proposal(),
      proposal({ id: "P-2", state: "rejected" }),
      proposal({ id: "P-3", state: "withdrawn" }),
      proposal({ id: "P-4", state: "split" }),
    ],
    [inferred()],
    [theme({ state: "accepted" })],
    [],
  );
  assert.deepEqual(
    items.map((item) => [item.id, item.kind, item.state]),
    [
      ["P-0001", "same", "waiting"],
      ["P-2", "same", "rejected"],
      ["P-4", "same", "apart"],
      ["KI-0001", "keyword", "waiting"],
      ["TP-1", "theme", "accepted"],
    ],
  );
  assert.deepEqual(items.map(titleOf).slice(-2), ["Stiffness degradation", "Adhesive joints"]);
});

test("a suggested keyword is one item per library, with every reference it is read in", () => {
  const items = queueItems(
    [],
    [
      inferred(),
      inferred({ id: "KI-0002", ref: "thesis:S-0002", field: "title" }),
      inferred({ id: "KI-0003", libraryId: "lab" }),
      inferred({ id: "KI-0004", state: "rejected" }),
    ],
    [],
    [],
  );
  assert.deepEqual(
    items.map((item) =>
      item.kind === "keyword"
        ? [item.keyword.libraryId, item.state, item.keyword.grounds.length]
        : [],
    ),
    [
      ["thesis", "waiting", 2],
      ["lab", "waiting", 1],
      ["thesis", "rejected", 1],
    ],
  );
});

test("the filters join: any of the kinds, and any of the two flags", () => {
  const items = queueItems(
    [
      proposal({ id: "sure" }),
      proposal({ id: "unsure", verdict: "unstable" }),
      proposal({ id: "cannot", verdict: "cannot-tell" }),
      proposal({ id: "blocked", blocked: { reason: "taken" } as never, verdict: "unstable" }),
    ],
    [inferred({ id: "keyword" })],
    [theme({ id: "theme" })],
    [],
  );
  const shown = (...filters: QueueFilter[]) =>
    items.filter((item) => passes(item, new Set(filters))).map((item) => item.id);
  assert.equal(shown().length, 6);
  assert.deepEqual(shown("keyword", "theme"), ["keyword", "theme"]);
  assert.deepEqual(shown("unsure"), ["unsure", "cannot"]);
  assert.deepEqual(shown("unsure", "blocked"), ["unsure", "cannot", "blocked"]);
  assert.deepEqual(shown("theme", "unsure"), []);
});

test("the counts are phrased as the mockup does", () => {
  const phrase = (sourceCounts: number[], inBoth?: number) =>
    countsPhrase(proposal({ sourceCounts, inBoth }));
  assert.equal(phrase([11, 14], 4), "11 and 14 references, 4 have both");
  assert.equal(phrase([12, 4], 0), "12 and 4 references, none has both");
  assert.equal(phrase([5, 22], 1), "5 and 22 references, 1 has both");
  assert.equal(phrase([5, 22]), "5 and 22 references");
  assert.equal(phrase([]), undefined);
});

test("a pair says where it comes from, and the agent's needs no more words", () => {
  const origin = (value: ProposalView["origin"]) => pairOrigin(proposal({ origin: value }));
  assert.equal(origin("acronym"), "from their spelling");
  assert.equal(origin("normal-form-variant"), "from their spelling");
  assert.equal(origin("similarity"), "from similar words");
  assert.equal(origin("note-tag"), "from a tag of your notes");
  assert.equal(origin("agent"), undefined);
});

test("accepting makes a new preferred term, or adds the words that are missing to the one there is", () => {
  assert.match(pairEffect(proposal()), /^Makes one preferred term with these words\./);
  assert.equal(joinsTerm(proposal()), false);
  const joined = proposal({
    rules: [
      { form: "debonding", label: "debonding" },
      {
        form: "delamination",
        label: "delamination",
        conceptId: "C-0001",
        conceptLabel: "delamination",
      },
    ],
  });
  assert.match(pairEffect(joined), /^Adds “debonding” to the preferred term delamination\./);
  assert.equal(joinsTerm(joined), true);
});

test("the selection stays; when its item is gone it falls to the next that waits, else to the first shown", () => {
  const items = queueItems(
    [proposal({ id: "P-1", state: "accepted" }), proposal({ id: "P-2" }), proposal({ id: "P-3" })],
    [],
    [],
    [],
  );
  assert.equal(nextOf(items, "P-3")?.id, "P-3");
  assert.equal(nextOf(items, "P-9")?.id, "P-2");
  assert.equal(nextOf(items.slice(0, 1), undefined)?.id, "P-1");
  assert.equal(nextOf([], "P-1"), undefined);
});

test("a vocabulary: two names of one subject are a pair, and the subject one keyword belongs to is its own group", () => {
  const pair = proposal({ origin: "vocabulary", vocabulary: { name: "MSC2020" } });
  const subject = proposal({
    id: "P-9",
    origin: "vocabulary",
    forms: ["cycle counting", "rainflow counting"],
    labels: ["Cycle counting", "rainflow counting"],
    sourceCounts: [0, 12],
    preferredLabel: "Cycle counting",
    vocabulary: { name: "MSC2020", code: "74A45", adds: "cycle counting" },
    rules: [
      { form: "cycle counting", label: "Cycle counting" },
      { form: "rainflow counting", label: "rainflow counting" },
    ],
  });
  const items = queueItems([pair, subject], [], [], []);
  assert.deepEqual(
    items.map((item) => item.kind),
    ["same", "import"],
  );
  assert.equal(titleOf(items[1] as (typeof items)[number]), "Cycle counting");
  assert.equal(pairOrigin(pair), "from MSC2020");
  // What the comparison of words wrote is said in the language of the person, and any other reason stays as it came.
  assert.equal(
    pairReason(proposal({ evidence: "one word in two endings" })),
    "It is one word in two endings.",
  );
  assert.equal(
    pairReason(proposal({ evidence: "“FEM” spells the initials of “finite element method”" })),
    "“FEM” has the initials of “finite element method”.",
  );
  assert.equal(pairReason(proposal({ evidence: "said by the agent" })), "said by the agent");
  assert.equal(pairReason(pair), "MSC2020 lists them as names of one subject.");
  assert.equal(
    pairReason(subject),
    "Subject 74A45. “rainflow counting” is another name of it, in 12 references.",
  );
  assert.match(pairEffect(subject), /^Adds the subject as a preferred term, with “rainflow/);
  const owned = {
    ...subject,
    rules: subject.rules.map((rule) =>
      rule.form === "rainflow counting"
        ? { ...rule, conceptId: "C-1", conceptLabel: "Rain" }
        : rule,
    ),
  };
  assert.equal(pairEffect(owned), "Adds one variant to the term. Nothing else changes.");
  assert.equal(passes(items[1] as (typeof items)[number], new Set<QueueFilter>(["import"])), true);
  assert.equal(passes(items[0] as (typeof items)[number], new Set<QueueFilter>(["import"])), false);
});

test("authors that may be one person are a group of their own, with what the works print as the reason", () => {
  const people = (overrides: Partial<PeopleView> = {}): PeopleView => ({
    id: "thesis-P-1-P-2",
    libraryId: "thesis",
    authorIds: ["P-1", "P-2"],
    names: [
      { name: "C. Okonkwo", references: 5, orcid: false },
      { name: "Chidi Okonkwo", references: 2, orcid: true },
    ],
    references: 7,
    coauthors: ["Lena Haverkamp", "Wei Zhang"],
    sameOrcid: false,
    sameOpenAlex: false,
    state: "pending",
    ...overrides,
  });
  const [item] = queueItems([], [], [], [people()]);
  assert.deepEqual([item?.kind, item?.state], ["person", "waiting"]);
  assert.equal(titleOf(item as never), "C. Okonkwo = Chidi Okonkwo");
  assert.equal(peoplePhrase(people()), "5 and 2 references");
  assert.equal(
    peopleReason(people()),
    "Same surname and initial. 2 co-authors in common: Lena Haverkamp and Wei Zhang. Only one of them has an ORCID.",
  );
  assert.equal(peopleReason(people({ sameOrcid: true })), "Their works give the same ORCID.");
  assert.equal(
    peopleReason(people({ sameOpenAlex: true, coauthors: [] })),
    "Same surname and initial. The same author number in OpenAlex. Only one of them has an ORCID.",
  );
  const one = people({
    names: [{ name: "Wei Zhang", references: 3, orcid: false }],
    references: 3,
  });
  assert.equal(peoplePhrase(one), "3 references");
  assert.match(peopleReason(one), /^The same name\. 2 co-authors in common/);
});

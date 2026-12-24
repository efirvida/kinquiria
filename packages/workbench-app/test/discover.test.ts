import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuery, type QueryNode } from "../../discovery/src/query.ts";
import {
  addConcept,
  addLeaveOut,
  addTerm,
  BLANK,
  type Candidate,
  dropGroup,
  flipJoin,
  fromQuery,
  type Group,
  identify,
  type Lookup,
  mixesJoins,
  removeTerm,
  SUGGESTED,
  sentBy,
  setWord,
  type Term,
  take,
  toggleNot,
  typedQuery,
  typedTerm,
} from "../src/renderer/views/discover/query.ts";
import { suggestFor } from "../src/renderer/views/library/keyword-suggest.ts";

const free = (name: string): Term => ({ name, kind: "free" });
const row = (terms: readonly Term[], join: Group["join"] = "AND"): Group => ({
  join,
  not: false,
  terms,
});
const out = (terms: readonly Term[]): Group => ({ join: "AND", not: true, terms });
const names = (groups: readonly Group[]) =>
  groups.map((group) => [group.not ? "NOT" : group.join, ...group.terms.map((t) => t.name)]);

const groups: Group[] = [
  row([
    { name: "cohesive zone model", kind: "concept", labels: ["CZM", "cohesive zone modelling"] },
    free("S–N curve"),
  ]),
  row([{ name: "adhesive joint", kind: "concept", labels: ["bonded joint"] }]),
  out([free("bolted joint")]),
];

/** A one-word phrase and a bare word are the same search: compare the trees with that folded. */
const fold = (node: QueryNode): QueryNode =>
  node.kind === "phrase" && !/\s/.test(node.value)
    ? { ...node, kind: "term" }
    : node.kind === "and" || node.kind === "or"
      ? { ...node, items: node.items.map(fold) }
      : node.kind === "not"
        ? { ...node, item: fold(node.item) }
        : node;

test("Discover builder adds the synonyms of the vocabulary, keeps the alternatives and says NOT", () => {
  assert.equal(
    typedQuery(groups, "concepts"),
    '("cohesive zone model" OR CZM OR "cohesive zone modelling" OR "S–N curve")\nAND ("adhesive joint" OR "bonded joint")\nNOT "bolted joint"',
  );
  assert.equal(
    typedQuery(groups, "none"),
    '("cohesive zone model" OR "S–N curve")\nAND "adhesive joint"\nNOT "bolted joint"',
  );
});

test("Discover term text: a word stays bare, text with spaces is quoted, a kind sets the field", () => {
  const one = (name: string, kind: Term["kind"]): string =>
    typedQuery([row([{ name, kind }])], "none");
  assert.equal(one("mesh", "free"), "mesh");
  assert.equal(one("wave propagation", "free"), '"wave propagation"');
  assert.equal(one("mesh", "title"), "title:mesh");
  assert.equal(one("wave propagation", "abstract"), 'abstract:"wave propagation"');
  assert.equal(one("Brandt, A.", "author"), 'author:"Brandt, A."');
  assert.equal(one("AND", "free"), '"AND"');
  assert.equal(one("a:b", "free"), '"a:b"');
  // The typed query has no way to say a quote inside a phrase.
  assert.equal(one('a "quote"', "free"), '"a quote"');
  // A term searched in one field is searched as written: its synonyms stay out.
  assert.equal(
    typedQuery([row([{ name: "czm", kind: "title", labels: ["cohesive zone"] }])], "concepts"),
    "title:czm",
  );
});

const theme: Term = {
  name: "Joint fatigue",
  kind: "theme",
  members: ["adhesive joint", "fatigue"],
  labels: ["bonded joint"],
};

test("Discover a theme searches its keywords and never its own name; synonyms are added or not", () => {
  assert.equal(typedQuery([row([theme])], "none"), '("adhesive joint" OR fatigue)');
  assert.equal(
    typedQuery([row([theme])], "concepts"),
    '("adhesive joint" OR fatigue OR "bonded joint")',
  );
  // A theme with no keywords says nothing, and does not break the search.
  assert.equal(
    typedQuery(
      [row([{ name: "Empty", kind: "theme", members: [] }]), row([free("a")], "OR")],
      "none",
    ),
    "a",
  );
});

test("Discover a word of a term can be unticked, and never the last one", () => {
  const less = setWord(theme, "fatigue", false, "concepts");
  assert.deepEqual(sentBy(less, "concepts"), ["adhesive joint", "bonded joint"]);
  assert.equal(typedQuery([row([less])], "none"), '"adhesive joint"');
  assert.equal(setWord(less, "adhesive joint", false, "none"), less);
  assert.deepEqual(sentBy(setWord(less, "fatigue", true, "none"), "none"), [
    "adhesive joint",
    "fatigue",
  ]);
});

test("Discover concepts join by AND or OR, and a NOT needs the OR chain in brackets", () => {
  const abc = ["a", "b", "c"].map((name) => row([free(name)]));
  assert.equal(typedQuery(abc, "none"), "a\nAND b\nAND c");
  assert.equal(mixesJoins(abc), false);
  const flipped = flipJoin(abc, 1);
  assert.equal(typedQuery(flipped, "none"), "a\nOR b\nAND c");
  assert.equal(mixesJoins(flipped), true);
  const left = toggleNot(flipped, 2, 0);
  assert.equal(typedQuery(left, "none"), "(a\nOR b)\nNOT c");
  // Only AND: no brackets are needed.
  assert.equal(typedQuery(toggleNot(abc, 2, 0), "none"), "a\nAND b\nNOT c");
  assert.equal(flipJoin(flipJoin(abc, 1), 1)[1]?.join, "AND");
});

test("Discover rows: a new concept goes before what is left out, and nothing is changed in place", () => {
  const original = structuredClone(groups);
  const { groups: added, at } = addConcept(groups);
  assert.equal(at, 2);
  assert.deepEqual(names(addTerm(added, at, free("x"))), [
    ["AND", "cohesive zone model", "S–N curve"],
    ["AND", "adhesive joint"],
    ["AND", "x"],
    ["NOT", "bolted joint"],
  ]);
  // A search joined by OR goes on with OR.
  assert.equal(addConcept([row([free("a")]), row([free("b")], "OR")]).groups[2]?.join, "OR");
  const moved = toggleNot(groups, 1, 0);
  assert.deepEqual(names(moved), [
    ["AND", "cohesive zone model", "S–N curve"],
    ["NOT", "bolted joint", "adhesive joint"],
  ]);
  assert.deepEqual(names(toggleNot(moved, 1, 1)), [
    ["AND", "cohesive zone model", "S–N curve"],
    ["AND", "adhesive joint"],
    ["NOT", "bolted joint"],
  ]);
  assert.equal(removeTerm(groups, 2, 0).length, 2);
  // Without anything to search for there is still a concept to fill.
  assert.deepEqual(names(dropGroup(dropGroup(groups, 0), 0)), [["AND"], ["NOT", "bolted joint"]]);
  assert.deepEqual(names(addLeaveOut(BLANK)), [["AND"], ["NOT"]]);
  assert.deepEqual(groups, original);
});

test("Discover what is ticked in the vocabulary enters as one concept, one each, or is left out", () => {
  const two = [free("x"), free("y")];
  assert.deepEqual(names(take(BLANK, two, "one")), [["AND", "x", "y"]]);
  assert.deepEqual(names(take(groups.slice(1), two, "each")), [
    ["AND", "adhesive joint"],
    ["AND", "x"],
    ["AND", "y"],
    ["NOT", "bolted joint"],
  ]);
  assert.deepEqual(names(take(groups.slice(1), two, "not")), [
    ["AND", "adhesive joint"],
    ["NOT", "bolted joint", "x", "y"],
  ]);
  assert.deepEqual(names(take(BLANK, two, "not")), [["AND"], ["NOT", "x", "y"]]);
});

test("Discover a written search becomes the rows that say the same, through the server's parseQuery", () => {
  for (const text of [
    typedQuery(groups, "concepts"),
    "title:mesh AND NOT abstract:wave",
    "NOT (mesh OR wave)",
    'author:"Brandt, A." AND mesh',
    "a OR b OR c",
    "a OR (b OR c) AND d",
    "(a AND b) AND c",
    "(a OR b AND c) NOT d",
  ]) {
    const rows = fromQuery(parseQuery(text));
    assert.ok(rows, text);
    const again = typedQuery(rows, "none");
    const same = fromQuery(parseQuery(again));
    assert.deepEqual(names(same ?? []), names(rows), text);
  }
  assert.deepEqual(names(fromQuery(parseQuery("a OR b AND c")) ?? []), [
    ["AND", "a"],
    ["OR", "b"],
    ["AND", "c"],
  ]);
  const tree = parseQuery("(a OR b AND c) NOT d");
  assert.deepEqual(fold(parseQuery(typedQuery(fromQuery(tree) ?? [], "none"))), fold(tree));
  assert.equal(fromQuery(parseQuery("author:Brandt"))?.[0]?.terms[0]?.kind, "author");
});

test("Discover a search too nested for rows says so instead of changing what it means", () => {
  for (const text of ["(mesh AND wave OR x) AND flow", "a AND NOT (b AND c)", "a OR NOT b"])
    assert.equal(fromQuery(parseQuery(text)), undefined, text);
});

const vocabulary: Lookup = {
  entry: (name) =>
    name.toLowerCase() === "cohesive zone model"
      ? { name: "cohesive zone model", kind: "concept", labels: ["CZM"] }
      : name === "fatigue"
        ? { name, kind: "keyword" }
        : undefined,
  theme: (name) => (name === theme.name ? theme : undefined),
};

test("Discover a word typed by hand that is in the vocabulary is that keyword, term or theme", () => {
  assert.equal(typedTerm(" Cohesive zone model ", vocabulary).kind, "concept");
  assert.equal(typedTerm("Joint fatigue", vocabulary), theme);
  assert.deepEqual(typedTerm('"steel"', vocabulary), free("steel"));
  assert.deepEqual(
    identify({ name: "cohesive zone model", kind: "free", off: ["CZM"] }, vocabulary),
    { name: "cohesive zone model", kind: "concept", labels: ["CZM"], off: ["CZM"] },
  );
  // Searched in one field, it is the word alone.
  assert.equal(identify({ name: "fatigue", kind: "title" }, vocabulary).kind, "title");
  assert.equal(identify({ ...theme, members: ["old"] }, vocabulary).members, theme.members);
});

test("Discover suggestions forgive a typo, find a term by its variant, and stop at four", () => {
  const candidates: Candidate[] = [
    { form: "cohesive zone model", variants: ["CZM"], term: free("cohesive zone model") },
    ...Array.from({ length: 7 }, (_, i) => ({ form: `fatigue ${i}`, term: free(`fatigue ${i}`) })),
  ];
  const found = (typed: string) =>
    suggestFor(candidates, typed, { held: [], cap: SUGGESTED }).shown.map(({ form }) => form);
  assert.deepEqual(found("czm"), ["cohesive zone model"]);
  assert.equal(found("fatige").length, 4);
  assert.deepEqual(found("  "), []);
});

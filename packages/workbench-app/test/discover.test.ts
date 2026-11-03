import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuery, type QueryNode } from "../../discovery/src/query.ts";
import {
  addTerm,
  type Candidates,
  expansionCounts,
  flipJoin,
  fromQuery,
  type Group,
  removeTerm,
  suggestionsFor,
  toggleNot,
  typedQuery,
} from "../src/renderer/views/discover/query.ts";
import { matchedVariants, suggestFor } from "../src/renderer/views/library/keyword-suggest.ts";

const matcher = { suggestFor, matchedVariants };

const groups: Group[] = [
  {
    join: "AND",
    not: false,
    terms: [
      {
        name: "cohesive zone model",
        kind: "concept",
        labels: ["CZM", "cohesive zone modelling"],
        conceptId: "czm",
      },
      { name: "S–N curve", kind: "free" },
    ],
  },
  {
    join: "AND",
    not: false,
    terms: [
      { name: "adhesive joint", kind: "concept", labels: ["bonded joint"], conceptId: "joint" },
    ],
  },
  { join: "AND", not: true, terms: [{ name: "bolted joint", kind: "free" }] },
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

test("Discover builder expands approved concept labels, preserves OR groups and renders NOT", () => {
  assert.equal(
    typedQuery(groups, "concepts"),
    '("cohesive zone model" OR CZM OR "cohesive zone modelling" OR "S–N curve")\nAND ("adhesive joint" OR "bonded joint")\nNOT "bolted joint"',
  );
  assert.equal(
    typedQuery(groups, "none"),
    '("cohesive zone model" OR "S–N curve")\nAND "adhesive joint"\nNOT "bolted joint"',
  );
  assert.equal(typedQuery(groups, "normal-form"), typedQuery(groups, "none"));
});

test("Discover term text: a word stays bare, text with spaces is quoted, a kind sets the field", () => {
  const one = (name: string, kind: Group["terms"][number]["kind"]): string =>
    typedQuery([{ join: "AND", not: false, terms: [{ name, kind }] }], "none");
  assert.equal(one("mesh", "free"), "mesh");
  assert.equal(one("wave propagation", "free"), '"wave propagation"');
  assert.equal(one("mesh", "title"), "title:mesh");
  assert.equal(one("wave propagation", "abstract"), 'abstract:"wave propagation"');
  assert.equal(one("Brandt, A.", "author"), 'author:"Brandt, A."');
  assert.equal(one("AND", "free"), '"AND"');
  assert.equal(one("a:b", "free"), '"a:b"');
  assert.throws(() => one('a "quote"', "free"), /double quote/);
});

test("Discover a theme searches its keywords and never its own name", () => {
  const theme: Group[] = [
    {
      join: "AND",
      not: false,
      terms: [{ name: "Joint fatigue", kind: "theme", members: ["adhesive joint", "fatigue"] }],
    },
  ];
  for (const expansion of ["none", "normal-form", "concepts"] as const)
    assert.equal(typedQuery(theme, expansion), '("adhesive joint" OR fatigue)');
  assert.deepEqual(expansionCounts(theme, "none"), { concepts: 0, labels: 2 });
});

test("Discover groups join by AND or OR, and a NOT needs the OR chain in brackets", () => {
  const abc: Group[] = ["a", "b", "c"].map((name) => ({
    join: "AND",
    not: false,
    terms: [{ name, kind: "free" }],
  }));
  assert.equal(typedQuery(abc, "none"), "a\nAND b\nAND c");
  const flipped = flipJoin(abc, 1);
  assert.equal(typedQuery(flipped, "none"), "a\nOR b\nAND c");
  assert.deepEqual(parseQuery(typedQuery(flipped, "none")), {
    kind: "or",
    items: [
      { kind: "term", value: "a" },
      {
        kind: "and",
        items: [
          { kind: "term", value: "b" },
          { kind: "term", value: "c" },
        ],
      },
    ],
  });
  const left = toggleNot(flipped, 2, 0);
  const text = typedQuery(left, "none");
  assert.equal(text, "(a\nOR b)\nNOT c");
  assert.deepEqual(parseQuery(text), {
    kind: "and",
    items: [
      {
        kind: "or",
        items: [
          { kind: "term", value: "a" },
          { kind: "term", value: "b" },
        ],
      },
      { kind: "not", item: { kind: "term", value: "c" } },
    ],
  });
  // Only AND: no brackets are needed.
  assert.equal(typedQuery(toggleNot(abc, 2, 0), "none"), "a\nAND b\nNOT c");
  assert.equal(flipJoin(flipJoin(abc, 1), 1)[1]?.join, "AND");
});

test("Discover operations add to a group or a new group, move terms to NOT and back, and never mutate", () => {
  const original = structuredClone(groups);
  const a = addTerm(groups, { name: "x", kind: "free" });
  assert.equal(a.length, 4);
  // A new group goes before the groups that are left out.
  assert.equal(a[2]?.terms[0]?.name, "x");
  assert.equal(a[2]?.join, "AND");
  assert.equal(a[3]?.not, true);
  const b = addTerm(groups, { name: "y", kind: "free" }, 1);
  assert.deepEqual(
    b[1]?.terms.map((t) => t.name),
    ["adhesive joint", "y"],
  );
  // A target that is a NOT group, or does not exist, starts a new group instead.
  assert.equal(addTerm(groups, { name: "z", kind: "free" }, 2).length, 4);
  assert.equal(addTerm(groups, { name: "z", kind: "free" }, 9).length, 4);
  const moved = toggleNot(groups, 1, 0);
  assert.deepEqual(
    moved.map((g) => [g.not, g.terms.map((t) => t.name)]),
    [
      [false, ["cohesive zone model", "S–N curve"]],
      [true, ["bolted joint", "adhesive joint"]],
    ],
  );
  const back = toggleNot(moved, 1, 1);
  assert.deepEqual(
    back.map((g) => [g.not, g.terms.map((t) => t.name)]),
    [
      [false, ["cohesive zone model", "S–N curve"]],
      [false, ["adhesive joint"]],
      [true, ["bolted joint"]],
    ],
  );
  assert.equal(removeTerm(groups, 2, 0).length, 2);
  assert.deepEqual(groups, original);
});

test("Discover generated syntax round-trips through the server's parseQuery", () => {
  const text = typedQuery(groups, "concepts");
  const parsed = parseQuery(text);
  assert.equal(typedQuery(fromQuery(parsed), "none"), text);
  assert.deepEqual(fold(parseQuery(typedQuery(fromQuery(parsed), "none"))), fold(parsed));
});

test("Discover query loading preserves fields and nested boolean semantics", () => {
  for (const text of [
    "title:mesh AND NOT abstract:wave",
    "NOT (mesh OR wave)",
    'author:"Brandt, A." AND mesh',
  ]) {
    const tree = parseQuery(text);
    assert.deepEqual(fold(parseQuery(typedQuery(fromQuery(tree), "none"))), fold(tree));
  }
  const [only] = fromQuery(parseQuery("author:Brandt"));
  assert.equal(only?.terms[0]?.kind, "author");
});

test("Discover builder is pure, deduplicates expanded labels and refuses what it cannot show", () => {
  const original = structuredClone(groups);
  typedQuery(groups, "concepts");
  assert.deepEqual(groups, original);
  assert.throws(
    () =>
      typedQuery(
        [{ join: "AND", not: false, terms: [{ name: 'a "quote"', kind: "free" }] }],
        "concepts",
      ),
    /double quote/,
  );
  assert.throws(() => fromQuery(parseQuery("(mesh AND wave) OR flow")), /nested logic/);
  assert.equal(typedQuery([], "none"), "");
});

test("Discover expansion line counts concepts and the labels the typed query sends", () => {
  assert.deepEqual(expansionCounts(groups, "concepts"), { concepts: 2, labels: 7 });
  assert.deepEqual(expansionCounts(groups, "none"), { concepts: 2, labels: 4 });
  assert.deepEqual(expansionCounts(groups, "normal-form"), { concepts: 2, labels: 4 });
  assert.deepEqual(expansionCounts([], "concepts"), { concepts: 0, labels: 0 });
  const shared: Group[] = [
    {
      join: "AND",
      not: false,
      terms: [
        { name: "a", kind: "concept", labels: ["b"], conceptId: "1" },
        { name: "b", kind: "concept", conceptId: "2" },
      ],
    },
  ];
  assert.deepEqual(expansionCounts(shared, "concepts"), { concepts: 2, labels: 2 });
  assert.equal(typedQuery(shared, "concepts"), "(a OR b)");
});

const candidates: Candidates = {
  concept: [
    { form: "cohesive zone model", count: 38, term: true, variants: ["CZM"], conceptId: "c1" },
    { form: "fatigue crack growth", count: 14, term: true, variants: ["FCG"], conceptId: "c2" },
  ],
  keyword: [
    { form: "fatigue", count: 120 },
    { form: "delamination", count: 25 },
  ],
  theme: [{ form: "Fatigue of bonded joints", count: 3, members: ["adhesive joint", "fatigue"] }],
  author: [{ form: "Brandt, A.", count: 6 }],
};

test("Discover suggestions are grouped by kind, forgive a typo, and always end with the text as typed", () => {
  const found = suggestionsFor(candidates, "fatige", matcher);
  assert.deepEqual(
    found.groups.map((g) => g.heading),
    ["Preferred terms", "Keywords", "Themes", "As typed"],
  );
  assert.equal(found.groups[1]?.rows[0]?.label, "fatigue");
  assert.equal(found.groups[1]?.rows[0]?.count, 120);
  assert.equal(found.groups[1]?.rows[0]?.chip, "Keyword");
  const theme = found.groups[2]?.rows[0];
  assert.deepEqual(theme?.term, {
    name: "Fatigue of bonded joints",
    kind: "theme",
    members: ["adhesive joint", "fatigue"],
  });
  assert.equal(theme?.keywords, 2);
  const asTyped = found.groups[3]?.rows ?? [];
  assert.deepEqual(
    asTyped.map((r) => r.term.kind),
    ["free", "title", "abstract", "author"],
  );
  assert.ok(asTyped.every((r) => r.term.name === "fatige"));
});

test("Discover a preferred term is found by a variant and carries its labels and concept", () => {
  const found = suggestionsFor(candidates, "czm", matcher);
  const row = found.groups[0]?.rows[0];
  assert.equal(found.groups[0]?.heading, "Preferred terms");
  assert.equal(row?.label, "cohesive zone model");
  assert.deepEqual(row?.variants, ["CZM"]);
  assert.deepEqual(row?.term, {
    name: "cohesive zone model",
    kind: "concept",
    labels: ["CZM"],
    conceptId: "c1",
  });
  assert.deepEqual(suggestionsFor(candidates, "   ", matcher), { groups: [], more: 0 });
  assert.equal(
    suggestionsFor(candidates, "Brandt", matcher).groups[0]?.rows[0]?.term.kind,
    "author",
  );
});

test("Discover suggestions cap each kind and say how many more there are", () => {
  const many: Candidates = {
    ...candidates,
    keyword: Array.from({ length: 7 }, (_, i) => ({ form: `fatigue ${i}`, count: i })),
  };
  const found = suggestionsFor(many, "fatigue", matcher);
  const keywords = found.groups.find((g) => g.heading === "Keywords");
  assert.equal(keywords?.rows.length, 3);
  assert.ok(found.more >= 4);
});

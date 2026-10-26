import assert from "node:assert/strict";
import { test } from "node:test";
import { parseQuery } from "../../discovery/src/query.ts";
import { fromQuery, type Group, typedQuery } from "../src/renderer/views/discover/query.ts";

const groups: Group[] = [
  {
    not: false,
    terms: [
      { name: "cohesive zone model", labels: ["CZM", "cohesive zone modelling"], conceptId: "czm" },
      { name: "S–N curve" },
    ],
  },
  { not: false, terms: [{ name: "adhesive joint", labels: ["bonded joint"], conceptId: "joint" }] },
  { not: true, terms: [{ name: "bolted joint" }] },
];
test("Discover builder expands approved concept labels, preserves OR groups and renders NOT", () => {
  assert.equal(
    typedQuery(groups, "concepts"),
    '("cohesive zone model" OR "CZM" OR "cohesive zone modelling" OR "S–N curve")\nAND ("adhesive joint" OR "bonded joint")\nNOT "bolted joint"',
  );
  assert.equal(
    typedQuery(groups, "none"),
    '("cohesive zone model" OR "S–N curve")\nAND "adhesive joint"\nNOT "bolted joint"',
  );
  assert.equal(typedQuery(groups, "normal-form"), typedQuery(groups, "none"));
});
test("Discover generated syntax round-trips through the server's parseQuery", () => {
  const text = typedQuery(groups, "concepts");
  const parsed = parseQuery(text);
  assert.equal(typedQuery(fromQuery(parsed), "none"), text);
  assert.deepEqual(parseQuery(typedQuery(fromQuery(parsed), "none")), parsed);
});
test("Discover query loading preserves fields and nested boolean semantics", () => {
  for (const text of ["title:mesh AND NOT abstract:wave", "NOT (mesh OR wave)"]) {
    const tree = parseQuery(text);
    assert.deepEqual(parseQuery(typedQuery(fromQuery(tree), "none")), tree);
  }
});
test("Discover builder is pure, deduplicates expanded labels and quotes free terms", () => {
  const original = structuredClone(groups);
  typedQuery(groups, "concepts");
  assert.deepEqual(groups, original);
  assert.throws(
    () => typedQuery([{ not: false, terms: [{ name: 'a "quote"' }] }], "concepts"),
    /double quote/,
  );
  assert.throws(() => fromQuery(parseQuery("(mesh AND wave) OR flow")), /nested logic/);
  assert.equal(typedQuery([], "none"), "");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { chosenTerms, dashboardWorks, termsOf } from "./index.js";
import { buildTermCooccurrence } from "./networks.js";
import { networkFixture } from "./networks.test.js";

test("a term is a run of one to three words, in its normal form, that no punctuation or function word breaks", () => {
  const terms = termsOf("Finite element methods for bonded joints, and fatigue-life of joints");
  for (const term of ["finite element method", "bonded joint", "fatigue life", "joint"])
    assert.ok(terms.has(term), term);
  for (const term of ["method for bonded", "joint fatigue", "for", "life of joint"])
    assert.ok(!terms.has(term), term);
});

test("what every abstract says is not a term, but the same word inside a real term is kept", () => {
  const terms = termsOf(
    "This paper presents new results. The proposed finite element method works.",
  );
  assert.deepEqual(
    [...terms].filter((term) => /^(paper|result|new result|method)$/.test(term)),
    [],
  );
  assert.ok(terms.has("finite element method"));
  assert.ok(![...terms].some((term) => term.startsWith("proposed")));
});

test("a Spanish abstract loses its own function words", () => {
  const terms = termsOf(
    "Se calibra la vida a fatiga de las uniones adhesivas con el método de los elementos finitos en una pala.",
  );
  assert.ok(terms.has("elementos finitos"));
  assert.ok(!terms.has("la") && !terms.has("de los elementos"));
});

test("a piece of a longer term in the same works is dropped, and the limits count what they leave out", () => {
  const { terms, seen } = chosenTerms(
    new Map([
      ["S-1", new Set(["finite element", "element", "finite", "wave"])],
      ["S-2", new Set(["finite element", "element", "finite"])],
      ["S-3", new Set(["element"])],
    ]),
    2,
  );
  assert.deepEqual([...terms], ["element", "finite element"]);
  assert.equal(seen, 4);
});

test("the network links the terms that one work uses, and a dot leads to its works", () => {
  const base = networkFixture();
  const titles = ["Cohesive zone fatigue", "Cohesive zone mesh", "Mesh", "Of the and"];
  const state = {
    ...base,
    sources: base.sources.map((source, index) => ({ ...source, title: titles[index] ?? "" })),
    versions: base.versions.map((version) =>
      version.sourceId === "S-3" ? { ...version, abstract: "Fatigue of welds." } : version,
    ),
  };
  const network = buildTermCooccurrence(state, { minOccurrences: 2 });
  assert.deepEqual(
    network.items.map((item) => [item.id, item.weight]),
    [
      ["cohesive zone", 2],
      ["fatigue", 2],
      ["mesh", 2],
    ],
  );
  assert.deepEqual(
    network.links.map((link) => [link.source, link.target, link.weight]),
    [
      ["cohesive zone", "fatigue", 1],
      ["cohesive zone", "mesh", 1],
      ["fatigue", "mesh", 1],
    ],
  );
  assert.equal(network.coverage.counted, 3);
  assert.equal(network.coverage.missing, 1);
  assert.ok(network.coverage.droppedItems > 0);
  assert.deepEqual(
    dashboardWorks(state, { dimension: "term", key: "fatigue" }).rows.map((row) => row.sourceId),
    ["S-1", "S-3"],
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abstractOf, auc, aucPermutationP, components, cosine, isWeak, makeClusters, mulberry32, overMin, pairShared,
  topicTokens, tfidfSimilarity, workTokens,
} from "./coupling.mjs";

test("workTokens: DOI and title are strong, author+year only when nothing else", () => {
  assert.deepEqual(workTokens({ doi: "https://doi.org/10.1000/ABC.", title: "Wind loads on a floating platform", surname: "Lee", year: 2020 }),
    ["doi:10.1000/abc", "t:wind loads on a floating platform"]);
  assert.deepEqual(workTokens({ surname: "Le Pivert", year: 2019 }), ["ay:le pivert|2019"]);
  assert.ok(isWeak(workTokens({ surname: "Lee", year: 2020 })));
  assert.deepEqual(workTokens({ title: "Too short title" }), []);
});

test("workTokens: boilerplate titles and peer-review DOIs are not works", () => {
  assert.deepEqual(workTokens({ title: "The statements, opinions and data contained in all publications are solely those of the authors" }), []);
  assert.deepEqual(workTokens({ doi: "10.5194/wes-2020-1/v1/review2" }), []);
});

test("clusters merge a DOI-only and a title-only sighting of one work through a reference that has both", () => {
  const c = makeClusters();
  c.add(["doi:10.1/x"]);
  c.add(["t:one two three four five"]);
  assert.notEqual(c.find("doi:10.1/x"), c.find("t:one two three four five"));
  c.add(["doi:10.1/x", "t:one two three four five"]);
  assert.equal(c.find("doi:10.1/x"), c.find("t:one two three four five"));
});

test("pairShared counts distinct shared works per unordered pair", () => {
  const m = pairShared({ B: new Set(["w1", "w2"]), A: new Set(["w1", "w2", "w3"]), C: new Set(["w3"]) });
  assert.deepEqual(m.get("A|B"), ["w1", "w2"]);
  assert.deepEqual(m.get("A|C"), ["w3"]);
  assert.equal(m.has("B|C"), false);
});

test("normalisations", () => {
  assert.equal(cosine(2, 4, 1), 1);
  assert.equal(overMin(2, 4, 8), 0.5);
  assert.equal(cosine(1, 0, 3), 0);
});

test("components", () => {
  const cs = components(["a", "b", "c", "d", "e"], [["a", "b"], ["b", "c"]]);
  assert.deepEqual(cs.map((x) => x.length), [3, 1, 1]);
});

test("auc and permutation p", () => {
  assert.equal(auc([3, 4], [1, 2]), 1);
  assert.equal(auc([1], [1]), 0.5);
  assert.equal(auc([], [1]), null);
  const r = aucPermutationP([5, 6, 7, 1, 2, 3, 0, 1], [true, true, true, false, false, false, false, false], 500, mulberry32(1));
  assert.equal(r.auc, 1);
  assert.ok(r.p < 0.05);
});

test("topic baseline: shared words score higher than disjoint ones", () => {
  const docs = ["floating wind turbine mooring", "mooring line floating platform", "blade aerodynamics rotor"].map(topicTokens);
  const sim = tfidfSimilarity(docs);
  assert.ok(sim(0, 1) > sim(0, 2));
});

test("abstractOf reads TEI, JATS and Elsevier abstracts", () => {
  assert.equal(abstractOf("<teiHeader><abstract><div><p>Hello <b>wind</b></p></div></abstract></teiHeader>"), "Hello wind");
  assert.equal(abstractOf("<ce:abstract><ce:abstract-sec>Text</ce:abstract-sec></ce:abstract>"), "Text");
  assert.equal(abstractOf("<body/>"), "");
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractKeywordCandidates } from "./index.js";

type Candidate = {
  phrase: string;
  score: number;
  documents: string[];
  declared: boolean;
};
const phrases = (candidates: readonly Candidate[]) =>
  candidates.map((candidate) => candidate.phrase);
const find = (candidates: readonly Candidate[], phrase: string) =>
  candidates.find((candidate) => candidate.phrase === phrase);

describe("extractKeywordCandidates", () => {
  it("rejects stopwords and bare numbers at either edge", () => {
    assert.deepEqual(extractKeywordCandidates([{ id: "a", title: "the wind and 2024" }]), [
      { phrase: "wind", score: 1, documents: ["a"], declared: false },
    ]);
    assert.deepEqual(extractKeywordCandidates([{ id: "a", title: "42 of the ７" }]), []);
  });

  it("keeps internal stopwords but never generates more than three tokens", () => {
    const result = extractKeywordCandidates([{ id: "a", title: "control of wind turbine" }]);
    assert.deepEqual(find(result, "control of wind"), {
      phrase: "control of wind",
      score: 1.5,
      documents: ["a"],
      declared: false,
    });
    assert.ok(result.every((candidate: Candidate) => candidate.phrase.split(" ").length <= 3));
    assert.ok(!find(result, "of wind turbine"));
  });

  it("orders by length bonus, then phrase, and subsumes lower-ranked unigrams", () => {
    assert.deepEqual(extractKeywordCandidates([{ id: "a", title: "alpha beta gamma" }]), [
      { phrase: "alpha beta gamma", score: 1.5, documents: ["a"], declared: false },
      { phrase: "alpha beta", score: 1.25, documents: ["a"], declared: false },
      { phrase: "beta gamma", score: 1.25, documents: ["a"], declared: false },
    ]);
  });

  it("uses raw term frequency and smoothed corpus IDF, including empty documents", () => {
    const result = extractKeywordCandidates([
      { id: "a", title: "quartz quartz" },
      { id: "b", abstract: "opal" },
      { id: "c" },
    ]);
    const idf = Math.log(4 / 2) + 1;
    assert.deepEqual(result, [
      { phrase: "quartz", score: 2 * idf, documents: ["a"], declared: false },
      { phrase: "quartz quartz", score: idf * 1.25, documents: ["a"], declared: false },
      { phrase: "opal", score: idf, documents: ["b"], declared: false },
    ]);
  });

  it("keeps unigrams when the higher-ranked phrase has lower document frequency", () => {
    const result = extractKeywordCandidates([
      { id: "a", title: "alpha beta alpha beta" },
      { id: "b", title: "alpha" },
    ]);
    assert.ok((find(result, "alpha beta")?.score ?? 0) > (find(result, "alpha")?.score ?? 0));
    assert.deepEqual(find(result, "alpha")?.documents, ["a", "b"]);
  });

  it("uses token containment rather than substring containment for subsumption", () => {
    const result = extractKeywordCandidates([
      { id: "a", title: "art" },
      { id: "b", abstract: "particle physics" },
    ]);
    assert.ok(find(result, "art"));
  });

  it("normalizes title, abstract and declared keywords and marks only full declared forms", () => {
    const result = extractKeywordCandidates([
      { id: "a", title: "FINITE-Element Methods", abstract: "Mesh Refinement" },
      { id: "b", keywords: ["finite_element methods", "  "] },
      { id: "c", keywords: ["C++"] },
    ]);
    assert.equal(find(result, "finite element method")?.declared, true);
    assert.deepEqual(find(result, "finite element method")?.documents, ["a", "b"]);
    assert.equal(find(result, "finite element")?.declared, false);
    assert.equal(find(result, "mesh refinement")?.declared, false);
    assert.equal(find(result, "c++")?.declared, true);
    assert.ok(!find(result, ""));
  });

  it("never joins a title or abstract to a declared keyword", () => {
    for (const field of ["title", "abstract"] as const) {
      const result = extractKeywordCandidates([
        { id: "a", [field]: "elliptic problems", keywords: ["mesh"] },
      ]);
      assert.ok(!result.some((candidate) => /\bproblem mesh\b/.test(candidate.phrase)));
      assert.ok(find(result, "elliptic problem"));
      assert.equal(find(result, "mesh")?.declared, true);
    }
  });

  it("keeps declared keywords separate unless a text field supplies the phrase", () => {
    const keywords = ["finite element", "method"];
    assert.ok(!find(extractKeywordCandidates([{ id: "a", keywords }]), "finite element method"));
    for (const field of ["title", "abstract"] as const) {
      assert.deepEqual(
        find(
          extractKeywordCandidates([{ id: "a", keywords, [field]: "finite element method" }]),
          "finite element method",
        ),
        { phrase: "finite element method", score: 1.5, documents: ["a"], declared: false },
      );
    }
  });

  it("blocks sentence boundaries in titles and abstracts", () => {
    for (const field of ["title", "abstract"] as const) {
      for (const punctuation of [".", "!", "?", ";"]) {
        assert.deepEqual(
          extractKeywordCandidates([{ id: "a", [field]: `converges${punctuation} Mesh` }]),
          [
            { phrase: "converge", score: 1, documents: ["a"], declared: false },
            { phrase: "mesh", score: 1, documents: ["a"], declared: false },
          ],
        );
      }
    }
  });

  it("keeps title and abstract separate", () => {
    assert.deepEqual(extractKeywordCandidates([{ id: "a", title: "elliptic", abstract: "mesh" }]), [
      { phrase: "elliptic", score: 1, documents: ["a"], declared: false },
      { phrase: "mesh", score: 1, documents: ["a"], declared: false },
    ]);
  });

  it("counts occurrences across segments but counts each document only once", () => {
    const result = extractKeywordCandidates(
      [
        {
          id: "b",
          title: "finite element. finite element",
          abstract: "finite element! finite element;",
          keywords: ["finite element", "finite element"],
        },
        { id: "a", title: "finite element" },
      ],
      { minDocuments: 2 },
    );
    assert.deepEqual(result, [
      { phrase: "finite element", score: 7 * 1.25, documents: ["a", "b"], declared: true },
    ]);
  });

  it("is pure and deterministic under shuffled input, with sorted unique document ids", () => {
    const documents = [
      { id: "z", title: "alpha beta alpha beta", keywords: ["Alpha Beta"] },
      { id: "a", abstract: "alpha beta gamma" },
      { id: "m", title: "gamma alpha beta" },
    ];
    const before = structuredClone(documents);
    const result = extractKeywordCandidates(documents);
    assert.deepEqual(
      extractKeywordCandidates([...documents.slice(2), ...documents.slice(0, 2)]),
      result,
    );
    assert.deepEqual(documents, before);
    assert.deepEqual(find(result, "alpha beta")?.documents, ["a", "m", "z"]);
  });

  it("defaults to 30 candidates, honors explicit limits, and caps requests at 200", () => {
    const documents = Array.from({ length: 250 }, (_, index) => ({
      id: `d-${index}`,
      title: `term${String(index).padStart(3, "0")}`,
    }));
    const capped = extractKeywordCandidates(documents, { maxCandidates: 1000 });
    assert.equal(capped.length, 200);
    assert.deepEqual(
      phrases(capped),
      documents.slice(0, 200).map((document) => document.title),
    );
    assert.deepEqual(extractKeywordCandidates(documents), capped.slice(0, 30));
    assert.deepEqual(extractKeywordCandidates(documents, { maxCandidates: 2 }), capped.slice(0, 2));
    assert.deepEqual(extractKeywordCandidates(documents, { maxCandidates: 0 }), []);
  });

  it("filters by document frequency, not repeated occurrences", () => {
    const documents = [
      { id: "b", title: "quartz quartz quartz" },
      { id: "a", title: "quartz opal" },
    ];
    assert.deepEqual(extractKeywordCandidates(documents, { minDocuments: 2 }), [
      { phrase: "quartz", score: 4, documents: ["a", "b"], declared: false },
    ]);
    assert.deepEqual(extractKeywordCandidates(documents, { minDocuments: 3 }), []);
  });

  it("returns no candidates for an empty corpus or documents without meaningful text", () => {
    assert.deepEqual(extractKeywordCandidates([]), []);
    assert.deepEqual(extractKeywordCandidates([{ id: "a" }, { id: "b", title: " - " }]), []);
  });

  it("accepts a document with only a title", () => {
    assert.deepEqual(extractKeywordCandidates([{ id: "title-only", title: "Turbines" }]), [
      { phrase: "turbine", score: 1, documents: ["title-only"], declared: false },
    ]);
  });
});

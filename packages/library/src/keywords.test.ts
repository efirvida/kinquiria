import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ConceptRecord,
  findKeywordLabels,
  groupKeywordLabels,
  LIBRARY_RECORD_VERSION,
  normalizeKeyword,
  printedKeywords,
} from "./index.js";

describe("normalizeKeyword", () => {
  it("joins case, hyphen, underscore, slash and spacing variants", () => {
    const forms = [
      "finite element method",
      "Finite-Element Method",
      "finite_element  method",
      "FINITE–ELEMENT METHOD",
    ];
    for (const form of forms) assert.equal(normalizeKeyword(form), "finite element method", form);
  });

  it("joins singular and plural, including -ies, but leaves words that merely end in s", () => {
    assert.equal(normalizeKeyword("finite element methods"), "finite element method");
    assert.equal(normalizeKeyword("Studies"), "study");
    for (const word of [
      "analysis",
      "mass",
      "status",
      "physics",
      "mathematics",
      "series",
      "species",
      "gas",
    ]) {
      assert.equal(normalizeKeyword(word), word, word);
    }
  });

  it("does not join an acronym with its expansion: that is a synonym, not a normal form", () => {
    assert.notEqual(normalizeKeyword("FEM"), normalizeKeyword("finite element method"));
  });

  it("keeps characters that carry meaning and folds compatibility forms", () => {
    assert.equal(normalizeKeyword("C++"), "c++");
    assert.equal(normalizeKeyword("C#"), "c#");
    assert.equal(normalizeKeyword("ﬁnite element"), "finite element");
    assert.notEqual(
      normalizeKeyword("Schrödinger equation"),
      normalizeKeyword("Schrodinger equation"),
    );
  });

  it("strips surrounding punctuation and returns an empty form for nothing", () => {
    assert.equal(normalizeKeyword("  (mesh refinement);  "), "mesh refinement");
    assert.equal(normalizeKeyword(" - "), "");
  });
});

const label = (id: string, text: string) => ({ id, label: text });

describe("groupKeywordLabels", () => {
  const labels = [
    label("K-1", "FEM"),
    label("K-2", "Finite-Element Method"),
    label("K-3", "finite element method"),
    label("K-4", "finite element methods"),
    label("K-5", "mesh"),
    label("K-6", "  "),
  ];
  const groups = groupKeywordLabels(labels);

  it("groups labels sharing a normal form and keeps every original spelling", () => {
    const fe = groups.find((g) => g.normalForm === "finite element method");
    assert.deepEqual(fe?.labelIds, ["K-2", "K-3", "K-4"]);
    assert.deepEqual(fe?.variants, [
      "Finite-Element Method",
      "finite element method",
      "finite element methods",
    ]);
  });

  it("leaves FEM alone, drops empty labels, and is sorted by normal form", () => {
    assert.deepEqual(
      groups.map((g) => g.normalForm),
      ["fem", "finite element method", "mesh"],
    );
  });

  it("is independent of input order", () => {
    assert.deepEqual(groupKeywordLabels([...labels].reverse()), groups);
  });
});

describe("findKeywordLabels", () => {
  const labels = [
    label("K-1", "FEM"),
    label("K-2", "Finite-Element Method"),
    label("K-3", "finite element methods"),
  ];
  const concept: ConceptRecord = {
    recordVersion: LIBRARY_RECORD_VERSION,
    id: "CON-1",
    preferredLabel: "finite element method",
    equivalences: [
      { labelId: "K-1", kind: "explicit", approvedBy: "owner" },
      { labelId: "K-2", kind: "explicit", approvedBy: "owner" },
    ],
    provenance: { importId: "IMP-1", origin: "test" },
  };

  it("declares which expansion it used and never expands unasked", () => {
    const exact = findKeywordLabels(labels, "fem", { expansion: "none" });
    assert.deepEqual(exact, { labelIds: ["K-1"], expansion: "none" });
  });

  it("expands by normal form only when asked", () => {
    const result = findKeywordLabels(labels, "finite element method", { expansion: "normal-form" });
    assert.deepEqual(result, { labelIds: ["K-2", "K-3"], expansion: "normal-form" });
  });

  it("adds approved concept equivalents, so FEM is found through a recorded binding", () => {
    const result = findKeywordLabels(labels, "finite element method", {
      expansion: "concepts",
      concepts: [concept],
    });
    assert.deepEqual(result, { labelIds: ["K-1", "K-2", "K-3"], expansion: "concepts" });
  });

  it("refuses to expand through concepts without any being supplied", () => {
    assert.throws(
      () => findKeywordLabels(labels, "fem", { expansion: "concepts" }),
      /concepts are required/,
    );
  });
});

it("the name shown for a normal form is the spelling most sources print, never the form itself", () => {
  const labels = [
    { id: "K-1", label: "Meshes" },
    { id: "K-2", label: "meshes" },
    { id: "K-3", label: "S-N curve" },
  ];
  const sources = [["K-1"], ["K-2"], ["K-2", "K-3"]].map((keywordLabels) => ({ keywordLabels }));
  const names = printedKeywords(labels, sources);
  assert.equal(names.get(normalizeKeyword("meshes")), "meshes");
  assert.equal(names.get(normalizeKeyword("S-N curve")), "S-N curve");
  assert.equal(
    printedKeywords(labels, []).get(normalizeKeyword("meshes")),
    "Meshes",
    "none printed: the first in order",
  );
});

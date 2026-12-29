import assert from "node:assert/strict";
import { test } from "node:test";
import { plainWords } from "../src/renderer/ui/plain-words.ts";
import {
  currentTerm,
  dedupeTerms,
  insertSuggestion,
  matchedVariants,
  type Suggestable,
  suggestFor,
} from "../src/renderer/views/library/keyword-suggest.ts";

/* keyword-suggest.js (docs/design/mockups) and keyword-suggest.ts share these rules: the current term is the text
   between separators around the caret; matches are prefix first, then substring, on the normalized form. */

const items: Suggestable[] = [
  { form: "finite element method", count: 12, term: true, variants: ["FEM", "finite elements"] },
  { form: "Finance", count: 3 },
  { form: "wind", count: 5 },
  { form: "cohesive zone model", count: 2 },
  { form: "refinement", count: 4 },
];

test("plainWords folds case, accents, dashes and spaces", () => {
  assert.equal(plainWords("  Éléments-Finis  "), "elements finis");
  assert.equal(plainWords("A   B"), "a b");
});

test("currentTerm is the text after the last separator, and honours ; and the caret", () => {
  assert.deepEqual(currentTerm("wind, fin", 9), { start: 5, end: 9, term: "fin" });
  assert.deepEqual(currentTerm("wind; fin", 9), { start: 5, end: 9, term: "fin" });
  assert.equal(currentTerm("wind, ", 6).term, "");
  // caret in the middle of the first term: the term runs to the next separator
  assert.deepEqual(currentTerm("fin, wind", 2), { start: 0, end: 3, term: "fin" });
});

test("suggestFor: prefix before substring, variants match, held terms are left out", () => {
  const found = suggestFor(items, "fin", { held: [] });
  assert.deepEqual(
    found.shown.map((item) => item.form),
    ["finite element method", "Finance", "refinement"],
  );
  assert.equal(found.more, 0);
  assert.deepEqual(
    suggestFor(items, "fem", { held: [] }).shown.map((item) => item.form),
    ["finite element method"],
  );
  assert.deepEqual(
    suggestFor(items, "fin", { held: ["finance"] }).shown.map((item) => item.form),
    ["finite element method", "refinement"],
  );
});

test("suggestFor: nothing typed or nothing matching gives no suggestions; the list is capped with a count of the rest", () => {
  assert.deepEqual(suggestFor(items, "  ", { held: [] }), { shown: [], more: 0 });
  assert.deepEqual(suggestFor(items, "weld", { held: [] }), { shown: [], more: 0 });
  const many = Array.from({ length: 11 }, (_, index) => ({
    form: `stress ${index}`,
    count: index,
  }));
  const capped = suggestFor(many, "stress", { held: [] });
  assert.equal(capped.shown.length, 8);
  assert.equal(capped.more, 3);
});

test("insertSuggestion replaces only the current term and moves the caret after it", () => {
  assert.deepEqual(insertSuggestion("wind, fin", 9, "finite element method"), {
    text: "wind, finite element method, ",
    caret: 29,
  });
  assert.deepEqual(insertSuggestion("fin, wind", 2, "Finance"), {
    text: "Finance, wind",
    caret: 7,
  });
});

test("insertSuggestion does not add a term the field already holds", () => {
  assert.deepEqual(insertSuggestion("Finance, fin", 12, "finance"), {
    text: "Finance, ",
    caret: 9,
  });
});

test("dedupeTerms keeps the first of equal terms and every typed term as typed", () => {
  assert.equal(dedupeTerms("FEM, new term, fem, New-Term; wind"), "FEM, new term, wind");
  assert.equal(dedupeTerms("only one"), "only one");
  assert.equal(dedupeTerms(""), "");
});

/* Fuzzy matching: after prefix, substring and variant substring come the words of the typed text as prefixes in any
   order, then a typo-tolerant match (edit distance over the form, its words and its variants). Short terms are exact. */
test("suggestFor: a typo still finds the keyword, and exact matches stay first", () => {
  const found = (typed: string) =>
    suggestFor(items, typed, { held: [] }).shown.map((item) => item.form);
  assert.deepEqual(found("windd"), ["wind"]);
  assert.deepEqual(found("cohesiv zone"), ["cohesive zone model"]);
  assert.deepEqual(found("finite elemnt"), ["finite element method"]);
  // transposed letters count as one edit
  assert.deepEqual(found("widn"), ["wind"]);
  // the exact tiers keep their order: prefix, then substring, then the fuzzy tier; two edits are too many for 5 letters
  assert.deepEqual(found("finit"), ["finite element method"]);
  assert.deepEqual(found("fina"), ["Finance", "finite element method"]);
});

test("suggestFor: the words of the typed text match in any order", () => {
  const found = (typed: string) =>
    suggestFor(items, typed, { held: [] }).shown.map((item) => item.form);
  assert.deepEqual(found("zone cohesive"), ["cohesive zone model"]);
  assert.deepEqual(found("method finite"), ["finite element method"]);
});

test("suggestFor: a variant is matched with a typo too, and short terms are never fuzzy", () => {
  const found = (typed: string) =>
    suggestFor(items, typed, { held: [] }).shown.map((item) => item.form);
  assert.deepEqual(found("finite elemnts"), ["finite element method"]);
  // two mistakes at once, one of them a missing letter in the middle
  assert.deepEqual(found("finte elemnt"), ["finite element method"]);
  assert.deepEqual(found("fen"), []);
  assert.deepEqual(found("xyzzy"), []);
});

/* Each suggestion also says which variants matched what was typed, the closest first, so a person sees why a term was offered. */
test("matchedVariants: the variants that match, the closest first, at most two", () => {
  const term: Suggestable = {
    form: "finite element method",
    term: true,
    variants: ["FEM", "finite elements", "finite-element analysis", "element method"],
  };
  // exact start first, then the others by how close they are
  assert.deepEqual(matchedVariants(term, "finite el"), [
    "finite elements",
    "finite-element analysis",
  ]);
  // a typo still matches, and a variant that does not match is not listed
  assert.deepEqual(matchedVariants(term, "finte elemnt"), [
    "finite elements",
    "finite-element analysis",
  ]);
  assert.deepEqual(matchedVariants(term, "fem"), ["FEM"]);
  assert.deepEqual(matchedVariants(term, "wind"), []);
});

test("matchedVariants: a keyword with no variants has none, and the form itself is never listed", () => {
  assert.deepEqual(matchedVariants({ form: "wind", count: 5 }, "win"), []);
  assert.deepEqual(matchedVariants({ form: "FEM", variants: ["FEM", "fem"] }, "fem"), []);
});

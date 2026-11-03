import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addedKeywords,
  applySelection,
  cleanSelection,
  planEdit,
  refusalFrom,
  SELECTION_FIELDS,
  selectionLabel,
} from "../src/renderer/views/library/library-edit.ts";
import { editsFrom } from "../src/renderer/views/library/library-import.ts";
import { inboxIdOf } from "../src/renderer/views/reader/target.ts";

/*
 * The metadata editor inline in the reader's Reference tab (T87, docs/design/mockups/reader.html): the passage of the PDF
 * the person selected goes into a field; a waiting document is named by the reader path `inbox:<id>`.
 */

test("a selection of the PDF is one line of single spaces", () => {
  assert.equal(
    cleanSelection("  A stiffness-degradation\n  model for glass-fibre\tjoints \n"),
    "A stiffness-degradation model for glass-fibre joints",
  );
  assert.equal(cleanSelection(" \n "), "");
});

test("the selection replaces a single-value field", () => {
  for (const field of ["title", "authors", "year", "venue", "doi"] as const)
    assert.equal(applySelection(field, "old value", "New value"), "New value", field);
});

test("the selection is added to the abstract and to the keywords, never over them", () => {
  assert.equal(applySelection("abstract", "", "First sentence."), "First sentence.");
  assert.equal(
    applySelection("abstract", "First sentence.", "Second sentence."),
    "First sentence. Second sentence.",
  );
  assert.equal(applySelection("keywords", "", "fatigue"), "fatigue");
  assert.equal(
    applySelection("keywords", "fatigue", "adhesive joints"),
    "fatigue, adhesive joints",
  );
});

test("a selection that is empty changes nothing", () => {
  assert.equal(applySelection("title", "keep", ""), "keep");
  assert.equal(applySelection("abstract", "keep", "   "), "keep");
});

test("the fields that take the selection and the names of their buttons", () => {
  assert.deepEqual(
    [...SELECTION_FIELDS],
    ["title", "authors", "year", "venue", "doi", "abstract", "keywords"],
  );
  assert.equal(selectionLabel("Title"), "Use the selected text as Title");
});

test("a keyword typed from the selection is added once to the ones the reference has", () => {
  const text = applySelection("keywords", "", "fatigue; Glass fibre");
  assert.deepEqual(addedKeywords(["fatigue"], text), ["Glass fibre"]);
});

test("a field changed from the selection is the only one sent", () => {
  const loaded = {
    title: "",
    authors: "",
    year: "2019",
    venue: "",
    doi: "",
    issn: "",
    isbn: "",
    url: "",
    abstract: "",
    keywords: "",
    volume: "",
    pages: "",
    publisher: "",
    type: "unknown",
  } as const;
  const current = {
    ...loaded,
    title: applySelection("title", loaded.title, " A  stiffness model\n"),
    volume: "218",
  };
  const plan = planEdit(loaded, current, new Set(), []);
  assert.deepEqual(plan.fields, { title: "A stiffness model", volume: "218" });
  assert.deepEqual(plan.clear, []);
  assert.deepEqual(editsFrom(loaded, current), { title: "A stiffness model", volume: "218" });
});

test("a refusal reads in words as the dialog says it", () => {
  const duplicate = refusalFrom(
    "duplicate",
    "DOI 10.5555/thesis.1 already belongs to Thesis as thesis:S-0001",
  );
  assert.equal(duplicate.kind, "duplicate");
  assert.equal(refusalFrom("other", "The library is read-only").kind, "other");
});

test("the reader path of a waiting document names it", () => {
  assert.equal(inboxIdOf({ path: "inbox:D-0007" }), "D-0007");
  assert.equal(inboxIdOf({ path: "papers/okonkwo-2019.pdf" }), undefined);
  assert.equal(inboxIdOf({ ref: "thesis:S-0001" }), undefined);
  assert.equal(inboxIdOf(undefined), undefined);
});

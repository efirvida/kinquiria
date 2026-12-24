import assert from "node:assert/strict";
import { test } from "node:test";
import { HREF, noteHref } from "../src/renderer/route.ts";
import { provenanceIndex } from "../src/renderer/views/library/keyword-group-list.ts";
import {
  bulkLabel,
  cellTitle,
  dockStateText,
  dockToggle,
  keywordItem,
  mergeStates,
  type ProjectItem,
  type ProjectState,
  placeAddress,
  planChange,
  singleItem,
} from "../src/renderer/views/library/project-selection.ts";

const none: ProjectState = { selected: false, cited: [] };
const picked: ProjectState = { selected: true, cited: [] };
const note = { kind: "note", label: "spectrum-loading-hypotheses", path: "notes/spectrum.md" };
const theme = { kind: "theme", label: "Variable-amplitude loading", path: "taxonomy" };
const cited: ProjectState = { selected: false, cited: [note, theme] };
const item = (name: string, state: ProjectState, libraryId = "thesis"): ProjectItem =>
  singleItem(name, { libraryId, kind: "keyword", id: name }, state);

test("a keyword held by two libraries is selected if either selects it and lists each place once", () => {
  const merged = mergeStates([
    picked,
    { selected: false, cited: [note] },
    { selected: false, cited: [note, theme] },
    undefined,
  ]);
  assert.equal(merged.selected, true);
  assert.deepEqual(merged.cited, [note, theme]);
  const row = keywordItem("fem", "fem", [
    { libraryId: "a", inProject: picked },
    { libraryId: "b" },
  ]);
  assert.deepEqual(row.refs, [
    { libraryId: "a", kind: "keyword", id: "fem" },
    { libraryId: "b", kind: "keyword", id: "fem" },
  ]);
  assert.equal(row.state.selected, true);
});

test("the dock says what the project holds and what its button does", () => {
  assert.equal(dockStateText(none), "Not in this project");
  assert.equal(dockStateText(picked), "Selected by you");
  assert.equal(dockStateText({ selected: false, cited: [note] }), "Cited in 1 place");
  assert.equal(
    dockStateText({ selected: true, cited: [note, theme] }),
    "Selected, and cited in 2 places",
  );
  assert.deepEqual(dockToggle(none), {
    action: "add",
    label: "Add",
    title: "Add it to this project.",
  });
  assert.equal(dockToggle(cited).action, "add");
  assert.match(dockToggle(cited).title, /stays in the project/);
  assert.equal(dockToggle({ selected: true, cited: [note] }).label, "Remove");
});

test("the Project cell names where a cited keyword is cited", () => {
  assert.equal(
    cellTitle(cited),
    "In this project: cited in note spectrum-loading-hypotheses, theme Variable-amplitude loading. Remove the citations to take it out.",
  );
  assert.equal(cellTitle(picked), "Selected for this project. Click to remove.");
  assert.match(cellTitle({ selected: true, cited: [note] }), /^Selected, and cited in note /);
  assert.equal(cellTitle(none), "Add to this project.");
});

test("several rows are added when any is not in the project, else the selected ones are removed", () => {
  const rows = [item("a", none), item("b", picked), item("c", cited)];
  const add = planChange(rows);
  assert.equal(add?.action, "add");
  assert.deepEqual(
    add?.refs.map((ref) => ref.id),
    ["a", "b", "c"],
  );
  assert.equal(bulkLabel(rows), "Add 1 to project");
  const remove = planChange([item("b", picked), item("c", cited)]);
  assert.equal(remove?.action, "remove");
  assert.deepEqual(
    remove?.refs.map((ref) => ref.id),
    ["b"],
  );
  assert.equal(bulkLabel([item("b", picked), item("c", cited)]), "Remove 2 from project");
  // Only cited rows: nothing to remove while they are cited.
  assert.equal(planChange([item("c", cited)]), undefined);
  assert.equal(planChange([]), undefined);
});

test("a row whose library is unknown has no ref to write", () => {
  assert.deepEqual(singleItem("term", undefined, undefined), {
    name: "term",
    refs: [],
    state: none,
  });
  assert.equal(planChange([singleItem("term", undefined, none)]), undefined);
});

test("citations link to the view that holds the place", () => {
  assert.equal(placeAddress(note), noteHref(note.path));
  assert.equal(placeAddress(theme), HREF.taxonomy);
  assert.equal(placeAddress({ kind: "manuscript", label: "x", path: "x.tex" }), HREF.manuscript);
  assert.equal(placeAddress({ kind: "saved-search", label: "x", path: "x" }), HREF.discover);
});

test("the provenance index keeps every library that holds a keyword and what the project says of each", () => {
  const row = (libraryId: string, inProject: ProjectState) => ({
    normalForm: "fem",
    libraryId,
    inProject,
    documentCount: 1,
    extracted: 1,
    inferred: 0,
    manual: 0,
    forms: [],
    assertions: [],
  });
  const merged = provenanceIndex([row("a", picked), row("b", none)]).get("fem");
  assert.equal(merged?.documentCount, 2);
  assert.deepEqual(merged?.libraries, [
    { libraryId: "a", inProject: picked },
    { libraryId: "b", inProject: none },
  ]);
});

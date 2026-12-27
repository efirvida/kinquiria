import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildKeywordIndex,
  type ConceptView,
  conceptByForm,
  conceptTotals,
  mostFrequentLabel,
  unboundGroups,
} from "../src/renderer/views/library/keyword-index.ts";
import type { SourceRow } from "../src/renderer/views/library/types.ts";

const row = (ref: string, keywords: string[]) =>
  ({ qualifiedRef: ref, keywords }) as unknown as SourceRow;
const index = buildKeywordIndex([
  row("l:1", ["IEA 15 MW reference turbine", "wind"]),
  row("l:2", ["IEA 15 MW reference turbine"]),
  row("l:3", ["IEA 15 MW reference wind turbine", "IEA 15 MW Reference Turbine"]),
]);
const concept: ConceptView = {
  id: "c1",
  preferredLabel: "IEA 15 MW",
  createdBy: "human:e",
  createdTs: "2026-10-28T10:00:00Z",
  history: [],
  forms: ["iea 15 mw reference turbine", "iea 15 mw reference wind turbine"],
};

test("every normal form of a concept finds its concept", () => {
  const lookup = conceptByForm([concept]);
  assert.equal(lookup.get("iea 15 mw reference turbine"), concept);
  assert.equal(lookup.get("iea 15 mw reference wind turbine"), concept);
  assert.equal(lookup.get("wind"), undefined);
});

test("the Unbound filter keeps only groups no concept holds", () => {
  const unbound = unboundGroups(index.groups, conceptByForm([concept]));
  assert.deepEqual(
    unbound.map((group) => group.normalForm),
    ["wind"],
  );
  assert.equal(unboundGroups(index.groups, conceptByForm([])).length, 3);
});

test("a concept totals its groups, labels and sources, each source once", () => {
  const totals = conceptTotals(concept, index.groups);
  assert.equal(totals.groups.length, 2);
  assert.equal(totals.labelCount, 3);
  assert.equal(totals.sourceCount, 3);
});

test("a concept form missing from the index is ignored in the totals", () => {
  const totals = conceptTotals({ ...concept, forms: [...concept.forms, "gone"] }, index.groups);
  assert.equal(totals.groups.length, 2);
});

test("the default concept name is the most frequently printed label", () => {
  const both = index.groups.filter((group) => group.normalForm.startsWith("iea"));
  assert.equal(mostFrequentLabel(both), "IEA 15 MW reference turbine");
  assert.equal(mostFrequentLabel([]), "");
});

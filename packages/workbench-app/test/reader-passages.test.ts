import assert from "node:assert/strict";
import { test } from "node:test";
import type { Placement } from "@kinquiria/library/annotations";
import {
  isWhole,
  objectGroups,
  passagesOf,
  placesCount,
} from "../src/renderer/views/reader/passages.ts";
import type { Annotation, DetectedObject } from "../src/renderer/views/reader/types.ts";

const made = (
  id: string,
  page: number,
  quote: string | undefined,
  more: Partial<Annotation> = {},
): Annotation => ({
  id,
  kind: "note",
  author: "person",
  created: "",
  updated: "",
  text: id,
  notePath: `notes/${id}.md`,
  current: true,
  anchor: {
    asset: "sha256:a",
    page,
    rects: quote === undefined ? [] : [[10, page * 10, 50, 10]],
    selectors:
      quote === undefined
        ? []
        : [{ type: "TextQuoteSelector", exact: quote, prefix: "", suffix: "" }],
  } as unknown as Annotation["anchor"],
  ...more,
});

test("what the agent noted on the person's passage goes with it, and stands alone elsewhere", () => {
  const items = [
    made("mine", 3, "ratio 1.38"),
    made("theirs", 3, "ratio 1.38", { author: "agent" }),
    made("other", 5, "stiffness", { author: "agent" }),
  ];
  assert.deepEqual(
    passagesOf(items, new Map()).map(({ item, also }) => [item.id, also?.id]),
    [
      ["mine", "theirs"],
      ["other", undefined],
    ],
  );
});

test("what needs a person comes first, then the whole source, then the pages", () => {
  const items = [
    made("p1", 1, "one"),
    made("moved", 2, "two"),
    made("lost", 6, "six"),
    made("whole", 1, undefined),
    made("doubt", 4, "four"),
  ];
  const placements = new Map<string, Placement>([
    ["moved", { state: "moved", page: 3, samePage: false }],
    ["lost", { state: "unresolved" }],
    ["doubt", { state: "needs-review", page: 4, reason: "found-more-than-once", matches: 2 }],
  ]);
  assert.deepEqual(
    passagesOf(items, placements).map(({ item }) => item.id),
    ["lost", "doubt", "moved", "whole", "p1"],
  );
  assert.deepEqual(placesCount(placements), { lost: 1, review: 1, moved: 1 });
  assert.equal(isWhole(items[3] as Annotation), true);
});

test("the outline ends with the figures and the tables, by page", () => {
  const object = (page: number, kind: DetectedObject["kind"]): DetectedObject => ({
    page,
    kind,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  const groups = objectGroups([[object(4, "table")], [object(2, "figure"), object(1, "formula")]]);
  assert.deepEqual([groups.figures.length, groups.tables.map(({ page }) => page)], [1, [4]]);
});

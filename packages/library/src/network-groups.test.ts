import assert from "node:assert/strict";
import { test } from "node:test";
import { groupByLinks } from "./network-groups.js";

const link = (source: string, target: string, weight = 1) => ({ source, target, weight });

test("two sets of linked items make two groups, and an item with no link has its own", () => {
  const groups = groupByLinks(
    ["a", "b", "c", "d", "e", "f", "alone"],
    [
      link("a", "b"),
      link("b", "c"),
      link("a", "c"),
      link("d", "e"),
      link("e", "f"),
      link("d", "f"),
      link("c", "d", 0.2),
    ],
  );
  assert.equal(groups.get("a"), groups.get("c"));
  assert.equal(groups.get("d"), groups.get("f"));
  assert.notEqual(groups.get("a"), groups.get("d"));
  assert.equal(new Set(groups.values()).size, 3);
  assert.equal(groups.get("a"), 1);
});

test("links to unknown items and to the item itself are left out, and no items give no groups", () => {
  assert.deepEqual([...groupByLinks(["a"], [link("a", "a"), link("a", "gone")])], [["a", 1]]);
  assert.equal(groupByLinks([], []).size, 0);
});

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

/** Zachary's karate club (1977): 34 people, 78 friendships. The best modularity known is 0.4198, in four groups. */
const KARATE =
  "1-2 1-3 1-4 1-5 1-6 1-7 1-8 1-9 1-11 1-12 1-13 1-14 1-18 1-20 1-22 1-32 2-3 2-4 2-8 2-14 2-18 2-20 2-22 2-31 3-4 3-8 3-9 3-10 3-14 3-28 3-29 3-33 4-8 4-13 4-14 5-7 5-11 6-7 6-11 6-17 7-17 9-31 9-33 9-34 10-34 14-34 15-33 15-34 16-33 16-34 19-33 19-34 20-34 21-33 21-34 23-33 23-34 24-26 24-28 24-30 24-33 24-34 25-26 25-28 25-32 26-32 27-30 27-34 28-34 29-32 29-34 30-33 30-34 31-33 31-34 32-33 32-34 33-34"
    .split(" ")
    .map((pair) => pair.split("-") as [string, string])
    .map(([a, b]) => link(a, b));
const PEOPLE = Array.from({ length: 34 }, (_, index) => String(index + 1));

function modularity(groups: ReadonlyMap<string, number>, links: typeof KARATE): number {
  const total = 2 * links.length;
  const strength = new Map<number, number>();
  let inside = 0;
  for (const { source, target } of links) {
    const [a, b] = [groups.get(source) ?? 0, groups.get(target) ?? 0];
    if (a === b) inside += 2;
    for (const group of [a, b]) strength.set(group, (strength.get(group) ?? 0) + 1);
  }
  return inside / total - [...strength.values()].reduce((sum, s) => sum + (s / total) ** 2, 0);
}

test("the karate club is split nearly as well as is known to be possible, with any seed", () => {
  assert.equal(KARATE.length, 78);
  for (const seed of [1, 2, 3, 4, 5]) {
    const groups = groupByLinks(PEOPLE, KARATE, { seed });
    const quality = modularity(groups, KARATE);
    assert.ok(quality > 0.38 && quality < 0.42, `${seed}: ${quality}`);
    assert.notEqual(groups.get("1"), groups.get("34"));
  }
});

test("the same seed gives the same groups whatever the order of items and links", () => {
  const sets = (groups: ReadonlyMap<string, number>) =>
    PEOPLE.map((id) => PEOPLE.filter((other) => groups.get(other) === groups.get(id)).join());
  const once = sets(groupByLinks(PEOPLE, KARATE, { seed: 7 }));
  assert.deepEqual(sets(groupByLinks(PEOPLE, KARATE, { seed: 7 })), once);
  const turned = [...KARATE].reverse().map((l) => link(l.target, l.source));
  assert.deepEqual(sets(groupByLinks([...PEOPLE].reverse(), turned, { seed: 7 })), once);
});

test("a ring of eight cliques gives eight groups", () => {
  const ids = Array.from({ length: 40 }, (_, index) => `n${String(index).padStart(2, "0")}`);
  const links = ids.flatMap((id, index) => {
    const clique = Math.floor(index / 5);
    const inside = ids.slice(index + 1, (clique + 1) * 5).map((other) => link(id, other));
    return index % 5 === 0 ? [...inside, link(id, ids[(index + 9) % 40] as string)] : inside;
  });
  const groups = groupByLinks(ids, links);
  assert.equal(new Set(groups.values()).size, 8);
  ids.forEach((id, index) => {
    assert.equal(groups.get(id), Math.floor(index / 5) + 1);
  });
});

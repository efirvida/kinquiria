import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aside,
  besides,
  closed,
  goTo,
  groupOf,
  type Layout,
  ONE_GROUP,
  onlyThese,
  opened,
  openIn,
  readLayout,
  renamed,
} from "../src/renderer/views/files/file-groups.ts";

const open = (...paths: string[]) => paths.reduce(opened, ONE_GROUP);
const drawn = (layout: Layout) =>
  layout.groups.map(
    ({ id, tabs, active }) =>
      `${id === layout.current ? ">" : ""}${tabs.map((tab) => (tab === active ? `[${tab}]` : tab)).join(" ")}`,
  );

describe("two files side by side", () => {
  it("opens a file in the group the person is in, once", () => {
    assert.deepEqual(drawn(open("a", "b", "a")), [">[a] b"]);
  });

  it("opens to the side in a second group and goes there; the first keeps its file", () => {
    const two = aside(open("a", "b"), "c");
    assert.deepEqual(drawn(two), ["a [b]", ">[c]"]);
    // From the second group, the side is the first one: there are never three.
    assert.deepEqual(drawn(aside(two, "d")), [">a b [d]", "[c]"]);
  });

  it("the same file can be on both sides", () => {
    const two = aside(open("a"), "a", true);
    assert.deepEqual(drawn(two), ["[a]", ">[a]"]);
    assert.equal(two.down, true);
    assert.deepEqual(openIn(two), ["a"]);
    assert.deepEqual(drawn(closed(two, "two", "a")), [">[a]"]);
  });

  it("shows a passage on the other side when it, or the manuscript it is of, is open there", () => {
    // The person reads the check of `main`, and `main` is beside it.
    const two = goTo(aside(open("check"), "main"), "one");
    assert.deepEqual(drawn(besides(two, "main", "main")), ["[check]", ">[main]"]);
    assert.deepEqual(drawn(besides(two, "methods", "main")), ["[check]", ">main [methods]"]);
    // Something else is beside it, or nothing: the passage opens where the person is.
    const other = goTo(aside(open("check"), "data"), "one");
    assert.deepEqual(drawn(besides(other, "main", "main")), [">check [main]", "[data]"]);
    assert.deepEqual(drawn(besides(open("main", "check"), "main", "main")), [">[main] check"]);
  });

  it("with nothing open there is no side", () => {
    assert.deepEqual(drawn(aside(ONE_GROUP, "a")), [">[a]"]);
  });

  it("a group that loses its last file goes away, and the person is in the other", () => {
    const two = goTo(aside(open("a", "b"), "c"), "one");
    assert.deepEqual(drawn(closed(two, "two", "c")), [">a [b]"]);
    const first = closed(closed(two, "one", "b"), "one", "a");
    assert.deepEqual(drawn(first), [">[c]"]);
    assert.deepEqual(drawn(aside(first, "d")), ["[c]", ">[d]"]);
  });

  it("closing the last file of all leaves an empty group", () => {
    const none = closed(open("a"), "one", "a");
    assert.deepEqual(none.groups, [{ id: "one", tabs: [], active: undefined }]);
  });

  it("closing the open tab shows the one that takes its place", () => {
    const three = opened(open("a", "b", "c"), "b");
    assert.equal(groupOf(closed(three, "one", "b")).active, "c");
    assert.equal(groupOf(closed(open("a", "b"), "one", "b")).active, "a");
  });

  it("a rename reaches both", () => {
    assert.deepEqual(drawn(renamed(aside(open("d/a"), "d/b"), "d", "e")), ["[e/a]", ">[e/b]"]);
  });
});

describe("the tabs of the last time", () => {
  const two = aside(open("a", "b"), "c");
  it("come back as they were, in their groups", () => {
    assert.deepEqual(readLayout(JSON.parse(JSON.stringify(two))), two);
  });
  it("come back without the files that are gone; a group left with none goes away", () => {
    assert.deepEqual(drawn(onlyThese(two, (tab) => tab !== "b")), ["[a]", ">[c]"]);
    assert.deepEqual(drawn(onlyThese(two, (tab) => tab !== "c")), [">a [b]"]);
    assert.deepEqual(
      onlyThese(two, () => false),
      ONE_GROUP,
    );
  });
  it("are nothing when what is kept is not a layout", () => {
    for (const kept of [null, "x", {}, { groups: [] }, { groups: [{ id: "three", tabs: [] }] }])
      assert.equal(readLayout(kept), undefined);
    const group = { id: "one", tabs: ["a", 3, "a"], active: "gone" };
    assert.deepEqual(drawn(readLayout({ groups: [group], current: "two" }) as Layout), [">[a]"]);
  });
});

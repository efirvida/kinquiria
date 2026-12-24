import assert from "node:assert/strict";
import { test } from "node:test";
import { fanOut, frameOf, settleGroups } from "../src/renderer/ui/graph-layout.ts";
import {
  groupNotes,
  reasonsOf,
  tieCounts,
  tiesOf,
  type Vocabulary,
} from "../src/renderer/views/notes/note-graph.ts";
import { groupByTies } from "../src/renderer/views/notes/note-groups.ts";
import {
  filtersOn,
  kindOfNote,
  NO_FILTER,
  type NoteEntry,
  shownNotes,
  startOf,
  tagCounts,
} from "../src/renderer/views/notes/note-list.ts";

const note = (path: string, rest: Partial<NoteEntry> = {}): NoteEntry => ({
  path,
  name: path,
  title: path,
  origin: "free",
  by: "person",
  tags: [],
  text: "",
  updated: "2026-12-20T10:00:00.000Z",
  uses: 0,
  links: [],
  ...rest,
});
const paths = (notes: readonly NoteEntry[]) => notes.map(({ path }) => path);
const vocabulary: Vocabulary = {
  keywords: [{ label: "fatigue" }, { label: "S–N curve" }],
  themes: [{ label: "Loading", includes: ["fatigue"] }],
};

test("what a note belongs to follows its anchor", () => {
  assert.equal(kindOfNote(note("a")), "free");
  assert.equal(kindOfNote(note("a", { origin: "source" })), "source");
  assert.equal(kindOfNote(note("a", { place: { label: "x", url: "https://x" } })), "link");
  assert.equal(kindOfNote(note("a", { place: { label: "d.csv", file: "d.csv" } })), "file");
});

test("the search and every filter narrow the list; the order is the one asked", () => {
  const now = new Date(2026, 11, 23, 12);
  const list = [
    note("b", { title: "Rainflow", tags: ["S-N curve"], uses: 3, updated: now.toISOString() }),
    note("a", { title: "Block order", text: "fatigué joints", by: "agent" }),
    note("c", { title: "Cells", origin: "cell", uses: 1, updated: "2026-01-01T00:00:00.000Z" }),
  ];
  const shown = (over: object, sort: "title" | "used" | "when" = "when") =>
    paths(shownNotes(list, { ...NO_FILTER, ...over }, sort, now));
  assert.deepEqual(shown({}), ["b", "a", "c"]);
  assert.deepEqual(shown({}, "title"), ["a", "c", "b"]);
  assert.deepEqual(shown({}, "used"), ["b", "c", "a"]);
  assert.deepEqual(shown({ text: "fatigue" }), ["a"]);
  assert.deepEqual(shown({ tags: new Set(["s–n curve"]) }), ["b"]);
  assert.deepEqual(shown({ kind: "cell" }), ["c"]);
  assert.deepEqual(shown({ by: "agent" }), ["a"]);
  assert.deepEqual(shown({ when: "today" }), ["b"]);
  assert.deepEqual(shown({ when: "month" }), ["b", "a"]);
  assert.equal(filtersOn({ ...NO_FILTER, tags: new Set(["x"]), when: "week" }), 2);
  assert.equal(startOf("week", now), new Date(2026, 11, 21).getTime());
});

test("tags are counted by their form, most used first", () => {
  assert.deepEqual(
    tagCounts([note("a", { tags: ["S–N curve", "later"] }), note("b", { tags: ["s-n curve"] })]),
    [
      { label: "S–N curve", count: 2 },
      { label: "later", count: 1 },
    ],
  );
});

const place = { label: "Okonkwo 2019 · p. 3", ref: "thesis:ok" };
const graph = [
  note("a", { tags: ["fatigue", "later"], links: ["b", "a", "gone"] }),
  note("b", { tags: ["Fatigue", "s-n curve", "later"] }),
  note("c", { tags: ["S–N curve"], origin: "source", place }),
  note("d", { origin: "source", place }),
  note("e"),
];

test("two notes are joined by a link, by a keyword, by a tag of the person's own or by what they are on", () => {
  const ties = tiesOf(graph, vocabulary);
  assert.deepEqual(
    ties.map(({ kind, a, b, shared }) => [kind, a, b, ...shared]),
    [
      ["link", "a", "b"],
      ["vocabulary", "a", "b", "fatigue"],
      ["free", "a", "b", "later"],
      ["vocabulary", "b", "c", "s-n curve"],
      ["anchor", "c", "d"],
    ],
  );
  assert.deepEqual([...tieCounts(ties)].sort(), [
    ["a", 1],
    ["b", 2],
    ["c", 2],
    ["d", 1],
  ]);
  assert.deepEqual(
    reasonsOf("b", ties).map(({ kind, other }) => [kind, other]),
    [
      ["linked-from", "a"],
      ["vocabulary", "a"],
      ["free", "a"],
      ["vocabulary", "c"],
    ],
  );
});

test("groups are named by what they hold, and what has no name is last", () => {
  const ties = tiesOf(graph, vocabulary);
  const names = (by: Parameters<typeof groupNotes>[3]) =>
    groupNotes(graph, ties, vocabulary, by).names;
  assert.deepEqual(names("belongs"), [
    { kind: "belongs", to: "free" },
    { kind: "belongs", to: "source" },
  ]);
  assert.deepEqual(names("keyword").at(-1), { kind: "none", by: "keyword" });
  assert.deepEqual(names("theme"), [
    { kind: "label", label: "Loading" },
    { kind: "none", by: "theme" },
  ]);
  assert.deepEqual(names("tag")[0], { kind: "label", label: "later" });
});

test("groups by connections have numbers; one note alone is a group, several are together", () => {
  const ties = tiesOf(graph, vocabulary);
  const { names, groupOf } = groupNotes(graph, ties, vocabulary, "connections");
  assert.ok(names.every((name) => name.kind === "number"));
  assert.equal(groupOf.get("e"), names.length - 1);
  const more = groupNotes([...graph, note("f")], ties, vocabulary, "connections");
  assert.deepEqual(more.names.at(-1), { kind: "alone" });
  assert.equal(more.groupOf.get("f"), more.groupOf.get("e"));
});

test("the groups of two cliques with one line between them are the cliques, each time the same", () => {
  const ids = ["a", "b", "c", "d", "x", "y", "z"];
  const clique = (names: string) =>
    [...names].flatMap((a, i) => [...names].slice(i + 1).map((b) => ({ a, b, weight: 1 })));
  const ties = [...clique("abcd"), ...clique("xyz"), { a: "a", b: "x", weight: 1 }];
  const groups = groupByTies(ids, ties);
  assert.deepEqual([...groups.values()], [0, 0, 0, 0, 1, 1, 1]);
  assert.deepEqual([...groups], [...groupByTies(ids, ties)]);
  assert.equal(new Set(groupByTies(ids, ties, 0.05).values()).size, 1);
  assert.equal(new Set(groupByTies(ids, []).values()).size, ids.length);
});

test("the frames of the groups never lie on each other", () => {
  const nodes = Array.from({ length: 24 }, (_, i) => ({ id: `n${i}`, group: i % 5 }));
  const pulls = nodes.slice(5).map(({ id }, i) => ({ a: id, b: `n${i}`, weight: 1 }));
  const size = { width: 240, height: 84 };
  const at = settleGroups(nodes, pulls, { size, length: 300, pad: 22 });
  assert.equal(at.size, nodes.length);
  const frames = [0, 1, 2, 3, 4].map((group) =>
    frameOf(
      nodes
        .filter((node) => node.group === group)
        .map(({ id }) => ({ at: at.get(id) ?? { x: 0, y: 0 }, ...size })),
      22,
    ),
  );
  frames.forEach((a, i) => {
    for (const b of frames.slice(i + 1))
      assert.ok(a.x2 <= b.x1 + 1 || b.x2 <= a.x1 + 1 || a.y2 <= b.y1 + 1 || b.y2 <= a.y1 + 1);
  });
  assert.equal(settleGroups([], [], { size, length: 300, pad: 22 }).size, 0);
});

test("several lines between the same two nodes fan out; one alone keeps its bend", () => {
  const bends = fanOut(
    [
      { key: "1", a: "a", b: "b" },
      { key: "2", a: "b", b: "a" },
      { key: "3", a: "a", b: "c" },
    ],
    0.1,
  );
  assert.deepEqual([...bends.values()], [-0.11, 0.11, 0.1]);
});

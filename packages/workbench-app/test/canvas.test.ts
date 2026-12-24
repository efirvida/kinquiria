import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Canvas,
  cardOf,
  cloneNode,
  colourCss,
  connectionEdge,
  facing,
  facingSides,
  firstWords,
  freePlace,
  fromFlow,
  groupAround,
  labelEdge,
  linksOfCard,
  mapInWords,
  moveGroup,
  newCard,
  reverseEdge,
  splitWikilinks,
  spreadEnds,
  toFlow,
} from "../src/renderer/views/map/canvas.ts";

/** A canvas with every kind of node, edges with and without sides and ends, and keys nobody here knows. */
const FILE: Canvas = {
  "x-app": { theme: "keep", n: [1, 2] },
  nodes: [
    { id: "g", type: "group", label: "Block loading", x: -40, y: -40, width: 760, height: 460 },
    {
      id: "t",
      type: "text",
      text: "See [[ref:thesis:S-0001]].",
      x: 0,
      y: 0,
      width: 300,
      height: 120,
      color: "4",
      "x-tag": ["a", { b: 1 }],
    },
    {
      id: "f",
      type: "file",
      file: "notes/a.md",
      subpath: "#h",
      x: 400,
      y: 0,
      width: 280,
      height: 160,
    },
    {
      id: "l",
      type: "link",
      url: "https://example.org",
      x: 400,
      y: 240,
      width: 280,
      height: 120,
      color: "#a1b2c3",
    },
  ],
  edges: [
    { id: "e1", fromNode: "t", toNode: "f", fromSide: "right", toSide: "left", "x-weight": 3 },
    { id: "e2", fromNode: "t", toNode: "l", label: "needs a test" },
    { id: "e3", fromNode: "f", toNode: "l", fromEnd: "arrow", toEnd: "none" },
  ],
};

describe("the JSON Canvas data as the view holds it", () => {
  it("goes in and out unchanged, unknown keys at every level included", () => {
    const { nodes, edges } = toFlow(FILE);
    assert.deepEqual(fromFlow(FILE, nodes, edges), FILE);
  });

  it("keeps a file without edges or nodes arrays working, and writes both arrays", () => {
    const { nodes, edges } = toFlow({ "x-app": 1 });
    assert.deepEqual(fromFlow({ "x-app": 1 }, nodes, edges), { "x-app": 1, nodes: [], edges: [] });
  });

  it("keeps the file's order and puts groups under the cards by depth", () => {
    const { nodes } = toFlow(FILE);
    assert.deepEqual(
      nodes.map((node) => node.id),
      ["g", "t", "f", "l"],
    );
    assert.ok((nodes[0]?.zIndex ?? 0) < (nodes[1]?.zIndex ?? 0));
    assert.ok(nodes.every((node) => node.width !== undefined && node.height !== undefined));
  });

  it("writes a moved node as whole numbers and changes nothing else", () => {
    const { nodes, edges } = toFlow(FILE);
    const moved = nodes.map((node) =>
      node.id === "t" ? { ...node, position: { x: 12.6, y: -3.4 } } : node,
    );
    const saved = fromFlow(FILE, moved, edges);
    assert.deepEqual(
      saved.nodes?.find((node) => node.id === "t"),
      {
        ...FILE.nodes?.find((node) => node.id === "t"),
        x: 13,
        y: -3,
      },
    );
    assert.deepEqual(saved.edges, FILE.edges);
  });

  it("writes an edited text into the node and keeps its other keys", () => {
    const { nodes, edges } = toFlow(FILE);
    const edited = nodes.map((node) =>
      node.id === "t" ? { ...node, data: { node: { ...node.data.node, text: "new" } } } : node,
    );
    const saved = fromFlow(FILE, edited, edges);
    const text = saved.nodes?.find((node) => node.id === "t");
    assert.equal(text?.text, "new");
    assert.deepEqual(text?.["x-tag"], ["a", { b: 1 }]);
  });

  it("draws an edge that names no side from the nearer sides, and does not write those sides back", () => {
    const { edges } = toFlow(FILE);
    const lower = edges.find((edge) => edge.id === "e2");
    assert.equal(lower?.sourceHandle, "bottom");
    assert.equal(lower?.targetHandle, "top");
    const below = edges.find((edge) => edge.id === "e3");
    assert.equal(below?.sourceHandle, "bottom");
    assert.equal(below?.targetHandle, "top");
    const named = edges.find((edge) => edge.id === "e1");
    assert.equal(named?.sourceHandle, "right");
    assert.equal(named?.targetHandle, "left");
    assert.equal(fromFlow(FILE, toFlow(FILE).nodes, edges).edges?.[1]?.fromSide, undefined);
  });

  it("draws a line between the sides that face each other, wherever they are moved", () => {
    const wide = { x: 0, y: 0, width: 340, height: 216 };
    // It is further to the right than below, but for its size it is below.
    assert.deepEqual(facingSides(wide, { x: 270, y: 320, width: 256, height: 110 }), {
      from: "bottom",
      to: "top",
    });
    assert.deepEqual(facingSides(wide, { x: 400, y: 100, width: 100, height: 100 }), {
      from: "right",
      to: "left",
    });
    const { nodes, edges } = toFlow(FILE);
    const moved = nodes.map((node) =>
      node.id === "l" ? { ...node, position: { x: 0, y: -900 } } : node,
    );
    const line = facing(
      defined(edges.find(({ id }) => id === "e2")),
      new Map(moved.map((node) => [node.id, node])),
    );
    assert.equal(line.sourceHandle, "top");
    assert.equal(line.targetHandle, "bottom");
  });

  it("spreads the lines that meet at one side of a card, in the order of the cards they come from", () => {
    const card = (id: string, x: number, y: number) => ({
      id,
      type: "text",
      text: "",
      x,
      y,
      width: 100,
      height: 60,
    });
    const { nodes, edges } = toFlow({
      nodes: [card("top", 0, 0), card("right", 300, 400), card("left", -300, 400)],
      edges: [
        { id: "r", fromNode: "right", fromSide: "top", toNode: "top", toSide: "bottom" },
        { id: "l", fromNode: "left", fromSide: "top", toNode: "top", toSide: "bottom" },
      ],
    } as Canvas);
    const ends = spreadEnds(edges, new Map(nodes.map((node) => [node.id, node])));
    assert.equal(ends.get("r")?.from, 0);
    assert.ok(Math.abs((ends.get("l")?.to ?? 0) + 100 / 6) < 1e-9);
    assert.ok(Math.abs((ends.get("r")?.to ?? 0) - 100 / 6) < 1e-9);
  });

  it("makes a new card whole-numbered, round the point it was asked at", () => {
    const node = newCard("n1", { text: "" }, { x: 10.4, y: 20.5 });
    const { x, y, width, height, ...rest } = node.data.node;
    assert.deepEqual(rest, { id: "n1", type: "text", text: "" });
    assert.ok([x, y, width, height].every(Number.isInteger));
    assert.ok(Math.abs(x + width / 2 - 10.4) <= 1 && Math.abs(y + height / 2 - 20.5) <= 1);
    assert.deepEqual(node.position, { x, y });
    const file = newCard("n2", { file: "a.png", embed: { kind: "image" } }, { x: 0, y: 0 });
    assert.equal(file.data.node.file, "a.png");
    assert.deepEqual(file.data.embed, { kind: "image" });
  });

  it("finds a place that covers no card for one that nobody placed", () => {
    const at = { x: 100, y: 100 };
    const nodes: ReturnType<typeof newCard>[] = [];
    for (let n = 0; n < 12; n++) nodes.push(newCard(`n${n}`, { text: "" }, freePlace(nodes, at)));
    assert.deepEqual(freePlace([], at), at);
    for (const a of nodes)
      for (const b of nodes)
        if (a !== b)
          assert.ok(
            Math.abs(a.position.x - b.position.x) >= 260 ||
              Math.abs(a.position.y - b.position.y) >= 120,
          );
  });

  it("makes a new edge from a connection, with the sides of the handles it joined", () => {
    const edge = connectionEdge(
      { source: "t", target: "f", sourceHandle: "right", targetHandle: "left" },
      "e9",
    );
    assert.deepEqual(edge.data?.edge, {
      id: "e9",
      fromNode: "t",
      toNode: "f",
      fromSide: "right",
      toSide: "left",
    });
    assert.equal(edge.source, "t");
    assert.equal(edge.target, "f");
  });
});

describe("canvas editing operations", () => {
  it("labels and reverses an edge without losing unknown keys, sides or arrow settings", () => {
    const edge = toFlow(FILE).edges[0];
    assert.ok(edge);
    const labelled = labelEdge(edge, "supports");
    assert.equal(labelled.data?.edge.label, "supports");
    const reversed = reverseEdge(labelled);
    assert.equal(reversed.source, "f");
    assert.equal(reversed.target, "t");
    assert.equal(reversed.sourceHandle, "left");
    assert.equal(reversed.targetHandle, "right");
    assert.deepEqual(reversed.data?.edge, {
      ...FILE.edges?.[0],
      label: "supports",
      fromNode: "f",
      toNode: "t",
      fromSide: "left",
      toSide: "right",
    });
    assert.deepEqual(reverseEdge(reversed), labelled);
    assert.equal(labelEdge(labelled, "").data?.edge.label, undefined);
    assert.deepEqual(edge.data?.edge, FILE.edges?.[0]);
  });

  it("pastes an independent node with a fresh id at whole-number coordinates and keeps its metadata", () => {
    const node = toFlow(FILE).nodes[1];
    assert.ok(node);
    const copy = cloneNode(node, "fresh", { x: 40.6, y: -3.4 });
    assert.equal(copy.id, "fresh");
    assert.deepEqual(copy.position, { x: 41, y: -3 });
    assert.deepEqual(copy.data.node, { ...node.data.node, id: "fresh", x: 41, y: -3 });
    assert.notEqual(copy.data.node["x-tag"], node.data.node["x-tag"]);
    assert.equal(copy.selected, false);
    assert.deepEqual(node.data.node, FILE.nodes?.[1]);
  });

  it("groups around the current moved and resized box, leaving the original node untouched", () => {
    const node = toFlow(FILE).nodes[1];
    assert.ok(node);
    const group = groupAround(
      { ...node, position: { x: 20, y: 30 }, width: 400, height: 200 },
      "group",
      "New group",
    );
    assert.deepEqual(group.data.node, {
      id: "group",
      type: "group",
      label: "New group",
      x: 4,
      y: -14,
      width: 432,
      height: 260,
    });
    assert.equal(group.zIndex, 0);
    assert.deepEqual(node.data.node, FILE.nodes?.[1]);
  });

  it("moves a group with cards whose centres are inside, without moving other groups or outside cards", () => {
    const nodes = toFlow(FILE).nodes;
    const moved = moveGroup(nodes, "g", { x: -20, y: -10 });
    assert.deepEqual(
      moved.map((node) => node.position),
      [
        { x: -20, y: -10 },
        { x: 20, y: 30 },
        { x: 420, y: 30 },
        { x: 420, y: 270 },
      ],
    );
    assert.deepEqual(nodes[1]?.position, { x: 0, y: 0 });
    assert.deepEqual(moveGroup(nodes, "missing", { x: 0, y: 0 }), nodes);
    const outside = newCard("outside", { text: "" }, { x: 900, y: 900 });
    const otherGroup = { ...defined(nodes[0]), id: "other" };
    const result = moveGroup([...nodes, outside, otherGroup], "g", { x: 0, y: 0 });
    assert.deepEqual(result.at(-2), outside);
    assert.deepEqual(result.at(-1), otherGroup);
  });

  it("saves a resize as whole numbers without losing node metadata", () => {
    const { nodes, edges } = toFlow(FILE);
    const resized = nodes.map((node) =>
      node.id === "t" ? { ...node, width: 301.7, height: 135.2 } : node,
    );
    const saved = fromFlow(FILE, resized, edges);
    assert.deepEqual(saved.nodes?.[1], { ...FILE.nodes?.[1], width: 302, height: 135 });
    assert.deepEqual(saved.edges, FILE.edges);
  });
});

describe("what a card is, and how it is coloured", () => {
  const card = (node: object, embed?: object) =>
    cardOf({
      node: { id: "a", x: 0, y: 0, width: 1, height: 1, ...node },
      ...(embed === undefined ? {} : { embed }),
    } as unknown as Parameters<typeof cardOf>[0]);

  it("reads a text that is only a link as the thing it links to", () => {
    assert.deepEqual(card({ type: "text", text: " [[ref:thesis:S-0001]]\n" }), {
      kind: "reference",
      ref: "thesis:S-0001",
    });
    assert.deepEqual(card({ type: "text", text: "[[c-004]]" }), { kind: "claim", id: "C-004" });
    assert.equal(card({ type: "text", text: "See [[C-004]]" }).kind, "text");
  });

  it("takes a heading on the first line as the title of a text card", () => {
    assert.deepEqual(card({ type: "text", text: "# Block order\n\nIt matters." }), {
      kind: "text",
      title: "Block order",
      body: "It matters.",
    });
    assert.deepEqual(card({ type: "text", text: "Is R constant?" }), {
      kind: "text",
      body: "Is R constant?",
    });
  });

  it("says what a file is from what the server found, a link by its address, a group by its label", () => {
    const file = { type: "file", file: "notes/a.md" };
    assert.deepEqual(card(file, { kind: "note", title: "A", excerpt: "" }), {
      kind: "note",
      path: "notes/a.md",
    });
    assert.equal(card(file, { kind: "missing" }).kind, "missing");
    assert.equal(card(file).kind, "file");
    assert.deepEqual(card({ type: "link", url: "https://example.org" }), {
      kind: "link",
      url: "https://example.org",
    });
    assert.deepEqual(card({ type: "group", label: "Block loading" }), {
      kind: "group",
      label: "Block loading",
    });
  });

  it("names a text card by its first words, without the brackets of its links", () => {
    assert.equal(firstWords({ body: "Mean life drops.\nMore" }), "Mean life drops.");
    assert.equal(firstWords({ title: "Block order", body: "It matters." }), "Block order");
    assert.equal(
      firstWords({ body: "See [[ref:thesis:S-0001]] and [[C-004|the claim]]." }),
      "See thesis:S-0001 and the claim.",
    );
    assert.equal(firstWords({ body: "" }), "");
    assert.ok(firstWords({ body: "x".repeat(90) }).endsWith("…"));
  });

  it("maps the presets to the series tokens and a custom colour to itself", () => {
    assert.equal(colourCss("4"), "var(--series-4)");
    assert.equal(colourCss("#A1B2C3"), "#A1B2C3");
  });

  it("lists the lines of a card and tells a map in words", () => {
    const { nodes, edges } = toFlow(FILE);
    assert.deepEqual(linksOfCard("l", edges), [
      { id: "t", label: "needs a test" },
      { id: "f", label: "" },
    ]);
    const words = mapInWords(nodes, edges, (id) => id.toUpperCase());
    assert.match(words, /^- "T" needs a test "L"$/m);
    assert.match(words, /^- "F" is connected to "L"$/m);
    assert.ok(mapInWords(nodes, edges, (id) => id, 10).length <= 11);
  });
});

describe("wikilinks in a text", () => {
  it("splits a text into plain parts and links, with the target without alias or heading", () => {
    assert.deepEqual(
      splitWikilinks("See [[ref:thesis:S-0001]] and [[C-004|the claim]], [[Note#H]]."),
      [
        { text: "See " },
        { link: "ref:thesis:S-0001", label: "ref:thesis:S-0001" },
        { text: " and " },
        { link: "C-004", label: "the claim" },
        { text: ", " },
        { link: "Note", label: "Note#H" },
        { text: "." },
      ],
    );
  });

  it("leaves a text with no link as one part", () => {
    assert.deepEqual(splitWikilinks("plain"), [{ text: "plain" }]);
    assert.deepEqual(splitWikilinks(""), []);
  });
});

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}

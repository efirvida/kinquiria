import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addTextNode,
  type Canvas,
  cloneNode,
  colourOf,
  connectionEdge,
  fromFlow,
  groupAround,
  labelEdge,
  moveGroup,
  nodeName,
  reverseEdge,
  splitWikilinks,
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
    const level = edges.find((edge) => edge.id === "e2");
    assert.equal(level?.sourceHandle, "right");
    assert.equal(level?.targetHandle, "left");
    const below = edges.find((edge) => edge.id === "e3");
    assert.equal(below?.sourceHandle, "bottom");
    assert.equal(below?.targetHandle, "top");
    const named = edges.find((edge) => edge.id === "e1");
    assert.equal(named?.sourceHandle, "right");
    assert.equal(named?.targetHandle, "left");
    assert.equal(fromFlow(FILE, toFlow(FILE).nodes, edges).edges?.[1]?.fromSide, undefined);
  });

  it("makes a new text node whole-numbered, empty, and unconnected", () => {
    const node = addTextNode("n1", { x: 10.4, y: 20.5 });
    assert.deepEqual(node.data.node, {
      id: "n1",
      type: "text",
      text: "",
      x: 10,
      y: 21,
      width: 260,
      height: 120,
    });
    assert.deepEqual(node.position, { x: 10, y: 21 });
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
    const outside = addTextNode("outside", { x: 900, y: 900 });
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

describe("what a node is called, and how it is coloured", () => {
  it("names a text node by its first words, a file by its path, a group by its label", () => {
    assert.equal(
      nodeName({
        id: "a",
        type: "text",
        text: "Mean life drops under block spectra.\nMore",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      }),
      "Mean life drops under block spectra.",
    );
    assert.equal(
      nodeName({ id: "a", type: "text", text: "", x: 0, y: 0, width: 1, height: 1 }),
      "Empty note",
    );
    assert.equal(
      nodeName({
        id: "a",
        type: "text",
        text: "See [[ref:thesis:S-0001]] and [[C-004|the claim]].",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      }),
      "See thesis:S-0001 and the claim.",
    );
    assert.equal(
      nodeName({ id: "a", type: "file", file: "notes/a.md", x: 0, y: 0, width: 1, height: 1 }),
      "notes/a.md",
    );
    assert.equal(
      nodeName({ id: "a", type: "group", label: "Block loading", x: 0, y: 0, width: 1, height: 1 }),
      "Block loading",
    );
    assert.equal(nodeName({ id: "a", type: "group", x: 0, y: 0, width: 1, height: 1 }), "Group");
    assert.equal(
      nodeName({
        id: "a",
        type: "link",
        url: "https://example.org",
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      }),
      "https://example.org",
    );
  });

  it("maps the presets to the series tokens and a custom colour to itself, each with a label", () => {
    assert.deepEqual(colourOf("4"), { label: "Colour 4", css: "var(--series-4)" });
    assert.deepEqual(colourOf("#A1B2C3"), { label: "Custom colour #A1B2C3", css: "#A1B2C3" });
    assert.equal(colourOf(undefined), undefined);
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

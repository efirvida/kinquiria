import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyCanvas, parseCanvas, serializeCanvas, validateCanvas } from "./json-canvas.js";

const box = { x: 0, y: -20, width: 200, height: 80 };
const full = {
  nodes: [
    { id: "t", type: "text", text: "A **claim**", color: "4", ...box },
    { id: "f", type: "file", file: "notes/a.md", subpath: "#Heading", ...box },
    { id: "l", type: "link", url: "https://example.org/x", color: "#FF8800", ...box },
    {
      id: "g",
      type: "group",
      label: "Fatigue",
      background: "img/bg.png",
      backgroundStyle: "ratio",
      ...box,
    },
  ],
  edges: [
    { id: "e1", fromNode: "t", toNode: "f" },
    {
      id: "e2",
      fromNode: "f",
      fromSide: "right",
      fromEnd: "none",
      toNode: "l",
      toSide: "left",
      toEnd: "arrow",
      color: "1",
      label: "cites",
    },
  ],
};

test("the empty canvas and one without nodes or edges are valid", () => {
  assert.deepEqual(validateCanvas(emptyCanvas()), []);
  assert.deepEqual(validateCanvas({}), []);
});

test("every node kind and every edge option is accepted", () => {
  assert.deepEqual(validateCanvas(full), []);
});

test("a group with only the required fields and every colour form are accepted", () => {
  for (const color of ["1", "2", "3", "4", "5", "6", "#00ff7F"])
    assert.deepEqual(validateCanvas({ nodes: [{ id: "g", type: "group", color, ...box }] }), []);
});

const bad: readonly [string, unknown, RegExp][] = [
  ["a non-object", [], /canvas: expected an object/],
  ["nodes that are not an array", { nodes: {} }, /nodes: expected an array/],
  ["a node that is not an object", { nodes: [3] }, /nodes\[0\]: expected an object/],
  ["a missing id", { nodes: [{ type: "text", text: "", ...box }] }, /nodes\[0\]\.id: required/],
  [
    "an empty id",
    { nodes: [{ id: "", type: "text", text: "", ...box }] },
    /\.id: expected a non-empty string/,
  ],
  [
    "an unknown type",
    { nodes: [{ id: "a", type: "video", ...box }] },
    /nodes\[0\]\.type: expected one of/,
  ],
  ["a missing type", { nodes: [{ id: "a", ...box }] }, /nodes\[0\]\.type: required/],
  [
    "a missing coordinate",
    { nodes: [{ id: "a", type: "text", text: "", y: 0, width: 1, height: 1 }] },
    /\.x: required/,
  ],
  [
    "a fractional coordinate",
    { nodes: [{ id: "a", type: "text", text: "", ...box, x: 1.5 }] },
    /\.x: expected an integer/,
  ],
  [
    "a string width",
    { nodes: [{ id: "a", type: "text", text: "", ...box, width: "9" }] },
    /\.width: expected an integer/,
  ],
  ["a text node without text", { nodes: [{ id: "a", type: "text", ...box }] }, /\.text: required/],
  [
    "a file node without a file",
    { nodes: [{ id: "a", type: "file", ...box }] },
    /\.file: required/,
  ],
  [
    "a subpath without a hash",
    { nodes: [{ id: "a", type: "file", file: "a.md", subpath: "H", ...box }] },
    /\.subpath: must start with #/,
  ],
  ["a link node without a url", { nodes: [{ id: "a", type: "link", ...box }] }, /\.url: required/],
  [
    "a group label that is not text",
    { nodes: [{ id: "a", type: "group", label: 3, ...box }] },
    /\.label: expected a string/,
  ],
  [
    "an unknown background style",
    { nodes: [{ id: "a", type: "group", backgroundStyle: "tile", ...box }] },
    /\.backgroundStyle: expected one of/,
  ],
  [
    "a preset colour out of range",
    { nodes: [{ id: "a", type: "text", text: "", color: "7", ...box }] },
    /\.color: expected a preset 1-6 or #RRGGBB/,
  ],
  [
    "a short hex colour",
    { nodes: [{ id: "a", type: "text", text: "", color: "#fff", ...box }] },
    /\.color: expected a preset/,
  ],
  [
    "a repeated node id",
    {
      nodes: [
        { id: "a", type: "text", text: "", ...box },
        { id: "a", type: "text", text: "", ...box },
      ],
    },
    /nodes\[1\]\.id: duplicate/,
  ],
  ["a missing edge end", { edges: [{ id: "e", fromNode: "a" }] }, /edges\[0\]\.toNode: required/],
  [
    "an edge to nowhere",
    {
      nodes: [{ id: "a", type: "text", text: "", ...box }],
      edges: [{ id: "e", fromNode: "a", toNode: "zz" }],
    },
    /edges\[0\]\.toNode: no node zz/,
  ],
  [
    "a bad side",
    { edges: [{ id: "e", fromNode: "a", toNode: "a", fromSide: "middle" }] },
    /\.fromSide: expected one of/,
  ],
  [
    "a bad end",
    { edges: [{ id: "e", fromNode: "a", toNode: "a", toEnd: "dot" }] },
    /\.toEnd: expected one of/,
  ],
  [
    "a label that is not text",
    { edges: [{ id: "e", fromNode: "a", toNode: "a", label: 1 }] },
    /\.label: expected a string/,
  ],
  [
    "a repeated edge id",
    {
      nodes: [{ id: "a", type: "text", text: "", ...box }],
      edges: [
        { id: "e", fromNode: "a", toNode: "a" },
        { id: "e", fromNode: "a", toNode: "a" },
      ],
    },
    /edges\[1\]\.id: duplicate/,
  ],
];
for (const [name, value, expected] of bad)
  test(`refuses ${name}, naming the problem`, () => {
    const problems = validateCanvas(value);
    assert.ok(problems.length > 0, "expected a problem");
    assert.match(problems[0] ?? "", expected);
  });

test("the first problem is the first one in file order: nodes before edges", () => {
  const problems = validateCanvas({
    edges: [{ id: "e", fromNode: "a" }],
    nodes: [{ id: "a", type: "oops", ...box }],
  });
  assert.match(problems[0] ?? "", /^nodes\[0\]\.type/);
});

test("unknown keys survive a parse and serialize round trip, at every level", () => {
  const withExtras = {
    app: { zoom: 2 },
    nodes: [
      { ...full.nodes[0], mine: { nested: [1, 2] } },
      full.nodes[1],
      { ...full.nodes[3], "x-future": true },
    ],
    edges: [{ ...full.edges[0], weight: 0.5 }],
  };
  assert.deepEqual(validateCanvas(withExtras), []);
  const back = parseCanvas(serializeCanvas(withExtras));
  assert.deepEqual(back, withExtras);
});

test("serialize is stable and ends with a newline; parse refuses text that is not JSON or not a canvas", () => {
  const once = serializeCanvas(full);
  assert.equal(once.endsWith("\n"), true);
  assert.equal(serializeCanvas(parseCanvas(once)), once);
  assert.throws(() => parseCanvas("{ nope"), /not valid JSON/);
  assert.throws(() => parseCanvas('{"nodes":[{"id":"a"}]}'), /nodes\[0\]\.type: required/);
});

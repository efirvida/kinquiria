import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CitationEdgeRecord,
  LIBRARY_RECORD_VERSION,
  referenceTree,
  type SourceVersionRecord,
} from "./index.js";

const version = (id: string, sourceId: string) =>
  ({ recordVersion: LIBRARY_RECORD_VERSION, id, sourceId }) as unknown as SourceVersionRecord;
const edge = (id: string, citingVersionId: string, citedSourceId: string) =>
  ({
    recordVersion: LIBRARY_RECORD_VERSION,
    id,
    citingVersionId,
    citedSourceId,
    relation: "cites",
    mentionIds: [],
  }) as unknown as CitationEdgeRecord;

// S-1 cites S-2 and S-3; S-2 cites S-4; S-3 cites S-4 and S-1 (a cycle); S-4 cites S-5.
const versions = ["1", "2", "3", "4", "5"].map((n) => version(`V-${n}`, `S-${n}`));
const edges = [
  edge("E-1", "V-1", "S-2"),
  edge("E-2", "V-1", "S-3"),
  edge("E-3", "V-2", "S-4"),
  edge("E-4", "V-3", "S-4"),
  edge("E-5", "V-3", "S-1"),
  edge("E-6", "V-4", "S-5"),
];
const graph = { edges, versions };

describe("referenceTree", () => {
  it("walks references breadth first, each source once at its shallowest depth", () => {
    const tree = referenceTree(graph, "S-1", { direction: "references", maxDepth: 3 });
    assert.deepEqual(
      tree.nodes.map((n) => [n.sourceId, n.depth, n.parent, n.edgeId]),
      [
        ["S-2", 1, "S-1", "E-1"],
        ["S-3", 1, "S-1", "E-2"],
        ["S-4", 2, "S-2", "E-3"],
        ["S-5", 3, "S-4", "E-6"],
      ],
    );
  });

  it("survives a cycle: the root is never listed as its own descendant", () => {
    const tree = referenceTree(graph, "S-1", { direction: "references", maxDepth: 5 });
    assert.equal(
      tree.nodes.some((n) => n.sourceId === "S-1"),
      false,
    );
  });

  it("walks citations the other way", () => {
    const tree = referenceTree(graph, "S-4", { direction: "citations", maxDepth: 2 });
    assert.deepEqual(
      tree.nodes.map((n) => [n.sourceId, n.depth, n.parent]),
      [
        ["S-2", 1, "S-4"],
        ["S-3", 1, "S-4"],
        ["S-1", 2, "S-2"],
      ],
    );
  });

  it("stops at the depth limit and names the sources it could still expand", () => {
    const tree = referenceTree(graph, "S-1", { direction: "references", maxDepth: 1 });
    assert.deepEqual(
      tree.nodes.map((n) => n.sourceId),
      ["S-2", "S-3"],
    );
    assert.deepEqual(tree.expandable, ["S-2", "S-3"]);
    assert.deepEqual(tree.truncated, { byDepth: true, byNodes: false });
  });

  it("stops at the node limit and says so", () => {
    const tree = referenceTree(graph, "S-1", { direction: "references", maxDepth: 5, maxNodes: 2 });
    assert.equal(tree.nodes.length, 2);
    assert.equal(tree.truncated.byNodes, true);
  });

  it("is deterministic whatever the edge order", () => {
    const shuffled = { versions: [...versions].reverse(), edges: [...edges].reverse() };
    assert.deepEqual(
      referenceTree(shuffled, "S-1", { direction: "references", maxDepth: 3 }),
      referenceTree(graph, "S-1", { direction: "references", maxDepth: 3 }),
    );
  });

  it("reports a source with no edges as an empty, untruncated tree", () => {
    const tree = referenceTree(graph, "S-5", { direction: "references", maxDepth: 3 });
    assert.deepEqual(tree.nodes, []);
    assert.deepEqual(tree.truncated, { byDepth: false, byNodes: false });
  });
});

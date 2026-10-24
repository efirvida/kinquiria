/**
 * Reference and citation trees — ADR-0011 decision 10.
 *
 * A view over stored `CitationEdge` records, never stored itself. Edges join a
 * citing version to a cited source, so a walk crosses versions to sources. Each
 * source appears once, at its shallowest depth, so cycles and shared references
 * cannot inflate the tree. The result names the sources it could still expand
 * (the frontier a bounded discovery run would continue from, ADR-0010
 * decision 8) and whether a limit cut it short.
 */

import type { CitationEdgeRecord, SourceVersionRecord } from "./records.js";

export interface ReferenceGraph {
  readonly edges: readonly CitationEdgeRecord[];
  readonly versions: readonly SourceVersionRecord[];
}

export type TreeDirection = "references" | "citations";

export interface TreeNode {
  readonly sourceId: string;
  readonly depth: number;
  /** The source this one was reached from. */
  readonly parent: string;
  readonly edgeId: string;
}

export interface ReferenceTree {
  readonly root: string;
  readonly direction: TreeDirection;
  readonly nodes: readonly TreeNode[];
  /** Sources at the depth limit that have edges not yet followed. */
  readonly expandable: readonly string[];
  readonly truncated: { readonly byDepth: boolean; readonly byNodes: boolean };
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function referenceTree(
  graph: ReferenceGraph,
  rootSourceId: string,
  options: {
    readonly direction: TreeDirection;
    readonly maxDepth?: number;
    readonly maxNodes?: number;
  },
): ReferenceTree {
  const maxDepth = Math.max(1, options.maxDepth ?? 2);
  const maxNodes = Math.max(1, options.maxNodes ?? 500);
  const sourceOfVersion = new Map(graph.versions.map((version) => [version.id, version.sourceId]));

  // Neighbours of a source: [neighbour source, edge id], sorted so the first discovery is deterministic.
  const neighbours = new Map<string, [string, string][]>();
  const link = (from: string, to: string, edgeId: string) => {
    const list = neighbours.get(from) ?? [];
    list.push([to, edgeId]);
    neighbours.set(from, list);
  };
  for (const edge of graph.edges) {
    const citing = sourceOfVersion.get(edge.citingVersionId);
    if (citing === undefined) continue;
    if (options.direction === "references") link(citing, edge.citedSourceId, edge.id);
    else link(edge.citedSourceId, citing, edge.id);
  }
  for (const list of neighbours.values())
    list.sort((a, b) => byText(a[0], b[0]) || byText(a[1], b[1]));

  const seen = new Set([rootSourceId]);
  const nodes: TreeNode[] = [];
  let frontier = [rootSourceId];
  let byNodes = false;
  let expandable: string[] = [];

  for (let depth = 1; depth <= maxDepth && frontier.length > 0 && !byNodes; depth++) {
    const next: string[] = [];
    for (const parent of frontier) {
      for (const [sourceId, edgeId] of neighbours.get(parent) ?? []) {
        if (seen.has(sourceId)) continue;
        if (nodes.length >= maxNodes) {
          byNodes = true;
          break;
        }
        seen.add(sourceId);
        nodes.push({ sourceId, depth, parent, edgeId });
        next.push(sourceId);
      }
      if (byNodes) break;
    }
    if (depth === maxDepth) {
      expandable = next.filter((id) =>
        (neighbours.get(id) ?? []).some(([other]) => !seen.has(other)),
      );
    }
    frontier = next;
  }

  return {
    root: rootSourceId,
    direction: options.direction,
    nodes,
    expandable,
    truncated: { byDepth: expandable.length > 0, byNodes },
  };
}

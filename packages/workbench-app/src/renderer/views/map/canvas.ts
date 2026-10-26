import type { Methods } from "@gentle-science/workbench-server/protocol";
import type { Connection, Edge, Node } from "@xyflow/react";

/**
 * The JSON Canvas data as the view holds it. A node's file object lives whole in `data.node` and an
 * edge's in `data.edge`, so a key nobody here knows is carried along untouched. Only what the
 * person changes is rewritten: the position, the text, a new node, a new edge.
 */
export type Read = Methods["map.read"]["result"];
export type Canvas = Read["canvas"];
export type CanvasNode = NonNullable<Canvas["nodes"]>[number];
export type CanvasEdge = NonNullable<Canvas["edges"]>[number];
export type Embed = Read["embeds"][string];
export type Link = Read["links"][string][number];

export interface NodeData extends Record<string, unknown> {
  node: CanvasNode;
  embed?: Embed;
  links?: readonly Link[];
}
export interface EdgeData extends Record<string, unknown> {
  edge: CanvasEdge;
}
export type MapNode = Node<NodeData, CanvasNode["type"]>;
export type MapEdge = Edge<EdgeData>;

const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];
const isSide = (value: unknown): value is Side => SIDES.includes(value as Side);

/** A rounded number that is never -0: JSON Canvas wants whole numbers. */
const whole = (value: number): number => Math.round(value) || 0;

export const NEW_NODE = { width: 260, height: 120 } as const;

/** The first line of a text with its wikilinks as the words they show: `[[ref:a:b]]` reads `a:b`. */
function plainFirstLine(text: string): string {
  const line = (text.split("\n")[0] ?? "").trim();
  return splitWikilinks(line)
    .map((part) => ("link" in part ? part.label.replace(/^ref:/, "") : part.text))
    .join("")
    .trim();
}

/** What the person reads for a node: its first words, its path, its label. */
export function nodeName(node: CanvasNode): string {
  switch (node.type) {
    case "text": {
      const first = plainFirstLine((node.text as string | undefined) ?? "");
      if (first === "") return "Empty note";
      return first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first;
    }
    case "file":
      return (node.file as string | undefined) ?? "File";
    case "link":
      return (node.url as string | undefined) ?? "Link";
    case "group":
      return (node.label as string | undefined) || "Group";
  }
}

export const KIND_LABEL: Record<CanvasNode["type"], string> = {
  text: "Text node",
  file: "File node",
  link: "Link node",
  group: "Group",
};

/** A preset colour is a series token; a custom one is itself. Either way it has a label, never colour alone. */
export function colourOf(color: string | undefined): { label: string; css: string } | undefined {
  if (color === undefined) return undefined;
  if (/^[1-6]$/.test(color)) return { label: `Colour ${color}`, css: `var(--series-${color})` };
  return { label: `Custom colour ${color}`, css: color };
}

export type Segment = { text: string } | { link: string; label: string };

/** A text split into plain parts and `[[wikilinks]]`; the target loses its alias and heading. */
export function splitWikilinks(text: string): Segment[] {
  const parts: Segment[] = [];
  let from = 0;
  for (const match of text.matchAll(/\[\[([^[\]\n]*)\]\]/g)) {
    const inner = match[1] ?? "";
    const [target = "", alias] = inner.split("|");
    const link = (target.split("#")[0] ?? "").trim();
    if (link === "") continue;
    if (match.index > from) parts.push({ text: text.slice(from, match.index) });
    parts.push({ link, label: (alias ?? target).trim() });
    from = match.index + match[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The sides an edge is drawn between when the file names none: the ones that face each other. */
export function facingSides(from: Box, to: Box): { from: Side; to: Side } {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  if (Math.abs(dx) > Math.abs(dy))
    return dx >= 0 ? { from: "right", to: "left" } : { from: "left", to: "right" };
  return dy >= 0 ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" };
}

function flowEdge(edge: CanvasEdge, boxes: ReadonlyMap<string, Box>): MapEdge {
  const from = boxes.get(edge.fromNode);
  const to = boxes.get(edge.toNode);
  const facing = from && to ? facingSides(from, to) : undefined;
  return {
    id: edge.id,
    source: edge.fromNode,
    target: edge.toNode,
    sourceHandle: isSide(edge.fromSide) ? edge.fromSide : (facing?.from ?? "bottom"),
    targetHandle: isSide(edge.toSide) ? edge.toSide : (facing?.to ?? "top"),
    data: { edge },
  };
}

export function toFlow(
  canvas: Canvas,
  extras: { embeds?: Read["embeds"]; links?: Read["links"] } = {},
): { nodes: MapNode[]; edges: MapEdge[] } {
  const source = canvas.nodes ?? [];
  const boxes = new Map(source.map((node) => [node.id, node]));
  const nodes: MapNode[] = source.map((node) => ({
    id: node.id,
    type: node.type,
    position: { x: node.x, y: node.y },
    width: node.width,
    height: node.height,
    // Groups sit under the cards that are inside them.
    zIndex: node.type === "group" ? 0 : 1,
    data: {
      node,
      ...(extras.embeds?.[node.id] ? { embed: extras.embeds[node.id] } : {}),
      ...(extras.links?.[node.id] ? { links: extras.links[node.id] } : {}),
    },
  }));
  return { nodes, edges: (canvas.edges ?? []).map((edge) => flowEdge(edge, boxes)) };
}

/** The file as it would be saved: every key as it was, with the person's changes on top. */
export function fromFlow(
  base: Canvas,
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
): Canvas {
  return {
    ...base,
    nodes: nodes.map((node) => ({
      ...node.data.node,
      x: whole(node.position.x),
      y: whole(node.position.y),
      width: whole(node.width ?? node.data.node.width),
      height: whole(node.height ?? node.data.node.height),
    })),
    edges: edges.flatMap((edge) => (edge.data ? [edge.data.edge] : [])),
  };
}

export function addTextNode(id: string, at: { x: number; y: number }): MapNode {
  const x = whole(at.x);
  const y = whole(at.y);
  return {
    id,
    type: "text",
    position: { x, y },
    width: NEW_NODE.width,
    height: NEW_NODE.height,
    zIndex: 1,
    data: { node: { id, type: "text", text: "", x, y, ...NEW_NODE } },
  };
}

export function connectionEdge(connection: Connection, id: string): MapEdge {
  const { source, target, sourceHandle, targetHandle } = connection;
  const edge: CanvasEdge = {
    id,
    fromNode: source,
    toNode: target,
    ...(isSide(sourceHandle) ? { fromSide: sourceHandle } : {}),
    ...(isSide(targetHandle) ? { toSide: targetHandle } : {}),
  };
  return {
    id,
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
    ...(targetHandle ? { targetHandle } : {}),
    data: { edge },
  };
}

/** A new frame, also used by Group around so dimensions and rounding stay consistent. */
export function groupNode(id: string, box: Box): MapNode {
  const node: CanvasNode = {
    id,
    type: "group",
    label: "New group",
    x: whole(box.x),
    y: whole(box.y),
    width: whole(box.width),
    height: whole(box.height),
  };
  // Use the same conversion as file loading (including the group's depth).
  return toFlow({ nodes: [node] }).nodes[0] as MapNode;
}

export function groupAround(node: MapNode, id: string): MapNode {
  return groupNode(id, {
    x: node.position.x - 16,
    y: node.position.y - 44,
    width: (node.width ?? node.data.node.width) + 32,
    height: (node.height ?? node.data.node.height) + 60,
  });
}

/** A frame carries non-group cards whose centres lie inside its current box, as in the mockup. */
export function moveGroup(
  nodes: MapNode[],
  id: string,
  position: { x: number; y: number },
): MapNode[] {
  const group = nodes.find((node) => node.id === id && node.type === "group");
  if (!group) return nodes;
  const dx = position.x - group.position.x;
  const dy = position.y - group.position.y;
  const right = group.position.x + (group.width ?? group.data.node.width);
  const bottom = group.position.y + (group.height ?? group.data.node.height);
  return nodes.map((node) => {
    if (node.id === id) return { ...node, position };
    if (node.type === "group") return node;
    const cx = node.position.x + (node.width ?? node.data.node.width) / 2;
    const cy = node.position.y + (node.height ?? node.data.node.height) / 2;
    if (cx <= group.position.x || cx >= right || cy <= group.position.y || cy >= bottom)
      return node;
    return { ...node, position: { x: node.position.x + dx, y: node.position.y + dy } };
  });
}

/** The clipboard holds a snapshot, not a live node. Paste never reuses its id or selection. */
export function cloneNode(node: MapNode, id: string, at: { x: number; y: number }): MapNode {
  const copy = structuredClone(node);
  const position = { x: whole(at.x), y: whole(at.y) };
  return {
    ...copy,
    id,
    position,
    selected: false,
    data: { ...copy.data, node: { ...copy.data.node, id, ...position } },
  };
}

export function labelEdge(edge: MapEdge, label: string): MapEdge {
  if (!edge.data) return edge;
  const next = { ...edge.data.edge };
  if (label === "") delete next.label;
  else next.label = label;
  return { ...edge, data: { ...edge.data, edge: next } };
}

/** Reverse the direction, including explicit connection sides, retaining label and extensions. */
export function reverseEdge(edge: MapEdge): MapEdge {
  if (!edge.data) return edge;
  const next = { ...edge.data.edge, fromNode: edge.target, toNode: edge.source };
  delete next.fromSide;
  delete next.toSide;
  if (edge.data.edge.toSide !== undefined) next.fromSide = edge.data.edge.toSide;
  if (edge.data.edge.fromSide !== undefined) next.toSide = edge.data.edge.fromSide;
  return {
    ...edge,
    source: edge.target,
    target: edge.source,
    sourceHandle: edge.targetHandle ?? null,
    targetHandle: edge.sourceHandle ?? null,
    data: { ...edge.data, edge: next },
  };
}

/** An id like the ones Obsidian makes: sixteen hex digits. */
export function newId(taken: ReadonlySet<string>): string {
  for (;;) {
    const id = [...crypto.getRandomValues(new Uint8Array(8))]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    if (!taken.has(id)) return id;
  }
}

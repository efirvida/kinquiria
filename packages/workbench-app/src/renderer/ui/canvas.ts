import type { Methods } from "@kinquiria/workbench-server/protocol";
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
  /** How far from the middle of its side each end is drawn; only for what is on screen. */
  ends?: { readonly from: number; readonly to: number } | undefined;
  /** The line of a card the agent suggests; it is not in the file. */
  agent?: boolean;
}
export type MapNode = Node<NodeData, CanvasNode["type"]>;
export type MapEdge = Edge<EdgeData>;

const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];
const isSide = (value: unknown): value is Side => SIDES.includes(value as Side);

/** A rounded number that is never -0: JSON Canvas wants whole numbers. */
const whole = (value: number): number => Math.round(value) || 0;

export const NEW_NODE = { width: 260, height: 120 } as const;

/** The words of a text with its wikilinks as the words they show: `[[ref:a:b]]` reads `a:b`. */
export const plain = (text: string): string =>
  splitWikilinks(text)
    .map((part) => ("link" in part ? part.label.replace(/^ref:/, "") : part.text))
    .join("")
    .trim();

/**
 * What a card is (map.html). A reference and a claim are text cards whose whole text is their link, `[[ref:<library>:<source>]]`
 * and `[[C-004]]`, so any other program that opens the map still reads them (ADR-0013 decision 20).
 */
export type Card =
  | { readonly kind: "text"; readonly title?: string; readonly body: string }
  | { readonly kind: "reference"; readonly ref: string }
  | { readonly kind: "claim"; readonly id: string }
  | { readonly kind: "note" | "image" | "file" | "missing"; readonly path: string }
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "group"; readonly label: string };
export type CardKind = Card["kind"];

const string = (value: unknown): string => (typeof value === "string" ? value : "");

export function cardOf({ node, embed }: Pick<NodeData, "node" | "embed">): Card {
  switch (node.type) {
    case "text": {
      const text = string(node.text);
      const link = /^\[\[(?:ref:([^[\]|#\n]+:[^[\]|#\n]+)|(C-\d+))\]\]$/i.exec(text.trim());
      if (link?.[1] !== undefined) return { kind: "reference", ref: link[1].trim() };
      if (link?.[2] !== undefined) return { kind: "claim", id: link[2].toUpperCase() };
      // A first line written as a heading is the title of the card.
      const heading = /^#{1,6}[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(text);
      return heading?.[1] === undefined
        ? { kind: "text", body: text }
        : { kind: "text", title: heading[1], body: text.slice(heading[0].length).trim() };
    }
    case "file":
      return { kind: embed?.kind ?? "file", path: string(node.file) };
    case "link":
      return { kind: "link", url: string(node.url) };
    case "group":
      return { kind: "group", label: string(node.label) };
  }
}

/** The colour of a card in the file: a preset is a series token, a custom one is itself. */
export const colourCss = (color: string): string =>
  /^[1-6]$/.test(color) ? `var(--series-${color})` : color;

export const referenceText = (qualifiedRef: string): string => `[[ref:${qualifiedRef}]]`;
export const claimText = (id: string): string => `[[${id}]]`;

/** The first words of a text card, to name it by; empty when it says nothing yet. */
export function firstWords({ title, body }: { title?: string; body: string }): string {
  const first = plain(title ?? body.split("\n")[0] ?? "");
  return first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first;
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

/** The sides an edge is drawn between when the file names none: the ones that face each other, by the size of the two (map-canvas.js `sides`). */
export function facingSides(from: Box, to: Box): { from: Side; to: Side } {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  if (Math.abs(dx) / (from.width + to.width) > Math.abs(dy) / (from.height + to.height))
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

/** What a new card is of: words (none yet, a reference or a claim), or a file of the project. */
export type NewCard = { readonly text: string } | { readonly file: string; readonly embed: Embed };

/** A new card with its centre where it was asked for. */
export function newCard(id: string, card: NewCard, at: { x: number; y: number }): MapNode {
  const x = whole(at.x - NEW_NODE.width / 2);
  const y = whole(at.y - NEW_NODE.height / 2);
  const node: CanvasNode =
    "text" in card
      ? { id, type: "text", text: card.text, x, y, ...NEW_NODE }
      : { id, type: "file", file: card.file, x, y, ...NEW_NODE };
  return toFlow({ nodes: [node] }, "embed" in card ? { embeds: { [id]: card.embed } } : {})
    .nodes[0] as MapNode;
}

/** The place nearest to a point where a new card covers no other: the point itself, or round it, a card at a time. */
export function freePlace(
  nodes: readonly MapNode[],
  at: { readonly x: number; readonly y: number },
): { x: number; y: number } {
  const cards = nodes.filter(({ type }) => type !== "group").map(boxOf);
  const step = { x: NEW_NODE.width + 40, y: NEW_NODE.height + 40 };
  const taken = (x: number, y: number) =>
    cards.some(
      (card) =>
        x - NEW_NODE.width / 2 < card.x + card.width &&
        x + NEW_NODE.width / 2 > card.x &&
        y - NEW_NODE.height / 2 < card.y + card.height &&
        y + NEW_NODE.height / 2 > card.y,
    );
  for (let ring = 0; ring <= cards.length; ring++) {
    const places = [];
    for (let row = -ring; row <= ring; row++)
      for (let column = -ring; column <= ring; column++)
        if (Math.max(Math.abs(row), Math.abs(column)) === ring)
          places.push({ x: at.x + column * step.x, y: at.y + row * step.y });
    // Below and to the right first, as one reads.
    const found = places
      .sort(
        (a, b) =>
          Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y) ||
          b.y - a.y ||
          b.x - a.x,
      )
      .find(({ x, y }) => !taken(x, y));
    if (found !== undefined) return found;
  }
  return { ...at };
}

/** The sides a line with no sides of its own is drawn between now: those that face each other, wherever its cards were moved. */
export function facing(edge: MapEdge, nodes: ReadonlyMap<string, Placed>): MapEdge {
  const own = edge.data?.edge;
  if (own === undefined || (isSide(own.fromSide) && isSide(own.toSide))) return edge;
  const [from, to] = [nodes.get(edge.source), nodes.get(edge.target)];
  if (from === undefined || to === undefined) return edge;
  const sides = facingSides(boxOf(from), boxOf(to));
  return {
    ...edge,
    sourceHandle: isSide(own.fromSide) ? own.fromSide : sides.from,
    targetHandle: isSide(own.toSide) ? own.toSide : sides.to,
  };
}

/** A card on the canvas, of the map or suggested for it: where it is and how large. */
type Placed = Pick<MapNode, "id" | "position" | "width" | "height"> & {
  readonly data: Partial<Pick<NodeData, "node">> & Record<string, unknown>;
};
const boxOf = (node: Placed): Box => ({
  ...node.position,
  width: node.width ?? node.data.node?.width ?? 0,
  height: node.height ?? node.data.node?.height ?? 0,
});

/**
 * The lines that meet at one side of a card are spread along it, in the order of the cards at their other ends, so none hides
 * another (map-canvas.js `layoutEdges`): how far from the middle of the side each end is drawn.
 */
export function spreadEnds(
  edges: readonly MapEdge[],
  nodes: ReadonlyMap<string, Placed>,
): ReadonlyMap<string, { readonly from: number; readonly to: number }> {
  const out = new Map(edges.map(({ id }) => [id, { from: 0, to: 0 }]));
  const sides = new Map<string, { id: string; end: "from" | "to"; at: number; length: number }[]>();
  for (const edge of edges) {
    const [a, b] = [nodes.get(edge.source), nodes.get(edge.target)];
    if (a === undefined || b === undefined) continue;
    for (const [end, side, own, other] of [
      ["from", edge.sourceHandle, a, boxOf(b)],
      ["to", edge.targetHandle, b, boxOf(a)],
    ] as const) {
      const across = side === "top" || side === "bottom";
      const key = `${own.id} ${side}`;
      const held = sides.get(key) ?? [];
      held.push({
        id: edge.id,
        end,
        at: across ? other.x + other.width / 2 : other.y + other.height / 2,
        length: across ? boxOf(own).width : boxOf(own).height,
      });
      sides.set(key, held);
    }
  }
  for (const list of sides.values()) {
    list.sort((p, q) => p.at - q.at);
    list.forEach(({ id, end, length }, i) => {
      const ends = out.get(id);
      if (ends !== undefined) ends[end] = ((i + 1) / (list.length + 1) - 0.5) * length;
    });
  }
  return out;
}

/** The lines of a card: the card at the other end, and the words of the line. */
export function linksOfCard(
  id: string,
  edges: readonly MapEdge[],
): { readonly id: string; readonly label: string }[] {
  return edges.flatMap((edge) =>
    edge.source === id || edge.target === id
      ? [
          {
            id: edge.source === id ? edge.target : edge.source,
            label: string(edge.data?.edge.label),
          },
        ]
      : [],
  );
}

/** A map in words, for the agent: each card by its name, then each line. Cut at `limit` characters. */
export function mapInWords(
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
  nameOf: (id: string) => string,
  limit = 6000,
): string {
  const cards = nodes.map(({ id, data }) => {
    const card = cardOf(data);
    const body = card.kind === "text" && card.title !== undefined ? `: ${card.body}` : "";
    return `- ${card.kind} "${nameOf(id)}"${body}`;
  });
  const lines = edges.map((edge) => {
    const label = string(edge.data?.edge.label);
    return `- "${nameOf(edge.source)}" ${label === "" ? "is connected to" : label} "${nameOf(edge.target)}"`;
  });
  const words = ["Cards:", ...cards, "Lines:", ...lines].join("\n");
  return words.length > limit ? `${words.slice(0, limit)}…` : words;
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
export function groupNode(id: string, box: Box, label: string): MapNode {
  const node: CanvasNode = {
    id,
    type: "group",
    label,
    x: whole(box.x),
    y: whole(box.y),
    width: whole(box.width),
    height: whole(box.height),
  };
  // Use the same conversion as file loading (including the group's depth).
  return toFlow({ nodes: [node] }).nodes[0] as MapNode;
}

export function groupAround(node: MapNode, id: string, label: string): MapNode {
  const box = {
    x: node.position.x - 16,
    y: node.position.y - 44,
    width: (node.width ?? node.data.node.width) + 32,
    height: (node.height ?? node.data.node.height) + 60,
  };
  return groupNode(id, box, label);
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

/**
 * The vocabulary map as a map the person edits (ADR-0040 decision 6): a copy of what is drawn, with no version. Its cards
 * are plain text, not links to the vocabulary, so moving or deleting one never changes a keyword nor adds one to the project.
 */
import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { Point } from "../../ui/graph-layout.ts";
import type { MapGraph } from "./vocabulary-map.ts";

type Canvas = NonNullable<Methods["map.create"]["params"]["canvas"]>;
type CanvasNode = NonNullable<Canvas["nodes"]>[number];
type CanvasEdge = NonNullable<Canvas["edges"]>[number];

const KEYWORD = { width: 190, height: 56 } as const;
const THEME = { width: 230, height: 76 } as const;
const GAP = 24;
/** However close two keywords are drawn, the map is not spread more than this. */
const MOST = 8;

const whole = (value: number): number => Math.round(value) || 0;

/** How much the drawing is spread so that the cards, which are larger than its circles, do not lie on each other. */
function spread(places: readonly Point[]): number {
  let scale = 1;
  for (const [i, a] of places.entries())
    for (const b of places.slice(i + 1)) {
      const across = (THEME.width + GAP) / Math.abs(a.x - b.x);
      const down = (THEME.height + GAP) / Math.abs(a.y - b.y);
      scale = Math.max(scale, Math.min(across, down));
    }
  return Math.min(scale, MOST);
}

/** `at`: where each keyword and each theme is drawn, those the person moved included. */
export function mapCanvas(graph: MapGraph, at: ReadonlyMap<string, Point>): Canvas {
  const drawn = [...graph.nodes, ...graph.hubs].flatMap(({ id }) => at.get(id) ?? []);
  const scale = spread(drawn);
  const card = (
    id: string,
    text: string,
    { width, height }: { width: number; height: number },
    color?: string,
  ): CanvasNode[] => {
    const place = at.get(id);
    return place === undefined
      ? []
      : [
          {
            id,
            type: "text",
            text,
            x: whole(place.x * scale - width / 2),
            y: whole(place.y * scale - height / 2),
            width,
            height,
            ...(color === undefined ? {} : { color }),
          },
        ];
  };
  const nodes = [
    // A first line written as a heading is the title of a card.
    ...graph.hubs.flatMap(({ id, label }) => card(id, `# ${label}`, THEME)),
    ...graph.nodes.flatMap(({ id, label, group }) =>
      card(id, label, KEYWORD, group === undefined ? undefined : String((group % 6) + 1)),
    ),
  ];
  const held = new Set(nodes.map(({ id }) => id));
  const edges = [...graph.edges, ...graph.links]
    .filter(({ a, b }) => held.has(a) && held.has(b))
    .map(
      ({ key, kind, a, b, weight }): CanvasEdge => ({
        id: key,
        fromNode: a,
        toNode: b,
        // Only a theme under its parent has a direction.
        toEnd: kind === "parent" ? "arrow" : "none",
        ...(kind === "co" ? { label: String(weight) } : {}),
      }),
    );
  return { nodes, edges };
}

import { forwardRef, useMemo } from "react";
import { type GraphHandle, type GraphLine, type GraphNode, GraphView } from "../../ui/GraphView";
import type { Point } from "../../ui/graph-layout";
import {
  DASH,
  diameter,
  edgeWidth,
  HUB_FONT,
  HUB_SIDE,
  labelSize,
  type MapGraph,
  plural,
  sentence,
  THEME_LINE_WIDTH,
} from "./vocabulary-map";

const HEAVIER = 2.5;

/**
 * The graph of the vocabulary map: circles sized by sources, coloured by theme, linked by lines whose width is the
 * sources in common; with Theme links on, rounded squares for the themes, hung from the keywords they include (dotted)
 * and from their parent theme (dash-dot). GraphView draws it.
 */
export const GraphCanvas = forwardRef<
  GraphHandle,
  {
    graph: MapGraph;
    positions: ReadonlyMap<string, Point>;
    /** The keyword or theme hub selected; none while a line is. */
    selected: string | undefined;
    /** The line selected (its key), drawn heavier with the others faded. */
    edgeKey: string | undefined;
    /** The item whose button has keyboard focus: its line (or hub) is drawn heavier too. */
    focusKey: string | undefined;
    groups: readonly string[];
    totalSources: number;
    /** The name of a keyword or of a theme. */
    label(id: string): string;
    onSelect(id: string): void;
    onSelectEdge(key: string): void;
    onBackground(): void;
    onZoom(percent: number): void;
  }
>(function GraphCanvas(
  { graph, positions, selected, edgeKey, focusKey, groups, totalSources, label, ...on },
  handle,
) {
  const nodes = useMemo(
    (): GraphNode[] => [
      ...graph.nodes.map((node) => ({
        id: node.id,
        label: node.label,
        value: node.value,
        size: diameter(node.value),
        font: labelSize(node.value),
        group: node.group,
        tip: (
          <>
            <b>{node.label}</b>
            <br />
            {node.value} of {totalSources} sources
            {node.group === undefined ? "" : ` · ${(groups[node.group] ?? "").toLowerCase()}`}
          </>
        ),
      })),
      ...graph.hubs.map((hub) => ({
        id: hub.id,
        label: hub.label,
        value: 0,
        size: HUB_SIDE,
        font: HUB_FONT,
        square: true,
        tip: (
          <>
            <b>{hub.label}</b>
            <br />
            Theme · {plural(hub.includes.length, "keyword", "keywords")} in view
          </>
        ),
      })),
    ],
    [graph, groups, totalSources],
  );
  const lines = useMemo(
    () =>
      [...graph.edges, ...graph.links].map((edge): GraphLine => {
        const { key, a, b } = edge;
        const said = sentence(edge, label);
        if (edge.kind !== "co") {
          const width = THEME_LINE_WIDTH[edge.kind];
          return {
            key,
            a,
            b,
            width,
            touched: width,
            active: 2.2 + HEAVIER,
            dash: DASH[edge.kind],
            strong: true,
            kind: edge.kind,
            tip: said,
          };
        }
        const width = edgeWidth(edge.weight);
        return {
          key,
          a,
          b,
          width,
          touched: Math.round((0.6 + Math.sqrt(edge.weight) * 0.9) * 10) / 10,
          active: Math.max(width, 2.2) + HEAVIER,
          tip: (
            <>
              {said}
              <br />
              <b>{plural(edge.weight, "article", "articles")}</b> in common
            </>
          ),
        };
      }),
    [graph, label],
  );
  return (
    <GraphView
      ref={handle}
      nodes={nodes}
      lines={lines}
      positions={positions}
      selected={selected}
      lineKey={edgeKey}
      focusKey={focusKey}
      onSelect={on.onSelect}
      onSelectLine={on.onSelectEdge}
      onBackground={on.onBackground}
      onZoom={on.onZoom}
    />
  );
});

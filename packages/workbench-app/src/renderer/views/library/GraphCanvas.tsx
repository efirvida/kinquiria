import { Trans, useLingui } from "@lingui/react/macro";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  boundsOf,
  curveOf,
  DASH,
  diameter,
  edgeWidth,
  fitView,
  HUB_FONT,
  HUB_SIDE,
  inView,
  labelSize,
  type MapEdge,
  type MapGraph,
  neighbours,
  type Point,
  sentence,
  sharedPhrase,
  THEME_LINE_WIDTH,
} from "./vocabulary-map";

/** How many of the largest keywords carry a label before one is selected (vocabulary-map.js: `labelled: 12`). */
const LABELLED = 12;

let measurer: CanvasRenderingContext2D | null | undefined;
/** The width of a label as the page draws it, for the outlined pill behind a theme's name. */
function textWidth(text: string, size: number, weight: number): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (measurer === null) return text.length * size * 0.6;
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
  measurer.font = `${weight} ${size}px ${family}`;
  return measurer.measureText(text).width;
}
/** The padding of a theme label's pill around its text (graph-view text-background-padding). */
const PILL_PAD = 3;

export interface GraphCanvasHandle {
  zoomBy(factor: number): void;
  fit(): void;
}

interface Tip {
  readonly x: number;
  readonly y: number;
  readonly content: React.ReactNode;
}

/**
 * The graph canvas of the vocabulary map (docs/design/mockups/graph-view.js, points look): circles sized by sources,
 * coloured and read by theme, linked by lines whose width is the sources in common; with Theme links on, rounded squares
 * for the themes, hung from the keywords they include (dotted) and from their parent theme (dash-dot). It is drawn from
 * the model's positions, takes the colours from the page's variables and draws nothing the data does not say. Scroll
 * zooms, a drag pans, a click selects a keyword, a theme or a line.
 */
export const GraphCanvas = forwardRef<
  GraphCanvasHandle,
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
    /** A click on empty canvas. */
    onBackground(): void;
    onZoom(percent: number): void;
  }
>(function GraphCanvas(
  {
    graph,
    positions,
    selected,
    edgeKey,
    focusKey,
    groups,
    totalSources,
    label,
    onSelect,
    onSelectEdge,
    onBackground,
    onZoom,
  },
  handle,
) {
  const { t } = useLingui();
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string>();
  const [tip, setTip] = useState<Tip>();
  const [panning, setPanning] = useState(false);
  const base = useRef(1);
  const drag = useRef<{ x: number; y: number; moved: boolean } | undefined>(undefined);

  useLayoutEffect(() => {
    const element = host.current;
    if (element === null) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Spread the laid-out points so the graph fills the box at zoom 1: sizes and fonts keep their pixel size.
  const placed = useMemo(() => {
    const box = boundsOf(positions.values());
    const pad = 130;
    const k = Math.max(
      0.5,
      Math.min(
        4,
        (size.width - pad) / Math.max(1, box.x2 - box.x1 - 40),
        (size.height - pad) / Math.max(1, box.y2 - box.y1 - 40),
      ),
    );
    const cx = (box.x1 + box.x2) / 2;
    const cy = (box.y1 + box.y2) / 2;
    return new Map(
      [...positions].map(([id, p]) => [id, { x: (p.x - cx) * k, y: (p.y - cy) * k }] as const),
    );
  }, [positions, size.width, size.height]);

  const fit = useCallback(() => {
    if (size.width === 0) return;
    // The view fits the labels too (Cytoscape's fit counts them), so a name at the right edge is never cut off.
    const reach: Point[] = [];
    for (const [id, p] of placed) {
      const node = graph.nodes.find((candidate) => candidate.id === id);
      const half = (node === undefined ? HUB_SIDE : diameter(node.value)) / 2;
      const text =
        node === undefined
          ? textWidth(label(id), HUB_FONT, 700) + 2
          : textWidth(node.label, labelSize(node.value), 400);
      reach.push({ x: p.x - half, y: p.y }, { x: p.x + half + 7 + text, y: p.y });
    }
    const next = fitView(boundsOf(reach), size.width, size.height);
    base.current = next.zoom;
    setView(next);
    onZoom(100);
  }, [placed, graph.nodes, label, size.width, size.height, onZoom]);
  useEffect(() => fit(), [fit]);

  const zoomTo = useCallback(
    (factor: number, at?: Point) => {
      setView((current) => {
        const low = base.current * 0.4;
        const high = base.current * 6;
        const zoom = Math.min(high, Math.max(low, current.zoom * factor));
        const centre = at ?? { x: size.width / 2, y: size.height / 2 };
        const next = {
          zoom,
          x: centre.x - ((centre.x - current.x) / current.zoom) * zoom,
          y: centre.y - ((centre.y - current.y) / current.zoom) * zoom,
        };
        onZoom(Math.round((zoom / base.current) * 100));
        return next;
      });
    },
    [size.width, size.height, onZoom],
  );
  useImperativeHandle(handle, () => ({ zoomBy: (factor) => zoomTo(factor), fit }), [zoomTo, fit]);

  // A wheel listener that can stop the page from scrolling has to be non-passive.
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoomTo(event.deltaY < 0 ? 1.1 : 0.91, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoomTo]);

  const lines = useMemo(() => [...graph.edges, ...graph.links], [graph.edges, graph.links]);
  const near = useMemo(
    () =>
      new Map(
        selected === undefined
          ? []
          : neighbours(lines, selected).map((n) => [n.id, n.weight] as const),
      ),
    [lines, selected],
  );
  const hasNear = near.size > 0;
  // The ends of a selected or focused line are named on the map, whatever their size.
  const ends = useMemo(() => {
    const out = new Set<string>();
    for (const edge of lines)
      if (edge.key === edgeKey || edge.key === focusKey) {
        out.add(edge.a);
        out.add(edge.b);
      }
    return out;
  }, [lines, edgeKey, focusKey]);
  const focusHub = focusKey?.startsWith("h:") === true ? focusKey.slice(2) : undefined;
  const biggest = useMemo(
    () =>
      new Set(
        [...graph.nodes]
          .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))
          .slice(0, LABELLED)
          .map((node) => node.id),
      ),
    [graph.nodes],
  );
  const byId = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node] as const)),
    [graph.nodes],
  );

  const showTip = (event: React.PointerEvent, content: React.ReactNode) =>
    setTip({ x: event.clientX, y: event.clientY, content });

  const edgeTip = (edge: MapEdge) =>
    edge.kind === "co" ? (
      <>
        {sentence(edge, label)}
        <br />
        <b>{sharedPhrase(edge.weight)}</b>
        {edge.inferred && <Trans> · suggested keywords</Trans>}
      </>
    ) : (
      sentence(edge, label)
    );

  const drawEdge = (edge: MapEdge) => {
    const a = placed.get(edge.a);
    const b = placed.get(edge.b);
    if (!a || !b) return null;
    const active = edge.key === edgeKey || edge.key === focusKey;
    const incident = edge.a === selected || edge.b === selected;
    const faded = hasNear && !incident;
    const curve = curveOf(a, b, edge.a, edge.b).d;
    const group = edge.kind === "co" ? byId.get(edge.a)?.group : undefined;
    const base =
      edge.kind === "co"
        ? incident
          ? Math.round((0.6 + Math.sqrt(edge.weight) * 0.9) * 10) / 10
          : edgeWidth(edge.weight)
        : THEME_LINE_WIDTH[edge.kind];
    const width = active
      ? Math.max(edge.kind === "co" ? edgeWidth(edge.weight) : 1.5, 2.2) + 2.5
      : base;
    const style: React.CSSProperties = {};
    if (active) style.stroke = "var(--ink)";
    else if (edge.kind !== "co") style.stroke = "var(--primary)";
    else if (group !== undefined) style.stroke = `var(--series-${(group % 8) + 1})`;
    if (active) style.strokeOpacity = 1;
    else if (edgeKey !== undefined) style.strokeOpacity = 0.14;
    return (
      <g key={edge.key} data-key={edge.key}>
        <path
          className={`gc-edge${edge.kind === "co" ? "" : ` is-${edge.kind}`}${incident ? " is-incident" : ""}${faded ? " is-faded" : ""}`}
          d={curve}
          strokeWidth={width}
          {...(edge.kind === "co"
            ? edge.inferred
              ? { strokeDasharray: "4 3" }
              : {}
            : { strokeDasharray: DASH[edge.kind].join(" ") })}
          style={style}
        />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer hit area over a drawn edge; the figure is described by its label (docs/design/mockups/library-chart.html) */}
        <path
          className="gc-hit"
          d={curve}
          onClick={() => {
            if (!drag.current?.moved) onSelectEdge(edge.key);
          }}
          onPointerEnter={(event) => showTip(event, edgeTip(edge))}
          onPointerLeave={() => setTip(undefined)}
        />
      </g>
    );
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click on the empty canvas only clears the selection; every item has its own keyboard route
    // biome-ignore lint/a11y/noStaticElementInteractions: the canvas is a drawing that pans with the pointer; its label says what it is (docs/design/mockups/library-chart.html)
    <div
      ref={host}
      className={`gc-canvas${panning ? " is-panning" : ""}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = { x: event.clientX, y: event.clientY, moved: false };
      }}
      onPointerMove={(event) => {
        const held = drag.current;
        if (held === undefined) return;
        const dx = event.clientX - held.x;
        const dy = event.clientY - held.y;
        if (!held.moved && Math.hypot(dx, dy) < 4) return;
        // The pointer is captured only once it is a drag, so that a click still reaches the node under it.
        if (!held.moved) event.currentTarget.setPointerCapture(event.pointerId);
        held.moved = true;
        held.x = event.clientX;
        held.y = event.clientY;
        setPanning(true);
        setTip(undefined);
        setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
      }}
      onClick={(event) => {
        if (drag.current?.moved) return;
        if (!(event.target as Element).closest(".gc-node, .gc-hit")) onBackground();
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
        setPanning(false);
        window.setTimeout(() => {
          drag.current = undefined;
        }, 0);
      }}
    >
      <svg className="gc-svg" width={size.width} height={size.height} aria-hidden="true">
        <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
          {lines.filter((edge) => edge.key !== edgeKey && edge.key !== focusKey).map(drawEdge)}
          {graph.nodes.map((node) => {
            const p = placed.get(node.id);
            if (!p) return null;
            const isSel = node.id === selected;
            const isNear = near.has(node.id);
            const dim = hasNear && !isSel && !isNear;
            const r = (diameter(node.value) + (isSel ? 4 : 0)) / 2;
            const labelled =
              isSel || isNear || hover === node.id || biggest.has(node.id) || ends.has(node.id);
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: the figure is a drawing; its label says what it is (docs/design/mockups/vocabulary-map.html)
              <g
                key={node.id}
                className={`gc-node${isSel ? " is-sel" : ""}${dim ? " is-dim" : ""}`}
                data-id={node.id}
                onClick={() => {
                  if (!drag.current?.moved) onSelect(node.id);
                }}
                onPointerEnter={(event) => {
                  setHover(node.id);
                  showTip(
                    event,
                    <>
                      <b>{node.label}</b>
                      <br />
                      {t`${node.value} of ${totalSources} references`}
                      {node.group === undefined
                        ? ` · ${t`no theme`}`
                        : ` · ${groups[node.group] ?? ""}`}
                    </>,
                  );
                }}
                onPointerLeave={() => {
                  setHover(undefined);
                  setTip(undefined);
                }}
              >
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={r}
                  style={{
                    fill:
                      node.group === undefined
                        ? "var(--ink-muted)"
                        : `var(--series-${(node.group % 8) + 1})`,
                  }}
                />
                {labelled && (
                  <text
                    x={isSel ? p.x : p.x + r + 5}
                    y={isSel ? p.y - r - 9 : p.y}
                    textAnchor={isSel ? "middle" : "start"}
                    dominantBaseline={isSel ? "auto" : "central"}
                    fontSize={labelSize(node.value) + (isSel ? 2 : 0)}
                    fontWeight={isSel ? 700 : isNear ? 500 : 400}
                  >
                    {node.label}
                  </text>
                )}
              </g>
            );
          })}
          {graph.hubs.map((hub) => {
            const p = placed.get(hub.id);
            if (!p) return null;
            const isSel = hub.id === selected;
            const dim = hasNear && !isSel && !near.has(hub.id);
            const side = HUB_SIDE + (isSel ? 4 : 0);
            const outlined = isSel || hub.id === focusHub;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: the figure is a drawing; its label says what it is (docs/design/mockups/vocabulary-map.html)
              <g
                key={hub.id}
                className={`gc-node gc-hub${isSel ? " is-sel" : ""}${dim ? " is-dim" : ""}${outlined ? " is-outlined" : ""}`}
                data-id={hub.id}
                onClick={() => {
                  if (!drag.current?.moved) onSelect(hub.id);
                }}
                onPointerEnter={(event) => {
                  setHover(hub.id);
                  showTip(
                    event,
                    <>
                      <b>{hub.label}</b>
                      <br />
                      <Trans>Theme</Trans> · {inView(hub.includes.length)}
                    </>,
                  );
                }}
                onPointerLeave={() => {
                  setHover(undefined);
                  setTip(undefined);
                }}
              >
                <rect
                  x={p.x - side / 2}
                  y={p.y - side / 2}
                  width={side}
                  height={side}
                  rx={side / 4}
                />
                {(() => {
                  const width = textWidth(hub.label, HUB_FONT, 700);
                  const x = isSel ? p.x - width / 2 : p.x + side / 2 + 7;
                  const base = isSel ? p.y - side / 2 - 9 : p.y + 4;
                  return (
                    <>
                      <rect
                        className="gc-pill"
                        x={x - PILL_PAD}
                        y={base - HUB_FONT - PILL_PAD + 2}
                        width={width + PILL_PAD * 2}
                        height={HUB_FONT + PILL_PAD * 2 + 1}
                        rx={(HUB_FONT + PILL_PAD * 2 + 1) / 2}
                      />
                      <text x={x} y={base} fontSize={HUB_FONT} fontWeight={700}>
                        {hub.label}
                      </text>
                    </>
                  );
                })()}
              </g>
            );
          })}
          {lines.filter((edge) => edge.key === edgeKey || edge.key === focusKey).map(drawEdge)}
        </g>
      </svg>
      {tip !== undefined && (
        <div className="gc-tip" role="tooltip" style={{ left: tip.x + 12, top: tip.y + 12 }}>
          {tip.content}
        </div>
      )}
    </div>
  );
});

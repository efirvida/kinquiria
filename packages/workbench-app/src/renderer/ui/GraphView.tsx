import "../styles/graph.css";
import {
  type CSSProperties,
  forwardRef,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BEND,
  type Box,
  boundsOf,
  curveOf,
  fanOut,
  fitView,
  frameOf,
  type Point,
} from "./graph-layout";
import { Icon } from "./Icon";

/** A graph is drawn as points, or as cards one can read (graph-view.js `setLook`). */
export type GraphLook = "points" | "cards";

export interface GraphCardTag {
  readonly text: string;
  readonly vocabulary: boolean;
}
export interface GraphNode {
  readonly id: string;
  readonly label: string;
  /** What it is sized by: the largest carry their name before anything is selected. */
  readonly value: number;
  /** Its diameter, or the side of a square, in pixels at zoom 1; and the size of its name. */
  readonly size: number;
  readonly font: number;
  /** The index of its group: its colour, and its frame. */
  readonly group?: number | undefined;
  /** A rounded square in the main colour, its name always shown in a pill (a theme of the vocabulary). */
  readonly square?: boolean;
  readonly tip: ReactNode;
  readonly card?: { readonly under: string; readonly tags: readonly GraphCardTag[] };
}
export interface GraphLine {
  readonly key: string;
  readonly a: string;
  readonly b: string;
  readonly width: number;
  /** Its width when it touches the selected node, and when it is itself selected. */
  readonly touched: number;
  readonly active: number;
  readonly dash?: readonly number[] | undefined;
  /** In the main colour, not in the colour of its first node. */
  readonly strong?: boolean;
  /** A class of its own (`gc-edge is-…`). */
  readonly kind?: string;
  readonly tip: ReactNode;
}

export interface GraphHandle {
  zoomBy(factor: number): void;
  fit(): void;
  /** Where the nodes are now, those moved by hand included, at the scale they are drawn at. */
  places(): ReadonlyMap<string, Point>;
}

export const CARD = { width: 240, height: 84 } as const;
/** The room between a group's frame and its nodes. */
export const FRAME_PAD = 22;
/** How many of the largest nodes carry a label before one is selected (`labelled: 12`). */
const LABELLED = 12;
/** The padding of a square's name inside its pill. */
const PILL_PAD = 3;
/** The empty room kept beside the drawing when it is spread over the box. */
const SPREAD_PAD = 130;

let measurer: CanvasRenderingContext2D | null | undefined;
/** The width of a label as the page draws it. */
function textWidth(text: string, size: number, weight: number): number {
  measurer ??= document.createElement("canvas").getContext("2d");
  if (measurer === null) return text.length * size * 0.6;
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
  measurer.font = `${weight} ${size}px ${family}`;
  return measurer.measureText(text).width;
}

const colourOf = (group: number | undefined): string =>
  group === undefined ? "var(--ink-muted)" : `var(--series-${(group % 8) + 1})`;

interface Tip {
  readonly x: number;
  readonly y: number;
  readonly content: ReactNode;
}

/**
 * The one component that draws a graph of the project's data (docs/design/mockups/graph-view.js, ADR-0013 decision 15):
 * the vocabulary map, the graph of notes. A view gives it nodes, lines, groups and their places; it owns the look, the
 * selection and what it fades, the names, the zoom and the moves. It draws nothing the data does not say. Scroll zooms,
 * a drag on the background pans, a click selects.
 */
export const GraphView = forwardRef<
  GraphHandle,
  {
    nodes: readonly GraphNode[];
    lines: readonly GraphLine[];
    positions: ReadonlyMap<string, Point>;
    /** The node selected; none while a line is. */
    selected: string | undefined;
    onSelect(id: string): void;
    /** The line selected and the item with keyboard focus, both drawn heavier, by key; `h:` and the id for a node. */
    lineKey?: string | undefined;
    focusKey?: string | undefined;
    onSelectLine?(key: string): void;
    /** A click on empty canvas. */
    onBackground(): void;
    onZoom(percent: number): void;
    /** The names of the groups, drawn as frames around their nodes; absent, a group is only a colour. */
    frames?: readonly string[];
    look?: GraphLook;
    /** The tag the cards are read by: a card without it fades. */
    tag?: string | undefined;
    onTag?(tag: string): void;
    /** The nodes can be moved by hand. */
    movable?: boolean;
    /** How much a line alone between two nodes bends. */
    bend?: number;
  }
>(function GraphView(
  {
    nodes,
    lines,
    positions,
    selected,
    onSelect,
    lineKey,
    focusKey,
    onSelectLine,
    onBackground,
    onZoom,
    frames,
    look = "points",
    tag,
    onTag,
    movable = false,
    bend = BEND,
  },
  handle,
) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string>();
  const [tip, setTip] = useState<Tip>();
  const [panning, setPanning] = useState(false);
  /** Nodes the person moved, over the layout; a new layout starts again. */
  const [moved, setMoved] = useState<{ of: unknown; at: ReadonlyMap<string, Point> }>();
  const base = useRef(1);
  const drag = useRef<{ x: number; y: number; moved: boolean; node?: string } | undefined>(
    undefined,
  );
  const cards = look === "cards";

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
  const spread = useMemo(() => {
    const box = boundsOf(positions.values());
    const [w, h] = cards ? [CARD.width, CARD.height] : [40, 40];
    const k = Math.max(
      // Frames that were laid out apart stay apart: they are never pressed together, the view zooms out instead.
      frames !== undefined ? 1 : 0.5,
      Math.min(
        4,
        (size.width - SPREAD_PAD - (cards ? w : 0)) / Math.max(1, box.x2 - box.x1 - 40),
        (size.height - SPREAD_PAD - (cards ? h : 0)) / Math.max(1, box.y2 - box.y1 - 40),
      ),
    );
    const cx = (box.x1 + box.x2) / 2;
    const cy = (box.y1 + box.y2) / 2;
    return new Map(
      [...positions].map(([id, p]) => [id, { x: (p.x - cx) * k, y: (p.y - cy) * k }] as const),
    );
  }, [positions, size.width, size.height, cards, frames]);
  const placed = useMemo(
    () => (moved?.of === spread ? new Map([...spread, ...moved.at]) : spread),
    [spread, moved],
  );

  const framesOf = useCallback(
    (at: ReadonlyMap<string, Point>) =>
      (frames ?? []).flatMap((name, group) => {
        const members = nodes.flatMap((node) => {
          const p = node.group === group ? at.get(node.id) : undefined;
          if (p === undefined) return [];
          if (cards) return [{ at: p, ...CARD }];
          // The name is part of the node: the frame goes round both.
          const width = textWidth(node.label, node.font, 400);
          return [
            { at: p, width: node.size, height: node.size },
            { at: { x: p.x + node.size / 2 + 7 + width / 2, y: p.y }, width, height: node.font },
          ];
        });
        const count = cards ? members.length : members.length / 2;
        return count === 0
          ? []
          : [{ group, label: `${name} · ${count}`, box: frameOf(members, FRAME_PAD) }];
      }),
    [frames, nodes, cards],
  );

  const fit = useCallback(() => {
    if (size.width === 0) return;
    // The view fits the names too, so one at the right edge is never cut off.
    const reach: Point[] = [];
    for (const node of nodes) {
      const p = spread.get(node.id);
      if (p === undefined) continue;
      if (cards) {
        reach.push(
          { x: p.x - CARD.width / 2, y: p.y - CARD.height / 2 },
          { x: p.x + CARD.width / 2, y: p.y + CARD.height / 2 },
        );
        continue;
      }
      const half = node.size / 2;
      const text =
        textWidth(node.label, node.font, node.square ? 700 : 400) + (node.square ? 2 : 0);
      reach.push({ x: p.x - half, y: p.y }, { x: p.x + half + 7 + text, y: p.y });
    }
    for (const { box } of framesOf(spread))
      reach.push({ x: box.x1, y: box.y1 - 20 }, { x: box.x2, y: box.y2 });
    const next = fitView(boundsOf(reach), size.width, size.height);
    base.current = next.zoom;
    setView(next);
    onZoom(100);
  }, [spread, nodes, framesOf, cards, size.width, size.height, onZoom]);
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
  useImperativeHandle(
    handle,
    () => ({ zoomBy: (factor) => zoomTo(factor), fit, places: () => placed }),
    [zoomTo, fit, placed],
  );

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

  const near = useMemo(
    () =>
      new Set(
        selected === undefined
          ? []
          : lines.flatMap(({ a, b }) => (a === selected ? [b] : b === selected ? [a] : [])),
      ),
    [lines, selected],
  );
  const hasNear = near.size > 0;
  // The ends of a selected or focused line are named on the map, whatever their size.
  const ends = useMemo(
    () =>
      new Set(
        lines.flatMap((line) =>
          line.key === lineKey || line.key === focusKey ? [line.a, line.b] : [],
        ),
      ),
    [lines, lineKey, focusKey],
  );
  const focused = focusKey?.startsWith("h:") === true ? focusKey.slice(2) : undefined;
  const biggest = useMemo(
    () =>
      new Set(
        nodes
          .filter((node) => !node.square)
          .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))
          .slice(0, LABELLED)
          .map((node) => node.id),
      ),
    [nodes],
  );
  const groupOf = useMemo(
    () => new Map(nodes.map((node) => [node.id, node.group] as const)),
    [nodes],
  );
  const bends = useMemo(() => fanOut(lines, bend), [lines, bend]);
  const dimmed = (node: GraphNode): boolean =>
    tag !== undefined
      ? node.card?.tags.some((one) => one.text === tag) !== true
      : hasNear && node.id !== selected && !near.has(node.id);

  const showTip = (event: PointerEvent, content: ReactNode) =>
    setTip({ x: event.clientX, y: event.clientY, content });
  const over = (node: GraphNode) => ({
    onPointerEnter: (event: PointerEvent) => {
      setHover(node.id);
      if (drag.current === undefined && !cards) showTip(event, node.tip);
    },
    onPointerLeave: () => {
      setHover(undefined);
      setTip(undefined);
    },
  });
  /** A press on a node that can be moved: it is the node that follows the pointer, not the view. */
  const hold = (id: string) =>
    movable
      ? {
          onPointerDown: (event: PointerEvent) => {
            if (event.button !== 0) return;
            drag.current = { x: event.clientX, y: event.clientY, moved: false, node: id };
            event.stopPropagation();
          },
        }
      : {};
  const pick = (id: string) => {
    if (!drag.current?.moved) onSelect(id);
  };

  const drawLine = (line: GraphLine) => {
    const a = placed.get(line.a);
    const b = placed.get(line.b);
    if (!a || !b) return null;
    const active = line.key === lineKey || line.key === focusKey;
    const incident = line.a === selected || line.b === selected;
    const faded = hasNear && !incident;
    const curve = curveOf(a, b, line.a, line.b, bends.get(line.key)).d;
    const group = groupOf.get(line.a);
    const style: CSSProperties = {};
    if (active) style.stroke = "var(--ink)";
    else if (line.strong) style.stroke = "var(--primary)";
    else if (group !== undefined) style.stroke = colourOf(group);
    if (active) style.strokeOpacity = 1;
    else if (lineKey !== undefined) style.strokeOpacity = 0.14;
    return (
      <g key={line.key} data-key={line.key}>
        <path
          className={`gc-edge${line.kind === undefined ? "" : ` is-${line.kind}`}${incident ? " is-incident" : ""}${faded ? " is-faded" : ""}`}
          d={curve}
          strokeWidth={active ? line.active : incident ? line.touched : line.width}
          {...(line.dash === undefined ? {} : { strokeDasharray: line.dash.join(" ") })}
          style={style}
        />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer hit area over a drawn line; the figure is described by its label (docs/design/mockups/vocabulary-map.html) */}
        <path
          className={`gc-hit${onSelectLine === undefined ? " is-plain" : ""}`}
          d={curve}
          onClick={() => {
            if (!drag.current?.moved) onSelectLine?.(line.key);
          }}
          onPointerEnter={(event) => showTip(event, line.tip)}
          onPointerLeave={() => setTip(undefined)}
        />
      </g>
    );
  };

  const drawPoint = (node: GraphNode) => {
    const p = placed.get(node.id);
    if (!p) return null;
    const isSel = node.id === selected;
    const isNear = near.has(node.id);
    const r = (node.size + (isSel ? 4 : 0)) / 2;
    const named = isSel || isNear || hover === node.id || biggest.has(node.id) || ends.has(node.id);
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: the figure is a drawing; its label says what it is (docs/design/mockups/vocabulary-map.html)
      <g
        key={node.id}
        className={`gc-node${isSel ? " is-sel" : ""}${dimmed(node) ? " is-dim" : ""}`}
        data-id={node.id}
        onClick={() => pick(node.id)}
        {...hold(node.id)}
        {...over(node)}
      >
        <circle cx={p.x} cy={p.y} r={r} style={{ fill: colourOf(node.group) }} />
        {named && (
          <text
            x={isSel ? p.x : p.x + r + 5}
            y={isSel ? p.y - r - 9 : p.y}
            textAnchor={isSel ? "middle" : "start"}
            dominantBaseline={isSel ? "auto" : "central"}
            fontSize={node.font + (isSel ? 2 : 0)}
            fontWeight={isSel ? 700 : isNear ? 500 : 400}
          >
            {node.label}
          </text>
        )}
      </g>
    );
  };

  const drawSquare = (node: GraphNode) => {
    const p = placed.get(node.id);
    if (!p) return null;
    const isSel = node.id === selected;
    const side = node.size + (isSel ? 4 : 0);
    const width = textWidth(node.label, node.font, 700);
    const x = isSel ? p.x - width / 2 : p.x + side / 2 + 7;
    const line = isSel ? p.y - side / 2 - 9 : p.y + 4;
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: the figure is a drawing; its label says what it is (docs/design/mockups/vocabulary-map.html)
      <g
        key={node.id}
        className={`gc-node gc-hub${isSel ? " is-sel" : ""}${dimmed(node) ? " is-dim" : ""}${isSel || node.id === focused ? " is-outlined" : ""}`}
        data-id={node.id}
        onClick={() => pick(node.id)}
        {...over(node)}
      >
        <rect x={p.x - side / 2} y={p.y - side / 2} width={side} height={side} rx={side / 4} />
        <rect
          className="gc-pill"
          x={x - PILL_PAD}
          y={line - node.font - PILL_PAD + 2}
          width={width + PILL_PAD * 2}
          height={node.font + PILL_PAD * 2 + 1}
          rx={(node.font + PILL_PAD * 2 + 1) / 2}
        />
        <text x={x} y={line} fontSize={node.font} fontWeight={700}>
          {node.label}
        </text>
      </g>
    );
  };

  /** A card is HTML over the drawing: crisp text, and tags that are the page's own (graph-view.js `cardsBuild`). */
  const drawCard = (node: GraphNode) => {
    const p = placed.get(node.id);
    if (!p || node.card === undefined) return null;
    const dim = dimmed(node);
    return (
      // biome-ignore lint/a11y/useSemanticElements: the mockup draws the card as a div with role=group (docs/design/mockups/graph-view.js)
      // biome-ignore lint/a11y/useKeyWithClickEvents: the list of notes is the keyboard route to every note
      <div
        key={node.id}
        className={`gv-card${node.id === selected ? " is-sel" : ""}${dim ? " is-dim" : ""}`}
        role="group"
        aria-label={node.label}
        style={
          {
            "--c": colourOf(node.group),
            transform: `translate(${view.x + p.x * view.zoom - CARD.width / 2}px,${view.y + p.y * view.zoom - CARD.height / 2}px) scale(${view.zoom})`,
            opacity: dim ? 0.45 : 1,
          } as CSSProperties
        }
        onClick={() => pick(node.id)}
        {...hold(node.id)}
        {...over(node)}
      >
        <b>{node.label}</b>
        <span className="gv-o">{node.card.under}</span>
        <div className="gv-t">
          {node.card.tags.slice(0, 3).map(({ text, vocabulary }) => (
            <button
              key={text}
              type="button"
              className={vocabulary ? "tag tag-solid" : "tag"}
              aria-pressed={text === tag}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onTag?.(text);
              }}
            >
              {vocabulary && <Icon name="tag" />}
              {vocabulary || text.startsWith("#") ? text : `#${text}`}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const drawFrame = ({ group, label, box }: { group: number; label: string; box: Box }) => (
    <g key={group} className="gc-frame" style={{ "--c": colourOf(group) } as CSSProperties}>
      <rect x={box.x1} y={box.y1} width={box.x2 - box.x1} height={box.y2 - box.y1} rx={10} />
      <text x={(box.x1 + box.x2) / 2} y={box.y1 - 6} textAnchor="middle" fontSize={13}>
        {label}
      </text>
    </g>
  );
  const isActive = (line: GraphLine) => line.key === lineKey || line.key === focusKey;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click on the empty canvas only clears the selection; every item has its own keyboard route
    // biome-ignore lint/a11y/noStaticElementInteractions: the canvas is a drawing that pans with the pointer; its label says what it is (docs/design/mockups/vocabulary-map.html)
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
        setTip(undefined);
        const node = held.node;
        if (node === undefined) {
          setPanning(true);
          setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
          return;
        }
        setMoved((now) => {
          const at = now?.of === spread ? now.at : new Map<string, Point>();
          const from = at.get(node) ?? spread.get(node) ?? { x: 0, y: 0 };
          return {
            of: spread,
            at: new Map([
              ...at,
              [node, { x: from.x + dx / view.zoom, y: from.y + dy / view.zoom }],
            ]),
          };
        });
      }}
      onClick={(event) => {
        if (drag.current?.moved) return;
        if (!(event.target as Element).closest(".gc-node, .gc-hit, .gv-card")) onBackground();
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
          {framesOf(placed).map(drawFrame)}
          {lines.filter((line) => !isActive(line)).map(drawLine)}
          {!cards && nodes.map((node) => (node.square ? drawSquare(node) : drawPoint(node)))}
          {lines.filter(isActive).map(drawLine)}
        </g>
      </svg>
      {cards && <div className="gv-cards">{nodes.map(drawCard)}</div>}
      {tip !== undefined && (
        <div className="gc-tip" role="tooltip" style={{ left: tip.x + 12, top: tip.y + 12 }}>
          {tip.content}
        </div>
      )}
    </div>
  );
});

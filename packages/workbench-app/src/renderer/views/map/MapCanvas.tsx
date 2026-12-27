import "@xyflow/react/dist/base.css";
import { useLingui } from "@lingui/react/macro";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  type NodeChange,
  ReactFlow,
  useReactFlow,
  useUpdateNodeInternals,
} from "@xyflow/react";
import { type MouseEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { facing, type MapEdge, type MapNode, spreadEnds } from "../../ui/canvas";
import { Icon } from "../../ui/Icon";
import { Menu, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { DRAGGED_NOTE } from "../notes/NotesSide";
import { EDGE_TYPES, NODE_TYPES, useActions } from "./nodes";
import type { useMap } from "./useMap";
import { isSuggested, proposalOf, type SuggestedNode, type Suggestions } from "./useSuggested";

/** What a click on the canvas does: select, put a text card down, or join two cards. */
export type Tool = "select" | "text" | "connect";
export type Point = { readonly x: number; readonly y: number };

/** The whole map on screen, clear of the zoom buttons (map-canvas.js `FIT_PAD`). */
const FIT = {
  padding: { top: "24px", right: "24px", bottom: "56px", left: "24px" },
  maxZoom: 1.25,
} as const;

/** What the canvas draws: the cards of the map, and those the agent suggests for it. */
type Drawn = MapNode | SuggestedNode;

/** The arrowheads of the lines, in the colours of map.html; a line names the one it wants. */
function Arrowheads() {
  return (
    <svg className="map-defs" aria-hidden="true">
      <defs>
        {(["ah", "ah-sel", "ah-agent"] as const).map((id) => (
          <marker
            key={id}
            id={id}
            viewBox="0 0 12 12"
            refX="11"
            refY="6"
            markerWidth="12"
            markerHeight="12"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path className={id} d="M1 1.5L11 6 1 10.5 3.6 6z" />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

/**
 * A card measured in the moment between a paint and its effects keeps its size and loses the points where its lines end,
 * and xyflow does not measure it again: the map stayed without lines. Such a card is measured again here.
 */
function useMeasuredAgain(drawn: readonly Drawn[]) {
  const { getInternalNode } = useReactFlow<Drawn, MapEdge>();
  const measure = useUpdateNodeInternals();
  useEffect(() => {
    const lost = drawn.filter(
      ({ id, measured }) =>
        measured?.width !== undefined && getInternalNode(id)?.internals.handleBounds === undefined,
    );
    if (lost.length > 0) measure(lost.map(({ id }) => id));
  }, [drawn, getInternalNode, measure]);
}

/** The canvas of a map (map.html): its cards and lines, with the pointer and with the keys. */
export function MapCanvas({
  name,
  map,
  tool,
  onTool,
  from,
  onFrom,
  center,
  cardRows,
  lineRows,
  canvasRows,
  onOpen,
  onNewText,
  onDropNote,
  minimap,
  onMinimap,
  suggested,
}: {
  name: string;
  map: ReturnType<typeof useMap>;
  tool: Tool;
  onTool(tool: Tool): void;
  /** The card a line is being drawn from, with the Connect tool. */
  from: string | undefined;
  onFrom(id: string | undefined): void;
  /** Set to the middle of what is on screen, for what is added from outside the canvas. */
  center: RefObject<() => Point>;
  cardRows(id: string): readonly MenuRow[];
  lineRows(id: string): readonly MenuRow[];
  canvasRows(at: Point): readonly MenuRow[];
  /** What Enter does on a card that has no words of its own to write. */
  onOpen(id: string): void;
  onNewText(at: Point): void;
  /** A note was dragged from the side panel and left at this place. */
  onDropNote(path: string, at: Point): void;
  minimap: boolean;
  onMinimap(open: boolean): void;
  /** The cards the agent suggests: drawn with the map's, and apart from them. */
  suggested: Suggestions;
}) {
  const { t } = useLingui();
  const flow = useReactFlow<Drawn, MapEdge>();
  const { cards, edit, editing } = useActions();
  const [zoom, setZoom] = useState(100);
  const [menu, setMenu] = useState<{
    label: string;
    rows: readonly MenuRow[];
    at: MenuPoint;
    returnTo: HTMLElement | null;
  }>();
  const canvas = useRef<HTMLDivElement>(null);
  const pointer = useRef<Point>(undefined);

  const middle = (): Point => {
    const box = canvas.current?.getBoundingClientRect();
    return box === undefined
      ? { x: 0, y: 0 }
      : flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };
  center.current = middle;
  const fit = () => void flow.fitView({ ...FIT, duration: 180 });
  const zoomBy = (factor: number) => void flow.zoomTo(flow.getZoom() * factor, { duration: 180 });

  /** The file says what a card is; what is drawn of it (its name, its arrows) follows each edit. */
  const nodes = useMemo(
    () =>
      map.nodes.map((node): MapNode => {
        const card = cards.cards.get(node.id);
        const kind = card === undefined ? "" : cards.kindOf(card).label;
        return {
          ...node,
          ariaRole: "article",
          ariaLabel:
            card?.kind === "claim" ? t`Claim ${card.id}` : `${kind}: ${cards.nameOf(node.id)}`,
          domAttributes: node.selected ? { "aria-current": true } : {},
        };
      }),
    [map.nodes, cards, t],
  );
  const drawn = useMemo(
    (): Drawn[] => [
      ...nodes,
      ...suggested.nodes.map((node): SuggestedNode => {
        const { title } = node.data.suggested;
        return {
          ...node,
          ariaRole: "article",
          ariaLabel: t`Suggested by the agent: ${title}`,
          domAttributes: node.selected ? { "aria-current": true } : {},
        };
      }),
    ],
    [nodes, suggested.nodes, t],
  );
  useMeasuredAgain(drawn);
  const edges = useMemo(() => {
    const byId = new Map<string, Drawn>(
      [...map.nodes, ...suggested.nodes].map((node) => [node.id, node]),
    );
    const titles = new Map(
      suggested.nodes.map(({ id, data }) => [id, data.suggested.title] as const),
    );
    const nameOf = (id: string) => titles.get(id) ?? cards.nameOf(id);
    // A card taken off the map, and not yet out of its file, takes the line to it along.
    const lines = [...map.edges, ...suggested.edges.filter(({ target }) => byId.has(target))].map(
      (edge) => facing(edge, byId),
    );
    const ends = spreadEnds(lines, byId);
    return lines.map((edge): MapEdge => {
      const label = typeof edge.data?.edge.label === "string" ? edge.data.edge.label : "";
      const line = t`Line from ${nameOf(edge.source)} to ${nameOf(edge.target)}`;
      const agent = edge.data?.agent === true;
      const head = agent ? "ah-agent" : edge.selected ? "ah-sel" : "ah";
      return {
        ...edge,
        ...(edge.data === undefined ? {} : { data: { ...edge.data, ends: ends.get(edge.id) } }),
        type: "default",
        zIndex: 1,
        ...(agent ? { className: "is-agent" } : {}),
        ariaLabel: label === "" ? line : `${line}: ${label}`,
        ...(edge.data?.edge.toEnd !== "none" ? { markerEnd: head } : {}),
        ...(edge.data?.edge.fromEnd === "arrow" ? { markerStart: head } : {}),
      };
    });
  }, [map.nodes, map.edges, suggested.nodes, suggested.edges, cards, t]);

  const focusCanvas = () => canvas.current?.focus();
  const nodeOf = (target: EventTarget | null) =>
    (target as Element | null)?.closest<HTMLElement>(".react-flow__node") ?? null;
  const lineOf = (target: EventTarget | null): string | undefined =>
    (target as Element | null)?.closest<HTMLElement>("[data-edge]")?.dataset.edge ??
    (target as Element | null)?.closest<HTMLElement>(".react-flow__edge")?.dataset.id;

  const pickSuggested = (id: string) => {
    map.select(undefined);
    suggested.select(proposalOf(id));
  };
  const openMenu = (at: MenuPoint, target: EventTarget | null) => {
    const card = nodeOf(target);
    const line = lineOf(target);
    const id = card?.dataset.id;
    if (id !== undefined && isSuggested(id)) {
      pickSuggested(id);
      const decide = (decision: "accept" | "reject") => () =>
        void suggested.decide(proposalOf(id), decision);
      setMenu({
        label: t`Card`,
        rows: [
          { label: t`Accept`, icon: "check", run: decide("accept") },
          { label: t`Reject`, icon: "x", run: decide("reject") },
        ],
        at,
        returnTo: card,
      });
      return;
    }
    if (isSuggested(line)) return;
    if (id !== undefined) {
      map.select(id);
      setMenu({ label: t`Card`, rows: cardRows(id), at, returnTo: card });
    } else if (line !== undefined) {
      map.select(line, true);
      setMenu({ label: t`Line`, rows: lineRows(line), at, returnTo: canvas.current });
    } else {
      const place = flow.screenToFlowPosition({ x: at.x, y: at.y });
      const rows = canvasRows(place).map((row) =>
        typeof row === "object" && "icon" in row && row.icon === "maximize"
          ? { ...row, run: fit }
          : row,
      );
      setMenu({ label: t`Map`, rows, at, returnTo: canvas.current });
    }
  };
  const onContextMenu = (event: MouseEvent) => {
    if (
      (event.target as Element).closest(".cv-zoom, .cv-minimap, input, textarea, [contenteditable]")
    )
      return;
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY }, event.target);
  };
  const joinTo = (id: string) => {
    if (from === undefined) return onFrom(id);
    if (from !== id && !map.edges.some(({ source, target }) => source === from && target === id))
      map.connect({ source: from, target: id, sourceHandle: null, targetHandle: null });
    onTool("select");
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (menu !== undefined || target.closest("input, textarea, [contenteditable], .cv-zoom button"))
      return;
    const element = target.classList.contains("react-flow__node") ? target : null;
    const node = map.nodes.find(({ id }) => id === element?.dataset.id);
    const line = target.classList.contains("react-flow__edge") ? target.dataset.id : undefined;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (element !== null && isSuggested(element.dataset.id)) {
      // It is not a card of the map: its keys show it, and nothing of the map is copied or removed by them.
      if (event.key === "Enter" || event.key === " ") pickSuggested(element.dataset.id ?? "");
      if (["Enter", " ", "Delete", "Backspace"].includes(event.key)) return done();
      if (event.ctrlKey || event.metaKey) return;
    }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      done();
      const box = (
        node === undefined && line === undefined ? canvas.current : target
      )?.getBoundingClientRect();
      openMenu({ x: (box?.left ?? 0) + 8, y: (box?.top ?? 0) + 8 }, target);
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const card = node ?? map.nodes.find(({ selected }) => selected);
      switch (event.key.toLowerCase()) {
        case "c":
          if (
            card === undefined ||
            card.type === "group" ||
            window.getSelection()?.type === "Range"
          )
            return;
          map.copy(card);
          return done();
        case "v":
          if (map.copied === undefined) return;
          map.pasteCopied(pointer.current ?? middle());
          return done();
        case "g":
          if (card === undefined || card.type === "group") return;
          map.group(card);
          return done();
        default:
          return;
      }
    }
    if (event.altKey) return;
    const written =
      node !== undefined && (node.type === "group" || cards.cards.get(node.id)?.kind === "text");
    if (node !== undefined) {
      if (event.key === "Enter" || event.key === "F2") {
        if (written) edit(node.id);
        else if (event.key === "Enter") onOpen(node.id);
        return done();
      }
      if (event.key === " ") {
        if (tool === "connect") joinTo(node.id);
        else map.select(node.id);
        return done();
      }
      if (event.key === "]" && node.type !== "group") {
        map.bringForward(node.id);
        return done();
      }
      const step = event.shiftKey ? 40 : 10;
      const move = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[event.key];
      if (move !== undefined) {
        map.nudge(node.id, move[0] ?? 0, move[1] ?? 0);
        return done();
      }
    }
    if (line !== undefined) {
      if (event.key === "Enter" || event.key === "F2") {
        map.select(line, true);
        edit(line);
        return done();
      }
      if (event.key === " ") {
        map.select(line, true);
        return done();
      }
    }
    switch (event.key) {
      case "Delete":
      case "Backspace": {
        const ids = node === undefined ? [] : [node.id];
        const lines = line === undefined ? [] : [line];
        if (ids.length + lines.length === 0) {
          ids.push(...map.nodes.filter(({ selected }) => selected).map(({ id }) => id));
          lines.push(...map.edges.filter(({ selected }) => selected).map(({ id }) => id));
        }
        if (ids.length + lines.length === 0) return;
        for (const id of ids) map.removeNode(id);
        for (const id of lines) map.removeEdge(id);
        focusCanvas();
        return done();
      }
      case "+":
      case "=":
        zoomBy(1.25);
        return done();
      case "-":
        zoomBy(0.8);
        return done();
      case "0":
        fit();
        return done();
      case "v":
        onTool("select");
        return done();
      case "n":
        onTool("text");
        return done();
      case "c":
        onTool("connect");
        return done();
      case "Escape":
        onTool("select");
        map.select(undefined);
        return done();
    }
  };

  return (
    <>
      <Arrowheads />
      <ReactFlow<Drawn, MapEdge>
        // A selected group stays behind the cards it holds and the words of their lines.
        elevateNodesOnSelect={false}
        ref={canvas}
        className="cv"
        aria-label={t`Map: ${name}. Drag the background to pan, scroll to zoom, drag a card to move it. Right-click for actions.`}
        tabIndex={0}
        data-tool={tool}
        onKeyDown={onKeyDown}
        onContextMenu={onContextMenu}
        onPointerMove={(event) => {
          pointer.current = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
        }}
        nodes={drawn}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(DRAGGED_NOTE)) return;
          event.preventDefault();
          // What a dragged link allows on every system; the note itself is not moved.
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          const path = event.dataTransfer.getData(DRAGGED_NOTE);
          if (path === "") return;
          event.preventDefault();
          onDropNote(path, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
        }}
        onNodesChange={(changes) => {
          const own: NodeChange<MapNode>[] = [];
          for (const change of changes) {
            if (!("id" in change) || !isSuggested(change.id))
              own.push(change as NodeChange<MapNode>);
            else if (change.type === "select")
              suggested.select(change.selected ? proposalOf(change.id) : undefined);
            else if (change.type === "dimensions" && change.dimensions !== undefined)
              suggested.measure(change.id, change.dimensions);
          }
          if (own.length > 0) map.onNodesChange(own);
        }}
        onEdgesChange={map.onEdgesChange}
        onConnect={map.connect}
        onEdgeDoubleClick={(_, edge) => {
          if (!isSuggested(edge.id)) edit(edge.id);
        }}
        onMoveStart={() => setMenu(undefined)}
        onPaneClick={(event) => {
          setMenu(undefined);
          if (tool === "text") {
            onNewText(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
            onTool("select");
          } else {
            onFrom(undefined);
            if (editing === undefined) focusCanvas();
          }
        }}
        onNodeClick={(event, node) => {
          if (tool === "connect" && !isSuggested(node.id)) joinTo(node.id);
          const element = nodeOf(event.target);
          if (element !== null && !element.contains(document.activeElement)) element.focus();
        }}
        onMove={(_, viewport) => setZoom(Math.round(viewport.zoom * 100))}
        connectionMode={ConnectionMode.Loose}
        // The keys of the cards are the canvas's own (`onKeyDown`): the library's move by other steps and delete behind them.
        disableKeyboardA11y
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        fitView
        fitViewOptions={FIT}
        minZoom={0.2}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={2.6} />
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group (docs/design/mockups/map.html) */}
        <div className="cv-zoom" role="group" aria-label={t`Zoom`}>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Zoom out`}
            title={t`Zoom out (−)`}
            onClick={() => zoomBy(0.8)}
          >
            <Icon name="minus" />
          </button>
          <span className="tnum" aria-live="off">
            {zoom}%
          </span>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Zoom in`}
            title={t`Zoom in (+)`}
            onClick={() => zoomBy(1.25)}
          >
            <Icon name="plus" />
          </button>
          <span className="cv-zoom-sep" aria-hidden="true" />
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`Fit to content`}
            title={t`Fit to content (0)`}
            onClick={fit}
          >
            <Icon name="maximize" />
          </button>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group (docs/design/mockups/map.html) */}
        <div
          className={`cv-minimap${minimap ? "" : " is-collapsed"}`}
          role="group"
          aria-label={t`Small map`}
        >
          <button
            className="btn btn-ghost btn-icon btn-sm mm-toggle"
            type="button"
            aria-label={minimap ? t`Hide the small map` : t`Show the small map`}
            title={minimap ? t`Hide the small map` : t`Show the small map`}
            aria-expanded={minimap}
            onClick={() => onMinimap(!minimap)}
          >
            <Icon name="map" />
          </button>
          {minimap && (
            <MiniMap
              pannable
              zoomable
              nodeClassName={(node) => (isSuggested(node.id) ? "mm-node is-agent" : "")}
              ariaLabel={t`Small map of the whole canvas`}
            />
          )}
        </div>
      </ReactFlow>
      {menu !== undefined && (
        <Menu
          key={`${menu.at.x} ${menu.at.y}`}
          label={menu.label}
          rows={menu.rows}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) menu.returnTo?.focus();
          }}
        />
      )}
    </>
  );
}

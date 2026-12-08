import "@xyflow/react/dist/base.css";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { unavailable } from "../../ui/Unavailable";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { KIND_LABEL, type MapEdge, type MapNode, nodeName } from "./canvas";
import { NODE_TYPES, useActions } from "./nodes";
import { mapName } from "./SidePanel";
import type { useMap } from "./useMap";

export type Tool = "select" | "note" | "group" | "connect";
export function CanvasTools({ tool, onTool }: { tool: Tool; onTool(tool: Tool): void }) {
  const tools: { tool?: Tool; label: string; title?: string; icon: IconName; reason?: string }[] = [
    { tool: "select", label: "Select", title: "Select (V)", icon: "pointer" },
    {
      tool: "note",
      label: "Add text note",
      title: "Add text note (N): click the canvas",
      icon: "type",
    },
    { label: "Add reference from the library", icon: "library", reason: "Library reference nodes" },
    { label: "Add claim from the ledger", icon: "target", reason: "Ledger claim nodes" },
    { tool: "group", label: "Add group", title: "Add group: click the canvas", icon: "frame" },
    {
      tool: "connect",
      label: "Connect two nodes",
      title: "Connect (C): click a node, then another",
      icon: "link",
    },
  ];
  return (
    <>
      <fieldset className="seg" aria-label="Canvas tools">
        {tools.map((item) => (
          <button
            key={item.label}
            type="button"
            aria-label={item.label}
            title={item.title}
            aria-pressed={tool === item.tool}
            {...(item.reason ? unavailable(item.reason) : {})}
            onClick={() => {
              if (item.tool) onTool(item.tool);
            }}
          >
            <Icon name={item.icon} />
          </button>
        ))}
      </fieldset>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        {...unavailable("Agent map proposals")}
      >
        <Icon name="sparkle" className="ico-agent" />
        Agent
        <span className="tab-count" title="Agent map proposals: not yet available">
          0
        </span>
      </button>
    </>
  );
}

/** Keep the file's metadata authoritative; rendered labels and markers follow each edit. */
function describe(nodes: readonly MapNode[], edges: readonly MapEdge[]) {
  const names = new Map(nodes.map((node) => [node.id, nodeName(node.data.node)]));
  return {
    nodes: nodes.map((node) => ({
      ...node,
      ariaLabel: `${KIND_LABEL[node.data.node.type]}: ${names.get(node.id)}`,
    })),
    edges: edges.map((edge): MapEdge => {
      const label = edge.data?.edge.label as string | undefined;
      return {
        ...edge,
        zIndex: 1,
        ariaLabel: `Connection from ${names.get(edge.source) ?? edge.source} to ${names.get(edge.target) ?? edge.target}${label ? `: ${label}` : ""}`,
        ...(label ? { label } : {}),
        ...(edge.data?.edge.toEnd !== "none"
          ? { markerEnd: { type: MarkerType.ArrowClosed } }
          : {}),
        ...(edge.data?.edge.fromEnd === "arrow"
          ? { markerStart: { type: MarkerType.ArrowClosed } }
          : {}),
      };
    }),
  };
}

type Props = {
  name: string;
  map: ReturnType<typeof useMap>;
  tool: Tool;
  onTool(tool: Tool): void;
  zoom: number;
  onZoom(zoom: number): void;
};
type Menu = {
  x: number;
  y: number;
  items: MenuItem[];
  returnTo: HTMLElement | null;
};

function Canvas({ name, map, tool, onTool, zoom, onZoom }: Props) {
  const flow = useReactFlow<MapNode, MapEdge>();
  const actions = useActions();
  const [minimap, setMinimap] = useState(true);
  const [from, setFrom] = useState<string>();
  useEffect(() => {
    if (tool !== "connect") setFrom(undefined);
  }, [tool]);
  const [clipboard, setClipboard] = useState<MapNode>();
  const [menu, setMenu] = useState<Menu>();
  const [label, setLabel] = useState<{ id: string; text: string }>();
  const closeMenu = useCallback(() => setMenu(undefined), []);
  const shown = useMemo(() => describe(map.nodes, map.edges), [map.nodes, map.edges]);
  const fit = () => void flow.fitView({ padding: 0.15 });
  const ask: MenuItem = {
    label: "Ask the agent",
    icon: "sparkle",
    reason: "Agent map context: not yet available",
  };
  const noteOf = (node: MapNode): string | undefined =>
    node.type === "file" && node.data.embed?.kind === "note"
      ? (node.data.node.file as string | undefined)
      : undefined;
  const nodeItems = (node: MapNode): MenuItem[] => [
    ...(noteOf(node) === undefined
      ? []
      : [
          {
            label: "Open note",
            icon: "file-text" as const,
            run: () => actions.openNote(noteOf(node) as string),
          },
        ]),
    ...(node.type === "text" || node.type === "group"
      ? [
          {
            label: node.type === "group" ? "Rename" : "Edit",
            icon: "pencil" as const,
            run: () => actions.edit(node.id),
          },
        ]
      : []),
    { label: "Copy", icon: "copy", run: () => setClipboard(structuredClone(node)) },
    {
      label: "Change kind",
      icon: "layers",
      reason: "Reference and claim kinds: not yet available",
    },
    { label: "Group", icon: "frame", run: () => map.group(node) },
    { label: "Bring forward", icon: "arrow-up", run: () => map.bringForward(node.id) },
    ask,
    { label: "Remove from map", icon: "trash", run: () => map.removeNode(node.id) },
  ];
  const edgeItems = (edge: MapEdge): MenuItem[] => [
    {
      label: "Label…",
      icon: "pencil",
      run: () => setLabel({ id: edge.id, text: String(edge.data?.edge.label ?? "") }),
    },
    { label: "Reverse", icon: "arrow-left-right", run: () => map.reverse(edge.id) },
    ask,
    { label: "Delete link", icon: "trash", run: () => map.removeEdge(edge.id) },
  ];
  const canvasItems = (x: number, y: number): MenuItem[] => {
    const at = flow.screenToFlowPosition({ x, y });
    return [
      { label: "Add note here", icon: "type", run: () => map.addText(at) },
      {
        label: "Add reference…",
        icon: "library",
        reason: "Library reference nodes: not yet available",
      },
      { label: "Add claim…", icon: "target", reason: "Ledger claim nodes: not yet available" },
      {
        label: "Paste",
        icon: "clipboard",
        ...(clipboard ? { run: () => map.paste(clipboard, at) } : { reason: "Copy a node first" }),
      },
      { label: "Fit view", icon: "maximize", run: fit },
      ask,
    ];
  };
  return (
    <div
      className="map-canvas"
      role="application"
      aria-label="Canvas keyboard controls"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: accepts keyboard tool and zoom commands without a selected node
      tabIndex={0}
      data-tool={tool}
      onKeyDown={(event) => {
        if (
          (event.target as HTMLElement).closest("input, textarea, [contenteditable=true]") ||
          menu
        )
          return;
        const target = (event.target as HTMLElement).closest<HTMLElement>(".react-flow__node");
        const node = map.nodes.find((item) => item.id === target?.dataset.id);
        if (event.shiftKey && event.key === "F10" && node) {
          event.preventDefault();
          const rect = target?.getBoundingClientRect();
          setMenu({
            x: rect?.left ?? 0,
            y: rect?.top ?? 0,
            items: nodeItems(node),
            returnTo: target,
          });
          return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const note = node === undefined ? undefined : noteOf(node);
        if (event.key === "Enter" && note !== undefined) {
          event.preventDefault();
          actions.openNote(note);
          return;
        }
        if (
          (event.key === "F2" || event.key === "Enter") &&
          node &&
          (node.type === "text" || node.type === "group")
        ) {
          event.preventDefault();
          actions.edit(node.id);
          return;
        }
        switch (event.key.toLowerCase()) {
          case "v":
            onTool("select");
            setFrom(undefined);
            break;
          case "n":
            onTool("note");
            setFrom(undefined);
            break;
          case "c":
            onTool("connect");
            setFrom(undefined);
            break;
          case "escape":
            onTool("select");
            setFrom(undefined);
            break;
          case "+":
          case "=":
            void flow.zoomIn();
            break;
          case "-":
            void flow.zoomOut();
            break;
          case "0":
            fit();
            break;
          default:
            return;
        }
        event.preventDefault();
      }}
    >
      <ReactFlow<MapNode, MapEdge>
        key={name}
        aria-label={`Map ${mapName(name)}. Tab moves between cards, Enter selects one, arrow keys move it, Delete removes it.`}
        nodes={shown.nodes}
        edges={shown.edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={map.onNodesChange}
        onEdgesChange={map.onEdgesChange}
        onConnect={map.connect}
        onPaneContextMenu={(event) => {
          event.preventDefault();
          setMenu({
            x: event.clientX,
            y: event.clientY,
            items: canvasItems(event.clientX, event.clientY),
            returnTo: event.currentTarget as HTMLElement,
          });
        }}
        onNodeContextMenu={(event, node) => {
          event.preventDefault();
          setMenu({
            x: event.clientX,
            y: event.clientY,
            items: nodeItems(node),
            returnTo: (event.target as HTMLElement).closest(".react-flow__node"),
          });
        }}
        onEdgeContextMenu={(event, edge) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY, items: edgeItems(edge), returnTo: null });
        }}
        onEdgeDoubleClick={(_, edge) =>
          setLabel({ id: edge.id, text: String(edge.data?.edge.label ?? "") })
        }
        onMoveStart={closeMenu}
        onPaneClick={(event) => {
          closeMenu();
          if (tool === "note" || tool === "group") {
            const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
            if (tool === "note") map.addText(at);
            else map.addGroup(at);
            onTool("select");
          }
          setFrom(undefined);
        }}
        onNodeClick={(_, node) => {
          if (tool !== "connect") return;
          if (!from) setFrom(node.id);
          else {
            if (
              from !== node.id &&
              !map.edges.some((edge) => edge.source === from && edge.target === node.id)
            ) {
              map.connect({
                source: from,
                target: node.id,
                sourceHandle: null,
                targetHandle: null,
              });
            }
            setFrom(undefined);
            onTool("select");
          }
        }}
        onMove={(_, viewport) => onZoom(Math.round(viewport.zoom * 100))}
        connectionMode={ConnectionMode.Loose}
        deleteKeyCode="Delete"
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        minZoom={0.2}
        maxZoom={2.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={2} />
        <Panel position="bottom-left" role="group" aria-label="Zoom" className="map-zoom">
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Zoom out"
            title="Zoom out (−)"
            onClick={() => void flow.zoomOut()}
          >
            <Icon name="minus" />
          </button>
          <span className="tnum">{zoom}%</span>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => void flow.zoomIn()}
          >
            <Icon name="plus" />
          </button>
          <span className="cv-zoom-sep" aria-hidden="true" />
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="Fit to content"
            title="Fit to content (0)"
            onClick={fit}
          >
            <Icon name="maximize" />
          </button>
        </Panel>
        {minimap && (
          <MiniMap
            position="bottom-right"
            className="map-minimap"
            pannable
            zoomable
            ariaLabel="Minimap of the canvas"
          />
        )}
        <Panel
          position="bottom-right"
          className={`map-minimap-toggle${minimap ? "" : " is-collapsed"}`}
        >
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={minimap ? "Hide minimap" : "Show minimap"}
            title={minimap ? "Hide minimap" : "Show minimap"}
            aria-expanded={minimap}
            onClick={() => setMinimap(!minimap)}
          >
            <Icon name="map" />
          </button>
        </Panel>
      </ReactFlow>
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
      {label && (
        <Modal title="Connection label" onCancel={() => setLabel(undefined)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              map.setLabel(label.id, label.text);
              setLabel(undefined);
            }}
          >
            <label className="field-label" htmlFor="connection-label">
              Connection label
            </label>
            <input
              id="connection-label"
              className="input"
              data-autofocus
              value={label.text}
              onChange={(event) => setLabel({ ...label, text: event.target.value })}
            />
            <div className="dialog-actions">
              <button className="btn" type="button" onClick={() => setLabel(undefined)}>
                Cancel
              </button>
              <button className="btn btn-primary" type="submit">
                Apply label
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function MapCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

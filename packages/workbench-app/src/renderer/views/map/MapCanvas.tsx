import "@xyflow/react/dist/base.css";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { useMemo } from "react";
import { Icon } from "../../ui/Icon";
import { KIND_LABEL, type MapEdge, type MapNode, nodeName } from "./canvas";
import { NODE_TYPES } from "./nodes";
import { mapName } from "./SidePanel";
import type { useMap } from "./useMap";

/** The words a screen reader gets for a card or a connection, which xyflow would otherwise leave at ids. */
function describe(nodes: readonly MapNode[], edges: readonly MapEdge[]) {
  const names = new Map(nodes.map((node) => [node.id, nodeName(node.data.node)]));
  return {
    nodes: nodes.map((node) => ({
      ...node,
      ariaLabel: `${KIND_LABEL[node.data.node.type]}: ${names.get(node.id)}`,
    })),
    edges: edges.map((edge): MapEdge => {
      const label = edge.data?.edge.label as string | undefined;
      const end = edge.data?.edge.toEnd !== "none";
      const start = edge.data?.edge.fromEnd === "arrow";
      return {
        ...edge,
        ariaLabel: `Connection from ${names.get(edge.source) ?? edge.source} to ${
          names.get(edge.target) ?? edge.target
        }${label ? `: ${label}` : ""}`,
        ...(label ? { label } : {}),
        ...(end ? { markerEnd: { type: MarkerType.ArrowClosed } } : {}),
        ...(start ? { markerStart: { type: MarkerType.ArrowClosed } } : {}),
      };
    }),
  };
}

function Tools({ onAdd }: { onAdd(at: { x: number; y: number }): void }) {
  const flow = useReactFlow();
  const add = () => {
    const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
    const centre = pane
      ? { x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 }
      : { x: 0, y: 0 };
    const at = flow.screenToFlowPosition(centre);
    // At the centre, and a little further along while a card already sits on that spot.
    const taken = flow.getNodes();
    let spot = { x: Math.round(at.x - 130), y: Math.round(at.y - 60) };
    while (taken.some((node) => node.position.x === spot.x && node.position.y === spot.y))
      spot = { x: spot.x + 24, y: spot.y + 24 };
    onAdd(spot);
  };
  return (
    <>
      <Panel position="top-left" role="group" aria-label="Canvas tools">
        <button className="btn btn-sm" type="button" onClick={add}>
          <Icon name="type" />
          Add text node
        </button>
      </Panel>
      <Panel position="bottom-left" role="group" aria-label="Zoom" className="map-zoom">
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => void flow.zoomOut()}
        >
          <Icon name="minus" />
        </button>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => void flow.zoomIn()}
        >
          <Icon name="plus" />
        </button>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Fit the map to the view"
          title="Fit the map to the view"
          onClick={() => void flow.fitView({ padding: 0.15 })}
        >
          <Icon name="maximize" />
        </button>
      </Panel>
    </>
  );
}

/**
 * The map as an xyflow canvas: HTML cards, so that their text stays selectable and readable by a
 * screen reader. The nodes and edges are the view's own state; nothing here talks to the server.
 */
export function MapCanvas({
  name,
  map,
}: {
  name: string;
  map: Pick<
    ReturnType<typeof useMap>,
    "nodes" | "edges" | "onNodesChange" | "onEdgesChange" | "connect" | "addText"
  >;
}) {
  const shown = useMemo(() => describe(map.nodes, map.edges), [map.nodes, map.edges]);
  return (
    <div className="map-canvas">
      <ReactFlowProvider>
        <ReactFlow
          // The ids of the cards and connections are the file's; the view starts over for each map.
          key={name}
          aria-label={`Map ${mapName(name)}. Tab moves between cards, Enter selects one, arrow keys move it, Delete removes it.`}
          nodes={shown.nodes}
          edges={shown.edges}
          nodeTypes={NODE_TYPES}
          onNodesChange={map.onNodesChange}
          onEdgesChange={map.onEdgesChange}
          onConnect={map.connect}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode="Delete"
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          minZoom={0.2}
          // The attribution is a link out of the app; the library is MIT and does not require it.
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
          <Tools onAdd={map.addText} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}

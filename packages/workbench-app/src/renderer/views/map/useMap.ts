import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from "@xyflow/react";
import { useCallback } from "react";
import {
  addTextNode,
  cloneNode,
  connectionEdge,
  facingSides,
  groupAround,
  groupNode,
  labelEdge,
  type MapEdge,
  type MapNode,
  moveGroup,
  newId,
  reverseEdge,
} from "./canvas";
import type { MapSession } from "./useMapSession";

/** The open map and the edits of it (xyflow's changes, nodes added and removed, labels). The map itself is the session's. */
export function useMap(session: MapSession) {
  const { nodes, setNodes, setEdges } = session;

  const onNodesChange = useCallback(
    (changes: NodeChange<MapNode>[]) =>
      setNodes((current) => {
        let moved = current;
        for (const change of changes) {
          if (change.type === "position" && change.position)
            moved = moveGroup(moved, change.id, change.position);
        }
        return applyNodeChanges(changes, moved);
      }),
    [setNodes],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange<MapEdge>[]) => setEdges((current) => applyEdgeChanges(changes, current)),
    [setEdges],
  );

  const connect = useCallback(
    (connection: Connection) => {
      const from = nodes.find((node) => node.id === connection.source);
      const to = nodes.find((node) => node.id === connection.target);
      if (!from || !to) return;
      // Joined from the list, with no handle: use the sides that face each other, as a drag would.
      const facing =
        connection.sourceHandle === null || connection.targetHandle === null
          ? facingSides(
              { ...from.position, width: from.width ?? 0, height: from.height ?? 0 },
              { ...to.position, width: to.width ?? 0, height: to.height ?? 0 },
            )
          : undefined;
      const joined = facing
        ? { ...connection, sourceHandle: facing.from, targetHandle: facing.to }
        : connection;
      setEdges((current) => [
        ...current,
        connectionEdge(joined, newId(new Set(current.map((edge) => edge.id)))),
      ]);
    },
    [nodes, setEdges],
  );

  const addText = useCallback(
    (at: { x: number; y: number }) => {
      setNodes((current) => [
        ...current,
        addTextNode(newId(new Set(current.map((node) => node.id))), at),
      ]);
    },
    [setNodes],
  );

  const addGroup = useCallback(
    (at: { x: number; y: number }) => {
      setNodes((current) => {
        const id = newId(new Set(current.map((node) => node.id)));
        return [...current, groupNode(id, { ...at, width: 240, height: 160 })];
      });
    },
    [setNodes],
  );

  const paste = useCallback(
    (node: MapNode, at: { x: number; y: number }) => {
      setNodes((current) => [
        ...current,
        cloneNode(node, newId(new Set(current.map((item) => item.id))), at),
      ]);
    },
    [setNodes],
  );

  const group = useCallback(
    (node: MapNode) => {
      setNodes((current) => [
        ...current,
        groupAround(node, newId(new Set(current.map((item) => item.id)))),
      ]);
    },
    [setNodes],
  );

  const bringForward = useCallback(
    (id: string) => {
      setNodes((current) => {
        const top = Math.max(1, ...current.map((node) => node.zIndex ?? 1));
        return current.map((node) => (node.id === id ? { ...node, zIndex: top + 1 } : node));
      });
    },
    [setNodes],
  );

  const setLabel = useCallback(
    (id: string, label: string) => {
      setEdges((current) =>
        current.map((edge) => (edge.id === id ? labelEdge(edge, label) : edge)),
      );
    },
    [setEdges],
  );

  const reverse = useCallback(
    (id: string) => {
      setEdges((current) => current.map((edge) => (edge.id === id ? reverseEdge(edge) : edge)));
    },
    [setEdges],
  );

  const setText = useCallback(
    (id: string, text: string) => {
      setNodes((current) =>
        current.map((node) =>
          node.id === id
            ? {
                ...node,
                data: {
                  ...node.data,
                  node: {
                    ...node.data.node,
                    ...(node.type === "group" ? { label: text } : { text }),
                  },
                },
              }
            : node,
        ),
      );
    },
    [setNodes],
  );

  const removeNode = useCallback(
    (id: string) => {
      setNodes((current) => current.filter((node) => node.id !== id));
      setEdges((current) => current.filter((edge) => edge.source !== id && edge.target !== id));
    },
    [setNodes, setEdges],
  );

  const removeEdge = useCallback(
    (id: string) => {
      setEdges((current) => current.filter((edge) => edge.id !== id));
    },
    [setEdges],
  );

  return {
    ...session,
    onNodesChange,
    onEdgesChange,
    connect,
    addText,
    addGroup,
    paste,
    group,
    bringForward,
    setLabel,
    reverse,
    setText,
    removeNode,
    removeEdge,
  };
}

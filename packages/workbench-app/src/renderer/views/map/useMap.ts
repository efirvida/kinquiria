import { t } from "@lingui/core/macro";
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from "@xyflow/react";
import { useCallback, useState } from "react";
import {
  cloneNode,
  connectionEdge,
  groupAround,
  groupNode,
  labelEdge,
  type MapEdge,
  type MapNode,
  moveGroup,
  type NewCard,
  newCard,
  newId,
  reverseEdge,
} from "../../ui/canvas";
import type { MapSession } from "./useMapSession";

/** The open map and the edits of it (xyflow's changes, nodes added and removed, labels). The map itself is the session's. */
export function useMap(session: MapSession) {
  const { nodes, setNodes, setEdges, select: selectMap } = session;
  const [copied, setCopied] = useState<MapNode>();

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

  /** Joins two cards; joined with no point of theirs, the line takes the sides that face each other wherever they are moved. */
  const connect = useCallback(
    (connection: Connection) =>
      setEdges((current) => [
        ...current,
        connectionEdge(connection, newId(new Set(current.map((edge) => edge.id)))),
      ]),
    [setEdges],
  );

  /** Selects one card, or one line, and nothing else. */
  const select = useCallback(
    (id: string | undefined, line = false) => {
      setNodes((current) =>
        current.map((node) => ({ ...node, selected: !line && node.id === id })),
      );
      setEdges((current) => current.map((edge) => ({ ...edge, selected: line && edge.id === id })));
    },
    [setNodes, setEdges],
  );

  /** Adds a card or a frame with its centre at a point, and selects it; its id. */
  const add = useCallback(
    (card: NewCard | "group", at: { x: number; y: number }): string => {
      const id = newId(new Set(nodes.map((node) => node.id)));
      const made =
        card === "group"
          ? groupNode(id, { x: at.x - 120, y: at.y - 80, width: 240, height: 160 }, t`New group`)
          : newCard(id, card, at);
      setNodes((current) => [...current, made]);
      select(id);
      return id;
    },
    [nodes, setNodes, select],
  );

  /** Puts another thing in the place of a card, which keeps its lines, its place and its size. */
  const replace = useCallback(
    (id: string, card: NewCard) =>
      setNodes((current) =>
        current.map((node) => {
          if (node.id !== id) return node;
          const made = newCard(id, card, { x: 0, y: 0 });
          const { x, y, width, height, color } = node.data.node;
          return {
            ...node,
            type: made.type ?? "text",
            data: {
              ...made.data,
              node: {
                ...made.data.node,
                x,
                y,
                width,
                height,
                ...(color === undefined ? {} : { color }),
              },
            },
          };
        }),
      ),
    [setNodes],
  );

  /** Moves a card with the keys; a frame takes its cards along. */
  const nudge = useCallback(
    (id: string, dx: number, dy: number) =>
      setNodes((current) => {
        const node = current.find((one) => one.id === id);
        if (node === undefined) return current;
        const position = { x: node.position.x + dx, y: node.position.y + dy };
        return node.type === "group"
          ? moveGroup(current, id, position)
          : current.map((one) => (one.id === id ? { ...one, position } : one));
      }),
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
        groupAround(node, newId(new Set(current.map((item) => item.id))), t`New group`),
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
    openMap: selectMap,
    onNodesChange,
    onEdgesChange,
    connect,
    select,
    add,
    replace,
    nudge,
    copied,
    copy: (node: MapNode) => setCopied(structuredClone(node)),
    pasteCopied: (at: { x: number; y: number }) => {
      if (copied !== undefined) paste(copied, at);
    },
    group,
    bringForward,
    setLabel,
    reverse,
    setText,
    removeNode,
    removeEdge,
  };
}

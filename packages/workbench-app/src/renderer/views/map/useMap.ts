import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import {
  addTextNode,
  type Canvas,
  connectionEdge,
  facingSides,
  fromFlow,
  type MapEdge,
  type MapNode,
  newId,
  type Read,
  toFlow,
} from "./canvas";

/** What the file holds on disk right now, as far as this view knows. */
interface Disk {
  path: string;
  revision: string;
  /** The canvas as the server gave it, and what saving it unchanged would write. */
  canvas: Canvas;
  written: string;
}

const written = (canvas: Canvas): string => JSON.stringify(canvas);

/**
 * One open map: its nodes and edges as xyflow holds them, the person's edits on top of the file,
 * saving with the base revision, and the outside changes the server announces. The person's work is
 * never replaced except by a read they asked for or a change that found them with nothing unsaved.
 */
export function useMap() {
  const bridge = useBridge();
  const maps = useRequest("map.list", {});
  const { reload: reloadList } = maps;
  const [path, setPath] = useState<string>();
  const [disk, setDisk] = useState<Disk>();
  const [nodes, setNodes] = useState<MapNode[]>([]);
  const [edges, setEdges] = useState<MapEdge[]>([]);
  const [conflict, setConflict] = useState<{ revision: string }>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const busy = useRef(false);
  const wanted = useRef<string>(undefined);

  const first = maps.data?.[0]?.path;
  useEffect(() => {
    if (path === undefined && first !== undefined) setPath(first);
  }, [path, first]);

  const adopt = useCallback((target: string, read: Read) => {
    const flow = toFlow(read.canvas, read);
    setDisk({
      path: target,
      revision: read.revision,
      canvas: read.canvas,
      written: written(fromFlow(read.canvas, flow.nodes, flow.edges)),
    });
    setNodes(flow.nodes);
    setEdges(flow.edges);
  }, []);

  const load = useCallback(
    async (target: string) => {
      wanted.current = target;
      try {
        const read = await bridge.request("map.read", { path: target });
        if (wanted.current !== target) return;
        adopt(target, read);
        setConflict(undefined);
        setFailure(undefined);
      } catch (error) {
        if (wanted.current !== target) return;
        setDisk(undefined);
        setNodes([]);
        setEdges([]);
        setFailure(messageOf(error));
      }
    },
    [bridge, adopt],
  );

  useEffect(() => {
    if (path !== undefined) void load(path);
  }, [path, load]);

  const canvas = useMemo(
    () => (disk ? fromFlow(disk.canvas, nodes, edges) : undefined),
    [disk, nodes, edges],
  );
  const dirty = disk !== undefined && canvas !== undefined && written(canvas) !== disk.written;

  const save = useCallback(
    async (overwrite?: string) => {
      if (!disk || !canvas || busy.current) return;
      const sent = canvas;
      busy.current = true;
      setSaving(true);
      try {
        await bridge.request("map.save", {
          path: disk.path,
          canvas: sent,
          baseRevision: overwrite ?? disk.revision,
        });
        setConflict(undefined);
        setFailure(undefined);
        // The embeds and links follow the saved text; the person's view is left as it is
        // unless the file now reads exactly as they sent it.
        const read = await bridge.request("map.read", { path: disk.path });
        if (written(read.canvas) === written(sent)) adopt(disk.path, read);
        else
          setDisk({
            ...disk,
            revision: read.revision,
            canvas: read.canvas,
            written: written(sent),
          });
        reloadList();
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal.code === "conflict" && refusal.revision !== undefined)
          setConflict({ revision: refusal.revision });
        else setFailure(messageOf(error));
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [bridge, disk, canvas, adopt, reloadList],
  );

  useEvent("map.changed", ({ path: changed, revision }) => {
    reloadList();
    if (!disk || changed !== disk.path || busy.current || revision === disk.revision) return;
    if (dirty) setConflict({ revision });
    else void load(changed);
  });

  const onNodesChange = useCallback(
    (changes: NodeChange<MapNode>[]) => setNodes((current) => applyNodeChanges(changes, current)),
    [],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange<MapEdge>[]) => setEdges((current) => applyEdgeChanges(changes, current)),
    [],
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
    [nodes],
  );

  const addText = useCallback((at: { x: number; y: number }) => {
    setNodes((current) => [
      ...current,
      addTextNode(newId(new Set(current.map((node) => node.id))), at),
    ]);
  }, []);

  const setText = useCallback((id: string, text: string) => {
    setNodes((current) =>
      current.map((node) =>
        node.id === id
          ? { ...node, data: { ...node.data, node: { ...node.data.node, text } } }
          : node,
      ),
    );
  }, []);

  const removeNode = useCallback((id: string) => {
    setNodes((current) => current.filter((node) => node.id !== id));
    setEdges((current) => current.filter((edge) => edge.source !== id && edge.target !== id));
  }, []);

  const removeEdge = useCallback((id: string) => {
    setEdges((current) => current.filter((edge) => edge.id !== id));
  }, []);

  /** Make a map, then open it. */
  const create = useCallback(
    async (target: string) => {
      await bridge.request("map.create", { path: target });
      reloadList();
      setPath(target);
    },
    [bridge, reloadList],
  );

  return {
    maps,
    path,
    select: setPath,
    create,
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    connect,
    addText,
    setText,
    removeNode,
    removeEdge,
    dirty,
    saving,
    save,
    conflict,
    reload: () => (path === undefined ? undefined : load(path)),
    failure,
    loaded: disk !== undefined,
  };
}

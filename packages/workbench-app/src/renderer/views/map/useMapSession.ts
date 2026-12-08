import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { type UnsavedDocument, unsavedGuard } from "../../unsaved";
import { type Canvas, fromFlow, type MapEdge, type MapNode, type Read, toFlow } from "./canvas";

/** What the file holds on disk right now, as far as this view knows. */
interface Disk {
  path: string;
  revision: string;
  /** The canvas as the server gave it, and what saving it unchanged would write. */
  canvas: Canvas;
  written: string;
}

const written = (canvas: Canvas): string => JSON.stringify(canvas);

/** Why a save that met a newer file on disk did not happen. */
const CHANGED = "The file changed on disk after it was opened.";

/**
 * One open map: its nodes and edges as xyflow holds them, the person's edits on top of the file,
 * saving with the base revision, and the outside changes the server announces. The person's work is
 * never replaced except by a read they asked for or a change that found them with nothing unsaved.
 *
 * It lives above the Maps view, for as long as the workbench: leaving the view for another keeps the map and its unsaved edits,
 * and the guard for switching project and closing the window sees them whichever view is shown (ADR-0066 settlement 4).
 * It brings no xyflow code, so the Maps view still loads that only when someone opens a map.
 */
export function useMapSession(enabled = true) {
  const bridge = useBridge();
  // Nothing is asked of the server until the Maps view has been shown once.
  const listed = useRequest("map.list", enabled ? {} : null);
  const { reload: reloadList } = listed;
  const maps = useMemo(() => ({ ...listed, data: listed.data?.maps }), [listed]);
  const [path, setPath] = useState<string>();
  const [closed, setClosed] = useState(false);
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
    if (!closed && path === undefined && first !== undefined) setPath(first);
  }, [path, first, closed]);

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
    /** Writes the map as shown; nothing when it was written, else why it was not (a conflict or a failure shows too). */
    async (overwrite?: string): Promise<string | undefined> => {
      if (!disk || !canvas || busy.current) return "The map was not written.";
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
        return undefined;
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal.code === "conflict" && refusal.revision !== undefined) {
          setConflict({ revision: refusal.revision });
          return CHANGED;
        }
        const reason = messageOf(error);
        setFailure(reason);
        return reason;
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

  /** Make a map with this file name where new maps go, then open it. */
  const create = useCallback(
    async (file: string) => {
      const made = await bridge.request("map.create", { name: file });
      reloadList();
      setPath(made.path);
    },
    [bridge, reloadList],
  );

  const select = (target: string) => {
    setClosed(false);
    setPath(target);
  };
  const close = () => {
    wanted.current = undefined;
    setClosed(true);
    setPath(undefined);
    setDisk(undefined);
    setNodes([]);
    setEdges([]);
  };
  const reload = () => (path === undefined ? undefined : load(path));

  // What the guard reads is the latest of the map, whichever render the guard was registered in.
  const latest = useRef({ path, dirty, save, reload });
  latest.current = { path, dirty, save, reload };
  /** A question about the map's own tab is open (the view says so). */
  const asking = useRef(false);
  useEffect(() => {
    return unsavedGuard.register({
      documents: () => {
        const { path: target, dirty: unsaved } = latest.current;
        if (target === undefined || !unsaved) return [];
        let saved = false;
        const document: UnsavedDocument = {
          kind: "map",
          path: target,
          // A save that happened is not unsaved, before the next render shows it.
          dirty: () => !saved && latest.current.dirty,
          async save() {
            const reason = await latest.current.save();
            if (reason === undefined) saved = true;
            return reason;
          },
          discard: () => void latest.current.reload(),
        };
        return [document];
      },
      asking: () => asking.current,
    });
  }, []);
  // An edit, a save or a map opened or closed changes what is unsaved.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `dirty` and `path` are the triggers.
  useEffect(() => unsavedGuard.changed(), [dirty, path]);

  return {
    maps,
    path,
    select,
    close,
    create,
    nodes,
    edges,
    setNodes,
    setEdges,
    dirty,
    saving,
    save,
    conflict,
    reload,
    failure,
    loaded: disk !== undefined,
    asking,
  };
}

/** What the Maps view and its canvas use of the open map. */
export type MapSession = ReturnType<typeof useMapSession>;

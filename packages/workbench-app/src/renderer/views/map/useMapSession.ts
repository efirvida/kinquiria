import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import {
  type Canvas,
  fromFlow,
  type MapEdge,
  type MapNode,
  type Read,
  toFlow,
} from "../../ui/canvas";
import { type UnsavedDocument, unsavedGuard } from "../../unsaved";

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
 *
 * It lives above the Maps view, for as long as the workbench: leaving the view for another keeps the map and its unsaved edits,
 * and the guard for switching project and closing the window sees them whichever view is shown (ADR-0066 settlement 4).
 * It brings no xyflow code, so the Maps view still loads that only when someone opens a map.
 */
export function useMapSession(
  enabled = true,
  /** The map view is on screen: with no map named, the first one opens. */
  showing = enabled,
) {
  const bridge = useBridge();
  // Nothing is asked of the server until the Maps view has been shown once.
  const listed = useRequest("map.list", enabled ? {} : null);
  const { reload: reloadList } = listed;
  const maps = useMemo(() => ({ ...listed, data: listed.data?.maps }), [listed]);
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
    if (showing && path === undefined && first !== undefined) setPath(first);
  }, [path, first, showing]);

  const adopt = useCallback((target: string, read: Read) => {
    const flow = toFlow(read.canvas, read);
    setDisk({
      path: target,
      revision: read.revision,
      canvas: read.canvas,
      written: written(fromFlow(read.canvas, flow.nodes, flow.edges)),
    });
    // The same map read again (it was saved, or changed outside) keeps what is selected in it.
    const kept = <T extends { id: string; selected?: boolean }>(now: readonly T[], next: T[]) => {
      const chosen = new Set(now.flatMap(({ id, selected }) => (selected ? [id] : [])));
      return next.map((one) => (chosen.has(one.id) ? { ...one, selected: true } : one));
    };
    setNodes((now) => kept(now, flow.nodes));
    setEdges((now) => kept(now, flow.edges));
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
      if (!disk || !canvas || busy.current) return t`The map was not written.`;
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
          return t`The file changed on disk after it was opened.`;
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

  /** Gives the open map another name, with what the person did to it saved first; its new path. */
  const rename = async (name: string): Promise<string | undefined> => {
    if (path === undefined) return undefined;
    if (dirty) {
      const reason = await save();
      if (reason !== undefined) throw new Error(reason);
    }
    const made = await bridge.request("map.rename", { path, name });
    reloadList();
    return made.path;
  };
  /** Deletes the open map, and closes it. */
  const remove = async (how: { readonly forGood?: true }) => {
    if (path === undefined) return;
    await bridge.request("map.delete", { path, ...how });
    close();
    reloadList();
  };

  /** Opens another map; the one that was open is dropped, so nothing of it is kept for the next. */
  const select = useCallback(
    (target: string) => {
      if (target === path) return;
      // With what it held on disk too: the next map is not loaded, nor is the last one an empty map with unsaved work.
      setDisk(undefined);
      setNodes([]);
      setEdges([]);
      setPath(target);
    },
    [path],
  );
  const close = useCallback(() => {
    wanted.current = undefined;
    setPath(undefined);
    setDisk(undefined);
    setNodes([]);
    setEdges([]);
  }, []);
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
    rename,
    remove,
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

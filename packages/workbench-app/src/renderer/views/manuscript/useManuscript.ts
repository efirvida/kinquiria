import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import type { Loaded, OutlineItem } from "./types";

/** What the file holds on disk right now, as far as this view knows. */
interface Disk {
  revision: string;
  text: string;
  outline: readonly OutlineItem[];
}

/**
 * One open manuscript: its text as read, the person's text in the editor, saving with the base
 * revision, and the outside changes the server announces. The person's text is never replaced
 * except by a read they asked for or a change that found them with nothing unsaved.
 */
export function useManuscript() {
  const bridge = useBridge();
  const files = useRequest("manuscript.list", {});
  const [path, setPath] = useState<string>();
  const [source, setSource] = useState<Loaded>();
  const [disk, setDisk] = useState<Disk>();
  const [text, setText] = useState("");
  const [conflict, setConflict] = useState<{ revision: string }>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const busy = useRef(false);
  const wanted = useRef<string>(undefined);

  const first = files.data?.files[0]?.path;
  useEffect(() => {
    if (path === undefined && first !== undefined) setPath(first);
  }, [path, first]);

  const load = useCallback(
    async (target: string) => {
      wanted.current = target;
      try {
        const read = await bridge.request("manuscript.read", { path: target });
        if (wanted.current !== target) return;
        setSource({
          path: target,
          text: read.text,
          revision: read.revision,
          outline: read.outline,
        });
        setDisk({ revision: read.revision, text: read.text, outline: read.outline });
        setText(read.text);
        setConflict(undefined);
        setFailure(undefined);
      } catch (error) {
        if (wanted.current === target) setFailure(messageOf(error));
      }
    },
    [bridge],
  );

  useEffect(() => {
    if (path !== undefined) void load(path);
  }, [path, load]);

  const dirty = disk !== undefined && text !== disk.text;

  const save = useCallback(
    async (overwrite?: string) => {
      if (!source || !disk || busy.current) return;
      const sent = text;
      busy.current = true;
      setSaving(true);
      try {
        await bridge.request("manuscript.save", {
          path: source.path,
          text: sent,
          baseRevision: overwrite ?? disk.revision,
        });
        setConflict(undefined);
        setFailure(undefined);
        // The outline follows the saved text; the editor is left as the person has it.
        const read = await bridge.request("manuscript.read", { path: source.path });
        if (read.text === sent)
          setDisk({ revision: read.revision, text: read.text, outline: read.outline });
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
    [bridge, source, disk, text],
  );

  useEvent("manuscript.changed", ({ path: changed, revision }) => {
    if (!source || changed !== source.path || busy.current || revision === disk?.revision) return;
    if (dirty) setConflict({ revision });
    else void load(changed);
  });

  return {
    files,
    path,
    select: setPath,
    source,
    outline: disk?.outline ?? [],
    text,
    setText,
    dirty,
    saving,
    save,
    conflict,
    reload: () => (path === undefined ? undefined : load(path)),
    failure,
  };
}

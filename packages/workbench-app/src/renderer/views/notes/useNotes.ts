import type { Methods } from "@kinquiria/workbench-server/protocol";
import { t } from "@lingui/core/macro";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { type UnsavedDocument, unsavedGuard } from "../../unsaved";

export type { NoteEntry } from "./note-list";

type Read = Methods["notes.read"]["result"];

/** The file as the server gave it, as far as this view knows. */
interface Disk extends Read {
  path: string;
}

export type NoteMode = "reading" | "editing";

/**
 * The project's notes and the one open in the note pane: its text as the person is editing it on top of the file,
 * saving at the revision they read, and the outside changes the server announces. What the person typed is never
 * replaced except by a read they asked for or a change that found them with nothing unsaved.
 *
 * It lives above the Maps and notes view (as the open map does): leaving the view keeps the note and its unsaved text,
 * and the guard for switching project and closing the window sees it whichever view is shown.
 */
export function useNotes(enabled = true) {
  const bridge = useBridge();
  // Nothing is asked of the server until the view has been shown once.
  const listed = useRequest("notes.list", enabled ? {} : null);
  const { reload: reloadList } = listed;
  const [path, setPath] = useState<string>();
  const [disk, setDisk] = useState<Disk>();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<NoteMode>("reading");
  const [conflict, setConflict] = useState<{ revision: string }>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const busy = useRef(false);
  const wanted = useRef<string>(undefined);

  const notes = useMemo(() => listed.data?.notes ?? [], [listed.data]);
  const dirty = disk !== undefined && text !== disk.text;

  const load = useCallback(
    async (target: string) => {
      wanted.current = target;
      try {
        const read = await bridge.request("notes.read", { path: target });
        if (wanted.current !== target) return;
        setDisk({ ...read, path: target });
        setText(read.text);
        setConflict(undefined);
        setFailure(undefined);
      } catch (error) {
        if (wanted.current !== target) return;
        setDisk(undefined);
        setText("");
        setFailure(messageOf(error));
      }
    },
    [bridge],
  );

  /** Opens a note, in Reading unless the caller says otherwise; what was open is let go (the view asks first when it holds unsaved text). */
  const open = useCallback(
    (target: string, as: NoteMode = "reading") => {
      setPath(target);
      setMode(as);
      setFailure(undefined);
      setConflict(undefined);
      void load(target);
    },
    [load],
  );

  const close = useCallback(() => {
    wanted.current = undefined;
    setPath(undefined);
    setDisk(undefined);
    setText("");
    setMode("reading");
    setConflict(undefined);
    setFailure(undefined);
  }, []);

  const save = useCallback(
    /** Writes the note as shown; nothing when it was written, else why it was not (a conflict or a failure shows too). */
    async (overwrite?: string): Promise<string | undefined> => {
      if (!disk || busy.current) return t`The note was not written.`;
      const sent = text;
      busy.current = true;
      setSaving(true);
      try {
        await bridge.request("notes.write", {
          path: disk.path,
          text: sent,
          baseRevision: overwrite ?? disk.revision,
        });
        setConflict(undefined);
        setFailure(undefined);
        // The tags, links and backlinks follow the saved text; what is typed since stays.
        const read = await bridge.request("notes.read", { path: disk.path });
        setDisk({ ...read, path: disk.path });
        if (read.text !== sent) setText((current) => (current === sent ? read.text : current));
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
    [bridge, disk, text, reloadList],
  );

  useEvent("ledger.changed", reloadList);
  useEvent("files.changed", ({ paths, revisions }) => {
    // The list is the notes folder's: a note made, changed or removed anywhere changes it, and so does a tag suggested for one.
    if (paths.some((changed) => /(^|\/)(notes\/[^/]+\.md|note-tags\.jsonl)$/i.test(changed)))
      reloadList();
    // Only the note that is open and has been read: while another is being read, an event about the old one is not about this view's text.
    if (!disk || disk.path !== path || !paths.includes(disk.path) || busy.current) return;
    const revision = revisions?.[disk.path];
    if (revision === disk.revision) return;
    if (revision === "absent") {
      if (!dirty) close();
      else setConflict({ revision });
    } else if (dirty) setConflict({ revision: revision ?? disk.revision });
    else void load(disk.path);
  });

  // A change told while the note was being read again: nothing is unsaved, so there is no question, only a newer file.
  useEffect(() => {
    if (conflict === undefined || conflict.revision === "absent") return;
    if (disk !== undefined && disk.path === path && !dirty) void load(disk.path);
  }, [conflict, disk, path, dirty, load]);

  /** Make a free note with this title; the path it was given. The caller opens it (and asks first about what is open). */
  const create = useCallback(
    async (title: string): Promise<string> => {
      const made = await bridge.request("notes.create", { title });
      reloadList();
      return made.path;
    },
    [bridge, reloadList],
  );

  const reload = useCallback(() => (path === undefined ? undefined : load(path)), [path, load]);

  // What the guard reads is the latest of the note, whichever render the guard was registered in.
  const latest = useRef({ path, dirty, save, reload });
  latest.current = { path, dirty, save, reload };
  /** A question about the note's own tab is open (the view says so). */
  const asking = useRef(false);
  useEffect(() => {
    return unsavedGuard.register({
      documents: () => {
        const { path: target, dirty: unsaved } = latest.current;
        if (target === undefined || !unsaved) return [];
        let saved = false;
        const document: UnsavedDocument = {
          kind: "note",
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
  // An edit, a save or a note opened or closed changes what is unsaved.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `dirty` and `path` are the triggers.
  useEffect(() => unsavedGuard.changed(), [dirty, path]);

  return {
    notes,
    loading: listed.loading,
    /** The list was answered, even if with no notes or with a failure. */
    answered: listed.data !== undefined || listed.error !== undefined,
    listFailure: listed.error,
    path,
    /** What the open note's file holds, once it has been read (not what the one before it held). */
    disk: disk?.path === path ? disk : undefined,
    text,
    setText,
    mode,
    setMode,
    open,
    close,
    create,
    dirty,
    saving,
    save,
    conflict,
    reload,
    failure,
    /** Says why something asked of the note pane did not happen. */
    fail: setFailure,
    asking,
  };
}

export type NoteSession = ReturnType<typeof useNotes>;

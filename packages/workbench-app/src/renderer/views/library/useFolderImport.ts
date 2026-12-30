import { useCallback, useEffect, useMemo, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { takeImportAsked } from "../../route";
import { libraryNameIn } from "./AddToLibrary";
import { type FileRow, fileRow, type ImportedFile } from "./folder-import";
import type { InboxState } from "./ImportsInbox";
import { isWritable, type Location, type Task } from "./types";

export type Preview = { pdfs: number; nonPdf: number; alreadyKnown: number; online: boolean };

export interface FolderImportState {
  /** One stage at a time: choosing the folder, reading it, and what came of it. */
  readonly stage: "setup" | "progress" | "result";
  readonly folder: string;
  setFolder(folder: string): void;
  /** Present while a menu asked for a folder and the system's dialog has not been opened for it. */
  readonly asked: (() => void) | undefined;
  readonly preview: Preview | undefined;
  /** Why the folder cannot be read, or the import not started. */
  readonly error: string | undefined;
  readonly task: Task | undefined;
  readonly rows: readonly FileRow[];
  readonly selected: FileRow | undefined;
  select(path: string | undefined): void;
  start(): void;
  stop(): void;
  /** Reads the same folder again: what was read before stays, and nothing is added twice. */
  again(): void;
  reload(): void;
}

/** How often the files read are asked for: they arrive faster than a person reads them. */
const EVERY_MS = 400;
const NONE: readonly ImportedFile[] = [];

/** The files the import that is running has read so far (ADR-0036); only the ones not here yet are asked for. */
function useFilesRead(taskId: string | undefined): readonly ImportedFile[] {
  const bridge = useBridge();
  const [read, setRead] = useState<{ taskId: string; files: readonly ImportedFile[] }>();
  useEffect(() => {
    if (taskId === undefined) return;
    let files = NONE;
    let asking = false;
    let left = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      // An answer that does not come is asked for again; the result brings every file.
      const answer = await bridge
        .request("import.folder.files", { taskId, from: files.length })
        .catch(() => undefined);
      asking = false;
      if (left || answer === undefined || answer.files.length === 0) return;
      files = [...files, ...answer.files];
      setRead({ taskId, files });
    };
    void ask();
    const timer = setInterval(() => void ask(), EVERY_MS);
    return () => {
      left = true;
      clearInterval(timer);
    };
  }, [bridge, taskId]);
  return read !== undefined && read.taskId === taskId ? read.files : NONE;
}

/** Importing a folder of PDFs. The server holds the import, so it goes on when the page is left and is found again. */
export function useFolderImport(
  shown: boolean,
  path: readonly Location[],
  inbox: InboxState,
): FolderImportState {
  const bridge = useBridge();
  const [folder, setFolder] = useState("");
  const [fresh, setFresh] = useState(false);
  const [asking, setAsking] = useState(false);
  const asked = useCallback(() => setAsking(false), []);
  const [error, setError] = useState<string>();
  const [selectedPath, setSelectedPath] = useState<string>();
  const [tasks, setTasks] = useState<Record<string, Task>>({});
  const listed = useRequest("tasks.list", {});
  useEffect(() => {
    const known = (listed.data?.tasks ?? []).filter(
      (task): task is Task => task.kind === "folder_import",
    );
    // An event that already arrived is newer than the list that was asked for before it.
    setTasks((current) => ({ ...Object.fromEntries(known.map((t) => [t.id, t])), ...current }));
  }, [listed.data]);
  useEvent("task.updated", ({ task }) => {
    if (task.kind === "folder_import") setTasks((known) => ({ ...known, [task.id]: task }));
  });
  // A menu or the Files view asked for a new import: the page starts at its first stage again.
  useEffect(() => {
    const onAsked = () => {
      const wanted = takeImportAsked();
      if (wanted === undefined) return;
      setFolder(wanted.folder);
      setAsking(wanted.folder === "");
      setError(undefined);
      setFresh(true);
    };
    if (shown) onAsked();
    window.addEventListener("kinquiria-import", onAsked);
    return () => window.removeEventListener("kinquiria-import", onAsked);
  }, [shown]);

  const task = Object.values(tasks)
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }))
    .at(-1);
  const running = task?.state === "queued" || task?.state === "running";
  // The dialog is not opened by itself when an import that was going on ends.
  if (running && asking) setAsking(false);
  const stage =
    running || (!fresh && (task?.state === "cancelled" || task?.state === "failed"))
      ? "progress"
      : fresh || task === undefined
        ? "setup"
        : "result";

  // The documents wait with no library; the server only files them under one the person can change.
  const libraryId = path.find(isWritable)?.id;
  const preview = useRequest(
    "import.folder.preview",
    shown && stage === "setup" && folder !== "" && libraryId !== undefined
      ? { folder, libraryId }
      : null,
  );
  const begin = async (target: string, library: string | undefined) => {
    if (library === undefined) return;
    setError(undefined);
    const start = (lookupOnline: boolean) =>
      bridge.request("import.folder.start", { folder: target, libraryId: library, lookupOnline });
    try {
      // The DOIs the files say are looked up when the project has the network; the files are read either way.
      await start(true).catch((failure) => {
        if (refusalOf(failure).code !== "network_not_granted") throw failure;
        return start(false);
      });
      setSelectedPath(undefined);
      setFresh(false);
      listed.reload();
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const read = useFilesRead(shown && running ? task?.id : undefined);
  const files = stage === "setup" ? NONE : (task?.result?.files ?? read);
  const importedTo = task?.libraryId ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: the names of the libraries do not change while a folder is read
  const rows = useMemo(() => {
    const documents = new Map(inbox.known.map((row) => [row.id, row]));
    const library = { importedTo, name: libraryNameIn(path) };
    return (
      files
        .map((file) => fileRow(file, documents.get(file.documentId ?? ""), library))
        // While the folder is read, a file waits for its document to be in the list before it says what it needs.
        .filter((row) => stage === "result" || row.group !== undefined)
    );
  }, [files, inbox.known, importedTo, stage, path.length]);
  return {
    stage,
    folder,
    asked: asking && !running ? asked : undefined,
    setFolder: (next) => {
      setError(undefined);
      setFolder(next);
    },
    preview: preview.data,
    error: error ?? (folder === "" ? undefined : preview.error),
    task,
    rows,
    selected:
      rows.find((row) => row.file.path === selectedPath) ??
      // The list still grows: nothing is chosen for the person.
      (stage === "result" ? rows[0] : undefined),
    select: setSelectedPath,
    start: () => void begin(folder, libraryId),
    stop: () => {
      if (task === undefined) return;
      bridge
        .request("import.folder.cancel", { taskId: task.id })
        .catch((failure: unknown) => setError(messageOf(failure)));
    },
    again: () => task !== undefined && void begin(task.folder, task.libraryId),
    reload: inbox.reload,
  };
}

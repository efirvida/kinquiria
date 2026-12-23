import { useEffect, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { takeImportAsked } from "../../route";
import { libraryNameIn } from "./AddToLibrary";
import { type FileRow, fileRow } from "./folder-import";
import type { InboxState } from "./ImportsInbox";
import { isWritable, type Location, type Task } from "./types";

export type Preview = { pdfs: number; nonPdf: number; alreadyKnown: number; online: boolean };

export interface FolderImportState {
  /** One stage at a time: choosing the folder, reading it, and what came of it. */
  readonly stage: "setup" | "progress" | "result";
  readonly folder: string;
  setFolder(folder: string): void;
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

/** Importing a folder of PDFs. The server holds the import, so it goes on when the page is left and is found again. */
export function useFolderImport(
  shown: boolean,
  path: readonly Location[],
  inbox: InboxState,
): FolderImportState {
  const bridge = useBridge();
  const [folder, setFolder] = useState("");
  const [fresh, setFresh] = useState(false);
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
      const asked = takeImportAsked();
      if (asked === undefined) return;
      setFolder(asked.folder);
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
  const rows = (stage === "result" ? (task?.result?.files ?? []) : []).map((file) =>
    fileRow(file, inbox.known, { importedTo: task?.libraryId ?? "", name: libraryNameIn(path) }),
  );
  return {
    stage,
    folder,
    setFolder: (next) => {
      setError(undefined);
      setFolder(next);
    },
    preview: preview.data,
    error: error ?? (folder === "" ? undefined : preview.error),
    task,
    rows,
    selected: rows.find((row) => row.file.path === selectedPath) ?? rows[0],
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

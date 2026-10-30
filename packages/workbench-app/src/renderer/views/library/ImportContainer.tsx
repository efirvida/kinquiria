import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { clearImportFolder, pendingImportFolder } from "../../route";
import { useDebounced } from "../../ui/useDebounced";
import { FolderImport, ImportProgress } from "./FolderImport";
import { ImportReview } from "./ImportReview";
import type { Outcome } from "./outcomes";
import { isReadOnly, isWritable, type Location, nameOf, type Task } from "./types";

interface Run {
  folder: string;
  libraryId: string;
}

function excludedDestinationNote(path: readonly Location[]): string {
  const readOnly = path.filter((location) => location.status === "ok" && isReadOnly(location));
  const missing = path.filter((location) => location.status === "missing");
  const other = path.filter(
    (location) => location.status !== "ok" && location.status !== "missing",
  );
  const describe = (locations: readonly Location[], reason: string) =>
    `${locations.map(nameOf).join(", ")} ${locations.length === 1 ? "is" : "are"} ${reason}`;
  const reasons = [
    ...(readOnly.length ? [describe(readOnly, "read-only here")] : []),
    ...(missing.length ? [describe(missing, "missing")] : []),
    ...(other.length ? [describe(other, "unavailable")] : []),
  ];
  return reasons.length === 0
    ? "Read-only libraries are not offered."
    : `Read-only libraries are not offered: ${reasons.join(", and ")}.`;
}

// A task does not say which folder or library it was for, so this tab remembers the runs it started,
// to show them again and to resume them after the window reloads.
const KEY = "workbench.import.run.";
const remember = (taskId: string, run: Run) =>
  sessionStorage.setItem(KEY + taskId, JSON.stringify(run));
function recall(taskId: string): Run | undefined {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(KEY + taskId) ?? "null");
    const run = stored as Partial<Run> | null;
    return typeof run?.folder === "string" && typeof run.libraryId === "string"
      ? { folder: run.folder, libraryId: run.libraryId }
      : undefined;
  } catch {
    return undefined;
  }
}

type Chooser = { request(method: "dialog.chooseFolder", params: object): Promise<string | null> };

export function ImportContainer({
  path,
  onOpen,
}: {
  path: readonly Location[];
  onOpen(ref: string): void;
}) {
  const bridge = useBridge();
  const destinations = path.filter(isWritable);
  const destinationNote = excludedDestinationNote(path);
  const [folder, setFolder] = useState(() => pendingImportFolder() ?? "");
  useEffect(clearImportFolder, []);
  const [chosen, setChosen] = useState("");
  const [lookupOnline, setLookupOnline] = useState(false);
  const [startError, setStartError] = useState<string>();
  const [filter, setFilter] = useState<Outcome | "all">("all");
  const [tasks, setTasks] = useState<Record<string, Task>>({});

  const destination = destinations.some((location) => location.id === chosen)
    ? chosen
    : (destinations[0]?.id ?? "");

  const listed = useRequest("tasks.list", {});
  useEffect(() => {
    const fromServer = Object.fromEntries(
      (listed.data?.tasks ?? [])
        .filter((task): task is Task => task.kind === "folder_import")
        .map((task) => [task.id, task]),
    );
    // An event that already arrived is newer than the list that was asked for before it.
    setTasks((known) => ({ ...fromServer, ...known }));
  }, [listed.data]);
  useEvent("task.updated", ({ task }) => {
    // Other kinds of task (Get full texts) belong to other views.
    if (task.kind === "folder_import") setTasks((known) => ({ ...known, [task.id]: task }));
  });

  const latest = Object.values(tasks)
    .sort((a, b) => a.id.localeCompare(b.id))
    .at(-1);
  const run = latest === undefined ? undefined : recall(latest.id);

  // After a reload, show where the running import was pointed.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (restored || run === undefined) return;
    setRestored(true);
    setFolder((current) => (current === "" ? run.folder : current));
    setChosen((current) => (current === "" ? run.libraryId : current));
  }, [restored, run]);

  const settled = useDebounced(folder.trim(), 300);
  const preview = useRequest(
    "import.folder.preview",
    settled !== "" && destination !== "" ? { folder: settled, libraryId: destination } : null,
  );
  const latestState = latest?.state;
  // biome-ignore lint/correctness/useExhaustiveDependencies: counts of known files change when a task ends
  useEffect(() => {
    if (latestState === "done" || latestState === "cancelled") preview.reload();
  }, [latestState]);

  const begin = async (target: Run, online: boolean) => {
    setStartError(undefined);
    try {
      const { taskId } = await bridge.request("import.folder.start", {
        folder: target.folder,
        libraryId: target.libraryId,
        lookupOnline: online,
      });
      remember(taskId, target);
      setFilter("all");
      listed.reload();
    } catch (error) {
      setStartError(messageOf(error));
      setLookupOnline(false);
    }
  };

  const here: Run = { folder: folder.trim(), libraryId: destination };
  const again = run ?? (here.folder !== "" && here.libraryId !== "" ? here : undefined);
  const result = latest?.result;

  return (
    <>
      <header className="imp-head">
        <h1>Import a folder of PDFs</h1>
        <p className="muted">
          Every file gets a row in the review, and nothing is dropped. The three stages are shown
          together here; in the app they follow one another.
        </p>
      </header>
      <FolderImport
        folder={folder}
        destinationNote={destinationNote}
        canChoose={window.workbench !== undefined}
        destinations={destinations}
        destination={destination}
        lookupOnline={lookupOnline}
        preview={preview.data}
        previewError={settled === "" ? undefined : preview.error}
        startError={startError}
        busy={latest?.state === "queued" || latest?.state === "running"}
        onFolder={setFolder}
        onChoose={() =>
          (bridge as unknown as Chooser).request("dialog.chooseFolder", {}).then(
            (picked) => picked && setFolder(picked),
            () => undefined,
          )
        }
        onDestination={setChosen}
        onLookup={setLookupOnline}
        onStart={() => begin(here, lookupOnline)}
      />
      {latest !== undefined && (
        <ImportProgress
          task={latest}
          canResume={again !== undefined}
          onCancel={() => {
            bridge
              .request("import.folder.cancel", { taskId: latest.id })
              .catch((error: unknown) => setStartError(messageOf(error)));
          }}
          onResume={() => again && begin(again, false)}
        />
      )}
      {result !== undefined && (
        <ImportReview
          result={result}
          libraryId={run?.libraryId}
          filter={filter}
          onFilter={setFilter}
          onOpen={onOpen}
          onRetry={() => again && begin(again, false)}
        />
      )}
    </>
  );
}

/**
 * Folder-import preview and background tasks. The server owns the tasks, so a window that
 * reloads finds them again in `tasks.list`. The import itself is `importFolder` from the harness.
 */
import { lstatSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { importFolder, listImportFolder } from "@kinquiria/harness";
import { loadCatalogState, MAX_ASSET_BYTES, sha256Bytes } from "@kinquiria/library";
import { domain, MethodError, safeMessage } from "./errors.js";
import { pdfToReview } from "./folder-import.js";
import type { Methods, FolderImportTask as Task } from "./methods.js";

type Preview = Methods["import.folder.preview"]["result"];
type Counts = NonNullable<Task["progress"]>["counts"];

const zero = (): Counts => ({
  identified: 0,
  identified_from_header: 0,
  ambiguous: 0,
  unidentified: 0,
  failed: 0,
  skipped_known: 0,
});

export interface ImportTasksOptions {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly changed: (libraryId: string) => void;
  readonly emit: (task: Task) => void;
  /** Resolves a library to its root and write policy; throws `not_found` itself. */
  readonly target: (libraryId: string) => { root: string; readOnly: boolean };
}

interface Entry {
  task: Task;
  readonly controller: AbortController;
  readonly done: Promise<void>;
}

export function createImportTasks(options: ImportTasksOptions) {
  const entries = new Map<string, Entry>();
  const chains = new Map<string, Promise<void>>();
  let counter = 0;

  const publish = (entry: Entry, change: Partial<Task>): void => {
    entry.task = { ...entry.task, ...change };
    options.emit(entry.task);
  };

  async function execute(entry: Entry, libraryId: string, root: string, folder: string) {
    if (entry.controller.signal.aborted) {
      publish(entry, { state: "cancelled" });
      return;
    }
    publish(entry, { state: "running" });
    try {
      // S14: each PDF is kept in the documents to review, not admitted; a person promotes it from there.
      const review = pdfToReview({
        workspace: options.projectDir,
        libraryId,
        source: (path) => join(folder, path),
        now: options.now,
      });
      const report = await importFolder(
        {
          workspace: options.projectDir,
          libraryRoot: root,
          folder,
          requestBudget: 0,
          personChosen: true,
        },
        {
          now: options.now,
          signal: entry.controller.signal,
          // No network grant: GROBID is declared unavailable (so extraction degrades to the local
          // PDF reader) and the HTTP client refuses, so neither can reach a host.
          // It also gives the event loop one turn per file: the reading is otherwise all microtasks,
          // so the progress events would only leave the server when the whole folder is done.
          post: async () => {
            await new Promise<void>((resolve) => setImmediate(resolve));
            return { status: 503, body: "" };
          },
          http: {
            get: async () => {
              throw new Error("network not granted");
            },
          },
          onStart: ({ total, nonPdf }) =>
            publish(entry, { progress: { done: 0, total, nonPdf, counts: zero() } }),
          // The file being read is part of the task, so a window that reloads still names it.
          onReading: ({ index, total, path }) => {
            const { done = 0, nonPdf = 0, counts = zero() } = entry.task.progress ?? {};
            publish(entry, { progress: { done, total, nonPdf, counts, current: { index, path } } });
          },
          intake: review.intake,
          onFile: ({ index, total, file, counts }) => {
            const nonPdf = entry.task.progress?.nonPdf ?? 0;
            publish(entry, { progress: { done: index, total, nonPdf, counts } });
            if (file.status !== "skipped_known" && file.status !== "failed")
              options.changed(libraryId);
          },
        },
      );
      publish(entry, {
        state: report.cancelled ? "cancelled" : "done",
        result: {
          counts: report.counts,
          nonPdf: report.nonPdf,
          cancelled: report.cancelled,
          files: report.files.map((f) => ({
            path: f.path,
            status: f.status,
            reason: f.reason,
            ...(f.sourceId === undefined ? {} : { sourceId: f.sourceId }),
            ...(f.pendingId === undefined ? {} : { pendingId: f.pendingId }),
          })),
        },
      });
    } catch (error) {
      publish(entry, { state: "failed", error: safeMessage(error, "the import failed") });
    }
  }

  return {
    preview(params: { folder: string; libraryId: string }): Preview {
      const { root } = options.target(params.libraryId);
      return domain(() => {
        const listed = listImportFolder(options.projectDir, params.folder, true);
        const files = listed.files.map((file) => join(listed.folder, file));
        const pdfs = files.filter((path) => extname(path).toLowerCase() === ".pdf");
        const known = new Set(loadCatalogState(root).state.assets.map((asset) => asset.byteHash));
        let alreadyKnown = 0;
        for (const path of pdfs) {
          if (lstatSync(path).size > MAX_ASSET_BYTES) continue;
          if (known.has(sha256Bytes(readFileSync(path)))) alreadyKnown++;
        }
        return { pdfs: pdfs.length, nonPdf: files.length - pdfs.length, alreadyKnown };
      });
    },

    start(params: { folder: string; libraryId: string; lookupOnline: boolean }): {
      taskId: string;
    } {
      if (params.lookupOnline)
        throw new MethodError(
          "network_not_granted",
          "this build has no network grant; online lookup is unavailable",
        );
      const { root, readOnly } = options.target(params.libraryId);
      if (readOnly)
        throw new MethodError("read_only_library", `library ${params.libraryId} is read-only`);
      const id = `T-${String(++counter).padStart(4, "0")}`;
      const entry = {
        task: {
          id,
          kind: "folder_import",
          owner: "app",
          state: "queued",
          folder: params.folder,
          libraryId: params.libraryId,
        },
        controller: new AbortController(),
      } as { task: Task; controller: AbortController; done: Promise<void> };
      // One import at a time per library root; a second one waits and shows as queued.
      const run = (chains.get(root) ?? Promise.resolve()).then(() =>
        execute(entry, params.libraryId, root, params.folder),
      );
      (entry as { done: Promise<void> }).done = run;
      chains.set(root, run);
      entries.set(id, entry);
      options.emit(entry.task);
      return { taskId: id };
    },

    cancel(params: { taskId: string }): { taskId: string; state: Task["state"] } {
      const entry = entries.get(params.taskId);
      if (entry === undefined) throw new MethodError("not_found", `unknown task: ${params.taskId}`);
      if (entry.task.state === "queued" || entry.task.state === "running") entry.controller.abort();
      return { taskId: params.taskId, state: entry.task.state };
    },

    list: (): { tasks: Task[] } => ({ tasks: [...entries.values()].map((e) => e.task) }),

    async close(): Promise<void> {
      for (const entry of entries.values()) entry.controller.abort();
      await Promise.all([...entries.values()].map((entry) => entry.done));
    },
  };
}
export type ImportTasks = ReturnType<typeof createImportTasks>;

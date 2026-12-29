/**
 * Folder-import preview and background tasks. The server owns the tasks, so a window that
 * reloads finds them again in `tasks.list`. The import itself is `importFolder` from the harness.
 */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { slashed } from "@kinquiria/core/slashes";
import type { HttpClient } from "@kinquiria/discovery";
import { importFolder, listImportFolder } from "@kinquiria/harness";
import {
  inboxEffectiveFields,
  inboxRecord,
  loadCatalogState,
  MAX_ASSET_BYTES,
  sha256Bytes,
} from "@kinquiria/library";
import { domain, refusal, safeMessage } from "./errors.js";
import { pdfToReview } from "./folder-import.js";
import type { Methods, FolderImportTask as Task } from "./methods.js";
import { askWhichWork } from "./title-search.js";

type Preview = Methods["import.folder.preview"]["result"];
type Counts = NonNullable<Task["progress"]>["counts"];

/** The names of files that are not PDFs a result carries; `nonPdf` counts them all. */
const MAX_LEFT_OUT = 200;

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
  /** The client a DOI is looked up with; absent when the project has no network, and nothing is looked up. */
  readonly http?: HttpClient;
  /** Resolves a library to its root and write policy; throws `not_found` itself. */
  readonly target: (libraryId: string) => { root: string; readOnly: boolean };
}

type Start = Methods["import.folder.start"]["params"];

/** One lookup for each file the largest folder may hold (`listImportFolder` refuses more). */
const MAX_LOOKUPS = 10_000;

/** How often an import says that the documents to review changed. */
const CHANGED_EVERY_MS = 300;

type ImportedFile = NonNullable<Task["result"]>["files"][number];

interface Entry {
  task: Task;
  /** What was read so far, in order: `result.files` once the import ends. */
  readonly files: ImportedFile[];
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

  /**
   * The works whose title is like the one the file says, or like the first heading of its first page, for the person to choose (ADR-0010). A source that does not
   * answer leaves the document as it was read: reading the folder again asks again.
   */
  async function lookByTitle(id: string, heading: string | undefined): Promise<void> {
    const record = inboxRecord(options.projectDir, id);
    if (record === undefined || options.http === undefined) return;
    const { title = heading, authors } = inboxEffectiveFields(record);
    const answered =
      record.promotion !== undefined ||
      record.settled !== undefined ||
      record.candidates.length > 0 ||
      Object.keys(record.edits).length > 0;
    if (answered || title === undefined || title.trim() === "") return;
    await askWhichWork(
      options.projectDir,
      id,
      title,
      authors?.[0],
      options.http,
      options.now().toISOString(),
    );
  }

  async function execute(
    entry: Entry,
    { libraryId, folder, lookupOnline }: Start,
    root: string,
  ): Promise<void> {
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
        source: (path) => slashed(join(folder, path)),
        now: options.now,
      });
      /** The document each file waits as, by its path in the folder. */
      const documentOf = new Map<string, string>();
      // Every window reads its lists again when it is told, so a folder of small files does not tell it each time.
      let told = 0;
      let untold = false;
      const changed = () => {
        untold = Date.now() - told < CHANGED_EVERY_MS;
        if (untold) return;
        told = Date.now();
        options.changed(libraryId);
      };
      const report = await importFolder(
        {
          workspace: options.projectDir,
          libraryRoot: root,
          folder,
          requestBudget: lookupOnline ? MAX_LOOKUPS : 0,
          personChosen: true,
        },
        {
          now: options.now,
          signal: entry.controller.signal,
          // GROBID is declared unavailable, so extraction degrades to the local PDF reader. Only the lookup of
          // the DOIs the files say reaches a host, and only when it was asked for.
          // It also gives the event loop one turn per file: the reading is otherwise all microtasks,
          // so the progress events would only leave the server when the whole folder is done.
          post: async () => {
            await new Promise<void>((resolve) => setImmediate(resolve));
            return { status: 503, body: "" };
          },
          http: (lookupOnline ? options.http : undefined) ?? {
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
          intake: async (file) => {
            review.intake(file);
            const kept = review.review.documents.at(-1);
            if (kept === undefined) return;
            documentOf.set(file.path, kept.id);
            if (lookupOnline && file.status !== "identified")
              await lookByTitle(kept.id, file.heading);
          },
          onFile: ({ index, total, file, counts }) => {
            const documentId = documentOf.get(file.path);
            entry.files.push({
              path: file.path,
              status: file.status,
              reason: file.reason,
              ...(documentId === undefined ? {} : { documentId }),
              ...(file.sourceId === undefined ? {} : { sourceId: file.sourceId }),
              ...(file.pendingId === undefined ? {} : { pendingId: file.pendingId }),
            });
            const nonPdf = entry.task.progress?.nonPdf ?? 0;
            publish(entry, { progress: { done: index, total, nonPdf, counts } });
            if (file.status !== "skipped_known" && file.status !== "failed") changed();
          },
        },
      );
      if (untold) options.changed(libraryId);
      publish(entry, {
        state: report.cancelled ? "cancelled" : "done",
        result: {
          counts: report.counts,
          nonPdf: report.nonPdf,
          leftOut: report.leftOut.slice(0, MAX_LEFT_OUT),
          cancelled: report.cancelled,
          files: entry.files,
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
        if (!existsSync(resolve(options.projectDir, params.folder)))
          throw refusal(
            "not_found",
            "This folder is not there. Check the path, or choose it again.",
          );
        const listed = listImportFolder(options.projectDir, params.folder, true);
        const files = listed.files.map((file) => join(listed.folder, file));
        const pdfs = files.filter((path) => extname(path).toLowerCase() === ".pdf");
        const known = new Set(loadCatalogState(root).state.assets.map((asset) => asset.byteHash));
        let alreadyKnown = 0;
        for (const path of pdfs) {
          if (lstatSync(path).size > MAX_ASSET_BYTES) continue;
          if (known.has(sha256Bytes(readFileSync(path)))) alreadyKnown++;
        }
        return {
          pdfs: pdfs.length,
          nonPdf: files.length - pdfs.length,
          alreadyKnown,
          online: options.http !== undefined,
        };
      });
    },

    start(params: Start): { taskId: string } {
      if (params.lookupOnline && options.http === undefined)
        throw refusal(
          "network_not_granted",
          "the network is off for this project; online lookup is unavailable",
        );
      const { root, readOnly } = options.target(params.libraryId);
      if (readOnly)
        throw refusal("read_only_library", "library {libraryId} is read-only", {
          libraryId: params.libraryId,
        });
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
        files: [] as ImportedFile[],
        controller: new AbortController(),
      } as {
        task: Task;
        files: ImportedFile[];
        controller: AbortController;
        done: Promise<void>;
      };
      // One import at a time per library root; a second one waits and shows as queued.
      const run = (chains.get(root) ?? Promise.resolve()).then(() => execute(entry, params, root));
      (entry as { done: Promise<void> }).done = run;
      chains.set(root, run);
      entries.set(id, entry);
      options.emit(entry.task);
      return { taskId: id };
    },

    files(params: { taskId: string; from: number }): { files: ImportedFile[] } {
      const entry = entries.get(params.taskId);
      if (entry === undefined)
        throw refusal("not_found", "unknown task: {taskId}", { taskId: params.taskId });
      return { files: entry.files.slice(Math.max(0, params.from)) };
    },

    cancel(params: { taskId: string }): { taskId: string; state: Task["state"] } {
      const entry = entries.get(params.taskId);
      if (entry === undefined)
        throw refusal("not_found", "unknown task: {taskId}", { taskId: params.taskId });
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

/**
 * A pass over the references of one library, or of every one that can be written to, that runs after the answer to the
 * request that started it. Each kind keeps its own tasks: they are listed after a reload, stopped by the person and waited
 * for when the application closes.
 */
import { MethodError, refusal, safeMessage } from "./errors.js";
import type { Task } from "./methods.js";

export interface Library {
  readonly id: string;
  readonly root: string;
}

export interface Libraries {
  target(libraryId: string): { root: string; readOnly: boolean };
  /** Every library on the project's path that can be written to, in path order. */
  writable(): Library[];
}

/** One library a person can change; a read-only one is refused. */
export function writableLibrary(libraries: Libraries, libraryId: string): Library {
  const target = libraries.target(libraryId);
  if (target.readOnly)
    throw refusal("read_only_library", "library {id} is read-only", { id: libraryId });
  return { id: libraryId, root: target.root };
}

export const librariesOf = (libraries: Libraries, libraryId: string | undefined): Library[] =>
  libraryId === undefined ? libraries.writable() : [writableLibrary(libraries, libraryId)];

type LibraryTask = Extract<
  Task,
  { kind: "enrichment" | "retraction_check" | "doi_lookup" | "citation_counts" }
>;
type Progress<T extends LibraryTask> = NonNullable<T["progress"]>;

export function createPasses<T extends LibraryTask>(options: {
  kind: T["kind"];
  /** The first letters of its task ids. */
  prefix: string;
  /** Said when it stops for a reason nobody foresaw. */
  failed: string;
  libraries: Libraries;
  emit(task: T): void;
  /** The work. It returns why the whole pass failed, when nobody could be reached at all. */
  run(
    libraries: readonly Library[],
    pass: {
      readonly signal: AbortSignal;
      progress(progress: Progress<T>): void;
      /** The references it is about, `library:source`; absent: all that lack it. */
      readonly only?: ReadonlySet<string>;
    },
  ): Promise<string | undefined>;
}) {
  const passes = new Map<string, { task: T; controller: AbortController; done: Promise<void> }>();
  let counter = 0;

  async function run(id: string, libraries: readonly Library[], only?: ReadonlySet<string>) {
    const entry = passes.get(id);
    if (entry === undefined) return;
    const { signal } = entry.controller;
    const publish = (change: Partial<T>) => {
      entry.task = { ...entry.task, ...change };
      options.emit(entry.task);
    };
    publish({ state: "running" } as Partial<T>);
    try {
      const error = await options.run(libraries, {
        signal,
        progress: (progress) => publish({ progress } as Partial<T>),
        ...(only === undefined ? {} : { only }),
      });
      publish({
        state: signal.aborted ? "cancelled" : error === undefined ? "done" : "failed",
        ...(signal.aborted || error === undefined ? {} : { error }),
      } as Partial<T>);
    } catch (error) {
      const offline = error instanceof MethodError && error.code === "network_not_granted";
      publish({
        state: "failed",
        error: offline
          ? "This build cannot reach the network, so nothing was looked up."
          : safeMessage(error, options.failed),
        ...(offline ? { offline } : {}),
      } as Partial<T>);
    }
  }

  return {
    start({ libraryId }: { libraryId?: string }, only?: ReadonlySet<string>): { taskId: string } {
      const libraries = librariesOf(options.libraries, libraryId);
      const id = `${options.prefix}-${String(++counter).padStart(4, "0")}`;
      const task = {
        id,
        kind: options.kind,
        owner: "app",
        state: "queued",
        libraryId: libraryId ?? "",
        ...(only === undefined ? {} : { automatic: true }),
      } as T;
      // Answer first, work after: the window waits for this answer to show the dialog.
      const entry = { task, controller: new AbortController(), done: Promise.resolve() };
      passes.set(id, entry);
      options.emit(task);
      entry.done = new Promise<void>((resolve) => setImmediate(resolve)).then(() =>
        run(id, libraries, only),
      );
      return { taskId: id };
    },

    cancel({ taskId }: { taskId: string }): { taskId: string; state: T["state"] } {
      const entry = passes.get(taskId);
      if (entry === undefined) throw refusal("not_found", "unknown task: {taskId}", { taskId });
      entry.controller.abort();
      return { taskId, state: entry.task.state };
    },

    tasks: (): T[] => [...passes.values()].map((entry) => entry.task),

    async close(): Promise<void> {
      for (const entry of passes.values()) entry.controller.abort();
      await Promise.all([...passes.values()].map((entry) => entry.done));
    },
  };
}

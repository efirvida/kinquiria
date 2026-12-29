/**
 * The notebooks of the folders of other computers (ADR-0108, decisions 4, 9 and 14): the same service as those of the
 * project, with its files there and its kernels there. What a kernel takes there is written down while it lasts, so that it is
 * given back also when the application was closed before.
 */
import { revisionOf } from "./documents.js";
import { InvalidParams, refusal } from "./errors.js";
import type { createFarFolders } from "./far-folders.js";
import type { FarPlace, PlaceJob } from "./far-place.js";
import { type FarSession, startFarSession } from "./far-sessions.js";
import { createPythonKernelHost } from "./kernel.js";
import { createKernelSessions } from "./kernel-sessions.js";
import { type Events, METHODS, type Methods } from "./methods.js";
import { createNotebookService, runDone } from "./notebook.js";
import { PlaceError } from "./places/place-files.js";
import { partsBefore } from "./places/place-modules.js";
import { validate } from "./schema.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Told = Events["folders.notebook"]["event"];
export type SessionAsks = NonNullable<Methods["folders.session"]["result"]["asks"]>;
/** What a session has there. */
interface Taken {
  readonly computer: string;
  readonly job: PlaceJob;
  readonly number: string;
  readonly folder: string;
}

export interface FarNotebooksOptions {
  readonly projectDir: string;
  readonly folders: ReturnType<typeof createFarFolders>;
  /** Who runs there, the folder of the application there, the lines before, and whether it has queues. */
  readonly place: (computer: string) => {
    readonly place: FarPlace;
    readonly folder: string;
    readonly before: string;
    readonly queued: boolean;
  };
  /** What each folder asks of the queue for its kernels. */
  readonly asksFile: string;
  /** What was taken there and was not given back yet. */
  readonly takenFile: string;
  /** Where what is sent is put together. */
  readonly ownDir: string;
  readonly limits: () => { readonly wallSeconds?: number; readonly idleSeconds?: number };
  readonly now: () => Date;
  readonly told: (id: string, event: Told, data: unknown) => void;
  /** For the tests. */
  readonly pausesMs?: readonly number[];
}

const IDLE_SECONDS = 1800;
/** A computer with no queue shares nothing out: it begins at once, with what is there, until it is stopped. */
const AT_ONCE: SessionAsks = {
  queue: "all",
  maxSeconds: 30 * 86_400,
  cores: 0,
  memoryGb: 1,
  gpus: 0,
};
const MOST_NOTEBOOK = 32 * 1024 * 1024;

export function createFarNotebooks(options: FarNotebooksOptions) {
  const { folders } = options;
  const asked = () => readConfiguration(options.asksFile) as Record<string, SessionAsks>;
  const taken = (): Taken[] => {
    const { sessions } = readConfiguration(options.takenFile) as { sessions?: unknown };
    return Array.isArray(sessions) ? (sessions as Taken[]) : [];
  };
  const write = (all: readonly Taken[]) => writeConfiguration(options.takenFile, { sessions: all });
  const without = (id: string) => taken().filter(({ job }) => job.id !== id);

  function make(id: string) {
    /** What a kernel is started with, each time one starts: the modules and what is asked can have changed. */
    const session = (): FarSession => {
      const { computer, path, modules, before: after } = folders.find(id);
      const { place, folder, before, queued } = options.place(computer);
      const asks = queued ? asked()[id] : AT_ONCE;
      if (asks === undefined) throw new Error("nothing was asked of the queue");
      return {
        computer,
        place,
        folder,
        work: path,
        before: partsBefore({ before, modules, after }).join("\n"),
        idleSeconds: options.limits().idleSeconds ?? IDLE_SECONDS,
        ...asks,
      };
    };
    const kernels = createPythonKernelHost({
      cwd: options.projectDir,
      limits: options.limits,
      link: (changed) =>
        startFarSession(session(), {
          ownDir: options.ownDir,
          now: options.now,
          onChange: changed,
          onTaken: (one) => write([...without(one.job.id), one]),
          onGiven: (job) => write(without(job)),
          ...(options.pausesMs === undefined ? {} : { pausesMs: options.pausesMs }),
        }),
      onProcess: (path) => {
        sessions.noteProcess(path);
        options.told(id, "notebook.kernel", { path, kernel: sessions.info(path) });
      },
    });
    const sessions = createKernelSessions({
      kernels,
      kernelGate: () => {
        const { computer } = folders.find(id);
        const description = { computer, sandboxed: false };
        return options.place(computer).queued && asked()[id] === undefined
          ? { reason: "nothing was asked of the queue yet", asksFirst: true, description }
          : { description };
      },
      idleSeconds: () => options.limits().idleSeconds,
    });
    return createNotebookService({
      projectDir: options.projectDir,
      sessions,
      now: options.now,
      elsewhere: {
        read: (path) =>
          folders.at(id, path, async (files, there) => {
            const { kind } = await files.stat(there);
            if (kind !== "file") throw refusal("rejected", "not a file");
            return files.read(there, MOST_NOTEBOOK);
          }),
        write: (path, bytes, baseRevision) =>
          folders.at(id, path, async (files, there) => {
            const base = baseRevision.replace(/^sha256:/, "");
            try {
              await files.write(there, bytes, base);
            } catch (error) {
              if (!(error instanceof PlaceError) || error.problem !== "changed") throw error;
              throw refusal("conflict", "the file changed since it was read", undefined, {
                revision: revisionOf(await files.read(there, MOST_NOTEBOOK)),
              });
            }
            return { revision: revisionOf(bytes) };
          }),
      },
      changed: (path, revision) => options.told(id, "notebook.changed", { path, revision }),
      output: (runId, cellId, output) =>
        options.told(id, "notebook.output", { runId, cellId, output }),
      clear: (runId, cellId, wait) =>
        options.told(id, "notebook.output.clear", { runId, cellId, wait }),
      inputRequested: (runId, cellId, prompt, password) =>
        options.told(id, "notebook.input.request", { runId, cellId, prompt, password }),
      done: (runId, status, report) =>
        options.told(id, "notebook.run.done", runDone(runId, status, report)),
    });
  }

  const made = new Map<string, ReturnType<typeof make>>();
  const of = (id: string) => {
    folders.find(id);
    const found = made.get(id) ?? make(id);
    made.set(id, found);
    return found;
  };
  const drop = (id: string) => {
    made.get(id)?.close();
    made.delete(id);
  };

  return {
    /** What is asked of a notebook of the project, for one of a folder. */
    async notebook({
      id,
      method,
      params,
    }: Methods["folders.notebook"]["params"]): Promise<unknown> {
      const [problem] = validate(METHODS[method].params, params, "params");
      if (problem !== undefined) throw new InvalidParams(problem);
      const work = of(id)[method.slice("notebook.".length) as "read"] as unknown as (
        params: unknown,
      ) => unknown;
      return work(params);
    },
    session({ id }: Methods["folders.session"]["params"]): Methods["folders.session"]["result"] {
      const { computer } = folders.find(id);
      const asks = asked()[id];
      return { queued: options.place(computer).queued, ...(asks === undefined ? {} : { asks }) };
    },
    /** What the kernels of the folder ask of the queue from now on. */
    ask({ id, asks }: Methods["folders.sessionAsks"]["params"]): Record<string, never> {
      folders.find(id);
      writeConfiguration(options.asksFile, { ...asked(), [id]: asks });
      return {};
    },
    leave(id: string): void {
      drop(id);
      const { [id]: mine, ...rest } = asked();
      if (mine !== undefined) writeConfiguration(options.asksFile, rest);
    },
    /** How a computer is reached changed, or it is not in the list any more. */
    changed(computer: string): void {
      for (const { id, computer: its } of folders.list().folders) if (its === computer) drop(id);
    },
    /** Gives back what was left there when the application was closed. */
    resume(): void {
      for (const { computer, job, number, folder } of taken())
        void (async () => {
          const { place } = options.place(computer);
          const signal = AbortSignal.timeout(120_000);
          await place.stop(computer, job, number, folder, signal);
          await place.discard?.(computer, job.id, folder, signal);
          write(without(job.id));
        })().catch(() => undefined);
    },
    close(): void {
      for (const id of [...made.keys()]) drop(id);
    },
  };
}

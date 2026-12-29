/**
 * Python in the folders of other computers (ADR-0108, decisions 4, 9 and 14): the notebooks, by the same service as those of
 * the project, and the console that the lines of a script run in, with the files there and the kernels there. What a kernel takes there is written down while it lasts, so that it is
 * given back also when the application was closed before.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { createConsolePlots } from "./console-plots.js";
import { consoleOf, createConsoles, type Ended, partOf, type Started } from "./consoles.js";
import { revisionOf } from "./documents.js";
import { InvalidParams, refusal } from "./errors.js";
import type { createFarFolders } from "./far-folders.js";
import type { FarPlace, PlaceJob } from "./far-place.js";
import { type FarSession, numberThere, startFarSession } from "./far-sessions.js";
import { createPythonKernelHost } from "./kernel.js";
import { createKernelSessions } from "./kernel-sessions.js";
import { type Events, METHODS, type Methods } from "./methods.js";
import { createNotebookService, runDone } from "./notebook.js";
import type { There } from "./notebook-notes.js";
import { PlaceError } from "./places/place-files.js";
import { partsBefore } from "./places/place-modules.js";
import { writtenNote } from "./references.js";
import { isRunning } from "./running.js";
import { validate } from "./schema.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Told = Events["folders.python"]["event"];
type Asked = Methods["folders.python"]["params"]["method"];
/** Every script of a folder runs in this one: each kernel takes a place of the queue. */
const CONSOLE = "1";
export type SessionAsks = NonNullable<Methods["folders.session"]["result"]["asks"]>;
/** What a session has there. */
interface Taken {
  readonly computer: string;
  readonly job: PlaceJob;
  readonly number: string;
  readonly folder: string;
  /** The process that uses it. */
  readonly by?: number;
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
  /** What the notes of the project take: names that are in use, and its own tags. */
  readonly notes: {
    readonly taken: () => ReadonlySet<string>;
    readonly tags: (tags: readonly string[]) => string[];
  };
  readonly told: (id: string, event: Told, data: unknown) => void;
  /** For the tests. */
  readonly pausesMs?: readonly number[];
  readonly leavesInMs?: number;
}

const IDLE_SECONDS = 1800;
const LEAVES_IN_MS = 15_000;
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
  const isMine = ({ by }: Taken) => by === process.pid;
  /** Another window that has the project open now uses its own. */
  const isLeft = (one: Taken) => isMine(one) || !isRunning(one.by);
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
    const started = new Set<string>();
    const kernels = createPythonKernelHost({
      cwd: options.projectDir,
      limits: options.limits,
      link: (changed) =>
        startFarSession(session(), {
          ownDir: options.ownDir,
          now: options.now,
          onChange: changed,
          onTaken: (one) => write([...without(one.job.id), { ...one, by: process.pid }]),
          onGiven: (job) => write(without(job)),
          ...(options.pausesMs === undefined ? {} : { pausesMs: options.pausesMs }),
        }),
      onProcess: (path) => {
        const console = consoleOf(path);
        if (console !== undefined) {
          consoles.noteProcess(console);
          options.told(id, "console.kernel", { console });
          return;
        }
        started.add(path);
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
    /** Where what is kept in the project came from. */
    const origin = (): There => {
      const { computer, path, modules } = folders.find(id);
      return { computer, folder: path, ...(modules.length === 0 ? {} : { modules }) };
    };
    const service = createNotebookService({
      takenNotes: options.notes.taken,
      projectDir: options.projectDir,
      sessions,
      now: options.now,
      elsewhere: {
        origin,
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
    const consoles = createConsoles({
      sessions,
      now: options.now,
      entry: (entry) => options.told(id, "console.entry", { entry }),
      output: (console, entry, output) =>
        options.told(id, "console.output", { console, id: entry, output }),
      clear: (console, entry, wait) =>
        options.told(id, "console.output.clear", { console, id: entry, wait }),
      cleared: (console) => options.told(id, "console.cleared", { console }),
    });
    const plots = createConsolePlots({
      projectDir: options.projectDir,
      consoles,
      now: options.now,
      takenNotes: options.notes.taken,
      source: ({ path }, output) => ({
        there: { ...origin(), ...(path === undefined ? {} : { path }) },
        output,
      }),
    });
    function makeNote(params: Methods["references.create"]["params"]) {
      if (params.from !== "notebook" && params.from !== "console")
        throw new InvalidParams("only a note about an analysis is made from a folder");
      const tags = options.notes.tags(params.tags);
      return writtenNote(
        options.projectDir,
        params.title,
        params.from === "notebook"
          ? service.makeNote({ ...params, tags })
          : plots.makeNote({ ...params, tags }),
      );
    }
    /** Some lines of a script, in its console. The whole file is run as a program, by the lines of the person (`folders.run`). */
    async function begin(
      { path, lines }: Pick<Methods["scripts.run"]["params"], "path" | "lines">,
      /** The agent asks: it runs only where Python runs already, and this says why when it does not; or false. */
      agent: string | undefined | false,
    ): Promise<{ readonly started: Started; readonly end?: Promise<Ended> }> {
      const none = consoles.unavailable();
      if (none !== undefined) return { started: none };
      const read = await folders.read({ id, path });
      if (read.limit !== undefined || !("content" in read) || !("text" in (read.content ?? {})))
        throw refusal("rejected", "the script cannot be read as text");
      const { text } = read.content as { text: string };
      const { source, from, to } = partOf(
        text,
        lines ?? { from: 1, to: text.replace(/\n$/, "").split("\n").length },
      );
      return consoles.start({
        console: CONSOLE,
        source,
        script: { path, whole: false, args: [], folder: "" },
        entry: { kind: "lines", path, from, to, ...(agent === false ? {} : { by: "agent" }) },
        ...(typeof agent === "string" ? { onlyIfRunning: agent } : {}),
      });
    }
    async function runLines(params: Methods["scripts.run"]["params"]) {
      if (params.lines === undefined)
        throw new InvalidParams("only lines of a script run in its console");
      return (await begin(params, false)).started;
    }
    const answers: { [M in Asked]: (params: Methods[M]["params"]) => unknown } = {
      "notebook.read": service.read,
      "notebook.save": service.save,
      "notebook.run": service.run,
      "notebook.cancel": service.cancel,
      "notebook.input": service.input,
      "notebook.restart": service.restart,
      "notebook.shutdown": service.shutdown,
      "notebook.help": service.help,
      "notebook.complete": service.complete,
      "notebook.variables": service.variables,
      "notebook.variable": service.variable,
      "notebook.keepOutput": service.keepOutput,
      "notebook.artifacts": service.artifacts,
      "references.create": makeNote,
      "scripts.run": runLines,
      "console.read": ({ console }) => consoles.read(console),
      "console.run": ({ console, source }) => consoles.run(console, source),
      "console.clear": ({ console }) => consoles.clear(console),
      "console.cancel": service.cancel,
      "console.input": service.input,
      "console.restart": ({ console }) => consoles.restart(console),
      "console.shutdown": ({ console }) => consoles.shutdown(console),
      "console.help": ({ console, source, cursor }) => consoles.help(console, source, cursor),
      "console.complete": ({ console, source, cursor }) =>
        consoles.complete(console, source, cursor),
      "console.variables": ({ console }) => consoles.variables(console),
      "console.variable": ({ console, name }) => consoles.variable(console, name),
      "console.keepOutput": plots.keepOutput,
    };
    return {
      service,
      begin,
      consoleKernel: () => consoles.info(CONSOLE),
      answer: <M extends Asked>(method: M, params: Methods[M]["params"]) => answers[method](params),
      close: () => service.close(),
      /** Its kernel ends: nobody has a way to it under a name that is not there. */
      moved(from: string) {
        for (const path of started)
          if (path === from || path.startsWith(`${from}/`)) {
            started.delete(path);
            service.shutdown({ path });
          }
      },
    };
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
    /** What is asked of a notebook or of a console of the project, for one of a folder. */
    async python({ id, method, params }: Methods["folders.python"]["params"]): Promise<unknown> {
      const [problem] = validate(METHODS[method].params, params, "params");
      if (problem !== undefined) throw new InvalidParams(problem);
      return of(id).answer(method, params as Methods[typeof method]["params"]);
    },
    /** What the agent works with there, which is what the person has open. */
    forAgent(id: string) {
      const { service, begin, consoleKernel } = of(id);
      const queued = () => options.place(folders.find(id).computer).queued;
      // Nobody looks at the files of there: the page that has it open is told of what it did not save.
      const save: typeof service.save = async (params) => {
        const saved = await service.save(params);
        options.told(id, "notebook.changed", { path: params.path, revision: saved.revision });
        return saved;
      };
      return { service: { ...service, save }, begin, consoleKernel, queued };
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
    async changed(computer: string): Promise<void> {
      for (const { id, computer: its } of folders.list().folders) if (its === computer) drop(id);
      // They are given back in the way that it is reached now. One that does not answer is not waited for.
      const until = Date.now() + (options.leavesInMs ?? LEAVES_IN_MS);
      while (Date.now() < until && taken().some((one) => one.computer === computer && isMine(one)))
        await sleep(50);
    },
    /** A notebook, or a folder with them, has another name there or is not there any more. */
    moved(id: string, from: string): void {
      made.get(id)?.moved(from);
    },
    /** Gives back what was left there when the application was closed. */
    resume(): void {
      for (const { computer, job, number: its, folder } of taken().filter(isLeft))
        void (async () => {
          const { place } = options.place(computer);
          const signal = AbortSignal.timeout(120_000);
          const number =
            its || (await numberThere(place, computer, { job, folder }, options.now(), signal));
          if (number !== undefined) await place.stop(computer, job, number, folder, signal);
          await place.discard?.(computer, job.id, folder, signal);
          write(without(job.id));
        })().catch(() => undefined);
    },
    close(): void {
      for (const id of [...made.keys()]) drop(id);
    },
  };
}

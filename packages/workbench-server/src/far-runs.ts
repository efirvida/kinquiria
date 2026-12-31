/**
 * What the person runs in a folder of another computer (ADR-0108, decision 15): a line, in that folder. What it gives to a
 * queue is followed as one run for each job. It is kept here so that it is known after the application is closed.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { MethodError, refusal, toSay } from "./errors.js";
import type { Methods } from "./methods.js";
import { partsBefore } from "./places/place-modules.js";
import type { JobThere, LineThere, PlaceRuns, RunSaid } from "./places/place-runs.js";

type Folder = Methods["folders.add"]["result"]["folder"];
export type FarRun = Methods["folders.runs"]["result"]["runs"][number];

interface Kept {
  readonly run: FarRun;
  readonly printed: string;
  readonly errors: string;
  /** Of a line, and not of what it gave to a queue. */
  readonly keep?: string;
  /** What was loaded before it. */
  readonly modules?: readonly string[];
  readonly mark?: string;
  readonly out?: string;
  readonly err?: string;
  /** When it was known that it had ended. */
  readonly ended?: string;
  /** Since when nothing is known of it there. */
  readonly goneSince?: string;
}

const ID = /^R-[0-9a-f]{8}(-\d+)?$/;
const MOST_KEPT = 200;
/** A line of the person is looked at more often than a queue: a centre does not want to be asked much. */
const LINE_EVERY_MS = 5_000;
const QUEUE_EVERY_MS = 30_000;
/** What was just sent may end at once, and the person looks at it: it is asked a few times more at the beginning. */
const NEW_FOR_MS = 2 * 60_000;
const NEW_EVERY_MS = 10_000;
/** A queue forgets a job a while before its accounts have it. */
const GONE_AFTER_MS = 10 * 60_000;
const ACTIVE: readonly FarRun["state"][] = ["waiting", "running"];

type Silence = NonNullable<Methods["folders.runs"]["result"]["silent"]>;
/** Why nothing is known of a computer, as a sentence that the interface writes in the language of the person. */
const silenceOf = (name: string, error: unknown): Silence => {
  const said = error instanceof MethodError ? error.said : undefined;
  if (said === undefined) return { text: toSay("{name} does not answer."), values: { name } };
  const values = Object.entries(said.values ?? {}).map(([key, value]) => [key, String(value)]);
  return { text: said.text, values: Object.fromEntries(values) };
};

export interface FarRunsOptions {
  /** Where they are kept, of this project. */
  readonly dir: string;
  readonly folder: (id: string) => Folder;
  /** How a file of there begins. */
  readonly head: (id: string, path: string) => Promise<string>;
  /** Who runs there, the folder of the application there, and the lines before. */
  readonly place: (computer: string) => {
    readonly runs: PlaceRuns;
    readonly folder: string;
    readonly before: string;
  };
  /** The computer is in the list. */
  readonly has: (computer: string) => boolean;
  readonly now: () => Date;
  readonly changed: (folder: string) => void;
  readonly lineEveryMs?: number;
  readonly queueEveryMs?: number;
}

export function createFarRuns(options: FarRunsOptions) {
  const over = new AbortController();
  const memory = new Map<string, Kept>();
  const fileOf = (id: string) => join(options.dir, `${id}.json`);
  let read = false;
  const all = (): Kept[] => {
    if (!read) {
      read = true;
      let names: string[] = [];
      try {
        names = readdirSync(options.dir);
      } catch {
        // Nothing was run yet.
      }
      for (const name of names) {
        const id = name.replace(/\.json$/, "");
        if (!ID.test(id)) continue;
        try {
          const kept = JSON.parse(readFileSync(fileOf(id), "utf8")) as Kept;
          if (kept.run.id === id) memory.set(id, kept);
        } catch {
          // One that cannot be read is not shown, and is left as it is.
        }
      }
    }
    return [...memory.values()].sort((a, b) => b.run.at.localeCompare(a.run.at));
  };
  const store = (given: Kept) => {
    all();
    const justEnded = !isActive(given) && given.ended === undefined;
    const kept = justEnded ? { ...given, ended: options.now().toISOString() } : given;
    if (isDeepStrictEqual(memory.get(kept.run.id), kept)) return;
    memory.set(kept.run.id, kept);
    writeWhole(fileOf(kept.run.id), jsonText(kept));
  };
  const erase = (id: string) => {
    memory.delete(id);
    rmSync(fileOf(id), { force: true });
  };
  const find = (id: string): Kept => {
    const found = all().find(({ run }) => run.id === id);
    if (found === undefined) throw refusal("not_found", "That run is not in the list any more.");
    return found;
  };
  const isActive = ({ run }: Kept) => ACTIVE.includes(run.state);
  const activeIn = (computer: string) =>
    all().filter((kept) => kept.run.computer === computer && isActive(kept));

  /** What is said there of one, over what was known. */
  function told(kept: Kept, said: RunSaid): Kept {
    const { goneSince, ...rest } = kept;
    const known = {
      ...rest,
      printed: said.printed ?? kept.printed,
      errors: said.errors ?? kept.errors,
      ...(said.mark === undefined ? {} : { mark: said.mark }),
      ...(said.out === undefined ? {} : { out: said.out }),
      ...(said.err === undefined ? {} : { err: said.err }),
    };
    if (said.state === undefined) {
      const since = goneSince ?? options.now().toISOString();
      const gone = options.now().getTime() - Date.parse(since) >= GONE_AFTER_MS;
      return gone
        ? { ...known, run: { ...kept.run, state: "lost" } }
        : { ...known, goneSince: since };
    }
    const { reason: _, ...run } = kept.run;
    return {
      ...known,
      run: {
        ...run,
        state: said.state,
        ...(said.why === undefined ? {} : { why: said.why }),
        ...(said.seconds === undefined ? {} : { seconds: said.seconds }),
        ...(said.exitCode === undefined ? {} : { exitCode: said.exitCode }),
        ...(said.reason === undefined ? {} : { reason: said.reason }),
      },
    };
  }
  /** A line that ended may have given jobs to the queue: each is one, and the line is not shown beside them. */
  function settle(kept: Kept, runs: PlaceRuns): boolean {
    const { run, printed, modules = [] } = kept;
    const numbers = kept.keep === undefined || isActive(kept) ? [] : runs.numbersIn(printed);
    if (numbers.length === 0) {
      store(kept);
      return false;
    }
    erase(run.id);
    const { seconds: _s, exitCode: _e, why: _w, ...rest } = run;
    numbers.forEach((number, at) => {
      const id = `${run.id}-${at + 1}`;
      store({ run: { ...rest, id, number, state: "waiting" }, modules, printed: "", errors: "" });
    });
    return true;
  }

  const silent = new Map<string, Silence>();
  const asking = new Map<string, Promise<void>>();
  /** Asks how all that goes on there is. What it says of a silence is kept, and not thrown. */
  function ask(computer: string): Promise<void> {
    const already = asking.get(computer);
    if (already !== undefined) return already;
    const work = (async () => {
      const active = activeIn(computer);
      if (active.length === 0) return;
      const was = silent.get(computer);
      let given = false;
      try {
        const { runs } = options.place(computer);
        const lines = active.flatMap(({ run: { id }, keep }): LineThere[] =>
          keep === undefined ? [] : [{ id, keep }],
        );
        const jobs = active.flatMap(({ run: { id, number }, mark, out, err }): JobThere[] =>
          number === undefined
            ? []
            : [
                {
                  id,
                  number,
                  ...(mark === undefined ? {} : { mark }),
                  ...(out === undefined ? {} : { out }),
                  ...(err === undefined ? {} : { err }),
                },
              ],
        );
        const answers = await runs.ask(computer, lines, jobs, over.signal);
        silent.delete(computer);
        for (const { run } of active) {
          // One may have been taken out while it was asked.
          const now = memory.get(run.id);
          if (now === undefined) continue;
          given = settle(told(now, answers.get(run.id) ?? {}), runs) || given;
        }
      } catch (error) {
        if (over.signal.aborted) return;
        silent.set(computer, silenceOf(computer, error));
      }
      const same = isDeepStrictEqual(was, silent.get(computer));
      const changed = active.filter((kept) => !same || memory.get(kept.run.id) !== kept);
      for (const id of new Set(changed.map(({ run }) => run.folder))) options.changed(id);
      if (given) again.add(computer);
    })().finally(() => {
      asking.delete(computer);
      if (again.delete(computer)) void ask(computer);
      else plan(computer);
    });
    asking.set(computer, work);
    return work;
  }
  const again = new Set<string>();
  const timers = new Map<string, NodeJS.Timeout>();
  function plan(computer: string): void {
    clearTimeout(timers.get(computer));
    const active = activeIn(computer);
    if (over.signal.aborted || active.length === 0 || !options.has(computer)) return;
    const often = active.some(({ keep }) => keep !== undefined) && !silent.has(computer);
    const isNew =
      !silent.has(computer) &&
      active.some(({ run }) => options.now().getTime() - Date.parse(run.at) < NEW_FOR_MS);
    const queue = options.queueEveryMs ?? (isNew ? NEW_EVERY_MS : QUEUE_EVERY_MS);
    const timer = setTimeout(
      () => void ask(computer),
      often ? (options.lineEveryMs ?? LINE_EVERY_MS) : queue,
    );
    timer.unref();
    timers.set(computer, timer);
  }

  const lineOf = async (id: string, path: string): Promise<string | undefined> => {
    const { computer } = options.folder(id);
    const last = all().find(({ run }) => run.folder === id && run.path === path)?.run.line;
    return last ?? options.place(computer).runs.lineOf(path, await options.head(id, path));
  };

  return {
    /**
     * What was run in a folder before a time: the job that a path names, the only one that could be going on then, or
     * the last one when all had ended. When several could, nothing is said: which one wrote is not known.
     */
    before(folder: string, time: number, path: string) {
      // The files of there have their time in whole seconds: what began in that same second was before.
      const second = (at: number) => Math.floor(at / 1000);
      const began = all().filter(
        ({ run }) =>
          run.folder === folder &&
          run.state !== "waiting" &&
          second(Date.parse(run.at)) <= second(time),
      );
      const going = began.filter(
        ({ ended }) => ended === undefined || second(Date.parse(ended)) >= second(time),
      );
      const words = new Set(path.split(/[^A-Za-z0-9]+/));
      const kept =
        began.find(({ run }) => run.number !== undefined && words.has(run.number)) ??
        (going.length > 1 ? undefined : (going[0] ?? began[0]));
      if (kept === undefined) return {};
      const { run, modules = [] } = kept;
      return {
        line: run.line,
        ...(run.number === undefined ? {} : { number: run.number }),
        ...(modules.length === 0 ? {} : { modules }),
      };
    },
    /** The line that runs a file: the last one of the person, or the one that there is for a file of its kind. */
    async line({
      id,
      path,
    }: Methods["folders.line"]["params"]): Promise<Methods["folders.line"]["result"]> {
      const line = await lineOf(id, path);
      return line === undefined ? {} : { line };
    },
    async run({
      id,
      path,
      line,
    }: Methods["folders.run"]["params"]): Promise<Methods["folders.run"]["result"]> {
      const { computer, path: folder, modules, before: after } = options.folder(id);
      if (line.trim() === "" || line.includes("\0"))
        throw refusal("rejected", "Write the line to run.");
      const place = options.place(computer);
      const key = `R-${randomBytes(4).toString("hex")}`;
      const keep = `${place.folder}/runs/${key}`;
      const run: FarRun = {
        id: key,
        folder: id,
        computer,
        path,
        line: line.trim(),
        at: options.now().toISOString(),
        state: "running",
      };
      const kept: Kept = { run, keep, modules, printed: "", errors: "" };
      // Written down first: if the answer does not come, it is asked about.
      store(kept);
      options.changed(id);
      let given = false;
      try {
        const said = await place.runs.start(
          computer,
          {
            id: key,
            keep,
            folder,
            line: run.line,
            before: partsBefore({ before: place.before, modules, after }),
          },
          over.signal,
        );
        silent.delete(computer);
        if (said.state === undefined) {
          erase(key);
          throw refusal("rejected", "{name} does not let you write in {folder}.", {
            name: computer,
            folder: place.folder,
          });
        }
        given = settle(told(kept, said), place.runs);
      } finally {
        for (const { run: old } of all()
          .filter((one) => !isActive(one))
          .slice(MOST_KEPT))
          erase(old.id);
        options.changed(id);
        if (given) await ask(computer);
        else plan(computer);
      }
      return { runs: all().flatMap(({ run: one }) => (one.id.startsWith(key) ? [one.id] : [])) };
    },
    runs({ id }: Methods["folders.runs"]["params"]): Methods["folders.runs"]["result"] {
      const { computer } = options.folder(id);
      const said = silent.get(computer);
      return {
        runs: all().flatMap(({ run }) => (run.folder === id ? [run] : [])),
        ...(said === undefined ? {} : { silent: said }),
      };
    },
    printed({ run }: Methods["folders.printed"]["params"]): Methods["folders.printed"]["result"] {
      const { printed, errors } = find(run);
      return { printed, errors };
    },
    /** How one is now, asked there while it goes on. */
    async fresh(id: string): Promise<FarRun> {
      const kept = find(id);
      if (isActive(kept) && options.has(kept.run.computer)) await ask(kept.run.computer);
      return find(id).run;
    },
    async ask({ id }: Methods["folders.ask"]["params"]): Promise<Record<string, never>> {
      await ask(options.folder(id).computer);
      return {};
    },
    async stop({ run: id }: Methods["folders.stop"]["params"]): Promise<Record<string, never>> {
      const { run } = find(id);
      const { runs } = options.place(run.computer);
      // What it is called there has to be known before it is ended.
      if (run.number !== undefined && find(id).mark === undefined) await ask(run.computer);
      const kept = find(id);
      if (!isActive(kept)) return {};
      const { keep, mark } = kept;
      if (keep !== undefined) await runs.stop(run.computer, { id, keep }, over.signal);
      else if (run.number !== undefined && mark !== undefined)
        await runs.stop(run.computer, { id, number: run.number, mark }, over.signal);
      else throw refusal("rejected", "The queue does not say which job it is yet: try it again.");
      await ask(run.computer);
      return {};
    },
    /** It is only forgotten here. */
    forget({ run: id }: Methods["folders.forget"]["params"]): Record<string, never> {
      const kept = find(id);
      // One of a computer that is not in the list any more cannot be asked about or stopped.
      if (isActive(kept) && options.has(kept.run.computer))
        throw refusal("rejected", "It is running. Stop it first.");
      erase(id);
      options.changed(kept.run.folder);
      return {};
    },
    /** The folder was taken out of the list, and what was run in it with it. */
    leave(folder: string): void {
      for (const { run } of all()) if (run.folder === folder) erase(run.id);
    },
    /** Goes on asking about what was run another day. */
    resume(): void {
      for (const computer of new Set(
        all()
          .filter(isActive)
          .map(({ run }) => run.computer),
      ))
        void ask(computer);
    },
    /** What was run goes on there. */
    close(): void {
      for (const timer of timers.values()) clearTimeout(timer);
      over.abort();
    },
  };
}

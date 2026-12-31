/**
 * The consoles that code of files runs in (ADR-0073 decision 4): a kernel session each, as a notebook has its own
 * (`kernel-sessions.ts`), with what ran in it and what it printed kept here while the project is open, so that a page that
 * opens late, or a run the agent asked for, shows the same as the page that was there. The scripts of the project and those of
 * a folder of another computer have theirs, and nothing here knows where a file is.
 */
import { randomUUID } from "node:crypto";
import { placeOutput } from "@kinquiria/formats";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import type { NbOutput } from "./ipynb.js";
import { type KernelSessions, NO_KERNEL_REASON, rekey } from "./kernel-sessions.js";
import type { Methods } from "./methods.js";
import type { RunReport, RunStatus } from "./notebook.js";
import { keepable } from "./notebook-notes.js";

export type ConsoleEntry = Methods["console.read"]["result"]["entries"][number];
export type Started = Methods["scripts.run"]["result"];

/** Entries a console keeps, and how much of their output: the oldest go first. */
const MAX_ENTRIES = 200;
const MAX_OUTPUT_CHARS = 64 * 1024 * 1024;

const SESSION = "console:";
/** The console a kernel session is, when it is one. */
export const consoleOf = (session: string): string | undefined =>
  session.startsWith(SESSION) ? session.slice(SESSION.length) : undefined;

export interface ConsolesOptions {
  readonly sessions: KernelSessions;
  readonly now: () => Date;
  /** A run was added to a console, or what is known of it changed (its end, a question it asks). */
  readonly entry: (entry: ConsoleEntry) => void;
  readonly output: (console: string, id: string, output: NbOutput) => void;
  readonly clear: (console: string, id: string, wait: boolean) => void;
  /** The console was emptied. */
  readonly cleared: (console: string) => void;
}

/** What an answer needs of an entry's run, for who waits for its end (the agent). */
export type Ended = { readonly status: RunStatus; readonly outputs: readonly NbOutput[] };

/** What is run, and where. */
export interface Work {
  readonly console: string;
  readonly source: string;
  readonly entry: Partial<ConsoleEntry> & Pick<ConsoleEntry, "kind">;
  readonly script?: {
    readonly path: string;
    readonly whole: boolean;
    readonly args: readonly string[];
    readonly folder: string;
  };
  /** Why it does not run when no process is running (`RunHooks`). */
  readonly onlyIfRunning?: string;
  readonly ended?: (entry: ConsoleEntry, report: RunReport | undefined) => Promise<void>;
}

/** The lines asked for, without the blank ones they begin with: IPython drops them, and an error counts from the first that is not. */
export function partOf(text: string, part: NonNullable<Methods["scripts.run"]["params"]["lines"]>) {
  const all = text.split(/\r?\n/);
  if (part.from < 1 || part.to < part.from || part.to > all.length)
    throw new InvalidParams(`the file has ${all.length} lines`);
  const lines = all.slice(part.from - 1, part.to);
  if (part.columns !== undefined && lines.length === 1)
    lines[0] = (lines[0] as string).slice(part.columns.from - 1, part.columns.to - 1);
  let from = part.from;
  while (lines.length > 1 && lines[0]?.trim() === "") {
    lines.shift();
    from++;
  }
  return { source: lines.join("\n"), from, to: part.to };
}

export function createConsoles(options: ConsolesOptions) {
  const { sessions } = options;

  interface Console {
    entries: ConsoleEntry[];
    /** Something ran since its kernel started: a file that runs now does not start clean. */
    used: boolean;
  }
  const consoles = new Map<string, Console>([["1", { entries: [], used: false }]]);
  /** The console each script runs in; the first one unless the person gave it another. */
  const chosen = new Map<string, string>();
  /** What goes on holds its own entry. */
  const going = new Map<string, (after: (path: string) => string) => void>();
  const at = (id: string): Console => {
    const found = consoles.get(id);
    if (found === undefined) throw refusal("not_found", "no such console");
    return found;
  };
  const session = (id: string): string => {
    at(id);
    return SESSION + id;
  };

  const create = (): { console: string } => {
    const id = String(Math.max(...[...consoles.keys()].map(Number)) + 1);
    consoles.set(id, { entries: [], used: false });
    return { console: id };
  };

  const read = (id: string): Methods["console.read"]["result"] => ({
    entries: at(id).entries.map((entry) => ({ ...entry })),
    kernel: sessions.info(session(id)),
  });

  /** Puts an entry in its place, or at the end, and lets the oldest go when the console holds too much. */
  function put(entry: ConsoleEntry): void {
    const console = at(entry.console);
    const place = console.entries.findIndex((other) => other.id === entry.id);
    if (place < 0) console.entries.push(entry);
    else console.entries[place] = entry;
    while (console.entries.length > MAX_ENTRIES) console.entries.shift();
  }
  function trim(console: Console): void {
    const size = (entry: ConsoleEntry) => JSON.stringify(entry.outputs).length;
    let total = console.entries.reduce((sum, entry) => sum + size(entry), 0);
    while (total > MAX_OUTPUT_CHARS && console.entries.length > 1)
      total -= size(console.entries.shift() as ConsoleEntry);
  }

  function start(work: Work): {
    started: Extract<Started, { runId: string }>;
    end: Promise<Ended>;
  } {
    const id = randomUUID();
    const from = options.now().getTime();
    let entry: ConsoleEntry = {
      id,
      console: work.console,
      at: new Date(from).toISOString(),
      status: "running",
      outputs: [],
      ...work.entry,
    };
    let clearing = false;
    let settle: (ended: Ended) => void = () => undefined;
    const end = new Promise<Ended>((resolve) => {
      settle = resolve;
    });
    const update = (change: Partial<ConsoleEntry>, tell = true) => {
      entry = { ...entry, ...change };
      // The console was emptied under a run that goes on: what it prints next is still shown.
      put(entry);
      if (tell) options.entry({ ...entry });
    };
    going.set(id, (after) => {
      if (entry.path !== undefined) entry = { ...entry, path: after(entry.path) };
    });
    const runId = sessions.start(
      session(work.console),
      work.source,
      {
        output(output) {
          const { question: _asked, ...rest } = entry;
          entry = rest;
          update({ outputs: placeOutput(entry.outputs, output, clearing) }, false);
          clearing = false;
          options.output(work.console, id, output);
        },
        clear(wait) {
          clearing = wait;
          if (!wait) update({ outputs: [] }, false);
          options.clear(work.console, id, wait);
        },
        inputRequested: (prompt, password) => update({ question: { prompt, password } }),
        done(status, report) {
          going.delete(id);
          const { runId: _run, question: _asked, ...rest } = entry;
          entry = {
            ...rest,
            status,
            seconds: report?.wallSeconds ?? (options.now().getTime() - from) / 1000,
          };
          void Promise.resolve(work.ended?.(entry, report))
            .catch(() => undefined)
            .then(() => {
              update({});
              const console = consoles.get(work.console);
              if (console !== undefined) trim(console);
              settle({ status, outputs: entry.outputs });
            });
        },
      },
      {
        ...(work.script === undefined ? {} : { script: work.script }),
        ...(work.onlyIfRunning === undefined ? {} : { onlyIfRunning: work.onlyIfRunning }),
      },
    );
    at(work.console).used = true;
    update({ runId });
    return { started: { runId, console: work.console, id }, end };
  }

  const unavailable = (): Extract<Started, { status: string }> | undefined => {
    const info = sessions.info();
    return info.available
      ? undefined
      : { status: "kernel_unavailable", reason: info.reason ?? NO_KERNEL_REASON };
  };

  /** Code typed in the console: it is shown there, and it is not a run of any file. */
  function type(id: string, source: string): Started {
    const none = unavailable();
    if (none !== undefined) return none;
    if (source.trim() === "") throw new InvalidParams("there is no code to run");
    return start({ console: id, source, entry: { kind: "typed", source } }).started;
  }

  function restart(id: string): { restarted: boolean } {
    const answer = sessions.restart(session(id));
    at(id).used = false;
    return answer;
  }
  function shutdown(id: string): { stopped: boolean } {
    const answer = sessions.shutdown(session(id));
    at(id).used = false;
    return answer;
  }

  function clear(id: string): Record<string, never> {
    const console = at(id);
    // The plots stay in Results, as in any console; what is running stays, with what it prints from now on.
    console.entries = console.entries.flatMap((entry) => {
      if (entry.status === "running") return [entry];
      const outputs = entry.outputs.filter((output) => keepable(output)?.kind === "figure");
      return outputs.length === 0 ? [] : [{ ...entry, outputs, hidden: true as const }];
    });
    options.cleared(id);
    return {};
  }

  return {
    ids: () => [...consoles.keys()],
    /** The console a script runs in. */
    of: (path: string): string => chosen.get(path) ?? "1",
    choose(path: string, id: string): void {
      at(id);
      chosen.set(path, id);
    },
    /** Files have other names now: each script stays in its console, with what it left there. */
    moved(after: (path: string) => string): void {
      rekey(chosen, after);
      for (const move of going.values()) move(after);
      for (const console of consoles.values())
        console.entries = console.entries.map((entry) => {
          if (entry.path === undefined || after(entry.path) === entry.path) return entry;
          const now = { ...entry, path: after(entry.path) };
          options.entry({ ...now });
          return now;
        });
    },
    entry: (id: string, entry: string) => at(id).entries.find((other) => other.id === entry),
    info: (id: string) => sessions.info(session(id)),
    /** Nothing ran in it since its kernel started. */
    isFresh: (id: string): boolean => !at(id).used,
    unavailable,
    create,
    read,
    start,
    run: type,
    clear,
    restart,
    shutdown,
    complete: (id: string, source: string, cursor: number) =>
      domainAsync(async () => sessions.complete(session(id), source, cursor)),
    help: (id: string, source: string, cursor: number) =>
      domainAsync(async () => sessions.help(session(id), source, cursor)),
    variables: (id: string) => domainAsync(async () => sessions.variables(session(id))),
    variable: (id: string, name: string) =>
      domainAsync(async () => sessions.variable(session(id), name)),
    /** The console's kernel stopped by itself: what runs next starts clean. */
    noteProcess(id: string): void {
      const console = consoles.get(id);
      if (console !== undefined && sessions.info(SESSION + id).running === false)
        console.used = false;
    },
  };
}

export type Consoles = ReturnType<typeof createConsoles>;

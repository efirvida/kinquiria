/**
 * Scripts in Analysis (ADR-0073): the project's `.py` files, run whole or in part in a console, and the consoles
 * themselves. A console is a kernel session like a notebook's (`kernel-sessions.ts`), with what ran in it and what it
 * printed kept here while the project is open, so that a page that opens late, or a run the agent asked for, shows the
 * same as the page that was there. A script's text is saved by the editor before it runs: what runs is what the file
 * holds. Every run of a file leaves a line in the project's record, with what a notebook's run leaves in its cell.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import { placeOutput } from "@kinquiria/formats";
import { dataRead } from "./data-read.js";
import type { DocumentService } from "./documents.js";
import { MAX_READ_BYTES } from "./documents.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import { emptyNotebook, type NbCell, type NbOutput } from "./ipynb.js";
import type { JobCode } from "./jobs.js";
import { type KernelSessions, NO_KERNEL_REASON } from "./kernel-sessions.js";
import type { Methods } from "./methods.js";
import type { RunFile, RunReport, RunStatus } from "./notebook.js";
import {
  keepArtifact,
  keepable,
  noteOrigin,
  type ScriptProvenance,
  writeNote,
} from "./notebook-notes.js";
import { defaultFolder, type ProjectScanner, skippedPath } from "./project-scan.js";
import { runRecordOf, type StoredRun } from "./run-record.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

export type ConsoleEntry = Methods["console.read"]["result"]["entries"][number];
type Settings = { readonly arguments: string; readonly folder: string };
type RunParams = Methods["scripts.run"]["params"];
type Started = Methods["scripts.run"]["result"];

/** Entries a console keeps, and how much of their output: the oldest go first. */
const MAX_ENTRIES = 200;
const MAX_OUTPUT_CHARS = 64 * 1024 * 1024;
/** Runs of one script the record answers with, the newest. */
const MAX_RUNS = 500;

/** One line of the project's record of scripts' runs. */
export interface ScriptRunRecord extends StoredRun {
  readonly run: number;
  readonly path: string;
  readonly at: string;
  /** The first and the last line that ran; the whole file without them. */
  readonly from?: number;
  readonly to?: number;
  /** The whole file, in a kernel nothing had run in before. */
  readonly clean: boolean;
  /** It ran as a job, with this name. */
  readonly job?: string;
  readonly status: RunStatus;
  readonly arguments: string;
  readonly folder: string;
  /** `sha256:` of the file as it ran. */
  readonly source: string;
}

export interface ScriptsServiceOptions {
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: () => ReadonlySet<string>;
  readonly projectDir: string;
  readonly documents: DocumentService;
  readonly scanner: ProjectScanner;
  readonly sessions: KernelSessions;
  readonly now?: () => Date;
  /** A run was added to a console, or what is known of it changed (its end, a question it asks). */
  readonly entry: (entry: ConsoleEntry) => void;
  readonly output: (console: string, id: string, output: NbOutput) => void;
  readonly clear: (console: string, id: string, wait: boolean) => void;
  /** The console was emptied. */
  readonly cleared: (console: string) => void;
}

const SESSION = "console:";
/** The console a kernel session is, when it is one. */
export const consoleOf = (session: string): string | undefined =>
  session.startsWith(SESSION) ? session.slice(SESSION.length) : undefined;

/** The arguments as Python gets them: split at spaces, with quotes and backslashes as a shell reads them. */
export function splitArguments(text: string): string[] {
  const args: string[] = [];
  let word: string | undefined;
  let quote = "";
  for (let at = 0; at < text.length; at++) {
    const char = text[at] as string;
    if (char === "\\" && quote !== "'" && at + 1 < text.length) word = (word ?? "") + text[++at];
    else if (quote !== "") {
      if (char === quote) quote = "";
      else word = (word ?? "") + char;
    } else if (char === '"' || char === "'") {
      quote = char;
      word ??= "";
    } else if (/\s/.test(char)) {
      if (word !== undefined) args.push(word);
      word = undefined;
    } else word = (word ?? "") + char;
  }
  if (quote !== "") throw refusal("rejected", "a quote is not closed");
  if (word !== undefined) args.push(word);
  return args;
}

/** A script as a notebook's cells: a cell for each `# %%`, `[markdown]` ones as text, a title kept as a comment. */
export function cellsOf(text: string): NbCell[] {
  const cells: NbCell[] = [];
  let markdown = false;
  let lines: string[] = [];
  const flush = () => {
    const source = lines.join("\n").replace(/^\n+|\s+$/g, "");
    lines = [];
    if (source === "") return;
    const id = randomUUID().slice(0, 8);
    cells.push(
      markdown
        ? { cell_type: "markdown", id, metadata: {}, source: source.replace(/^# ?/gm, "") }
        : { cell_type: "code", id, metadata: {}, source, execution_count: null, outputs: [] },
    );
  };
  for (const line of text.split(/\r?\n/)) {
    const mark = /^# ?%%(.*)$/.exec(line);
    if (mark === null) {
      lines.push(line);
      continue;
    }
    flush();
    const title = (mark[1] ?? "").trim();
    markdown = /^\[(markdown|md)\]/i.test(title);
    const words = title.replace(/^\[\w+\]\s*/, "");
    if (words !== "") lines.push(`# ${words}`);
  }
  flush();
  return cells;
}

export function createScriptsService(options: ScriptsServiceOptions) {
  const { documents, sessions, scanner, projectDir } = options;
  const clock = () => options.now?.() ?? new Date();

  // --- the files

  const isScript = (path: string) => extname(path).toLowerCase() === ".py";
  const refuseOther = (path: string): void => {
    if (!isScript(path)) throw refusal("rejected", "not a .py file");
    if (skippedPath(path)) throw refusal("rejected", "path is in a hidden folder");
  };
  async function readScript(path: string): Promise<{ text: string; revision: string }> {
    refuseOther(path);
    const answer = await documents.read({ path, maxBytes: MAX_READ_BYTES });
    const text = "content" in answer && answer.content && "text" in answer.content;
    if (!text) throw refusal("rejected", "the script cannot be read as text");
    return { text: (answer.content as { text: string }).text, revision: answer.revision };
  }

  async function list(): Promise<Methods["scripts.list"]["result"]> {
    return domainAsync(async () => {
      const scanned = await scanner.scan();
      return {
        scripts: scanned.files.script.map((path) => ({ path })),
        ...(scanned.truncated.script ? { truncated: true as const } : {}),
      };
    });
  }

  /** A new script beside the new notebooks: `Untitled.py`, else `Untitled-2.py`, and so on. */
  const create = async ({
    data,
  }: Methods["scripts.create"]["params"]): Promise<{ path: string; revision: string }> =>
    documents.createFree(
      (number) =>
        slashed(
          join(
            defaultFolder(projectDir, "notebooks"),
            number === 1 ? "Untitled.py" : `Untitled-${number}.py`,
          ),
        ),
      { text: data === undefined ? "" : await documents.codeReading(data) },
      () => refusal("rejected", "the script could not be created"),
    );

  /** A notebook with the script's code, beside it: the script stays as it is. */
  const asNotebook = (path: string): Promise<{ path: string; revision: string }> =>
    domainAsync(async () => {
      const { text } = await readScript(path);
      const stem = path.replace(/\.py$/i, "");
      const empty = emptyNotebook(randomUUID().slice(0, 8));
      const cells = cellsOf(text);
      return documents.createFree(
        (number) => `${stem}${number === 1 ? "" : `-${number}`}.ipynb`,
        { json: cells.length === 0 ? empty : { ...empty, cells } },
        () => refusal("rejected", "the notebook could not be created"),
      );
    });

  // --- what is kept for each script

  const settingsFile = layoutPath(projectDir, "scriptSettings");
  const kept = (): Record<string, Partial<Settings>> => {
    const data = readConfiguration(settingsFile) as { scripts?: Record<string, Partial<Settings>> };
    return typeof data?.scripts === "object" && data.scripts !== null ? data.scripts : {};
  };
  const settingsOf = (path: string): Settings => {
    const mine = kept()[path];
    return {
      arguments: typeof mine?.arguments === "string" ? mine.arguments : "",
      folder: typeof mine?.folder === "string" ? mine.folder : "",
    };
  };
  /** A folder of the project, as the project names it; empty for the project's own. */
  function folderOf(typed: string): string {
    const parts: string[] = [];
    for (const part of typed.trim().split(/[\\/]/)) {
      if (part === "" || part === ".") continue;
      if (part === "..") throw refusal("rejected", "the folder must be in the project");
      parts.push(part);
    }
    const folder = parts.join("/");
    if (/^([\\/]|[a-z]:)/i.test(typed.trim()) || (folder !== "" && skippedPath(folder)))
      throw refusal("rejected", "the folder must be in the project");
    if (folder !== "" && !existsAsFolder(folder))
      throw refusal("rejected", "there is no folder {folder} in the project", { folder });
    return folder;
  }
  const existsAsFolder = (folder: string): boolean => {
    const full = join(projectDir, folder);
    return existsSync(full) && statSync(full).isDirectory();
  };

  // --- the consoles

  interface Console {
    entries: ConsoleEntry[];
    /** Something ran since its kernel started: a file that runs now does not start clean. */
    used: boolean;
  }
  const consoles = new Map<string, Console>([["1", { entries: [], used: false }]]);
  /** The console each script runs in; the first one unless the person gave it another. */
  const chosen = new Map<string, string>();
  const at = (id: string): Console => {
    const found = consoles.get(id);
    if (found === undefined) throw refusal("not_found", "no such console");
    return found;
  };
  const session = (id: string): string => {
    at(id);
    return SESSION + id;
  };

  const read = (path: string): Promise<Methods["scripts.read"]["result"]> =>
    domainAsync(async () => {
      refuseOther(path);
      return {
        ...settingsOf(path),
        console: chosen.get(path) ?? "1",
        consoles: [...consoles.keys()],
      };
    });

  const configure = (
    params: Methods["scripts.configure"]["params"],
  ): Promise<Methods["scripts.read"]["result"]> =>
    domainAsync(async () => {
      refuseOther(params.path);
      if (params.console !== undefined) {
        at(params.console);
        chosen.set(params.path, params.console);
      }
      if (params.arguments !== undefined || params.folder !== undefined) {
        const now = settingsOf(params.path);
        const next = {
          arguments: params.arguments?.trim() ?? now.arguments,
          folder: params.folder === undefined ? now.folder : folderOf(params.folder),
        };
        splitArguments(next.arguments);
        const all = { ...kept() };
        if (next.arguments === "" && next.folder === "") delete all[params.path];
        else all[params.path] = next;
        writeConfiguration(settingsFile, { scripts: all });
      }
      return read(params.path);
    });

  const newConsole = (): { console: string } => {
    const id = String(Math.max(...[...consoles.keys()].map(Number)) + 1);
    consoles.set(id, { entries: [], used: false });
    return { console: id };
  };

  const transcript = (id: string): Methods["console.read"]["result"] => ({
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

  /** What an answer needs of an entry's run, for who waits for its end (the agent). */
  type Ended = { readonly status: RunStatus; readonly outputs: readonly NbOutput[] };

  interface Work {
    readonly console: string;
    readonly source: string;
    readonly entry: Partial<ConsoleEntry> & Pick<ConsoleEntry, "kind">;
    readonly script?: {
      readonly path: string;
      readonly whole: boolean;
      readonly args: readonly string[];
      readonly folder: string;
    };
    readonly ended?: (entry: ConsoleEntry, report: RunReport | undefined) => Promise<void>;
  }

  function start(work: Work): {
    started: Extract<Started, { runId: string }>;
    end: Promise<Ended>;
  } {
    const id = randomUUID();
    const from = clock().getTime();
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
          const { runId: _run, question: _asked, ...rest } = entry;
          entry = {
            ...rest,
            status,
            seconds: report?.wallSeconds ?? (clock().getTime() - from) / 1000,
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
      work.script === undefined ? {} : { script: work.script },
    );
    at(work.console).used = true;
    update({ runId });
    return { started: { runId, console: work.console, id }, end };
  }

  // --- the record of runs

  const recordFile = layoutPath(projectDir, "scriptRuns");
  function records(): ScriptRunRecord[] {
    let text: string;
    try {
      text = readFileSync(recordFile, "utf8");
    } catch {
      return [];
    }
    return text.split("\n").flatMap((line) => {
      try {
        const record = JSON.parse(line) as ScriptRunRecord;
        return Number.isInteger(record.run) && typeof record.path === "string" ? [record] : [];
      } catch {
        return []; // A line cut short by a crash is not a run.
      }
    });
  }
  // One at a time: a run's number is the one after the last.
  let recording: Promise<unknown> = Promise.resolve();
  function record(entry: Omit<ScriptRunRecord, "run">): Promise<number> {
    const write = async () => {
      const run = Math.max(0, ...records().map((past) => past.run)) + 1;
      await mkdir(dirname(recordFile), { recursive: true });
      await appendFile(recordFile, `${JSON.stringify({ run, ...entry })}\n`);
      return run;
    };
    const mine = recording.then(write, write);
    recording = mine.catch(() => undefined);
    return mine;
  }

  /** The last time the whole file ran from clean, with what it used; undefined when it never did. */
  const lastCleanRun = (path: string): ScriptRunRecord | undefined =>
    records().findLast((past) => past.path === path && past.clean && past.from === undefined);

  /** The files it opened the last time the whole of it ran and ended well. */
  const lastFiles = (path: string): readonly RunFile[] =>
    records().findLast(
      (past) => past.path === path && past.from === undefined && past.status === "ok",
    )?.files?.entries ?? [];
  /** The files a run opened; of a run of some lines that read nothing, those of the last one before it that did. */
  const openedBy = ({ script, run }: { script?: string; run?: number }): readonly RunFile[] => {
    const until = records().filter((past) => past.path === script && past.run <= (run ?? -1));
    const own = until.at(-1);
    const opened = (past: ScriptRunRecord | undefined) => past?.files?.entries ?? [];
    return own?.from === undefined || opened(own).some(({ role }) => role === "read")
      ? opened(own)
      : opened(until.findLast((past) => opened(past).some(({ role }) => role === "read")));
  };
  /** Whether a run was of the whole file: only then an output's number says which it is. */
  const wasWhole = (run: number): boolean =>
    records().find((past) => past.run === run)?.from === undefined;

  const runs = (path: string): Promise<Methods["scripts.runs"]["result"]> =>
    domainAsync(async () => {
      refuseOther(path);
      const mine = records().filter((past) => past.path === path);
      return {
        runs: mine
          .slice(-MAX_RUNS)
          .reverse()
          .map((past) => ({
            run: past.run,
            at: past.at,
            clean: past.clean === true,
            status: past.status,
            seconds: past.wallSeconds,
            ...(past.from === undefined || past.to === undefined
              ? {}
              : { from: past.from, to: past.to }),
            ...(past.by === "agent" ? { by: "agent" as const } : {}),
            ...(past.job === undefined ? {} : { job: past.job }),
          })),
      };
    });

  // --- running

  const unavailable = (): Extract<Started, { status: string }> | undefined => {
    const info = sessions.info();
    return info.available
      ? undefined
      : { status: "kernel_unavailable", reason: info.reason ?? NO_KERNEL_REASON };
  };

  /** The lines asked for, without the blank ones they begin with: IPython drops them, and an error counts from the first that is not. */
  function partOf(text: string, part: NonNullable<RunParams["lines"]>) {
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

  async function begin(
    params: RunParams,
    by: "person" | "agent",
  ): Promise<{ started: Started; end?: Promise<Ended> }> {
    const none = unavailable();
    if (none !== undefined) return { started: none };
    const { text, revision } = await readScript(params.path);
    const settings = settingsOf(params.path);
    const folder = folderOf(settings.folder);
    const args = splitArguments(settings.arguments);
    const part = params.lines === undefined ? undefined : partOf(text, params.lines);
    const console = chosen.get(params.path) ?? "1";
    if (params.clean === true) restart(console);
    const clean = part === undefined && !at(console).used;
    const agent = by === "agent" ? { by } : {};
    const { started, end } = start({
      console,
      source: part?.source ?? text,
      script: { path: params.path, whole: part === undefined, args, folder },
      entry: {
        kind: part === undefined ? "file" : "lines",
        path: params.path,
        ...(part === undefined ? {} : { from: part.from, to: part.to }),
        ...agent,
      },
      async ended(entry, report) {
        const run = await record({
          path: params.path,
          at: entry.at,
          ...(part === undefined ? {} : { from: part.from, to: part.to }),
          clean,
          status: entry.status as RunStatus,
          arguments: settings.arguments,
          folder: settings.folder,
          source: revision,
          ...runRecordOf(
            report ?? { wallSeconds: entry.seconds ?? 0, cpuSeconds: 0, peakRssKb: 0 },
            sessions.info(session(console)),
          ),
          ...agent,
        });
        numbers.set(entry.id, run);
      },
    });
    return { started, end };
  }
  /** The whole file as a job runs it (jobs.ts): from a clean start, with what is kept for it. */
  async function jobCode(path: string): Promise<JobCode> {
    const { text, revision } = await readScript(path);
    const settings = settingsOf(path);
    const folder = folderOf(settings.folder);
    const args = splitArguments(settings.arguments);
    return {
      parts: [{ source: text, script: { path, whole: true, args, folder } }],
      record: ({ at, name, status, stored, source }) =>
        record({
          path,
          at,
          clean: true,
          job: name,
          status,
          ...settings,
          source: source ?? revision,
          ...stored,
        }),
    };
  }

  /** The number each entry's run has in the record. */
  const numbers = new Map<string, number>();

  const run = (params: RunParams): Promise<Started> =>
    domainAsync(async () => (await begin(params, "person")).started);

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

  // --- a plot kept, and a note about it

  function plotOf(params: { console: string; id: string; output: number }) {
    const entry = at(params.console).entries.find((other) => other.id === params.id);
    const output = entry?.outputs[params.output];
    if (entry === undefined || output === undefined)
      throw refusal("not_found", "the plot is no longer in the console");
    const run = numbers.get(entry.id);
    return {
      output,
      made: {
        ...(entry.path === undefined ? {} : { script: entry.path }),
        ...(run === undefined ? {} : { run }),
      },
    };
  }
  async function keep(params: Methods["console.keepOutput"]["params"]) {
    const { output, made } = plotOf(params);
    const info = sessions.info(session(params.console));
    const source: ScriptProvenance = {
      ...made,
      output: params.output,
      ...(info.environment === undefined ? {} : { environment: info.environment }),
      ...(info.lockfile === undefined ? {} : { lockDigest: info.lockfile }),
    };
    const data = await dataRead(projectDir, openedBy(made), made.script);
    return keepArtifact(projectDir, { output, now: clock(), source, data });
  }
  const keepOutput = (
    params: Methods["console.keepOutput"]["params"],
  ): Promise<Methods["console.keepOutput"]["result"]> =>
    domainAsync(async () => {
      const { name, file } = await keep(params);
      return { artifact: { name, file } };
    });

  /** A note about a plot: the plot is kept with it. */
  function makeNote(
    params: Extract<Methods["references.create"]["params"], { from: "console" }>,
  ): Promise<{ path: string }> {
    return domainAsync(async () => {
      if (params.title.trim() === "") throw refusal("rejected", "a note needs a title");
      const { output, made } = plotOf(params);
      const artifact = await keep(params);
      const path = await writeNote(
        projectDir,
        {
          title: params.title.trim(),
          text: params.text,
          tags: params.tags.map((tag) => tag.trim()).filter((tag) => tag !== ""),
          script: { ...made, output, artifact },
          now: clock(),
          origin: noteOrigin(projectDir),
          from: "analysis",
        },
        options.takenNotes?.(),
      );
      return { path };
    });
  }

  return {
    list,
    create,
    asNotebook,
    read,
    configure,
    runs,
    lastCleanRun,
    lastFiles,
    wasWhole,
    run,
    /** The script's text, and a run watched to its end: what the agent's tools need. */
    readScript,
    begin,
    jobCode,
    console: {
      create: newConsole,
      read: transcript,
      run: type,
      clear(id: string): Record<string, never> {
        const console = at(id);
        // The plots stay in Results, as in any console; what is running stays, with what it prints from now on.
        console.entries = console.entries.flatMap((entry) => {
          if (entry.status === "running") return [entry];
          const outputs = entry.outputs.filter((output) => keepable(output)?.kind === "figure");
          return outputs.length === 0 ? [] : [{ ...entry, outputs, hidden: true as const }];
        });
        options.cleared(id);
        return {};
      },
      restart,
      shutdown,
      complete: (id: string, source: string, cursor: number) =>
        domainAsync(async () => sessions.complete(session(id), source, cursor)),
      help: (id: string, source: string, cursor: number) =>
        domainAsync(async () => sessions.help(session(id), source, cursor)),
      variables: (id: string) => domainAsync(async () => sessions.variables(session(id))),
      variable: (id: string, name: string) =>
        domainAsync(async () => sessions.variable(session(id), name)),
      keepOutput,
    },
    makeNote,
    /** The console's kernel stopped by itself: what runs next starts clean. */
    noteProcess(id: string): void {
      const console = consoles.get(id);
      if (console !== undefined && sessions.info(SESSION + id).running === false)
        console.used = false;
    },
  };
}

export type ScriptsService = ReturnType<typeof createScriptsService>;

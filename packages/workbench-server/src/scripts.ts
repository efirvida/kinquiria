/**
 * Scripts in Analysis (ADR-0073): the project's `.py` files, run whole or in part in a console (`consoles.ts`).
 * A script's text is saved by the editor before it runs: what runs is what the file
 * holds. Every run of a file leaves a line in the project's record, with what a notebook's run leaves in its cell.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { slashed } from "@kinquiria/core/slashes";
import { createConsolePlots } from "./console-plots.js";
import {
  type ConsoleEntry,
  type ConsolesOptions,
  createConsoles,
  type Ended,
  partOf,
} from "./consoles.js";
import { dataRead } from "./data-read.js";
import type { DocumentService } from "./documents.js";
import { MAX_READ_BYTES } from "./documents.js";
import { domainAsync, refusal } from "./errors.js";
import { emptyNotebook, type NbCell } from "./ipynb.js";
import type { JobCode } from "./jobs.js";
import type { Methods } from "./methods.js";
import type { RunFile, RunStatus } from "./notebook.js";
import { defaultFolder, nameFor, type ProjectScanner, skippedPath } from "./project-scan.js";
import { decodeText } from "./read-text.js";
import { namesNow } from "./renames.js";
import { runRecordOf, type StoredRun } from "./run-record.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Settings = { readonly arguments: string; readonly folder: string };

type RunParams = Methods["scripts.run"]["params"];
type Started = Methods["scripts.run"]["result"];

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

export interface ScriptsServiceOptions extends Omit<ConsolesOptions, "now"> {
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: () => ReadonlySet<string>;
  readonly projectDir: string;
  readonly documents: DocumentService;
  readonly scanner: ProjectScanner;
  readonly now?: () => Date;
}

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

/** The record of the runs of a project's scripts, each under the name that its script has now. */
export function scriptRunsOf(projectDir: string): ScriptRunRecord[] {
  let text: string;
  try {
    text = readFileSync(layoutPath(projectDir, "scriptRuns"), "utf8");
  } catch {
    return [];
  }
  const now = namesNow(projectDir);
  return text.split("\n").flatMap((line) => {
    try {
      const record = JSON.parse(line) as ScriptRunRecord;
      return Number.isInteger(record.run) && typeof record.path === "string"
        ? [{ ...record, path: now(record.path, record.at) }]
        : [];
    } catch {
      return []; // A line cut short by a crash is not a run.
    }
  });
}

export function createScriptsService(options: ScriptsServiceOptions) {
  const { documents, scanner, projectDir } = options;
  const clock = () => options.now?.() ?? new Date();
  const consoles = createConsoles({ ...options, now: clock });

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

  /** A new script beside the new notebooks: `Untitled.py`, else `Untitled-2.py`, and so on; with `data`, the name of that table. */
  const create = async ({
    data,
  }: Methods["scripts.create"]["params"]): Promise<{ path: string; revision: string }> =>
    documents.createFree(
      (number) =>
        slashed(
          join(
            defaultFolder(projectDir, "notebooks"),
            `${nameFor(data)}${number === 1 ? "" : `-${number}`}.py`,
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

  const read = (path: string): Promise<Methods["scripts.read"]["result"]> =>
    domainAsync(async () => {
      refuseOther(path);
      return {
        ...settingsOf(path),
        console: consoles.of(path),
        consoles: consoles.ids(),
      };
    });

  const configure = (
    params: Methods["scripts.configure"]["params"],
  ): Promise<Methods["scripts.read"]["result"]> =>
    domainAsync(async () => {
      refuseOther(params.path);
      if (params.console !== undefined) {
        consoles.choose(params.path, params.console);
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

  /** Files have other names now: what is kept for each script goes with it. */
  function moved(after: (path: string) => string): void {
    consoles.moved(after);
    const before = kept();
    const all = Object.fromEntries(
      Object.entries(before).map(([path, mine]) => [
        after(path),
        typeof mine.folder === "string" ? { ...mine, folder: after(mine.folder) } : mine,
      ]),
    );
    if (!isDeepStrictEqual(before, all)) writeConfiguration(settingsFile, { scripts: all });
  }

  // --- the record of runs

  const recordFile = layoutPath(projectDir, "scriptRuns");
  const records = (): ScriptRunRecord[] => scriptRunsOf(projectDir);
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

  async function begin(
    params: RunParams,
    by: "person" | "agent",
  ): Promise<{ started: Started; end?: Promise<Ended> }> {
    const none = consoles.unavailable();
    if (none !== undefined) return { started: none };
    const { text, revision } = await readScript(params.path);
    const settings = settingsOf(params.path);
    const folder = folderOf(settings.folder);
    const args = splitArguments(settings.arguments);
    const part = params.lines === undefined ? undefined : partOf(text, params.lines);
    const console = consoles.of(params.path);
    if (params.clean === true) consoles.restart(console);
    const clean = part === undefined && consoles.isFresh(console);
    const agent = by === "agent" ? { by } : {};
    const { started, end } = consoles.start({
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
            consoles.info(console),
          ),
          ...agent,
        });
        numbers.set(entry.id, run);
      },
    });
    return { started, end };
  }
  /** The whole file, or `bytes` in its place, as a job runs it (jobs.ts): from a clean start, with what is kept for it. */
  async function jobCode(path: string, bytes?: Buffer): Promise<JobCode> {
    const { text, revision } =
      bytes === undefined
        ? await readScript(path)
        : { text: decodeText(bytes), revision: contentHash(bytes) };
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

  /** The script that made what is in an entry, and its run. */
  const madeBy = ({ id, path }: ConsoleEntry) => {
    const run = numbers.get(id);
    return {
      ...(path === undefined ? {} : { script: path }),
      ...(run === undefined ? {} : { run }),
    };
  };
  const { keepOutput, makeNote } = createConsolePlots({
    projectDir,
    consoles,
    now: clock,
    takenNotes: options.takenNotes,
    made: madeBy,
    source: (entry, output) => {
      const { environment, lockfile } = consoles.info(entry.console);
      return {
        ...madeBy(entry),
        output,
        ...(environment === undefined ? {} : { environment }),
        ...(lockfile === undefined ? {} : { lockDigest: lockfile }),
      };
    },
    data: (entry) => dataRead(projectDir, openedBy(madeBy(entry)), entry.path),
  });

  return {
    list,
    create,
    asNotebook,
    read,
    configure,
    moved,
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
      ...consoles,
      keepOutput,
    },
    makeNote,
  };
}

export type ScriptsService = ReturnType<typeof createScriptsService>;

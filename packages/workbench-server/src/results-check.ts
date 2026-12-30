/**
 * The analyses run from the beginning, and what comes out beside what was kept (ADR-0043, amendment of 2026-12-27). They run in
 * a copy of the project and in processes of their own, so nothing of the person changes, and a result that only came out because
 * of a variable left in a console, or of a file nothing writes any more, is found out. What an analysis reads and another writes
 * is taken out of the copy first: it has to be made again.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { isKeptFile, layoutPath, layoutRelative, type Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { compareTables, numberColumns, parseCsv, placeOutput } from "@kinquiria/formats";
import { comparesByItself } from "./compares-itself.js";
import { MethodError, refusal, safeMessage } from "./errors.js";
import { type NbOutput, parseNotebook } from "./ipynb.js";
import type { JobCode } from "./jobs.js";
import { type KernelInfo, type KernelSessions, NO_KERNEL_REASON } from "./kernel-sessions.js";
import type { Methods } from "./methods.js";
import type { RunFile, RunStatus } from "./notebook.js";
import {
  type ArtifactRecord,
  type CellProvenance,
  type Kept,
  keepable,
  listArtifacts,
  type ScriptProvenance,
} from "./notebook-notes.js";
import { newerResult, oldData } from "./own-results.js";
import { copyProject } from "./project-copy.js";
import { skippedPath } from "./project-scan.js";
import { listReferences } from "./reference-index.js";
import type { CheckedAnalysis, CheckedResult, ResultsCheck } from "./results-check-methods.js";
import { compareKept } from "./results-compare.js";

/** What an analysis has to end once it is stopped. */
const GRACE_MS = 5000;
const MOST_ROWS = 200;
const MOST_ERROR = 600;
const SESSION = "check:";

export interface ResultsCheckOptions {
  readonly projectDir: string;
  /** A folder of the application, out of the project, where the copy is while it runs. */
  readonly copies: string;
  /** Kernels that start in a folder. */
  readonly kernelsIn: (folder: string) => KernelSessions;
  /** What an analysis runs, when these are its bytes. */
  readonly code: (path: string, bytes: Buffer) => Promise<JobCode>;
  /** The notebooks and scripts of the project. */
  readonly analyses: () => Promise<readonly string[]>;
  /** The files one opened the last time it ran. */
  readonly files: (path: string) => Promise<readonly RunFile[]>;
  /** Whether a run of a script was of the whole file. */
  readonly wasWhole: (run: number) => boolean;
  readonly isOriginal: (path: string) => boolean;
  readonly now: () => Date;
  readonly changed: (state: ResultsCheck) => void;
}

/** How a result came out again. */
type CameAgain = Pick<CheckedResult, "values" | "changed" | "most"> & {
  readonly outcome: NonNullable<CheckedResult["outcome"]>;
};
/** One thing an analysis made before, beside what it makes now. */
export type Again = CameAgain & {
  readonly name: string;
  readonly type: "figure" | "table" | "text";
};
/** An analysis run once more on its own, for who has to say whether it gives the same. */
export interface RunAgain {
  readonly path: string;
  /** `unavailable`: nothing here can run it, which says nothing of what it gives. */
  readonly state: "ok" | "failed" | "missing" | "stopped" | "unavailable";
  readonly seconds: number;
  /** Its code stops by itself when a number is not the expected one. */
  readonly compares?: boolean;
  /** The revision of the file that ran. */
  readonly revision?: string;
  readonly error?: string;
  readonly cell?: number;
  readonly results: readonly Again[];
  /** What a script printed: it is kept nowhere, so it is not compared. */
  readonly printed?: string;
}
/** A kept result that was asked for and is laid beside nothing. */
export interface NotCompared {
  readonly name: string;
  readonly why: "newer" | "unknown";
}
export interface AskedAgain {
  readonly analyses: readonly string[];
  /** Kept results: their analyses run, and only these results are compared. */
  readonly kept: readonly string[];
}

type FromAnalysis = CellProvenance | ScriptProvenance;
interface Wanted {
  readonly record: ArtifactRecord & { readonly source: FromAnalysis };
  readonly reference: Reference;
  readonly path: string;
}
/** How an analysis ended. */
type Ended = Pick<RunAgain, "state" | "error" | "cell" | "compares" | "revision"> & {
  readonly out: readonly CameOut[];
};
/** What came out of one part of an analysis: a cell, or the whole script. */
interface CameOut {
  readonly cell?: NonNullable<JobCode["parts"][number]["cell"]>;
  readonly outputs: readonly NbOutput[];
}

/** The files an analysis writes that can be laid beside what they were. */
const WRITTEN: Readonly<Record<string, Omit<Kept, "bytes">>> = {
  ".csv": { extension: "csv", mime: "text/csv", kind: "table" },
  ".png": { extension: "png", mime: "image/png", kind: "figure" },
  ".svg": { extension: "svg", mime: "image/svg+xml", kind: "figure" },
  ".txt": { extension: "txt", mime: "text/plain", kind: "text" },
  ".json": { extension: "txt", mime: "text/plain", kind: "text" },
};
const MOST_BYTES = 20_000_000;
const outcomeOf = (mime: Kept["mime"], was: Buffer, now: Kept): CameAgain => {
  const compared = compareKept(mime, was, now);
  return compared.same ? { outcome: "same" } : { ...compared, outcome: "different" };
};

const analysisOf = (source: ArtifactRecord["source"]): string | undefined =>
  "notebook" in source ? source.notebook : "script" in source ? source.script : undefined;

/** The analyses to run and their order: those asked for, those that write what they read, and each after them. */
export function inOrder(
  wanted: readonly string[],
  files: ReadonlyMap<string, readonly RunFile[]>,
): string[] {
  const writers = new Map<string, string>();
  for (const [path, entries] of files)
    for (const entry of entries)
      if (entry.role === "written" && !writers.has(entry.path)) writers.set(entry.path, path);
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (path: string): void => {
    if (seen.has(path)) return;
    seen.add(path);
    for (const entry of files.get(path) ?? []) {
      const writer = entry.role === "read" ? writers.get(entry.path) : undefined;
      if (writer !== undefined) visit(writer);
    }
    order.push(path);
  };
  for (const path of [...wanted].sort()) visit(path);
  return order;
}

/** What these write and do not themselves read: it goes out of the copy, to be made again. */
export const madeAgain = (
  analyses: readonly string[],
  files: ReadonlyMap<string, readonly RunFile[]>,
): string[] => [
  ...new Set(
    analyses.flatMap((path) => {
      const entries = files.get(path) ?? [];
      const read = new Set(entries.filter(({ role }) => role === "read").map((one) => one.path));
      return entries
        .filter((one) => one.role === "written" && !read.has(one.path) && !skippedPath(one.path))
        .map((one) => one.path);
    }),
  ),
];

const isCode = (read: unknown): read is JobCode =>
  typeof read === "object" && read !== null && "parts" in read;

/** What a cell shows, each with its place: what it prints is one text, and a warning is no result. */
function shown(outputs: readonly NbOutput[]): { readonly at: number; readonly one: Kept }[] {
  const found: { at: number; one: Kept }[] = [];
  let printed: { at: number; one: Kept } | undefined;
  for (const [at, output] of outputs.entries()) {
    const one = keepable(output);
    if (one === undefined || (output.output_type === "stream" && output.name === "stderr"))
      continue;
    if (output.output_type === "stream" && printed !== undefined)
      printed.one = { ...one, bytes: Buffer.concat([printed.one.bytes, one.bytes]) };
    else {
      found.push({ at, one });
      if (output.output_type === "stream") printed = found.at(-1);
    }
  }
  return found;
}

/** The copies of an application that ended before it could remove them: their name has the process that made each. */
async function removeLeft(copies: string): Promise<void> {
  const lives = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  for (const name of await readdir(copies).catch(() => [])) {
    const pid = /^[0-9a-f]{16}-(\d+)-\w{6}$/.exec(name)?.[1];
    if (pid !== undefined && !lives(Number(pid)))
      await rm(join(copies, name), { recursive: true, force: true }).catch(() => undefined);
  }
}

export type ResultsCheckService = ReturnType<typeof createResultsCheck>;

export function createResultsCheck(options: ResultsCheckOptions) {
  const { projectDir } = options;
  const folder = layoutPath(projectDir, "resultsCheck");
  const stateFile = join(folder, "check.json");
  const others = join(folder, "others");
  const copy = join(
    options.copies,
    createHash("sha256").update(projectDir).digest("hex").slice(0, 16),
  );
  let live: { check: ResultsCheck; readonly stop: AbortController } | undefined;
  let ending: Promise<void> = Promise.resolve();
  const cleaned = removeLeft(options.copies);
  let closing = false;

  const stored = (): ResultsCheck | undefined => {
    if (live !== undefined) return live.check;
    try {
      const check = JSON.parse(readFileSync(stateFile, "utf8")) as ResultsCheck;
      if (!Array.isArray(check.analyses)) return undefined;
      return check.state === "running" ? { ...check, state: "closed" } : check;
    } catch {
      return undefined;
    }
  };

  /** The kept results an analysis of the project made, and what is left aside. */
  function wanted(): {
    results: Wanted[];
    left: { older: number; others: number };
    older: ReadonlySet<string>;
  } {
    const records = listArtifacts(projectDir);
    const references = listReferences(projectDir);
    const results: Wanted[] = [];
    const left = { older: 0, others: 0 };
    const older = new Set<string>();
    for (const record of records) {
      if (record.kind === "text") continue;
      const file = `${layoutRelative("keptOutputs")}/${record.file}`;
      const reference = references.find(
        (one) =>
          (one.type === "figure" || one.type === "table") &&
          isKeptFile(one.anchor.artifact) &&
          basename(one.anchor.artifact) === record.file,
      );
      const path = analysisOf(record.source);
      if (path === undefined || reference === undefined) left.others += 1;
      else if (newerResult(projectDir, file, { records, references }) !== undefined) {
        left.older += 1;
        older.add(record.file);
      } else results.push({ record: record as Wanted["record"], reference, path });
    }
    return { results, left, older };
  }
  const told = ({ record, reference }: Wanted, lockfile: string | undefined): CheckedResult => ({
    id: reference.id,
    title: reference.title ?? record.name,
    path: `${layoutRelative("keptOutputs")}/${record.file}`,
    type: record.kind === "table" ? "table" : "figure",
    keptAt: record.createdAt,
    ...(lockfile !== undefined &&
    record.source.lockDigest !== undefined &&
    record.source.lockDigest !== lockfile
      ? { otherVersions: true as const }
      : {}),
  });

  const waiting = (
    order: readonly string[],
    results: readonly Wanted[],
    lockfile: string | undefined,
  ): CheckedAnalysis[] =>
    order.map((path) => ({
      path,
      state: "waiting",
      results: results.filter((one) => one.path === path).map((one) => told(one, lockfile)),
    }));
  /** What the code would run in, and why it cannot. */
  function kernel(): KernelInfo {
    const probe = options.kernelsIn(copy);
    const info = probe.info();
    probe.close();
    return info;
  }

  /** The output that is in the place of a kept one; without its place, one that is the same, or the only one of its kind. */
  function inPlaceOf({ record }: Wanted, out: readonly CameOut[]): Kept | undefined {
    const { source } = record;
    const kind = (outputs: readonly NbOutput[]) =>
      outputs.map(keepable).filter((one): one is Kept => one?.kind === record.kind);
    const bytes = readFileSync(layoutPath(projectDir, "keptOutputs", record.file));
    const equal = (all: readonly Kept[]) =>
      all.find((one) => compareKept(record.mime, bytes, one).same);
    if ("notebook" in source) {
      const cell = out.find(({ cell }) =>
        source.cellId === undefined ? cell?.index === source.cellIndex : cell?.id === source.cellId,
      );
      const output = cell?.outputs[source.output];
      const there = output === undefined ? undefined : keepable(output);
      const all = kind(cell?.outputs ?? []);
      // A warning printed once moves the place of what comes after it.
      const same = equal(all);
      if (same !== undefined) return same;
      if (there?.kind === record.kind) return there;
      return all.length === 1 ? all[0] : undefined;
    }
    const outputs = out.flatMap((one) => one.outputs);
    const output = outputs[source.output];
    const there = output === undefined ? undefined : keepable(output);
    if (source.run !== undefined && options.wasWhole(source.run) && there?.kind === record.kind)
      return there;
    const all = kind(outputs);
    return equal(all) ?? (all.length === 1 ? all[0] : undefined);
  }

  async function compare(one: Wanted, out: readonly CameOut[], keep = true): Promise<CameAgain> {
    const now = inPlaceOf(one, out);
    if (now === undefined) return { outcome: "absent" };
    const bytes = await readFile(layoutPath(projectDir, "keptOutputs", one.record.file));
    const compared = compareKept(one.record.mime, bytes, now);
    if (compared.same) return { outcome: "same" };
    if (!keep) return { ...compared, outcome: "different" };
    await mkdir(others, { recursive: true });
    await writeFile(join(others, `${one.record.file}.${now.extension}`), now.bytes);
    const { same: _, ...how } = compared;
    return { outcome: "different", ...how };
  }

  async function runOne(
    sessions: KernelSessions,
    path: string,
    code: JobCode,
    over: AbortSignal,
  ): Promise<Ended> {
    const session = SESSION + path;
    if (code.kernel !== undefined) sessions.want(session, code.kernel);
    const info = sessions.info(session);
    if (!info.available)
      return { out: [], state: "unavailable", error: info.reason ?? NO_KERNEL_REASON };
    const out: CameOut[] = [];
    try {
      for (const { source, script, cell } of code.parts) {
        let outputs: NbOutput[] = [];
        let clearing = false;
        const status = await new Promise<RunStatus>((resolve) => {
          const run: string = sessions.start(
            session,
            source,
            {
              output(output) {
                outputs = placeOutput(outputs, output, clearing);
                clearing = false;
              },
              clear(wait) {
                clearing = wait;
                if (!wait) outputs = [];
              },
              // Nobody is there to answer.
              inputRequested: () => sessions.input(run, ""),
              done: resolve,
            },
            {
              ...(script === undefined ? {} : { script }),
              limit: { over, graceMs: GRACE_MS },
            },
          );
        });
        out.push({ ...(cell === undefined ? {} : { cell }), outputs });
        if (over.aborted) return { out, state: "stopped" };
        if (status === "ok" || (status === "error" && cell?.mayFail === true)) continue;
        const last = outputs.findLast((one) => one.output_type === "error");
        const error =
          last?.output_type === "error" ? `${last.ename}: ${last.evalue}` : "It did not end.";
        return {
          out,
          state: "failed",
          error: error.slice(0, MOST_ERROR),
          ...(cell === undefined ? {} : { cell: cell.index + 1 }),
        };
      }
      return { out, state: "ok" };
    } finally {
      sessions.shutdown(session);
    }
  }

  async function filesOf(): Promise<ReadonlyMap<string, readonly RunFile[]>> {
    const all = await options.analyses();
    return new Map(
      await Promise.all(
        all.map(async (path) => [path, await options.files(path).catch(() => [])] as const),
      ),
    );
  }

  async function plan(): Promise<{ order: string[]; made: string[]; results: Wanted[] }> {
    const { results } = wanted();
    const files = await filesOf();
    const order = inOrder([...new Set(results.map(({ path }) => path))], files);
    const made = madeAgain(order, files).filter((path) => !options.isOriginal(path));
    return { order, made, results };
  }

  function put(change: Partial<ResultsCheck>): void {
    if (live === undefined) return;
    live.check = { ...live.check, ...change };
    writeWhole(stateFile, jsonText(live.check));
    options.changed(live.check);
  }
  function putAnalysis(path: string, change: Partial<CheckedAnalysis>): void {
    if (live === undefined) return;
    put({
      analyses: live.check.analyses.map((one) => (one.path === path ? { ...one, ...change } : one)),
    });
  }

  /**
   * Runs these one after another in a copy of the project that is gone at the end. The code, and what was there before, are
   * those of the copy: the person can go on writing in the project.
   */
  async function inCopy(
    { order, made }: { readonly order: readonly string[]; readonly made: readonly string[] },
    stop: AbortSignal,
    on: {
      /** What they have to end, counted from when the copy is made. */
      readonly limitMs?: number;
      readonly starts?: (path: string) => void;
      readonly ended: (
        path: string,
        ran: Ended & { readonly seconds: number },
        copied: { readonly bytes?: Buffer; readonly before: string; readonly after: string },
      ) => Promise<void> | void;
    },
  ): Promise<void> {
    await cleaned;
    await mkdir(options.copies, { recursive: true });
    const base = await mkdtemp(`${copy}-${process.pid}-`);
    const [after, before] = [join(base, "project"), join(base, "before")];
    let sessions: KernelSessions | undefined;
    const clock = new AbortController();
    const over = clock.signal;
    const end = () => clock.abort();
    let limit: NodeJS.Timeout | undefined;
    stop.addEventListener("abort", end, { once: true });
    try {
      await copyProject(projectDir, after, stop);
      for (const path of made) {
        if (!existsSync(join(after, path))) continue;
        await mkdir(dirname(join(before, path)), { recursive: true });
        await rename(join(after, path), join(before, path));
      }
      stop.throwIfAborted();
      if (on.limitMs !== undefined) limit = setTimeout(end, on.limitMs);
      sessions = options.kernelsIn(after);
      for (const path of order) {
        const none = { out: [], seconds: 0 };
        if (over.aborted || !existsSync(join(after, path))) {
          const state = over.aborted ? "stopped" : "missing";
          await on.ended(path, { ...none, state }, { before, after });
          continue;
        }
        on.starts?.(path);
        const from = performance.now();
        const bytes = await readFile(join(after, path));
        const revision = contentHash(bytes);
        const code = await options.code(path, bytes).catch((failure: unknown) => failure);
        const ran: Ended = isCode(code)
          ? {
              ...(await runOne(sessions, path, code, over)),
              compares: comparesByItself(code.parts.map(({ source }) => source).join("\n")),
            }
          : { out: [], state: "unavailable", error: safeMessage(code, "It could not be read.") };
        const seconds = (performance.now() - from) / 1000;
        await on.ended(path, { ...ran, revision, seconds }, { bytes, before, after });
      }
    } finally {
      clearTimeout(limit);
      stop.removeEventListener("abort", end);
      sessions?.close();
      await rm(base, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** What an analysis has that no kept result stands for: what its cells show, and the files it writes. */
  async function shownBy(
    path: string,
    out: readonly CameOut[],
    { bytes, before, after }: { readonly bytes?: Buffer; before: string; after: string },
    written: readonly string[],
    kept: readonly Wanted[],
  ): Promise<Again[]> {
    const found: Again[] = [];
    if (extname(path).toLowerCase() === ".ipynb" && bytes !== undefined) {
      const { cells } = parseNotebook(bytes.toString("utf8"));
      for (const [index, cell] of cells.entries()) {
        if (cell.cell_type !== "code") continue;
        const now = shown(out.find((one) => one.cell?.index === index)?.outputs ?? []);
        const seen = { figure: 0, table: 0, text: 0 };
        for (const { at, one: was } of shown(cell.outputs)) {
          const there = now.filter(({ one }) => one.kind === was.kind)[seen[was.kind]++]?.one;
          // It was compared as a kept result.
          const held = kept.some(
            ({ record: { source } }) =>
              "notebook" in source &&
              source.output === at &&
              (source.cellId === undefined
                ? source.cellIndex === index
                : source.cellId === cell.id),
          );
          if (held || was.bytes.length === 0) continue;
          const name = `cell ${index + 1}`;
          if (there === undefined) found.push({ name, type: was.kind, outcome: "absent" });
          else found.push({ name, type: was.kind, ...outcomeOf(was.mime, was.bytes, there) });
        }
      }
    }
    for (const file of written) {
      const as = WRITTEN[extname(file).toLowerCase()];
      const was = await readFile(join(before, file)).catch(() => undefined);
      if (as === undefined || was === undefined || was.length > MOST_BYTES) continue;
      const now = await readFile(join(after, file)).catch(() => undefined);
      found.push({
        name: file,
        type: as.kind,
        ...(now === undefined
          ? { outcome: "absent" as const }
          : outcomeOf(as.mime, was, { ...as, bytes: now })),
      });
    }
    return found;
  }

  function targetsOf(asked: AskedAgain): {
    mine: Wanted[];
    targets: string[];
    left: NotCompared[];
  } {
    const kept = new Set(asked.kept.map((path) => basename(path)));
    const { results, older } = wanted();
    const mine = results.filter(
      ({ record, path }) => kept.has(record.file) || asked.analyses.includes(path),
    );
    const names = new Map(listArtifacts(projectDir).map(({ file, name }) => [file, name]));
    return {
      mine,
      targets: [...new Set([...asked.analyses, ...mine.map(({ path }) => path)])],
      left: [...kept]
        .filter((file) => !mine.some(({ record }) => record.file === file))
        .map((file) => ({
          name: names.get(file) ?? file,
          why: older.has(file) ? "newer" : "unknown",
        })),
    };
  }

  /**
   * Runs these again and says what each gives, with no page and nothing kept of it: the evidence of a review (ADR-0079).
   * The check of the page, if one runs, ends first.
   */
  async function again(
    asked: AskedAgain,
    stop: AbortSignal,
    limitMs: number,
  ): Promise<{
    readonly runs: readonly RunAgain[];
    readonly left: readonly NotCompared[];
    readonly reason?: string;
  }> {
    const { mine, targets, left } = targetsOf(asked);
    if (targets.length === 0) return { runs: [], left };
    const over = new Promise<void>((resolve) =>
      stop.addEventListener("abort", () => resolve(), { once: true }),
    );
    await Promise.race([ending, over]);
    const info = kernel();
    if (!info.available) return { runs: [], left, reason: info.reason ?? NO_KERNEL_REASON };
    const files = await filesOf();
    const order = inOrder(targets, files);
    const made = madeAgain(order, files).filter((path) => !options.isOriginal(path));
    const runs: RunAgain[] = [];
    try {
      await inCopy({ order, made }, stop, {
        limitMs,
        ended: async (path, { out, ...ran }, copied) => {
          // One that only makes what another reads is told when it could not.
          if (!targets.includes(path) && (ran.state === "ok" || ran.state === "missing")) return;
          const results: Again[] = [];
          if (ran.state === "ok" || ran.state === "failed") {
            const own = mine.filter((one) => one.path === path);
            for (const one of own)
              results.push({
                name: one.reference.title ?? one.record.name,
                type: one.record.kind,
                ...(await compare(one, out, false)),
              });
            // Of an analysis asked for by its kept results, only those are in question.
            if (asked.analyses.includes(path)) {
              const wrote = new Set(
                (files.get(path) ?? []).flatMap((one) => (one.role === "written" ? one.path : [])),
              );
              const written = made.filter((file) => wrote.has(file));
              results.push(...(await shownBy(path, out, copied, written, own)));
            }
          }
          const printed = out
            .filter((one) => one.cell === undefined)
            .flatMap(({ outputs }) => outputs)
            .map(keepable)
            .flatMap((one) => (one?.kind === "text" ? [one.bytes.toString("utf8")] : []))
            .join("\n")
            .trim();
          runs.push({ path, ...ran, results, ...(printed === "" ? {} : { printed }) });
        },
      });
      return { runs, left };
    } catch (error) {
      if (stop.aborted) return { runs, left };
      return { runs, left, reason: safeMessage(error, "The project could not be copied.") };
    }
  }

  async function run(
    { order, made, results }: Awaited<ReturnType<typeof plan>>,
    stop: AbortSignal,
  ): Promise<Partial<ResultsCheck>> {
    const began = performance.now();
    await rm(others, { recursive: true, force: true });
    await inCopy({ order, made }, stop, {
      starts: (path) => putAnalysis(path, { state: "running" }),
      ended: async (path, { out, state, seconds, error, cell }) => {
        if (state === "stopped") return;
        if (state === "missing") return putAnalysis(path, { state });
        const mine = results.filter((one) => one.path === path);
        const compared = new Map<string, Partial<CheckedResult>>();
        for (const one of mine) compared.set(one.reference.id, await compare(one, out));
        const now = live?.check.analyses.find((one) => one.path === path)?.results ?? [];
        putAnalysis(path, {
          state: state === "ok" ? "ok" : "failed",
          seconds,
          ...(error === undefined ? {} : { error }),
          ...(cell === undefined ? {} : { cell }),
          results: now.map((one) => ({ ...one, ...compared.get(one.id) })),
        });
      },
    });
    const seconds = (performance.now() - began) / 1000;
    if (!stop.aborted) return { state: "done", seconds };
    return {
      state: closing ? "closed" : "stopped",
      seconds,
      analyses: (live?.check.analyses ?? []).map((one) =>
        one.state === "waiting" || one.state === "running" ? { ...one, state: "skipped" } : one,
      ),
    };
  }

  async function start(): Promise<Methods["results.check.start"]["result"]> {
    if (live !== undefined) return { started: false };
    const stop = new AbortController();
    const running = { check: { at: options.now().toISOString(), state: "running", analyses: [] } };
    live = { ...running, stop } as unknown as NonNullable<typeof live>;
    try {
      const planned = await plan();
      const info = kernel();
      if (planned.results.length === 0 || !info.available) {
        live = undefined;
        return {
          started: false,
          ...(info.available ? {} : { reason: info.reason ?? NO_KERNEL_REASON }),
        };
      }
      put({
        ...(info.environment === undefined ? {} : { environment: info.environment }),
        ...(info.lockfile === undefined ? {} : { lockfile: info.lockfile }),
        analyses: waiting(planned.order, planned.results, info.lockfile),
      });
      ending = run(planned, stop.signal)
        .catch((error: unknown): Partial<ResultsCheck> => {
          if (stop.signal.aborted) return { state: closing ? "closed" : "stopped" };
          const why =
            error instanceof MethodError
              ? error
              : refusal("rejected", "The project could not be copied.");
          return {
            state: "failed",
            problem: why.message,
            ...(why.said === undefined ? {} : { said: why.said }),
          };
        })
        .then(async (ended) => {
          put(ended);
          const last = live?.check;
          live = undefined;
          if (last !== undefined) options.changed(last);
        });
      return { started: true };
    } catch (error) {
      live = undefined;
      throw error;
    }
  }

  return {
    start,
    again,
    /** Which analyses would run for this. */
    analysesOf: (asked: AskedAgain): string[] => targetsOf(asked).targets,
    /** The kept results of this that nothing would be laid beside. */
    leftOf: (asked: AskedAgain): NotCompared[] => targetsOf(asked).left,
    async read(): Promise<Methods["results.check.read"]["result"]> {
      const { results, left } = wanted();
      const last = stored();
      const paths =
        results.length === 0
          ? []
          : inOrder([...new Set(results.map(({ path }) => path))], await filesOf());
      const info = kernel();
      const kept = { records: listArtifacts(projectDir), references: listReferences(projectDir) };
      const withData = (analyses: readonly CheckedAnalysis[]): CheckedAnalysis[] =>
        analyses.map((one) => ({
          ...one,
          results: one.results.map((result) => {
            const old = oldData(projectDir, result.path, kept);
            return old === undefined ? result : { ...result, oldData: [...old.paths] };
          }),
        }));
      return {
        analyses: withData(waiting(paths, results, info.lockfile)),
        left,
        ...(info.available ? {} : { reason: info.reason ?? NO_KERNEL_REASON }),
        ...(last === undefined ? {} : { last: { ...last, analyses: withData(last.analyses) } }),
      };
    },
    stop(): Record<string, never> {
      live?.stop.abort();
      return {};
    },
    /** What came out in place of a kept result, when it was another. */
    async other(path: string): Promise<Methods["results.check.other"]["result"]> {
      const file = basename(path);
      const record = listArtifacts(projectDir).find((one) => one.file === file);
      if (record === undefined || !isKeptFile(path)) return {};
      const name = [".png", ".svg", ".csv"]
        .map((extension) => `${file}${extension}`)
        .find((one) => existsSync(join(others, one)));
      if (name === undefined) return {};
      const bytes = await readFile(join(others, name));
      if (extname(name) !== ".csv")
        return {
          picture: {
            mime: extname(name) === ".png" ? "image/png" : "image/svg+xml",
            base64: bytes.toString("base64"),
          },
        };
      const now = parseCsv(bytes.toString("utf8"));
      const was = await readFile(layoutPath(projectDir, "keptOutputs", file), "utf8")
        .then((text) => parseCsv(text))
        .catch(() => undefined);
      const compared = was === undefined ? undefined : compareTables(was, now);
      const [header = [], ...body] = now;
      const rows = compared?.rows ?? body.map((row) => ({ cells: row.map((text) => ({ text })) }));
      const changed = rows.filter(
        (row) =>
          ("only" in row && row.only !== undefined) ||
          row.cells.some((cell) => "was" in cell && cell.was !== undefined),
      );
      return {
        table: {
          header: [...header],
          numbers: numberColumns(now),
          rows: (rows.length > MOST_ROWS && compared !== undefined ? changed : rows)
            .slice(0, MOST_ROWS)
            .map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell })) })),
          total: rows.length,
        },
        ...(compared === undefined ? { apart: true as const } : {}),
      };
    },
    /** When the one that runs has ended, however it ends. */
    ended: (): Promise<void> => ending,
    /** What runs now, for the list of what runs in the application. */
    running: (): ResultsCheck | undefined => live?.check,
    async close(): Promise<void> {
      closing = true;
      live?.stop.abort();
      await ending;
    },
  };
}

/**
 * Building a manuscript (ADR-0066 settlement 5 and its second amendment): `latexmk` when it is on `PATH`, else Tectonic,
 * else a plain engine (`pdflatex`, `xelatex`, `lualatex`) driven here, with `bibtex` or `biber` when the document needs
 * one. The application's own Tectonic (tectonic-tool.ts) is a route only when nothing is found. Every process is started with a fixed argument list and no shell, with
 * no command of the document is run, no questions asked, a time limit and a bounded log; the auxiliary files live in the hidden build folder.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { delimiter, dirname, isAbsolute, join, normalize } from "node:path";
import { endTree, OWN_GROUP } from "@kinquiria/core/process-tree";

export type Engine = "pdflatex" | "xelatex" | "lualatex";
export const ENGINES: readonly Engine[] = ["pdflatex", "xelatex", "lualatex"];
export type BuildTool = "latexmk" | "tectonic" | Engine;
/** What one step of a build ran: the tool of the build, or the bibliography tool between engine passes. */
export type StepTool = BuildTool | "bibtex" | "biber";

export interface BuildJob {
  /** The executable, as found on `PATH`. */
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs: number;
  /** The most bytes of output kept: the last ones, because that is where a halting error is. */
  readonly maxLogBytes: number;
  readonly signal?: AbortSignal;
}

export interface BuildRun {
  /** The exit status; `null` when the process was killed or never started. */
  readonly exit: number | null;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
  readonly log: string;
  /** True when the start of the output was dropped to stay inside `maxLogBytes`. */
  readonly logTruncated: boolean;
  /** Set when the process could not be started. */
  readonly startError?: string;
}

/** What the build can be given instead of the real machine: tests stand in here. */
export interface Toolchain {
  /** The absolute path of an executable on `PATH`, or `undefined`. */
  find(name: string): string | undefined;
  run(job: BuildJob): Promise<BuildRun>;
  /** What a tool prints for `--version`, bounded; absent in a toolchain that cannot ask (versions are then unknown). */
  version?(path: string): Promise<string | undefined>;
}

/** What the request, or the manuscript's own magic comment, asks for. */
export interface Wanted {
  /** Names the tool outright; nothing else is tried. */
  readonly tool?: BuildTool;
  /** The engine; `explicit` when a person or the manuscript chose it rather than the default. */
  readonly engine?: Engine;
  readonly explicit?: boolean;
}

export interface Route {
  readonly tool: BuildTool;
  readonly command: string;
  /** The engine a plain route runs, or the one latexmk is told to use. */
  readonly engine: Engine;
}

/**
 * The tool a build takes: `latexmk`, else `tectonic`, else the engine (the wanted one, `pdflatex` by default, and when the
 * default is absent the first other engine there is). An engine chosen explicitly is never swapped for another: latexmk is
 * told to use it, Tectonic (which runs XeTeX only) is passed over for a plain engine of that name, and when nothing can
 * run it there is no route.
 */
export function chooseTool(find: Toolchain["find"], wanted: Wanted = {}): Route | undefined {
  const engine = wanted.engine ?? "pdflatex";
  const named = (tool: BuildTool): Route | undefined => {
    const command = find(tool);
    return command === undefined ? undefined : { tool, command, engine };
  };
  if (wanted.tool !== undefined) return named(wanted.tool);
  const latexmk = named("latexmk");
  if (latexmk !== undefined) return latexmk;
  const plain = named(engine);
  const tectonic = named("tectonic");
  if (tectonic !== undefined && !(wanted.explicit === true && engine !== "xelatex" && plain))
    return tectonic;
  if (plain !== undefined) return plain;
  if (wanted.explicit === true) return undefined;
  for (const other of ENGINES) {
    const route = named(other);
    if (route !== undefined) return route;
  }
  return undefined;
}

const SAFE_FLAGS = [
  "-interaction=nonstopmode",
  "-halt-on-error",
  "-file-line-error",
  // Only the programs that the TeX of the person trusts (`shell_escape_commands`), as it comes from its makers: minted colours
  // code with one of them, and a figure in EPS becomes a PDF with another. A document runs no command of its own. MiKTeX does
  // not know this flag, so nothing is run on Windows.
  process.platform === "win32" ? "-no-shell-escape" : "-shell-restricted",
  // Where each line of the source is on the pages, for going from the text to the PDF and back (`synctex.ts`).
  "-synctex=1",
] as const;

/** The argument list of each tool. The file is named by its base name: the cwd is its folder. */
export function buildArgs(
  tool: BuildTool,
  outDir: string,
  file: string,
  engine: Engine = "pdflatex",
): string[] {
  if (tool === "tectonic") return ["--outdir", outDir, "--untrusted", "--synctex", file];
  if (tool === "latexmk")
    return [
      engine === "xelatex" ? "-pdfxe" : engine === "lualatex" ? "-pdflua" : "-pdf",
      ...SAFE_FLAGS,
      `-outdir=${outDir}`,
      file,
    ];
  return [...SAFE_FLAGS, `-output-directory=${outDir}`, file];
}

const TOOLCHAIN_REASON =
  "Building needs LaTeX on this computer's PATH. Looked for latexmk, Tectonic, pdflatex, xelatex and lualatex, and none was found. Set one up in Settings, Writing. Your text is saved and unchanged.";
/** Why there is no route, naming what was looked for. */
export const unavailableReason = (wanted: Wanted): string =>
  wanted.tool !== undefined
    ? `The build was asked to use ${wanted.tool}, and it was not found on this computer's PATH. Your text is saved and unchanged.`
    : wanted.explicit === true
      ? `The manuscript asks for ${wanted.engine}, and neither latexmk nor ${wanted.engine} was found on this computer's PATH (Tectonic runs XeTeX only). Your text is saved and unchanged.`
      : TOOLCHAIN_REASON;

export function findOnPath(name: string, pathVariable: string | undefined): string | undefined {
  for (const dir of (pathVariable ?? "").split(delimiter)) {
    if (dir === "") continue;
    // A program of Windows is named with its extension there, and without it everywhere else.
    const candidate = join(dir, process.platform === "win32" ? `${name}.exe` : name);
    try {
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Not here, not a file, or not executable: look on.
    }
  }
  return undefined;
}

export function runBuild(job: BuildJob): Promise<BuildRun> {
  return new Promise((resolve) => {
    let chunks: Buffer[] = [];
    let kept = 0;
    let truncated = false;
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    const finish = (exit: number | null, startError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      job.signal?.removeEventListener("abort", onAbort);
      resolve({
        exit,
        timedOut,
        cancelled,
        log: Buffer.concat(chunks).toString("utf8"),
        logTruncated: truncated,
        ...(startError === undefined ? {} : { startError }),
      });
    };
    let child: ReturnType<typeof spawn>;
    try {
      // A group of its own, so that a time limit also ends the engines latexmk started.
      child = spawn(job.command, [...job.args], {
        cwd: job.cwd,
        env: job.env as NodeJS.ProcessEnv,
        shell: false,
        ...OWN_GROUP,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      resolve({
        exit: null,
        timedOut: false,
        cancelled: false,
        log: "",
        logTruncated: false,
        startError: (error as Error).message,
      });
      return;
    }
    const kill = () => endTree(child.pid);
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, job.timeoutMs);
    const onAbort = () => {
      cancelled = true;
      kill();
    };
    if (job.signal?.aborted) onAbort();
    else job.signal?.addEventListener("abort", onAbort, { once: true });
    const take = (chunk: Buffer) => {
      chunks.push(chunk);
      kept += chunk.length;
      while (kept > job.maxLogBytes && chunks.length > 0) {
        const first = chunks[0] as Buffer;
        const over = kept - job.maxLogBytes;
        truncated = true;
        if (first.length <= over) {
          chunks = chunks.slice(1);
          kept -= first.length;
        } else {
          chunks[0] = first.subarray(over);
          kept -= over;
        }
      }
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (error) => finish(null, error.message));
    child.on("close", (code) => finish(code));
  });
}

const VERSION_TIMEOUT_MS = 3000;
const VERSION_MAX_BYTES = 8 * 1024;

/** `--version` of one executable: bounded in time and output, no shell, no input, and `undefined` when it says nothing. */
export function readVersion(
  path: string,
  env: Readonly<Record<string, string | undefined>>,
  timeoutMs = VERSION_TIMEOUT_MS,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let text = "";
    let settled = false;
    const finish = (value: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(path, ["--version"], {
        env: env as NodeJS.ProcessEnv,
        shell: false,
        ...OWN_GROUP,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      resolve(undefined);
      return;
    }
    const kill = () => endTree(child.pid);
    const timer = setTimeout(() => {
      kill();
      finish(text === "" ? undefined : text);
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      text += chunk.toString("utf8");
      if (text.length > VERSION_MAX_BYTES) {
        text = text.slice(0, VERSION_MAX_BYTES);
        kill();
      }
    });
    child.on("error", () => finish(undefined));
    child.on("close", () => finish(text === "" ? undefined : text));
  });
}

/** The real machine: `PATH` of the given environment, real processes. */
export function systemToolchain(env: Readonly<Record<string, string | undefined>>): Toolchain {
  return {
    find: (name) => findOnPath(name, env.PATH),
    run: runBuild,
    version: (path) => readVersion(path, env),
  };
}

const MAX_ERRORS = 5;
/** Lines looked at before the echoes are taken away. */
const MAX_LINES = 50;
const MAX_ERROR_CHARS = 300;

/**
 * What Tectonic prints when it needs a bundle or a package and cannot reach the network (read from the managed Tectonic 0.17.0
 * with an empty cache and an unreachable proxy, exit 101): a panic that names the request it could not send.
 */
export const TECTONIC_NETWORK =
  /couldn't get it from the internet|error sending request for url|dns error|failed to lookup address/i;

/**
 * Tectonic starts Biber itself for a document that uses biblatex. It names no program when there is none, and only the Biber
 * made for its own biblatex works: that of a system of today is refused (0.17.0 brings biblatex 3.17, which wants Biber 2.17).
 */
export const TECTONIC_BIBER =
  /Running external tool biber\b[\s\S]*(?:\berror: [^\n]*\(os error 2\)|\bversions are incompatible)/;

/** TeX cuts what it says at 79 columns, in the middle of a word: with these it does not. BibTeX stops at a longer line than this one. */
export const LONG_LINES = {
  max_print_line: "10000",
  error_line: "254",
  half_error_line: "238",
} as const;

const MAX_FILES = 40;

/** The files of LaTeX packages, classes and styles that a build asked for and this LaTeX does not have. */
export function lackedTexFiles(log: string): string[] {
  const files = [
    ...log.matchAll(/File [`']([^'`\s]+\.(?:sty|cls|def|fd|bbx|cbx|lbx))' not found/g),
    ...log.matchAll(/I couldn't open style file ([^\s]+\.bst)/g),
    // A language of babel is a file too, and babel only says that it does not know the option.
    ...[...log.matchAll(/Package babel Error: Unknown option [`']([A-Za-z]+)'/g)].map(
      ([, language]) => ["", `${language}.ldf`],
    ),
    ...[...log.matchAll(/Font [^\n]*?=([\w-]+)[^\n=]* not loadable: Metric/g)].map(([, font]) => [
      "",
      `${font}.tfm`,
    ]),
  ].map((found) => found[1] as string);
  return [...new Set(files)].slice(0, MAX_FILES);
}

/** What a tool adds after the error that stopped it: it says nothing of its own. */
const ECHO =
  /^(?:[^\s:]+:\d+: |error: )?(?:! )?\s*(?:Emergency stop\.|==> Fatal error occurred|something bad happened inside|the \S+ engine had an unrecoverable error)/;

/** One line for each error: without the echoes, unless there is nothing else, and with the line of the text where an echo is the one to say it. */
function withoutEchoes(found: readonly string[]): string[] {
  const own = found.filter((line) => !ECHO.test(line));
  if (own.length === 0) return [...found];
  const stoppedAt = found
    .map((line) => /^([^\s:]+:\d+: )(?:! )?\s*Emergency stop\./.exec(line)?.[1])
    .find((place) => place !== undefined);
  const lines = new Map<string, string>();
  own.forEach((line, i) => {
    // Tectonic: `error: main.tex:7: ! Undefined control sequence.`, and then what XeTeX printed of the same error.
    let text = line.replace(/^error: ([^\s:]+:\d+: )(?:! )?/, "$1").replace(/^(?:! )+/, "! ");
    // The error that stopped the build is the last one.
    if (i === own.length - 1 && stoppedAt !== undefined && /^! (?!.* l\.\d)/.test(text))
      text = `${stoppedAt}${text.slice(2)}`;
    const said = text
      .replace(/^(?:[^\s:]+:\d+: |! )/, "")
      .replace(/ l\.\d+.*$/, "")
      .replace(/\.+$/, "");
    const place = /^[^\s:]+:(\d+): /.exec(text)?.[1] ?? / l\.(\d+)/.exec(text)?.[1] ?? "";
    const key = `${place} ${said}`;
    if (!lines.has(key)) lines.set(key, text);
  });
  return [...lines.values()];
}

/** The error lines a log states itself: `! …` with its `l.N` line, `file:N: …`, Tectonic's `error: …` and its panic text. */
export function errorLines(log: string): string[] {
  const lines = log.split(/\r?\n/);
  const found: string[] = [];
  for (let i = 0; i < lines.length && found.length < MAX_LINES; i++) {
    const line = lines[i] as string;
    if (/^!/.test(line)) {
      const context = lines.slice(i + 1, i + 8).find((next) => /^l\.\d+/.test(next));
      found.push(context === undefined ? line : `${line} ${context}`);
    } else if (
      /^[^\s:]+:\d+: /.test(line) ||
      /^error: /.test(line) ||
      /^called `Result::unwrap\(\)` on an `Err` value: /.test(line) ||
      // BibTeX and Biber state their own failures this way.
      /^I couldn't open |^I found no \\(?:bibdata|bibstyle|citation)|^ERROR - /.test(line)
    )
      found.push(line);
  }
  return withoutEchoes(found)
    .slice(0, MAX_ERRORS)
    .map((line) => line.slice(0, MAX_ERROR_CHARS));
}

const MAGIC_COMMENT_LINES = 20;

/** `% !TEX program = xelatex` (also `TS-program`) in the first lines of the manuscript: the engine it names, else `undefined`. */
export function magicEngine(text: string): Engine | undefined {
  for (const line of text.split(/\r?\n/, MAGIC_COMMENT_LINES)) {
    const found = /^\s*%\s*!\s*TeX\s+(?:TS-)?program\s*=\s*([A-Za-z]+)\s*$/i.exec(line);
    if (found === null) continue;
    const named = (found[1] as string).toLowerCase();
    return ENGINES.find((engine) => engine === named);
  }
  return undefined;
}

/**
 * The most engine passes one build runs. The first pass is always run; a later one only while the previous pass asked
 * for it (below), so a document without cross-references or citations takes one pass and a typical paper with
 * BibTeX takes three (engine, bibtex, engine, engine).
 */
export const MAX_ENGINE_PASSES = 5;

/** What an engine's log says when it wants another pass (LaTeX, hyperref, rerunfilecheck, biblatex, longtable, …). */
const RERUN_MESSAGE =
  /Rerun to get|Rerun LaTeX|Please \(re\)run|Please rerun|Label\(s\) may have changed|rerunfilecheck\)?\s+Warning: File `[^']*' has changed/i;
/** Said on a first pass that met references the aux file did not yet hold. */
const UNDEFINED_REFERENCES =
  /There were undefined (?:references|citations)|No file [^\n]*\.(?:toc|lof|lot|out)\b/;

/** The files whose change between two passes means a reference may have moved. */
const WATCHED = ["aux", "toc", "lof", "lot", "out"] as const;

/** A digest of the watched files of the build folder; `undefined` when none of them exists yet. */
async function digestOf(outDir: string, stem: string): Promise<string | undefined> {
  const hash = createHash("sha256");
  let any = false;
  for (const extension of WATCHED) {
    try {
      const bytes = await readFile(join(outDir, `${stem}.${extension}`));
      hash.update(`${extension}\0`).update(bytes);
      any = true;
    } catch {
      // Not made by this document.
    }
  }
  return any ? hash.digest("hex") : undefined;
}

export interface Step {
  readonly tool: StepTool;
  readonly durationMs: number;
  readonly exit: number | null;
}

export interface SequenceInput {
  readonly route: Route;
  readonly toolchain: Toolchain;
  /** The manuscript's base name, `main.tex`; the cwd of the tool is its folder. */
  readonly file: string;
  readonly cwd: string;
  /** The hidden build folder of this manuscript, absolute. */
  readonly outDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** For the whole sequence, not for each step. */
  readonly timeoutMs: number;
  readonly maxLogBytes: number;
  readonly signal?: AbortSignal;
}

export interface SequenceResult {
  /** The last step that ran, with the log of every step in order, each under a line naming it. */
  readonly run: BuildRun;
  readonly steps: readonly Step[];
  /** The step that stopped the build, when one did. */
  readonly failedTool?: StepTool;
  /** The bibliography tool the document needs and the computer lacks. */
  readonly missing?: "bibtex" | "biber";
}

/**
 * Whether a BibTeX run is a success: exit 0 clean, 1 with warnings; 2 and above are errors, except one: a document whose
 * `.aux` has `\bibdata` and no `\citation` (a bibliography command and nothing cited) ends with exit status 2 and
 * "(There was 1 error message)", having written an empty `.bbl`. That is a document with no references, not a failure.
 */
export const bibtexOk = (exit: number | null, log = ""): boolean =>
  exit === 0 ||
  exit === 1 ||
  (exit === 2 &&
    /^I found no \\citation commands---while reading file/m.test(log) &&
    /^\(There was 1 error message\)/m.test(log));

/**
 * Runs the route. latexmk and Tectonic are one process. A plain engine is driven here: an engine pass; then `biber` when
 * the pass made a `.bcf` (biblatex), else `bibtex` when the `.aux` asks for bibliography data (`\bibdata` and `\bibstyle`);
 * then engine passes for as long as the last one asked for another, at most `MAX_ENGINE_PASSES` in all. A pass asks for
 * another when its log says to rerun, or when the `.aux`, `.toc`, `.lof`, `.lot` or `.out` it wrote differ from what it
 * started with, or, on a first pass with nothing before it, when the log says there were undefined references. After the
 * bibliography tool one more pass is always run. The bibliography tool runs inside the build folder (the `.aux` and the
 * `\@input` files of `\include` are named relative to it, and it may write only there), with `BIBINPUTS` and `BSTINPUTS`
 * pointing at the manuscript's folder first and then at the installation's own search path (the trailing separator).
 */
export async function runSequence(input: SequenceInput): Promise<SequenceResult> {
  const { route, toolchain, cwd, outDir, file } = input;
  const stem = file.replace(/\.tex$/i, "");
  const deadline = Date.now() + input.timeoutMs;
  const parts: string[] = [];
  const steps: Step[] = [];
  let truncated = false;
  const exec = async (
    tool: StepTool,
    command: string,
    args: readonly string[],
    label: string,
    where: string,
    env: BuildJob["env"],
  ): Promise<BuildRun> => {
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      return { exit: null, timedOut: true, cancelled: false, log: "", logTruncated: false };
    parts.push(`\n==> ${label}\n`);
    const started = performance.now();
    const run = await toolchain.run({
      command,
      args,
      cwd: where,
      env,
      timeoutMs: remaining,
      maxLogBytes: input.maxLogBytes,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    steps.push({
      tool,
      durationMs: Math.max(0, Math.round(performance.now() - started)),
      exit: run.exit,
    });
    parts.push(run.log);
    truncated ||= run.logTruncated;
    return run;
  };
  const done = (
    run: BuildRun,
    more: { failedTool?: StepTool; missing?: "bibtex" | "biber" } = {},
  ): SequenceResult => {
    let log = parts.join("");
    let cut = truncated;
    if (Buffer.byteLength(log) > input.maxLogBytes) {
      log = Buffer.from(log).subarray(-input.maxLogBytes).toString("utf8");
      cut = true;
    }
    return { run: { ...run, log, logTruncated: cut }, steps, ...more };
  };
  const stopped = (run: BuildRun, ok: boolean) =>
    !ok || run.timedOut || run.cancelled || run.startError !== undefined;

  if (route.tool === "latexmk" || route.tool === "tectonic") {
    const run = await exec(
      route.tool,
      route.command,
      buildArgs(route.tool, outDir, file, route.engine),
      route.tool,
      cwd,
      input.env,
    );
    if (route.tool === "tectonic" && run.exit !== 0 && TECTONIC_BIBER.test(run.log))
      return done(run, { missing: "biber" });
    return done(run, run.exit === 0 ? {} : { failedTool: route.tool });
  }

  const engine = route.tool;
  const engineArgs = buildArgs(engine, outDir, file);
  const startedAt = Date.now();
  // The manuscript's folder first, then the person's own setting, then the installation's default (the trailing separator).
  const searchPath = (name: string) =>
    `${cwd}${delimiter}${input.env[name] === undefined ? "" : `${input.env[name]}${delimiter}`}`;
  const bibEnv = {
    ...input.env,
    BIBINPUTS: searchPath("BIBINPUTS"),
    BSTINPUTS: searchPath("BSTINPUTS"),
  };
  let passes = 0;
  const pass = async (): Promise<{
    run: BuildRun;
    before: string | undefined;
    after: string | undefined;
  }> => {
    passes++;
    const before = await digestOf(outDir, stem);
    const run = await exec(
      engine,
      route.command,
      engineArgs,
      `${engine}, pass ${passes} (at most ${MAX_ENGINE_PASSES})`,
      cwd,
      input.env,
    );
    return { run, before, after: await digestOf(outDir, stem) };
  };

  let last = await pass();
  if (stopped(last.run, last.run.exit === 0)) return done(last.run, { failedTool: engine });

  // The bibliography tool the first pass asks for.
  const bcf = await stat(join(outDir, `${stem}.bcf`)).then(
    (info) => info.isFile() && info.mtimeMs >= startedAt - 1000,
    () => false,
  );
  const aux = await readFile(join(outDir, `${stem}.aux`), "utf8").catch(() => "");
  const needs: "biber" | "bibtex" | undefined = bcf
    ? "biber"
    : /\\bibdata\{/.test(aux) && /\\bibstyle\{/.test(aux)
      ? "bibtex"
      : undefined;
  let again =
    last.before === undefined
      ? RERUN_MESSAGE.test(last.run.log) || UNDEFINED_REFERENCES.test(last.run.log)
      : RERUN_MESSAGE.test(last.run.log) || last.before !== last.after;
  if (needs !== undefined) {
    const command = toolchain.find(needs);
    if (command === undefined) {
      parts.push(
        `\n==> ${needs} is needed for the bibliography of this document and was not found on PATH\n`,
      );
      return done(last.run, { missing: needs });
    }
    const run = await exec(needs, command, [stem], needs, outDir, bibEnv);
    if (stopped(run, needs === "bibtex" ? bibtexOk(run.exit, run.log) : run.exit === 0))
      return done(run, { failedTool: needs });
    again = true;
  }
  while (again && passes < MAX_ENGINE_PASSES) {
    last = await pass();
    if (stopped(last.run, last.run.exit === 0)) return done(last.run, { failedTool: engine });
    again = RERUN_MESSAGE.test(last.run.log) || last.before !== last.after;
  }
  if (again)
    parts.push(
      `\n==> stopped after ${MAX_ENGINE_PASSES} engine passes: the cross-references may not have settled\n`,
    );
  return done(last.run);
}

const MAX_INCLUDE_FILES = 50;
const withoutComments = (text: string) => text.replace(/(^|[^\\])%.*$/gm, "$1");

/**
 * The subfolders `\include{parts/two}` will write its `.aux` in: an engine started with an output directory does not make
 * them. Read from the manuscript and the `.tex` files it brings in from its own folder (at most 50); a name that is absolute
 * or climbs out of the folder is left alone, and what then happens is the engine's to say.
 */
export async function includeFolders(folder: string, text: string): Promise<string[]> {
  const folders = new Set<string>();
  const seen = new Set<string>();
  const queue = [text];
  while (queue.length > 0 && seen.size <= MAX_INCLUDE_FILES) {
    const current = withoutComments(queue.shift() as string);
    for (const match of current.matchAll(/\\(include|input|subfile)\s*\{([^{}]*)\}/g)) {
      const name = normalize((match[2] as string).trim());
      if (name === "" || name.startsWith("..") || isAbsolute(name)) continue;
      if (match[1] === "include" && dirname(name) !== ".") folders.add(dirname(name));
      const file = /\.[A-Za-z0-9]+$/.test(name) ? name : `${name}.tex`;
      if (!file.toLowerCase().endsWith(".tex") || seen.has(file)) continue;
      seen.add(file);
      const bytes = await readFile(join(folder, file)).catch(() => undefined);
      if (bytes !== undefined) queue.push(bytes.toString("utf8"));
    }
  }
  return [...folders];
}

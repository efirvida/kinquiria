/**
 * Building a manuscript (ADR-0066 settlement 5): `latexmk` when it is on `PATH`, Tectonic when it
 * is not and Tectonic is. The application installs no TeX toolchain. Every process is started with
 * a fixed argument list and no shell, with shell escape off, no questions asked, the manuscript's
 * own folder as the working directory, a time limit and a bounded log.
 */
import { spawn } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

export type BuildTool = "latexmk" | "tectonic";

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
  find(name: BuildTool): string | undefined;
  run(job: BuildJob): Promise<BuildRun>;
}

/** The first of the two tools that is on `PATH`, latexmk before Tectonic. */
export function chooseTool(
  find: Toolchain["find"],
): { tool: BuildTool; command: string } | undefined {
  for (const tool of ["latexmk", "tectonic"] as const) {
    const command = find(tool);
    if (command !== undefined) return { tool, command };
  }
  return undefined;
}

/** The argument list of each tool. The file is named by its base name: the cwd is its folder. */
export function buildArgs(tool: BuildTool, outDir: string, file: string): string[] {
  return tool === "latexmk"
    ? [
        "-pdf",
        "-interaction=nonstopmode",
        "-halt-on-error",
        "-file-line-error",
        "-no-shell-escape",
        `-outdir=${outDir}`,
        file,
      ]
    : ["--outdir", outDir, "--untrusted", file];
}

export function findOnPath(name: string, pathVariable: string | undefined): string | undefined {
  for (const dir of (pathVariable ?? "").split(delimiter)) {
    if (dir === "") continue;
    const candidate = join(dir, name);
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
        detached: true,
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
    const kill = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    };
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

/** The real machine: `PATH` of the given environment, real processes. */
export function systemToolchain(env: Readonly<Record<string, string | undefined>>): Toolchain {
  return { find: (name) => findOnPath(name, env.PATH), run: runBuild };
}

const MAX_ERRORS = 5;
const MAX_ERROR_CHARS = 300;

/** The error lines a log states itself: `! …` with its `l.N` line, `file:N: …`, Tectonic's `error: …`. */
export function errorLines(log: string): string[] {
  const lines = log.split(/\r?\n/);
  const found: string[] = [];
  for (let i = 0; i < lines.length && found.length < MAX_ERRORS; i++) {
    const line = lines[i] as string;
    if (/^!/.test(line)) {
      const context = lines.slice(i + 1, i + 8).find((next) => /^l\.\d+/.test(next));
      found.push(context === undefined ? line : `${line} ${context}`);
    } else if (/^[^\s:]+:\d+: /.test(line) || /^error: /.test(line)) found.push(line);
  }
  return found.map((line) => line.slice(0, MAX_ERROR_CHARS));
}

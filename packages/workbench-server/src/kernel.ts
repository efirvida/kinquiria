/**
 * The notebook's local Python kernel (ADR-0044): one long-lived process per
 * notebook, one cell at a time, JSON lines over stdio.
 *
 * This kernel is **not** sandboxed. ADR-0042's isolation posture does not apply
 * here and no network restriction is imposed: a cell runs with the user's own
 * rights, which is why the kernel is opt-in and off by default. A run never
 * writes the notebook file; outputs stream as events and the view saves them.
 */
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NbOutput } from "./ipynb.js";
import type { Kernel } from "./notebook.js";

/** Measured use of one cell. Today it is reported to the caller, not stored. */
export interface CellUsage {
  readonly wallSeconds: number;
  readonly cpuSeconds: number;
  readonly peakRssKb: number;
}

/** A kernel plus the one thing the interface does not need but a host does: shutting it down. */
export type DisposableKernel = Kernel & { dispose(): void };

/** What a host asks for; the working directory is the host's to supply. */
export interface PythonKernelRequest {
  readonly python?: string;
  readonly wallSeconds?: number;
  /** Stop the process after this many seconds without a cell. Default 300. */
  readonly idleSeconds?: number;
}

export interface PythonKernelOptions extends PythonKernelRequest {
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly onCell?: (usage: CellUsage) => void;
}

export interface KernelAvailability {
  readonly ok: boolean;
  readonly reason?: string;
}

const DEFAULT_WALL_SECONDS = 120;
const GRACE_MS = 2000;
/** A single result line over this is refused rather than held in memory. */
const MAX_LINE_BYTES = 64 * 1024 * 1024;

const here = dirname(fileURLToPath(import.meta.url));

/** The sidecar ships beside the module; the source tree is the fallback. */
export function kernelWorkerPath(): string {
  const candidates = [join(here, "kernel_worker.py"), join(here, "..", "src", "kernel_worker.py")];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error("kernel_worker.py is missing from this build");
  return found;
}

const pythonOf = (options: { python?: string }): string =>
  options.python ?? process.env.KINQUIRIA_PYTHON ?? "python3";

/** Whether a cell can run at all: the interpreter is required, figures are not. */
export function pythonKernelAvailability(options: { python?: string } = {}): KernelAvailability {
  const python = pythonOf(options);
  const probe = spawnSync(python, ["-I", "-B", "-c", "import sys; print(sys.version_info[0])"], {
    encoding: "utf8",
    timeout: 15000,
  });
  if (probe.error !== undefined || probe.status !== 0)
    return { ok: false, reason: `no usable Python interpreter at ${python}` };
  if (!probe.stdout.startsWith("3")) return { ok: false, reason: `${python} is not Python 3` };
  const figures = spawnSync(python, ["-I", "-B", "-c", "import matplotlib"], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (figures.status !== 0)
    return { ok: true, reason: "matplotlib is unavailable: figures will not be captured" };
  return { ok: true };
}

interface CellResult {
  readonly id?: string;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly dropped?: { readonly stdout?: number; readonly stderr?: number };
  readonly images?: readonly string[];
  readonly error?: {
    readonly ename?: string;
    readonly evalue?: string;
    readonly traceback?: readonly string[];
    readonly error_lineno?: number | null;
  } | null;
  readonly usage?: {
    readonly wall_s?: number;
    readonly cpu_s?: number;
    readonly peak_rss_kb?: number;
  };
}

const errorOutput = (ename: string, evalue: string, traceback: readonly string[]): NbOutput => ({
  output_type: "error",
  ename,
  evalue,
  traceback: [...traceback],
});

/** Lines arriving on a stream, in order, with no assumption about chunking. */
class Lines {
  private readonly queued: string[] = [];
  private readonly waiters: ((line: string) => void)[] = [];
  private buffer = "";
  constructor(stream: NodeJS.ReadableStream) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk: string) => this.push(chunk));
  }
  private push(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const at = this.buffer.indexOf("\n");
      if (at < 0) return;
      const line = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at + 1);
      const waiter = this.waiters.shift();
      if (waiter === undefined) this.queued.push(line);
      else waiter(line);
    }
  }
  next(): Promise<string> {
    const line = this.queued.shift();
    if (line !== undefined) return Promise.resolve(line);
    return new Promise<string>((resolve) => this.waiters.push(resolve));
  }
}

/** One cell at a time: a notebook's cells share one namespace, not one thread. */
class Gate {
  private tail: Promise<void> = Promise.resolve();
  async enter(): Promise<() => void> {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tail;
    this.tail = previous.then(() => held);
    await previous;
    return release;
  }
}

const outputOf = (result: CellResult): NbOutput[] => {
  const outputs: NbOutput[] = [];
  const out = result.stdout ?? "";
  const err = result.stderr ?? "";
  if (out !== "") outputs.push({ output_type: "stream", name: "stdout", text: out });
  if (err !== "") outputs.push({ output_type: "stream", name: "stderr", text: err });
  for (const image of result.images ?? [])
    if (typeof image === "string" && image !== "")
      outputs.push({ output_type: "display_data", data: { "image/png": image }, metadata: {} });
  const failure = result.error;
  if (failure !== null && failure !== undefined)
    outputs.push(
      errorOutput(
        typeof failure.ename === "string" ? failure.ename : "KernelError",
        typeof failure.evalue === "string" ? failure.evalue : "",
        Array.isArray(failure.traceback) ? failure.traceback : [],
      ),
    );
  return outputs;
};

export function createPythonKernel(options: PythonKernelOptions): DisposableKernel {
  const python = pythonOf(options);
  const wallSeconds = options.wallSeconds ?? DEFAULT_WALL_SECONDS;
  const idleMs = (options.idleSeconds ?? 300) * 1000;
  const gate = new Gate();
  let child: ChildProcessWithoutNullStreams | undefined;
  let lines: Lines | undefined;
  let dead = false;
  let idle: NodeJS.Timeout | undefined;

  const stop = (): void => {
    if (idle !== undefined) clearTimeout(idle);
    idle = undefined;
    child?.kill("SIGKILL");
    child = undefined;
    lines = undefined;
  };

  /** An idle process is a resource nobody is using: it goes away, and the next cell starts a new one. */
  const touch = (): void => {
    if (idle !== undefined) clearTimeout(idle);
    if (idleMs <= 0 || idleMs === Number.POSITIVE_INFINITY) return;
    idle = setTimeout(stop, idleMs);
    idle.unref();
  };

  const start = (): ChildProcessWithoutNullStreams => {
    if (child !== undefined) return child;
    dead = false;
    const started = spawn(python, ["-I", "-B", "-u", kernelWorkerPath()], {
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
        PYTHONNOUSERSITE: "1",
        PYTHONIOENCODING: "utf-8",
        MPLBACKEND: "Agg",
        ...options.env,
      },
    });
    started.once("exit", () => {
      dead = true;
      child = undefined;
      lines = undefined;
    });
    started.stdin.on("error", () => undefined);
    started.stderr.on("data", () => undefined);
    child = started;
    lines = new Lines(started.stdout);
    touch();
    return started;
  };

  async function cell(source: string, signal: AbortSignal): Promise<NbOutput[]> {
    if (signal.aborted) return [];
    if (dead || child === undefined) start();
    const session = child;
    const reader = lines;
    if (session === undefined || reader === undefined)
      return [errorOutput("KernelError", "the kernel did not start", [])];
    const id = randomUUID();
    touch();
    session.stdin.write(`${JSON.stringify({ id, code: source })}\n`);

    const settled = reader.next();
    const outcome = await new Promise<
      { kind: "line"; line: string } | { kind: "timeout" } | { kind: "aborted" }
    >((resolve) => {
      const timer = setTimeout(() => resolve({ kind: "timeout" }), wallSeconds * 1000);
      const onAbort = () => resolve({ kind: "aborted" });
      signal.addEventListener("abort", onAbort, { once: true });
      void settled.then((line) => {
        signal.removeEventListener("abort", onAbort);
        clearTimeout(timer);
        resolve({ kind: "line", line });
      });
    });

    if (outcome.kind === "aborted") {
      session.kill("SIGINT");
      return [];
    }
    if (outcome.kind === "timeout") {
      session.kill("SIGINT");
      const saved = await Promise.race([
        settled.then((line) => line).catch(() => undefined),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), GRACE_MS)),
      ]);
      if (saved === undefined) stop();
      return [errorOutput("TimeoutError", `cell exceeded ${wallSeconds} s`, [])];
    }
    if (Buffer.byteLength(outcome.line, "utf8") > MAX_LINE_BYTES) {
      stop();
      return [errorOutput("KernelError", "the kernel returned an oversized result", [])];
    }
    let result: CellResult;
    try {
      result = JSON.parse(outcome.line) as CellResult;
    } catch {
      stop();
      return [errorOutput("KernelError", "the kernel returned an unreadable result", [])];
    }
    if (result.id !== undefined && result.id !== id) {
      // A stray line means this process can no longer be trusted to answer in order.
      stop();
      return [errorOutput("KernelError", "the kernel answered a different cell", [])];
    }
    const usage = result.usage;
    if (usage !== undefined && options.onCell !== undefined)
      options.onCell({
        wallSeconds: Number(usage.wall_s ?? 0),
        cpuSeconds: Number(usage.cpu_s ?? 0),
        peakRssKb: Number(usage.peak_rss_kb ?? 0),
      });
    return outputOf(result);
  }

  async function* run(source: string, signal: AbortSignal): AsyncIterable<NbOutput> {
    const release = await gate.enter();
    try {
      for (const output of await cell(source, signal)) yield output;
    } finally {
      release();
    }
  }

  return { language: "python", run, dispose: stop };
}

/** `kernel_worker.py` is not TypeScript: the package build copies it beside the compiled module. */
export const workerSourceFile = (): string => join(here, "..", "src", "kernel_worker.py");

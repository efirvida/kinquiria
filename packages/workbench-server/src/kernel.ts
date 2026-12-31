/**
 * The notebook's local Python kernel (ADR-0044, amended by ADR-0064 decision 3): one long-lived
 * worker per notebook, one cell at a time, JSON lines over stdio. The worker is a bridge to a real
 * ipykernel (started with jupyter_client in the environment's Python): output reaches the caller
 * the moment the kernel produces it, and `input()` is answered through `RunHooks`.
 *
 * This kernel is **not** sandboxed. ADR-0042's isolation posture does not apply
 * here and no network restriction is imposed: a cell runs with the user's own
 * rights, which is why the kernel is opt-in and off by default. A run never
 * writes the notebook file; outputs stream as events and the view saves them.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import type { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { endTree, OWN_GROUP } from "@kinquiria/core/process-tree";
import type { NbOutput } from "./ipynb.js";
import { rekey } from "./kernel-sessions.js";
import type {
  CompleteAnswer,
  Completion,
  HelpAnswer,
  Kernel,
  KernelHost,
  KernelProcess,
  RunFiles,
  RunHooks,
  RunReport,
  VariableDetail,
  VariableRow,
  VariablesAnswer,
} from "./notebook.js";

/** The worker of a kernel, wherever it is: its lines in both directions, its errors, and its end. */
export interface KernelLink {
  readonly stdin: { write(text: string): unknown };
  readonly stdout: Readable;
  readonly stderr: Readable;
  once(event: "exit", then: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  once(event: "error", then: (error: Error) => void): unknown;
  /** Ends it, and the kernel that it started. */
  end(kernelPid: number | undefined): void;
  /** It is on another computer (ADR-0108): it goes on while the connection is cut, and answers later. */
  readonly far?: {
    /** Since when it does not answer; nothing when it does. */
    readonly awaySince: string | undefined;
    /** What it waits for before it begins, as a place in a queue. */
    readonly waitsFor: string | undefined;
  };
}

/** Measured use of one cell. Today it is reported to the caller, not stored. */
export interface CellUsage {
  readonly wallSeconds: number;
  readonly cpuSeconds: number;
  readonly peakRssKb: number;
}

/** A kernel plus the one thing the interface does not need but a host does: shutting it down. */
export type DisposableKernel = Kernel & { dispose(): void; restart(): Promise<void> };

/** What a host asks for; the working directory is the host's to supply. */
export interface PythonKernelRequest {
  /**
   * The interpreter, or a function that names it each time a process starts (the default environment's,
   * which can change; `undefined` means there is none and the cell says so).
   */
  readonly python?: string | (() => string | undefined);
  /**
   * The kernel of the environment to start, by its folder in `share/jupyter/kernels`, named each time a process starts;
   * nothing is the interpreter's own ipykernel.
   */
  readonly kernelName?: () => string | undefined;
  readonly wallSeconds?: number;
  /** Stop the process after this many seconds without a cell. Default 1800 (ADR-0053). */
  readonly idleSeconds?: number;
  /**
   * The limits as they stand now (ADR-0053: the settings). Read when a cell starts and each time
   * the idle timer is armed, so a change takes effect without a restart; a field it leaves out
   * falls back to `wallSeconds` / `idleSeconds`, then the default. A running cell keeps its limit.
   */
  readonly limits?: () => { readonly wallSeconds?: number; readonly idleSeconds?: number };
}

export interface PythonKernelOptions extends PythonKernelRequest {
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly onCell?: (usage: CellUsage) => void;
  /** The process started, restarted or stopped, for whatever reason: `process()` says which. */
  readonly onProcess?: () => void;
  /** Starts the worker somewhere else than here; `python`, `cwd` and `env` are then not used. */
  readonly link?: (changed: () => void) => KernelLink;
  /** The worker script to run. For tests that point it elsewhere; a host never sets it. */
  readonly workerPath?: string;
  /** Ceiling on a worker's start before its first cell. Default 60 s; tests inject a small one. */
  readonly startupSeconds?: number;
}

export interface KernelAvailability {
  readonly ok: boolean;
  readonly reason?: string;
  /** The interpreter's version, as `3.12.4`, when it answered. */
  readonly version?: string;
}

const DEFAULT_WALL_SECONDS = 120;
const DEFAULT_IDLE_SECONDS = 1800;
/** A worker's own start (interpreter, imports) has its own ceiling; it is never charged to a cell. */
const STARTUP_SECONDS = 60;
/** Ceiling on the wait for a worker to answer an interrupt; it ends sooner when the worker answers or exits. */
const GRACE_MS = 10_000;
/** A single result line over this is refused rather than held in memory. */
const MAX_LINE_BYTES = 64 * 1024 * 1024;

const here = dirname(fileURLToPath(import.meta.url));

/** A program of ours in Python ships beside the module; the source tree is the fallback. */
const sidecar = (name: string): string => {
  const candidates = [join(here, name), join(here, "..", "src", name)];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error(`${name} is missing from this build`);
  return found;
};
export const kernelWorkerPath = (): string => sidecar("kernel_worker.py");
/** What keeps a worker on another computer (ADR-0108). */
export const kernelHostPath = (): string => sidecar("kernel_host.py");
/** What runs a notebook again in a package to deposit (ADR-0093): it goes with the environment. */
export const RUN_NOTEBOOK = "run_notebook.py";
export const runNotebookPath = (): string => sidecar(RUN_NOTEBOOK);

const pythonOf = (options: { python?: string | (() => string | undefined) }): string => {
  if (typeof options.python === "function") {
    const chosen = options.python();
    if (chosen === undefined) throw new Error("no environment: create one to run cells");
    return chosen;
  }
  return options.python ?? process.env.KINQUIRIA_PYTHON ?? "python3";
};

/** Whether a cell can run at all: the interpreter is required, figures are not. */
export function pythonKernelAvailability(options: { python?: string } = {}): KernelAvailability {
  const python = pythonOf(options);
  const probe = spawnSync(
    python,
    ["-I", "-B", "-c", "import platform; print(platform.python_version())"],
    {
      encoding: "utf8",
      timeout: 15000,
    },
  );
  if (probe.error !== undefined || probe.status !== 0)
    return { ok: false, reason: `no usable Python interpreter at ${python}` };
  if (!probe.stdout.startsWith("3")) return { ok: false, reason: `${python} is not Python 3` };
  // Cells run in a real ipykernel (ADR-0064): without it and jupyter_client there is no kernel to start.
  const bridge = spawnSync(python, ["-I", "-B", "-c", "import ipykernel, jupyter_client"], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (bridge.status !== 0)
    return {
      ok: false,
      version: probe.stdout.trim(),
      reason: `ipykernel (with jupyter_client) is not installed for ${python}: cells run in a real ipykernel, so the environment needs the package ipykernel`,
    };
  const figures = spawnSync(python, ["-I", "-B", "-c", "import matplotlib"], {
    encoding: "utf8",
    timeout: 30000,
  });
  if (figures.status !== 0)
    return {
      ok: true,
      version: probe.stdout.trim(),
      reason: "matplotlib is unavailable: figures will not be captured",
    };
  return { ok: true, version: probe.stdout.trim() };
}

/** One line the worker writes while a cell runs, or the line that ends it. */
interface WorkerLine {
  readonly id?: string | null;
  readonly event?: string;
  readonly done?: boolean;
  readonly output?: NbOutput;
  readonly wait?: boolean;
  readonly prompt?: string;
  readonly password?: boolean;
  readonly kernel_pid?: number | null;
  readonly execution_count?: number | null;
  readonly dropped?: { readonly stdout?: number; readonly stderr?: number };
  readonly cap_bytes?: number;
  /** What the cell opened, or null when the kernel could not say. */
  readonly files?: RunFiles | null;
  readonly error?: { readonly ename?: string; readonly evalue?: string } | string | null;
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

/** The kernel's process, from the line the worker writes while the kernel does not answer yet. */
const startingPid = (line: string): number | undefined => {
  if (!line.startsWith('{"starting"')) return undefined;
  try {
    const body = JSON.parse(line) as { starting?: unknown; kernel_pid?: unknown } | null;
    return body?.starting === true && typeof body.kernel_pid === "number"
      ? body.kernel_pid
      : undefined;
  } catch {
    return undefined;
  }
};

/** Lines arriving on a stream, in order, with no assumption about chunking. */
class Lines {
  private readonly queued: string[] = [];
  private readonly waiters: ((line: string) => void)[] = [];
  private readonly left = new Set<string>();
  private buffer = "";
  /** `starting` hears the number of a kernel that starts, and nobody else does: it can come before any answer. */
  constructor(
    stream: NodeJS.ReadableStream,
    private readonly starting: (kernelPid: number) => void,
  ) {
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
      const kernelPid = startingPid(line);
      if (kernelPid !== undefined) {
        this.starting(kernelPid);
        continue;
      }
      if (this.left.size > 0 && this.isLeft(line)) continue;
      const waiter = this.waiters.shift();
      if (waiter === undefined) this.queued.push(line);
      else waiter(line);
    }
  }
  private isLeft(line: string): boolean {
    try {
      return this.left.delete((JSON.parse(line) as { id?: string }).id ?? "");
    } catch {
      return false;
    }
  }
  /** Nobody waits any more for the one answer of this question, nor for the line that was going to be it. */
  leave(id: string): void {
    this.left.add(id);
    this.waiters.length = 0;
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
  private waiting = 0;
  async enter(): Promise<() => void> {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tail;
    this.waiting++;
    this.tail = previous.then(() => held);
    await previous;
    return () => {
      this.waiting--;
      release();
    };
  }
  /** The gate if nobody holds it or waits for it right now, else nothing: a question never queues behind a cell. */
  tryEnter(): (() => void) | undefined {
    if (this.waiting > 0) return undefined;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.waiting++;
    this.tail = this.tail.then(() => held);
    return () => {
      this.waiting--;
      release();
    };
  }
}

const DEFAULT_CAP_BYTES = 1024 * 1024;
/** A completion or a look at a variable that takes longer than this is not worth waiting for. */
const QUESTION_MS = 5000;
const FAR_QUESTION_MS = 20_000;

/** The line that says a stream was cut, appended after what the stream already showed (ADR-0044 §2). */
const droppedNote = (
  dropped: number,
  cap: number,
  name: "stdout" | "stderr",
  endedWithNewline: boolean,
): NbOutput => ({
  output_type: "stream",
  name,
  text: `${endedWithNewline ? "" : "\n"}[kernel: ${dropped} bytes of ${name} were dropped; the cap is ${cap} bytes per stream]\n`,
});

const STDERR_TAIL_BYTES = 8 * 1024;
/** Ceiling on the wait for the stderr pipe to drain after the process exits. */
const FLUSH_MS = 500;

interface Session {
  readonly child: KernelLink;
  readonly lines: Lines;
  /** Resolves once, when the process has exited (or never started). */
  readonly exited: Promise<string>;
  stderrTail: string;
  /** True once the worker's ready line has been read. */
  isReady: boolean;
  /** The ipykernel process the worker bridges to: it leads its own session, so a group kill of the worker misses it. */
  kernelPid: number | undefined;
  /** Resolves with the first line the worker wrote after its kernel started: its ready line, or something unexpected. */
  readonly firstLine: Promise<string>;
}

/** Ask the worker to interrupt its cell. It is said in a line, not with a signal: Windows has none that a program can answer. */
const interrupt = (child: KernelLink): void => {
  child.stdin.write(`${JSON.stringify({ op: "interrupt" })}\n`);
};

export function createPythonKernel(options: PythonKernelOptions): DisposableKernel {
  const wallLimit = (): number =>
    options.limits?.().wallSeconds ?? options.wallSeconds ?? DEFAULT_WALL_SECONDS;
  const idleLimitMs = (): number =>
    (options.limits?.().idleSeconds ?? options.idleSeconds ?? DEFAULT_IDLE_SECONDS) * 1000;
  const gate = new Gate();
  let session: Session | undefined;
  let idle: NodeJS.Timeout | undefined;
  /** When the namespace the cells share began, and why there is none after a stop that somebody should hear about. */
  let startedAt: string | undefined;
  let stopped: KernelProcess["stopped"];
  /** A process has been ready at least once. */
  let ran = false;
  /** What the worker said of its Python: its version, or the package it lacks. */
  let version: string | undefined;
  let missing: string | undefined;

  const disarm = (): void => {
    if (idle !== undefined) clearTimeout(idle);
    idle = undefined;
  };

  const stop = (): void => {
    disarm();
    const current = session;
    session = undefined;
    startedAt = undefined;
    if (current !== undefined) {
      current.child.end(current.kernelPid);
      options.onProcess?.();
    }
  };

  /** Nobody used it for the time the person set (ADR-0053 decision 1): it stops, and the notebook says so. */
  const stopIdle = (): void => {
    stopped = { why: "idle", afterSeconds: idleLimitMs() / 1000 };
    stop();
  };

  /** An idle process is a resource nobody is using: it goes away, and the next cell starts a new one. */
  const arm = (): void => {
    disarm();
    const idleMs = idleLimitMs();
    if (session === undefined || idleMs <= 0 || idleMs === Number.POSITIVE_INFINITY) return;
    idle = setTimeout(stopIdle, idleMs);
    idle.unref();
  };

  const startHere = (): KernelLink => {
    const path = options.workerPath ?? kernelWorkerPath();
    if (!existsSync(path)) throw new Error(`the kernel worker script is missing: ${path}`);
    // The interpreter is named each time a process starts: the default environment can change between two.
    const python = pythonOf(options);
    const kernel = options.kernelName?.();
    const child = spawn(
      python,
      ["-I", "-B", "-u", path, ...(kernel === undefined ? [] : ["--kernel", kernel])],
      {
        cwd: options.cwd,
        stdio: ["pipe", "pipe", "pipe"],
        ...OWN_GROUP,
        env: {
          // The environment's own programs first, as when it is activated: R's kernel is started by name, and so is `!pip`.
          PATH: [
            ...(isAbsolute(python) ? [dirname(python)] : []),
            process.env.PATH ?? "/usr/bin:/bin",
          ].join(delimiter),
          LANG: "C.UTF-8",
          LC_ALL: "C.UTF-8",
          PYTHONNOUSERSITE: "1",
          PYTHONIOENCODING: "utf-8",
          // No MPLBACKEND: ipykernel picks matplotlib's inline backend itself, so figures arrive as display_data.
          ...options.env,
        },
      },
    );
    child.stdin.on("error", () => undefined);
    return Object.assign(child, {
      end(kernelPid: number | undefined) {
        endTree(child.pid);
        // The kernel leads a session of its own (jupyter_client does that), apart from the worker.
        endTree(kernelPid);
      },
    });
  };

  const start = (): Session => {
    if (session !== undefined) return session;
    const child = options.link?.(() => options.onProcess?.()) ?? startHere();
    let finish: (how: string) => void = () => undefined;
    const exited = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const lines = new Lines(child.stdout, (pid) => {
      started.kernelPid = pid;
    });
    const started: Session = {
      child,
      lines,
      exited,
      stderrTail: "",
      isReady: false,
      kernelPid: undefined,
      firstLine: lines.next(),
    };
    child.once("exit", (code, signal) => {
      // Whatever the worker left running goes with it (its kernel too, when it did not leave cleanly);
      // and only the current process clears state.
      child.end(signal !== null || code !== 0 ? started.kernelPid : undefined);
      if (session === started) {
        session = undefined;
        startedAt = undefined;
        disarm();
        options.onProcess?.();
      }
      finish(signal !== null ? `signal ${signal}` : `code ${code}`);
    });
    child.once("error", (error) => {
      started.stderrTail += `${error.message}\n`;
      if (session === started) session = undefined;
      finish("a failure to start");
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      started.stderrTail = (started.stderrTail + chunk).slice(-STDERR_TAIL_BYTES);
    });
    session = started;
    stopped = undefined;
    missing = undefined;
    return started;
  };

  const trace = (current: Session): string => {
    const tail = current.stderrTail.trim();
    return tail === "" ? "" : `\n${tail}`;
  };

  /** Resolves when the stream has ended or closed, or after FLUSH_MS at most. */
  const drained = (stream: NodeJS.ReadableStream & { readonly destroyed?: boolean }) =>
    new Promise<void>((resolve) => {
      if (stream.destroyed === true || (stream as { readableEnded?: boolean }).readableEnded) {
        resolve();
        return;
      }
      const timer = setTimeout(done, FLUSH_MS);
      function done(): void {
        clearTimeout(timer);
        stream.removeListener("end", done);
        stream.removeListener("close", done);
        resolve();
      }
      stream.once("end", done);
      stream.once("close", done);
    });

  type Outcome =
    | { kind: "line"; line: string }
    | { kind: "timeout" }
    | { kind: "aborted" }
    | { kind: "exited"; how: string };

  const readyOf = (
    line: string,
  ): { kernelPid?: number; python?: string; fatal?: string; missing?: string } | undefined => {
    try {
      const body = JSON.parse(line) as {
        ready?: unknown;
        fatal?: unknown;
        missing?: unknown;
        python?: unknown;
        kernel_pid?: unknown;
      } | null;
      if (typeof body?.fatal === "string")
        return {
          fatal: body.fatal,
          ...(typeof body.missing === "string" ? { missing: body.missing } : {}),
        };
      if (body?.ready !== true) return undefined;
      return {
        ...(typeof body.kernel_pid === "number" ? { kernelPid: body.kernel_pid } : {}),
        ...(typeof body.python === "string" ? { python: body.python } : {}),
      };
    } catch {
      return undefined;
    }
  };

  /** Waits for a new worker to say it is ready; undefined means it is, otherwise the cell's answer. */
  const awaitReady = async (
    current: Session,
    signal: AbortSignal,
  ): Promise<NbOutput[] | undefined> => {
    if (current.isReady) return undefined;
    const startupMs = (options.startupSeconds ?? STARTUP_SECONDS) * 1000;
    let timer: NodeJS.Timeout | undefined;
    let onAbort: (() => void) | undefined;
    const outcome = await new Promise<Outcome>((resolve) => {
      // On another computer it may wait in a queue, and loads what it needs from a slow disk: its own start says when it failed.
      if (current.child.far === undefined)
        timer = setTimeout(() => resolve({ kind: "timeout" }), startupMs);
      onAbort = () => resolve({ kind: "aborted" });
      signal.addEventListener("abort", onAbort, { once: true });
      void current.firstLine.then((line) => resolve({ kind: "line", line }));
      void current.exited.then((how) => resolve({ kind: "exited", how }));
    });
    if (timer !== undefined) clearTimeout(timer);
    if (onAbort !== undefined) signal.removeEventListener("abort", onAbort);
    const ready = outcome.kind === "line" ? readyOf(outcome.line) : undefined;
    if (ready?.fatal !== undefined) {
      // The worker refuses to start (ipykernel missing, say) and says why; nothing falls back to another executor.
      missing = ready.missing;
      stop();
      options.onProcess?.();
      return [errorOutput("KernelError", ready.fatal, [])];
    }
    if (ready !== undefined) {
      current.isReady = true;
      ran = true;
      version = ready.python;
      current.kernelPid = ready.kernelPid;
      startedAt = new Date().toISOString();
      options.onProcess?.();
      return undefined;
    }
    if (outcome.kind === "exited") {
      await drained(current.child.stderr);
      if (session === current) session = undefined;
      return [
        errorOutput(
          "KernelError",
          `the kernel process exited (${outcome.how})${trace(current)}`,
          [],
        ),
      ];
    }
    const failure =
      outcome.kind === "timeout"
        ? `the kernel did not start in ${startupMs / 1000} s${trace(current)}`
        : outcome.kind === "line"
          ? `the kernel did not start correctly${trace(current)}`
          : undefined;
    stop();
    return failure === undefined ? [] : [errorOutput("KernelError", failure, [])];
  };

  let last: RunReport | undefined;
  const report = (line: WorkerLine): void => {
    const usage = line.usage;
    if (usage === undefined) return;
    last = {
      ...(typeof line.execution_count === "number" ? { executionCount: line.execution_count } : {}),
      wallSeconds: Number(usage.wall_s ?? 0),
      cpuSeconds: Number(usage.cpu_s ?? 0),
      peakRssKb: Number(usage.peak_rss_kb ?? 0),
      ...(line.files === undefined || line.files === null ? {} : { files: line.files }),
    };
    options.onCell?.({
      wallSeconds: last.wallSeconds,
      cpuSeconds: last.cpuSeconds,
      peakRssKb: last.peakRssKb,
    });
  };

  const unreadable = (what: string): NbOutput[] => [errorOutput("KernelError", what, [])];

  /**
   * Who asked for a cell stopped listening before its end, as a run that is cancelled does: what the worker still has to say of
   * it is read here, or the next cell would take it for its own and the kernel, with its names, would be lost.
   */
  const settle = async (current: Session, id: string): Promise<void> => {
    interrupt(current.child);
    const end = Date.now() + GRACE_MS;
    const exited = current.exited.then(() => undefined);
    while (session === current) {
      let timer: NodeJS.Timeout | undefined;
      const text = await Promise.race([
        current.lines.next(),
        exited,
        new Promise<undefined>((resolve) => {
          timer = setTimeout(() => resolve(undefined), Math.max(0, end - Date.now()));
        }),
      ]);
      clearTimeout(timer);
      let line: WorkerLine | undefined;
      try {
        line = text === undefined ? undefined : (JSON.parse(text) as WorkerLine);
      } catch {
        line = undefined;
      }
      // It did not end in time, or is not speaking as it should.
      if (line === undefined || line.id !== id) return stop();
      if (line.event === "input_request")
        current.child.stdin.write(`${JSON.stringify({ op: "input_reply", value: "" })}\n`);
      else if (line.event === undefined) return;
    }
  };

  /**
   * One cell. Outputs are yielded as the worker relays them, so a long cell shows what it has printed so far;
   * the run ends with the worker's `done` line. Interrupt (cancel, or the wall limit) keeps the namespace.
   */
  async function* cell(
    source: string,
    signal: AbortSignal,
    hooks: RunHooks | undefined,
  ): AsyncGenerator<NbOutput> {
    last = undefined;
    if (signal.aborted) return;
    let current: Session;
    try {
      if (session === undefined && hooks?.onlyIfRunning !== undefined)
        throw new Error(hooks.onlyIfRunning);
      current = start();
    } catch (error) {
      yield errorOutput("KernelError", error instanceof Error ? error.message : String(error), []);
      return;
    }
    const id = randomUUID();
    const wallSeconds = wallLimit();
    const graceMs = hooks?.limit?.graceMs ?? GRACE_MS;
    // A running cell is not idle: the timer is off until it ends.
    disarm();
    /** The worker has the cell and has not said that it ended. */
    let open = false;
    try {
      const notReady = await awaitReady(current, signal);
      if (notReady !== undefined) {
        yield* notReady;
        return;
      }
      // Its time ended while the process was starting: there is nothing to interrupt, and the code never begins.
      if (hooks?.limit?.over.aborted === true) return;
      current.child.stdin.write(
        `${JSON.stringify({ id, code: source, ...(hooks?.script === undefined ? {} : { script: hooks.script }) })}\n`,
      );

      open = true;
      // A single pending read: a line is never asked for twice, so none is lost to an abandoned wait.
      let pending: Promise<string> | undefined;
      const deadline = Date.now() + wallSeconds * 1000;
      const limited = hooks?.limit?.over;
      const over =
        limited === undefined
          ? undefined
          : new Promise<"timeout">((resolve) => {
              limited.addEventListener("abort", () => resolve("timeout"), { once: true });
            });
      /** The end of the time the code has, and what stops waiting for it. */
      const timeOver = (): { readonly at: Promise<"timeout">; clear(): void } => {
        if (over !== undefined) return { at: over, clear: () => undefined };
        let timer: NodeJS.Timeout | undefined;
        const at = new Promise<"timeout">((resolve) => {
          timer = setTimeout(() => resolve("timeout"), Math.max(0, deadline - Date.now()));
        });
        return { at, clear: () => clearTimeout(timer) };
      };
      let interrupted: "abort" | "timeout" | undefined;
      let graceEnd = 0;
      const aborted = new Promise<"aborted">((resolve) => {
        if (signal.aborted) resolve("aborted");
        else signal.addEventListener("abort", () => resolve("aborted"), { once: true });
      });
      const exited = current.exited.then((how) => ({ exited: how }));
      const ended = aborted;
      const tail = { stdout: true, stderr: true };

      for (;;) {
        pending ??= current.lines.next();
        const waits: Promise<unknown>[] = [pending.then((line) => ({ line })), exited];
        let timer: NodeJS.Timeout | undefined;
        const limit = timeOver();
        if (interrupted === undefined) {
          waits.push(ended, limit.at);
        } else {
          waits.push(
            new Promise<"grace">((resolve) => {
              timer = setTimeout(() => resolve("grace"), Math.max(0, graceEnd - Date.now()));
            }),
          );
        }
        const outcome = (await Promise.race(waits)) as
          | { line: string }
          | { exited: string }
          | "aborted"
          | "timeout"
          | "grace";
        if (timer !== undefined) clearTimeout(timer);
        limit.clear();

        if (outcome === "aborted" || outcome === "timeout") {
          interrupted = outcome === "aborted" ? "abort" : "timeout";
          graceEnd = Date.now() + graceMs;
          interrupt(current.child);
          continue;
        }
        if (outcome === "grace") {
          // The kernel did not answer the interrupt: this process is not trusted with another cell.
          stop();
          if (interrupted === "timeout" && over === undefined)
            yield errorOutput("TimeoutError", `cell exceeded ${wallSeconds} s`, []);
          return;
        }
        if ("exited" in outcome) {
          // The last stderr bytes may still be in the pipe when the exit is announced.
          await drained(current.child.stderr);
          if (session === current) session = undefined;
          yield errorOutput(
            "KernelError",
            `the kernel process exited (${outcome.exited})${trace(current)}`,
            [],
          );
          return;
        }

        // A line.
        pending = undefined;
        if (Buffer.byteLength(outcome.line, "utf8") > MAX_LINE_BYTES) {
          stop();
          yield* unreadable("the kernel returned an oversized result");
          return;
        }
        let line: WorkerLine;
        try {
          line = JSON.parse(outcome.line) as WorkerLine;
        } catch {
          stop();
          yield* unreadable("the kernel returned an unreadable result");
          return;
        }
        if (typeof line !== "object" || line === null) {
          stop();
          yield* unreadable("the kernel returned an unreadable result");
          return;
        }
        if (line.id !== undefined && line.id !== id) {
          // A stray line means this process can no longer be trusted to answer in order.
          stop();
          yield* unreadable("the kernel answered a different cell");
          return;
        }
        if (typeof line.kernel_pid === "number") current.kernelPid = line.kernel_pid;
        if (line.event === undefined) open = false;

        if (line.event === "output" && line.output !== undefined) {
          // A cell cut short by the wall limit shows the limit, not the interrupt it was stopped with.
          if (interrupted === "timeout" && line.output.output_type === "error") continue;
          if (line.output.output_type === "error" && line.output.ename === "KernelError") {
            // The kernel process itself died: what it wrote to stderr on the way out explains it.
            await new Promise((resolve) => setTimeout(resolve, 200));
            yield errorOutput("KernelError", `${line.output.evalue}${trace(current)}`, []);
            continue;
          }
          if (line.output.output_type === "stream") {
            const name = line.output.name === "stderr" ? "stderr" : "stdout";
            const text = Array.isArray(line.output.text)
              ? line.output.text.join("")
              : String(line.output.text);
            if (text !== "") tail[name] = text.endsWith("\n");
          }
          yield line.output;
          continue;
        }
        if (line.event === "clear") {
          hooks?.clear?.(line.wait === true);
          continue;
        }
        if (line.event === "input_request") {
          let answer = "";
          if (hooks?.input !== undefined && interrupted === undefined) {
            // The wall limit still holds while the cell waits: a prompt nobody answers cannot keep the kernel forever.
            const limit = timeOver();
            const reply = await Promise.race([
              hooks.input(String(line.prompt ?? ""), line.password === true).then(
                (value) => ({ value }),
                () => ({ value: "" }),
              ),
              aborted,
              exited,
              limit.at,
            ]);
            limit.clear();
            if (typeof reply === "string") {
              interrupted = reply === "aborted" ? "abort" : "timeout";
              graceEnd = Date.now() + graceMs;
              interrupt(current.child);
              continue;
            }
            if (!("value" in reply)) continue; // the process exited: the next turn reports it
            answer = reply.value;
          }
          current.child.stdin.write(`${JSON.stringify({ op: "input_reply", value: answer })}\n`);
          continue;
        }
        if (line.event !== undefined) continue; // status, and anything a newer worker adds

        if (line.done === true) {
          const cap = typeof line.cap_bytes === "number" ? line.cap_bytes : DEFAULT_CAP_BYTES;
          for (const name of ["stdout", "stderr"] as const) {
            const lost = Number(line.dropped?.[name] ?? 0);
            if (lost > 0) yield droppedNote(lost, cap, name, tail[name]);
          }
          if (interrupted === "timeout" && over === undefined)
            yield errorOutput("TimeoutError", `cell exceeded ${wallSeconds} s`, []);
          report(line);
          return;
        }
        // Anything else is the worker refusing the request.
        const refusal =
          typeof line.error === "object" && line.error !== null ? line.error : undefined;
        yield errorOutput(
          refusal?.ename ?? "KernelError",
          refusal?.evalue ?? "the kernel returned an unreadable result",
          [],
        );
        return;
      }
    } finally {
      if (open && session === current) await settle(current, id);
      if (session === current) arm();
    }
  }

  type Answered =
    | { readonly state: "busy" | "none" }
    | { readonly state: "ok"; readonly body: Record<string, unknown> };
  let lastQuestion: Promise<unknown> = Promise.resolve();

  /**
   * One question to the worker (completions, the variables, a look at one): answered only when no cell holds the
   * kernel, never queued behind one. It does wait for another question: Tab, right after a name is typed, comes while the
   * names for what was typed are still being asked. `start` makes the process if there is none, for completions; the variables of
   * a kernel that never ran have nothing to say and do not start it.
   */
  function ask(payload: Record<string, unknown>, mayStart: boolean): Promise<Answered> {
    const answer = lastQuestion.then(() => question(payload, mayStart));
    lastQuestion = answer.catch(() => undefined);
    return answer;
  }

  async function question(payload: Record<string, unknown>, mayStart: boolean): Promise<Answered> {
    const release = gate.tryEnter();
    if (release === undefined) return { state: "busy" };
    disarm();
    try {
      if (session === undefined && !mayStart) return { state: "none" };
      let current: Session;
      try {
        current = start();
      } catch {
        return { state: "none" };
      }
      const notReady = await awaitReady(current, new AbortController().signal);
      if (notReady !== undefined) return { state: "none" };
      const id = randomUUID();
      current.child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      const { far } = current.child;
      const answered = await Promise.race([
        current.lines.next(),
        current.exited.then(() => undefined),
        new Promise<undefined>((resolve) => {
          const timer = setTimeout(
            () => resolve(undefined),
            far === undefined ? QUESTION_MS : FAR_QUESTION_MS,
          );
          timer.unref();
        }),
      ]);
      if (answered === undefined && far !== undefined) {
        // The connection was slow or was cut: the answer comes later, and is nobody's.
        current.lines.leave(id);
        return { state: "none" };
      }
      if (answered === undefined) {
        // A worker that does not answer in time is not trusted with the next cell.
        stop();
        return { state: "none" };
      }
      try {
        const body = JSON.parse(answered) as Record<string, unknown>;
        return body.id === id ? { state: "ok", body } : { state: "none" };
      } catch {
        return { state: "none" };
      }
    } finally {
      release();
      if (session !== undefined) arm();
    }
  }

  /** On another computer a start can be a job of a queue: only what is run asks for one, and not what is typed. */
  const writingStarts = options.link === undefined;

  const complete = async (source: string, cursor: number): Promise<CompleteAnswer> => {
    const answer = await ask({ op: "complete", code: source, pos: cursor }, writingStarts);
    if (answer.state !== "ok")
      return { completions: [], from: cursor, ...(answer.state === "busy" ? { busy: true } : {}) };
    const body = answer.body as { completions?: Completion[]; from?: number };
    return {
      completions: Array.isArray(body.completions) ? body.completions : [],
      from: typeof body.from === "number" ? body.from : cursor,
    };
  };

  /** What a name at the cursor is, as Jupyter's Shift+Tab says it: the kernel's own inspection, with no code run. */
  const help = async (source: string, cursor: number): Promise<HelpAnswer> => {
    const answer = await ask({ op: "help", code: source, pos: cursor }, writingStarts);
    if (answer.state !== "ok")
      return { found: false, ...(answer.state === "busy" ? { busy: true } : {}) };
    const text = answer.body.text;
    return typeof text === "string" && text !== "" ? { found: true, text } : { found: false };
  };

  const variables = async (): Promise<VariablesAnswer> => {
    const answer = await ask({ op: "variables" }, false);
    if (!("body" in answer))
      return answer.state === "busy"
        ? { running: true, busy: true, variables: [] }
        : { running: false, variables: [] };
    const body = answer.body as { variables?: VariableRow[] };
    return { running: true, variables: Array.isArray(body.variables) ? body.variables : [] };
  };

  const inspect = async (name: string): Promise<VariableDetail | undefined> => {
    const answer = await ask({ op: "inspect", name }, false);
    if (!("body" in answer)) return undefined;
    if ("error" in answer.body) return undefined;
    return answer.body as unknown as VariableDetail;
  };

  async function* run(
    source: string,
    signal: AbortSignal,
    hooks?: RunHooks,
  ): AsyncIterable<NbOutput> {
    const release = await gate.enter();
    try {
      yield* cell(source, signal, hooks);
    } finally {
      release();
    }
  }

  /**
   * restart_kernel (ADR-0053): the namespace is lost and the next cell starts fresh. It waits its turn behind a cell
   * that is being interrupted; a worker that does not answer is stopped and the next cell starts a new one.
   */
  async function restart(): Promise<void> {
    const release = await gate.enter();
    disarm();
    try {
      const current = session;
      if (current === undefined || !current.isReady) {
        stop();
        return;
      }
      const id = randomUUID();
      current.child.stdin.write(`${JSON.stringify({ id, op: "restart" })}\n`);
      const answered = await Promise.race([
        current.lines.next(),
        current.exited.then(() => undefined),
        new Promise<undefined>((resolve) => {
          const timer = setTimeout(() => resolve(undefined), GRACE_MS * 3);
          timer.unref();
        }),
      ]);
      let restarted = false;
      try {
        const body =
          answered === undefined ? undefined : (JSON.parse(answered) as Record<string, unknown>);
        restarted = body?.id === id && body.restarted === true;
        if (restarted && typeof body?.kernel_pid === "number") current.kernelPid = body.kernel_pid;
      } catch {
        restarted = false;
      }
      if (restarted) {
        startedAt = new Date().toISOString();
        options.onProcess?.();
      } else stop();
    } finally {
      release();
      if (session !== undefined) arm();
    }
  }

  return {
    language: "python",
    run,
    lastRun: () => last,
    restart,
    complete,
    help,
    variables,
    inspect,
    process: () => ({
      running: session?.isReady === true,
      ...(startedAt === undefined ? {} : { startedAt }),
      ...(stopped === undefined ? {} : { stopped }),
      ...(session?.child.far?.waitsFor === undefined
        ? {}
        : { waitsFor: session.child.far.waitsFor }),
      ...(session?.child.far?.awaySince === undefined
        ? {}
        : { awaySince: session.child.far.awaySince }),
      ...(version === undefined ? {} : { python: version }),
      ...(missing === undefined ? {} : { missing }),
      ...(ran && session === undefined ? { ended: true } : {}),
    }),
    shutdown() {
      stopped = undefined;
      const had = session !== undefined;
      stop();
      return had;
    },
    dispose: stop,
  };
}

/** One local Python kernel per notebook path, made on first use; each stops itself when idle. */
export function createPythonKernelHost(
  options: Omit<PythonKernelOptions, "onProcess" | "kernelName"> & {
    readonly onProcess?: (path: string) => void;
    /** The kernel each notebook runs in. */
    readonly kernelName?: (path: string) => string | undefined;
  },
): KernelHost {
  /** `named` is what its notebook is called now. */
  const made = new Map<string, { readonly kernel: DisposableKernel; named: string }>();
  return {
    /** Stops the notebook's process, so its next cell starts a fresh namespace; false when it never had a kernel. */
    restart(path) {
      const kernel = made.get(path)?.kernel;
      if (kernel === undefined) return false;
      void kernel.restart().catch(() => kernel.dispose());
      return true;
    },
    language: "python",
    kernelFor(path) {
      const before = made.get(path);
      if (before !== undefined) return before.kernel;
      const { onProcess, kernelName, ...rest } = options;
      const one: { readonly kernel: DisposableKernel; named: string } = {
        named: path,
        kernel: createPythonKernel({
          ...rest,
          ...(kernelName === undefined ? {} : { kernelName: () => kernelName(one.named) }),
          ...(onProcess === undefined ? {} : { onProcess: () => onProcess(one.named) }),
        }),
      };
      made.set(path, one);
      return one.kernel;
    },
    moved(after) {
      rekey(made, after);
      for (const [path, one] of made) one.named = path;
    },
    dispose() {
      for (const { kernel } of made.values()) kernel.dispose();
      made.clear();
    },
  };
}

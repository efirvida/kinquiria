/**
 * The kernels a project's work runs in, and the runs going on in them: what a notebook's cells and a console of
 * scripts share (ADR-0044, ADR-0073 decision 5). A session is one kernel under a name: a notebook's own path, or a
 * console's id. Who asks for a run says where its outputs go; nothing here knows a cell, a file or a view.
 */
import { randomUUID } from "node:crypto";
import { refusal } from "./errors.js";
import { type NbOutput, validateOutput } from "./ipynb.js";
import { PYTHON, type WantedKernel } from "./kernelspecs.js";
import type { Methods } from "./methods.js";
import type {
  Kernel,
  KernelDescription,
  KernelGate,
  KernelHost,
  RunHooks,
  RunReport,
  RunStatus,
} from "./notebook.js";

export const NO_KERNEL_REASON = "no managed environment or Jupyter server in this build";

export interface KernelSessionsOptions {
  /** One kernel for every session (tests, injection). Wins over `kernels`. */
  readonly kernel?: Kernel;
  /** A kernel per session, made on its first run and disposed by `close`. */
  readonly kernels?: KernelHost;
  /** Why there is no kernel, when the answer is not simply "this build has none" (ADR-0044). */
  readonly kernelUnavailableReason?: string;
  /** What the host kernel is, for the Kernel card: said as it is, never guessed (ADR-0043). */
  readonly kernelDescription?: KernelDescription;
  /**
   * Asked each time a kernel is asked about or run: it can be unavailable now and available later (the default
   * environment is created, changed or removed). A reason refuses the run with it; the description is what the
   * Kernel card says. `wanted` is what the session asks to run in: the environment can have no kernel for it.
   */
  readonly kernelGate?: (wanted: WantedKernel) => KernelGate;
  /** After how long without use a kernel stops, as the settings say now (ADR-0053). */
  readonly idleSeconds?: () => number | undefined;
}

/** Where what a run makes goes, in order: its outputs, what clears them, a question for the person, and its end. */
export interface RunSink {
  output(output: NbOutput): void;
  clear?(wait: boolean): void;
  inputRequested?(prompt: string, password: boolean): void;
  done(status: RunStatus, report: RunReport | undefined): void;
}

/** What is kept by the path of a notebook, under the names its files have now. */
export function rekey<Kept>(kept: Map<string, Kept>, after: (path: string) => string): void {
  for (const [path, value] of [...kept]) {
    const now = after(path);
    if (now === path) continue;
    kept.delete(path);
    kept.set(now, value);
  }
}

export type KernelInfo = Methods["notebook.read"]["result"]["kernel"];

export function createKernelSessions(options: KernelSessionsOptions) {
  const { kernel, kernels } = options;
  const language = kernel?.language ?? kernels?.language;
  const made = new Map<string, Kernel>();
  const kernelOf = (session: string): Kernel | undefined => {
    if (kernel !== undefined) return kernel;
    if (kernels === undefined) return undefined;
    let mine = made.get(session);
    if (mine === undefined) {
      mine = kernels.kernelFor(session);
      made.set(session, mine);
    }
    return mine;
  };
  /** The session's kernel if it has one: asking does not make it. */
  const existing = (session: string): Kernel | undefined => kernel ?? made.get(session);

  /** What each session runs in: a notebook's own kernel and language. A console, and one nobody has read yet, is Python's. */
  const asks = new Map<string, WantedKernel>();
  const wantedBy = (session: string | undefined): WantedKernel =>
    (session === undefined ? undefined : asks.get(session)) ?? PYTHON;
  const want = (session: string, wanted: WantedKernel): void => void asks.set(session, wanted);

  /** What the running kernels were started in: the default environment can change under a kernel that goes on. */
  const startedIn = new Map<string, KernelDescription>();
  /** A kernel started, restarted or stopped: what the process runs in is what the gate says at its start. */
  function noteProcess(session: string): void {
    const running = kernelOf(session)?.process?.().running === true;
    const described = options.kernelGate?.(wantedBy(session)).description;
    if (!running) startedIn.delete(session);
    else if (!startedIn.has(session) && described !== undefined) startedIn.set(session, described);
  }

  /** What the Kernel card says now: the gate is asked each time, so a new environment shows at once. */
  function info(session?: string): KernelInfo {
    if (language === undefined)
      return { available: false, reason: options.kernelUnavailableReason ?? NO_KERNEL_REASON };
    const gate = options.kernelGate?.(wantedBy(session));
    if (gate?.reason !== undefined)
      return {
        available: false,
        reason: gate.reason,
        ...(gate.needsEnvironment === true ? { needsEnvironment: true } : {}),
        ...(gate.missingLanguage === undefined ? {} : { missingLanguage: gate.missingLanguage }),
        ...(gate.asksFirst === true ? { asksFirst: true } : {}),
        ...(gate.description === undefined ? {} : gate.description),
      };
    const process = session === undefined ? undefined : existing(session)?.process?.();
    const idleSeconds = options.idleSeconds?.();
    return {
      available: true,
      language,
      ...((session === undefined ? undefined : startedIn.get(session)) ??
        gate?.description ??
        options.kernelDescription ??
        {}),
      // Where JupyterLab would open is the environment chosen now, not the one a running kernel was started in.
      ...(gate?.description?.jupyterLab === undefined
        ? {}
        : { jupyterLab: gate.description.jupyterLab }),
      // A host that keeps kernels and has none for this session has no process: that is known, not guessed.
      ...(process === undefined
        ? kernels === undefined || kernel !== undefined
          ? {}
          : { running: false }
        : {
            running: process.running,
            ...(process.ended === true ? { ended: true } : {}),
            ...(process.startedAt === undefined ? {} : { startedAt: process.startedAt }),
            ...(process.waitsFor === undefined ? {} : { waitsFor: process.waitsFor }),
            ...(process.awaySince === undefined ? {} : { awaySince: process.awaySince }),
            ...(process.missing === undefined ? {} : { missingPackage: process.missing }),
            ...(process.python === undefined ? {} : { python: process.python }),
            ...(process.stopped === undefined
              ? {}
              : { stoppedAfterSeconds: process.stopped.afterSeconds }),
          }),
      ...(idleSeconds === undefined ? {} : { idleSeconds }),
    };
  }

  const runs = new Map<string, { readonly controller: AbortController; session: string }>();
  /** A run that waits for the person's answer to `input()`; cancelling the run leaves the wait behind. */
  const inputs = new Map<string, (value: string) => void>();

  /** Pass the kernel's outputs on, in order, until it ends, fails, is cancelled or says something invalid. */
  async function execute(
    runId: string,
    source: string,
    active: Kernel,
    controller: AbortController,
    sink: RunSink,
    of: Pick<RunHooks, "script" | "limit" | "onlyIfRunning">,
  ): Promise<void> {
    const { signal } = controller;
    let status: RunStatus = "ok";
    let iterator: AsyncIterator<NbOutput> | undefined;
    try {
      // The caller learns the run id before the first event.
      await new Promise((resolve) => setImmediate(resolve));
      const aborted = new Promise<"aborted">((resolve) => {
        signal.addEventListener("abort", () => resolve("aborted"), { once: true });
      });
      const hooks: RunHooks = {
        clear: (wait) => sink.clear?.(wait),
        input: (prompt, password) =>
          new Promise<string>((resolve) => {
            inputs.set(runId, resolve);
            sink.inputRequested?.(prompt, password);
          }),
        ...of,
      };
      iterator = active.run(source, signal, hooks)[Symbol.asyncIterator]();
      for (;;) {
        if (signal.aborted) {
          status = "cancelled";
          break;
        }
        // A kernel that ignores the signal cannot hold a cancelled run open.
        const pending = iterator.next();
        pending.catch(() => undefined);
        const next = await Promise.race([pending, aborted]);
        if (next === "aborted") {
          status = "cancelled";
          break;
        }
        if (next.done) break;
        if (validateOutput(next.value).length > 0) {
          status = "error";
          break;
        }
        sink.output(next.value);
        if (next.value.output_type === "error") status = "error";
      }
    } catch {
      // What the kernel threw can hold paths or code: only the fact leaves.
      status = signal.aborted ? "cancelled" : "error";
    } finally {
      runs.delete(runId);
      inputs.delete(runId);
      void Promise.resolve(iterator?.return?.()).catch(() => undefined);
      // A cancelled run has no count to keep; a finished or failed one has.
      sink.done(status, status === "cancelled" ? undefined : active.lastRun?.());
    }
  }

  /** Runs `source` in the session's kernel, after what already waits there; `of.script` says it is a file's code, and `of.limit` that it is a job. */
  function start(
    session: string,
    source: string,
    sink: RunSink,
    of: Pick<RunHooks, "script" | "limit" | "onlyIfRunning"> = {},
  ): string {
    const active = kernelOf(session);
    if (active === undefined)
      throw refusal("rejected", "no managed environment or Jupyter server in this build");
    const runId = randomUUID();
    const controller = new AbortController();
    runs.set(runId, { controller, session });
    void execute(runId, source, active, controller, sink, of);
    return runId;
  }

  function cancel(runId: string): void {
    const entry = runs.get(runId);
    if (entry === undefined) throw refusal("not_found", "no such run");
    entry.controller.abort();
  }

  /** The person's answer to the `input()` a run is waiting on. */
  function input(runId: string, value: string): void {
    const waiting = inputs.get(runId);
    if (waiting === undefined) throw refusal("not_found", "the run is not waiting for input");
    inputs.delete(runId);
    waiting(value);
  }

  const abortRuns = (session: string): void => {
    for (const entry of runs.values()) if (entry.session === session) entry.controller.abort();
  };

  /** Cancel the session's runs and start its kernel again: the namespace is lost, the next run starts fresh. */
  function restart(session: string): { restarted: boolean } {
    abortRuns(session);
    return { restarted: kernels?.restart?.(session) ?? false };
  }

  /** Cancel the session's runs and stop its process: the memory is free, and the next run starts a new kernel. */
  function shutdown(session: string): { stopped: boolean } {
    abortRuns(session);
    return { stopped: existing(session)?.shutdown?.() ?? false };
  }

  /** What can follow the cursor: the kernel's answer, empty when there is no kernel or it is busy. */
  async function complete(
    session: string,
    source: string,
    cursor: number,
  ): Promise<Methods["notebook.complete"]["result"]> {
    const active = info(session).available ? kernelOf(session) : undefined;
    if (active?.complete === undefined) return { completions: [], from: cursor };
    const answer = await active.complete(source, cursor);
    return {
      completions: answer.completions.map((c) => ({
        name: c.name,
        kind: c.kind,
        detail: c.detail,
      })),
      from: answer.from,
      ...(answer.busy === true ? { busy: true } : {}),
    };
  }

  /** What the name at the cursor is: the kernel's answer, nothing when there is no kernel or it is busy. */
  async function help(
    session: string,
    source: string,
    cursor: number,
  ): Promise<Methods["notebook.help"]["result"]> {
    const active = info(session).available ? kernelOf(session) : undefined;
    const answer = await active?.help?.(source, cursor);
    return {
      found: answer?.found ?? false,
      ...(answer?.text === undefined ? {} : { text: answer.text }),
      ...(answer?.busy === true ? { busy: true } : {}),
    };
  }

  /** The kernel's variables. A session whose kernel never started has none, and asking does not start it. */
  async function variables(session: string): Promise<Methods["notebook.variables"]["result"]> {
    const answer = await existing(session)?.variables?.();
    if (answer === undefined) return { running: false, variables: [] };
    return {
      running: answer.running,
      ...(answer.busy === true ? { busy: true } : {}),
      variables: answer.variables.map((v) => ({
        name: v.name,
        type: v.type,
        summary: v.summary,
        size: v.size,
      })),
    };
  }

  /** One variable, looked at: a table of its first rows, or its text. */
  async function variable(
    session: string,
    name: string,
  ): Promise<Methods["notebook.variable"]["result"]> {
    const detail = await existing(session)?.inspect?.(name);
    if (detail === undefined) return { found: false };
    return {
      found: true,
      name: detail.name,
      type: detail.type,
      summary: detail.summary,
      size: detail.size,
      ...(detail.text === undefined ? {} : { text: detail.text }),
      ...(detail.table === undefined
        ? {}
        : {
            table: {
              columns: [...detail.table.columns],
              rows: detail.table.rows.map((row) => [...row]),
              shape: [...detail.table.shape],
            },
          }),
    };
  }

  /** Notebooks have other names now: their kernels, with all they hold, and what runs in them go on. The new names of the ones that have a kernel. */
  function moved(after: (session: string) => string, to: string): string[] {
    // Nothing had that name, or it could not be given: what runs under it is of a file that is not there any more.
    for (const session of [...made.keys()])
      if (session === to || session.startsWith(`${to}/`)) shutdown(session);
    const named = [...made.keys()].filter((session) => after(session) !== session).map(after);
    kernels?.moved?.(after);
    for (const kept of [made, asks, startedIn]) rekey<unknown>(kept, after);
    for (const entry of runs.values()) entry.session = after(entry.session);
    return named;
  }

  /** Stop every run still going (each ends as cancelled), then stop the kernels. */
  function close(): void {
    for (const entry of runs.values()) entry.controller.abort();
    made.clear();
    kernels?.dispose();
  }

  return {
    want,
    wantedBy,
    info,
    noteProcess,
    start,
    cancel,
    input,
    restart,
    shutdown,
    complete,
    help,
    variables,
    variable,
    moved,
    close,
  };
}

export type KernelSessions = ReturnType<typeof createKernelSessions>;

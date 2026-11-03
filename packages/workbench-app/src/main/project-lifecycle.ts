import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Resolve the server's existing harness dependency through its public package export. The app
// does not declare a direct harness dependency, and must not depend on workspace/dist layout.
const serverRequire = createRequire(import.meta.resolve("@kinquiria/workbench-server"));
const {
  readProject,
  syncProject,
  appConfigHome,
  appDataHome,
}: {
  readProject(workspace: string): unknown;
  syncProject(options: { workspace: string; registry: string }): unknown;
  appConfigHome(env?: NodeJS.ProcessEnv, home?: string): string;
  appDataHome(env?: NodeJS.ProcessEnv, home?: string): string;
} = await import(pathToFileURL(serverRequire.resolve("@kinquiria/harness")).href);

import {
  isHostProjectMethod,
  type Methods,
  parseRequest,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
  type WorkbenchResponse,
} from "@kinquiria/workbench-server/protocol";

type Project = NonNullable<Methods["project.session"]["result"]["active"]>;
type Session = Methods["project.session"]["result"];
interface History {
  version: 1;
  recent: Project[];
  last: Project | null;
}
export interface ProjectBackend {
  request(method: string, params: unknown): Promise<unknown>;
  subscribe(listener: (event: WorkbenchEvent) => void): () => void;
  close(): void | Promise<void>;
}
interface Options {
  history: string;
  registry: string;
  /** Resolves with a connected candidate, not yet the active project. Must dispose on abort. */
  start(path: string, signal: AbortSignal): Promise<ProjectBackend>;
  /** An explicit project that main will open through `restore(path)`: the last project is not offered meanwhile. */
  explicit?: boolean;
}
/** Preparations of one open that may be repeated because the project changed under them. */
const MAX_PREPARE_ATTEMPTS = 3;
class ProjectError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
const cancelled = () => new ProjectError("cancelled", "Project opening cancelled");
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const keys = (v: Record<string, unknown>, names: string[]) =>
  Object.keys(v).every((key) => names.includes(key));
const isProject = (v: unknown): v is Project =>
  record(v) &&
  keys(v, ["path", "name"]) &&
  typeof v.path === "string" &&
  isAbsolute(v.path) &&
  resolve(v.path) === v.path &&
  typeof v.name === "string";

function readHistory(path: string): History {
  if (!existsSync(path)) return { version: 1, recent: [], last: null };
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (
      !record(value) ||
      !keys(value, ["version", "recent", "last"]) ||
      value.version !== 1 ||
      !Array.isArray(value.recent) ||
      !value.recent.every(isProject) ||
      new Set(value.recent.map((p) => p.path)).size !== value.recent.length ||
      !(value.last === null || isProject(value.last))
    )
      throw new Error();
    return value as unknown as History;
  } catch {
    throw new ProjectError("invalid_history", "Project history is invalid");
  }
}
function writeHistory(path: string, history: History): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(history, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temp, path);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

/** The app's two folders, the same rule as the server's (`appConfigHome` / `appDataHome` in the harness). */
export const appConfigDirectory = (
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string => appConfigHome(env, home);
export const appDataDirectory = (env: NodeJS.ProcessEnv = process.env, home = homedir()): string =>
  appDataHome(env, home);

/**
 * Where the recent projects live. One stable place that does not depend on how the app was started or on the
 * Electron application name (which names its `userData` folder and changed with the product): the data folder. An explicit libraries registry (tests, `pnpm ui --demo`) keeps its history beside it.
 */
export function projectHistoryPath(
  env: NodeJS.ProcessEnv,
  _userData: string,
  home = homedir(),
): string {
  return join(
    env.WORKBENCH_REGISTRY ? dirname(resolve(env.WORKBENCH_REGISTRY)) : appDataDirectory(env, home),
    "projects.json",
  );
}

export function explicitProject(argv: string[], env: NodeJS.ProcessEnv): string | undefined {
  const at = argv.indexOf("--project");
  if (at >= 0 && (!argv[at + 1] || argv[at + 1]?.startsWith("--")))
    throw new Error("--project needs a folder");
  const path = at >= 0 ? argv[at + 1] : env.WORKBENCH_PROJECT;
  if (!path) return undefined;
  // A project is named by its descriptor; a folder that holds one is accepted too.
  const resolved = resolve(path);
  return basename(resolved) === "project.yaml" ? dirname(resolved) : resolved;
}

/** Put a project descriptor back as it was before an open that did not commit: absent, or its old text. */
function restoreDescriptor(path: string, prior: string | null): void {
  try {
    if (prior === null) {
      if (existsSync(path)) unlinkSync(path);
    } else if (readFileSync(path, "utf8") !== prior) writeFileSync(path, prior);
  } catch {
    /* Best effort: the original failure is the one to report. */
  }
}

/** Abort also settles an uncooperative backend's promise. Late candidates are disposed separately. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(cancelled());
    // Always consume the underlying rejection, even when already aborted.
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

/** A single host request interface for both native IPC and the stable renderer port relay. */
export function createProjectLifecycle(options: Options) {
  let history: History = { version: 1, recent: [], last: null };
  let historyError: string | null = null;
  try {
    history = readHistory(options.history);
  } catch (error) {
    historyError = (error as Error).message;
  }
  let error: string | null = historyError;
  let active: Project | null = null;
  let prepared: Methods["project.prepare"]["result"] | undefined;
  let backend: ProjectBackend | undefined;
  let stop: (() => void) | undefined;
  let activeRequests = new AbortController();
  let candidate: AbortController | undefined;
  let generation = 0;
  let closed = false;
  let queue = Promise.resolve();
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  // While an explicit project opens, the last project is not offered for restoring: two opens would race.
  let explicitOpening = options.explicit === true;
  const session = (): Session => ({
    active,
    recent: [...history.recent],
    last: explicitOpening && !active ? null : history.last,
    error,
    ...(prepared ? { prepared } : {}),
  });
  const emit = (event: WorkbenchEvent) => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        /* A broken subscriber cannot fail the transaction. */
      }
    }
  };
  const changed = () => emit({ event: "project.changed", data: session() });
  const writable = () => {
    if (historyError) throw new ProjectError("invalid_history", historyError);
    // A history file damaged by another writer is never silently replaced by our cached state.
    readHistory(options.history);
  };

  async function open(path: string, signal: AbortSignal): Promise<Session> {
    writable();
    if (signal.aborted || closed) throw cancelled();
    let canonical: string;
    try {
      canonical = realpathSync(path);
      if (!statSync(canonical).isDirectory()) throw new Error();
    } catch {
      throw new ProjectError(
        "invalid_project",
        "Project folder does not exist or is not a directory",
      );
    }
    // The server takes seconds to start on a large project: say at once that this project is being prepared.
    emit({
      event: "project.preparing",
      data: { projectPath: canonical, stage: { stage: "libraries", status: "loading" } },
    });
    const descriptor = join(canonical, "project.yaml");
    const prior = existsSync(descriptor) ? readFileSync(descriptor, "utf8") : null;
    try {
      // Validate before either the server or synchronization can write anything.
      readProject(canonical);
      syncProject({ workspace: canonical, registry: options.registry });
    } catch (failure) {
      restoreDescriptor(descriptor, prior);
      throw new ProjectError("invalid_project", (failure as Error).message);
    }
    if (active?.path === canonical) return session();
    let committed = false;
    let next: ProjectBackend | undefined;
    let unsubscribe: (() => void) | undefined;
    let listening = true;
    let candidateRevision = 0;
    try {
      const starting = options.start(canonical, signal);
      void starting
        .then(async (late) => {
          if (signal.aborted) await late.close();
        })
        .catch(() => {});
      next = await abortable(starting, signal);
      const connected = next;
      const disconnect = next.subscribe((event) => {
        if (!listening || signal.aborted || closed) return;
        const dataChanged =
          event.event.endsWith(".changed") ||
          event.event === "agent.state" ||
          event.event === "agent.item";
        if (!committed && dataChanged) candidateRevision++;
        if (committed) {
          if (backend !== connected) return;
          if (dataChanged) prepared = undefined;
          emit(event);
        } else if (
          event.event === "project.preparing" &&
          !validateEvent(event).length &&
          (event.data as Methods["project.prepare"]["result"]).projectPath === canonical
        )
          emit(event);
      });
      unsubscribe = () => {
        listening = false;
        disconnect();
      };
      // A big project changes under its own preparation (its files are watched, its descriptor was just
      // written): prepare again, a few times, before giving up.
      let ready!: Methods["project.prepare"]["result"];
      let info: unknown;
      for (let attempt = 0; ; attempt++) {
        const snapshotRevision = candidateRevision;
        try {
          const snapshot = await abortable(next.request("project.prepare", {}), signal);
          const snapshotProblems = validateResult("project.prepare", snapshot);
          if (snapshotProblems.length)
            throw new Error(`Project preparation: ${snapshotProblems[0]}`);
          ready = snapshot as Methods["project.prepare"]["result"];
          if (ready.projectPath !== canonical)
            throw new Error("Project preparation: workspace mismatch");
          info = await abortable(next.request("app.info", {}), signal);
          const problems = validateResult("app.info", info);
          if (problems.length) throw new Error(`Project readiness: ${problems[0]}`);
          if (signal.aborted || closed) throw cancelled();
          if (candidateRevision === snapshotRevision) break;
        } catch (failure) {
          if (
            (failure as { code?: string }).code !== "project_changed" ||
            attempt >= MAX_PREPARE_ATTEMPTS
          )
            throw failure;
          continue;
        }
        if (attempt >= MAX_PREPARE_ATTEMPTS)
          throw new ProjectError(
            "project_changed",
            "Project changed during preparation; prepare again",
          );
      }
      const project = {
        path: canonical,
        name: (info as Methods["app.info"]["result"]).projectName,
      };
      const updated: History = {
        version: 1,
        last: project,
        recent: [project, ...history.recent.filter((p) => p.path !== canonical)],
      };
      // Disk commit precedes the no-await in-memory handover. Failure retains the old backend.
      writeHistory(options.history, updated);
      const previous = backend;
      // The candidate has committed: cancellation must not abort the now-active server while
      // the previous server is still flushing. Queued opens still wait for that flush.
      if (candidate?.signal === signal) candidate = undefined;
      stop?.();
      activeRequests.abort();
      activeRequests = new AbortController();
      backend = next;
      active = project;
      history = updated;
      error = null;
      prepared = ready;
      committed = true;
      stop = unsubscribe;
      unsubscribe = undefined;
      next = undefined;
      // Announce the switch at once: the renderer cache must not serve the old project while it closes.
      changed();
      try {
        await previous?.close();
      } catch (failure) {
        error = `Previous project shutdown failed: ${(failure as Error).message}`;
        changed();
      }
      return session();
    } finally {
      unsubscribe?.();
      await next?.close();
      // A descriptor this call wrote must not outlive an open that did not commit.
      if (!committed) restoreDescriptor(descriptor, prior);
    }
  }

  function enqueue(operation: (signal: AbortSignal) => Promise<Session>): Promise<Session> {
    const epoch = generation;
    const result = queue.then(async () => {
      if (epoch !== generation || closed) throw cancelled();
      const control = new AbortController();
      candidate = control;
      try {
        return await operation(control.signal);
      } finally {
        if (candidate === control) candidate = undefined;
      }
    });
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  async function host(method: string, params: Record<string, string>): Promise<Session> {
    switch (method) {
      case "project.session":
        return session();
      case "project.cancel":
        generation++;
        candidate?.abort();
        return session();
      case "project.clearRecent":
        return enqueue(async () => {
          writable();
          const updated = { ...history, recent: [] };
          writeHistory(options.history, updated);
          history = updated;
          changed();
          return session();
        });
      case "project.open":
        return enqueue((signal) => {
          const path = params.path;
          if (path === undefined) throw new ProjectError("invalid_params", "path is required");
          return open(path, signal);
        });
      case "project.create":
        return enqueue(async (signal) => {
          writable();
          const name = params.name;
          if (name === undefined) throw new ProjectError("invalid_params", "name is required");
          if (
            name.trim() !== name ||
            !name.trim() ||
            name === "." ||
            name === ".." ||
            // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters in a folder name is the purpose
            /[\\/\x00-\x1f]/.test(name)
          )
            throw new ProjectError("invalid_params", "name must be a single folder name");
          let parent: string;
          try {
            parent = realpathSync(params.parent ?? "");
            if (!statSync(parent).isDirectory()) throw new Error();
          } catch {
            throw new ProjectError(
              "invalid_project",
              "Parent folder does not exist or is not a directory",
            );
          }
          const path = join(parent, name);
          try {
            mkdirSync(path);
          } catch (failure) {
            if ((failure as NodeJS.ErrnoException).code === "EEXIST")
              throw new ProjectError("project_exists", "Project folder already exists");
            throw failure;
          }
          try {
            return await open(path, signal);
          } catch (failure) {
            // This call made the folder (open removed its descriptor); leave nothing for Retry to trip on.
            try {
              rmdirSync(path);
            } catch {
              /* Not empty or already gone: never remove anything else. */
            }
            throw failure;
          }
        });
      default:
        throw new ProjectError("unknown_method", `unknown method: ${method}`);
    }
  }
  return {
    async handle(message: unknown): Promise<WorkbenchResponse> {
      const parsed = parseRequest(message);
      if (!parsed.ok)
        return {
          id: parsed.id,
          ok: false,
          error: { code: "invalid_request", message: parsed.message },
        };
      const { id, method, params } = parsed.request;
      try {
        let result: unknown;
        if (isHostProjectMethod(method)) {
          const problems = validateParams(method, params);
          const [problem] = problems;
          if (problem !== undefined) throw new ProjectError("invalid_params", problem);
          result = await host(method, params as Record<string, string>);
        } else {
          if (!backend) throw new ProjectError("no_project", "Open or create a project first");
          const signal = activeRequests.signal;
          try {
            result = await abortable(backend.request(method, params), signal);
          } catch (failure) {
            if (signal.aborted)
              throw new ProjectError("project_changed", "The active project changed");
            throw failure;
          }
        }
        return { id, ok: true, result };
      } catch (failure) {
        const e = failure as { code?: string; message?: string; data?: { revision: string } };
        return {
          id,
          ok: false,
          error: {
            code: e.code ?? "project_failed",
            message: e.message ?? String(failure),
            ...(e.data ? { data: e.data } : {}),
          },
        };
      }
    },
    subscribe(listener: (event: WorkbenchEvent) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async restore(path?: string): Promise<void> {
      const target = path ?? history.last?.path;
      if (!target || historyError) return;
      explicitOpening = path !== undefined;
      try {
        await enqueue((signal) => open(target, signal));
      } catch (failure) {
        explicitOpening = false;
        error = (failure as Error).message;
        changed();
      } finally {
        explicitOpening = false;
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      generation++;
      candidate?.abort();
      activeRequests.abort();
      stop?.();
      await queue;
      await backend?.close();
      backend = undefined;
      listeners.clear();
    },
  };
}

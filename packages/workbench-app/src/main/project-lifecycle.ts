import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Resolve the server's existing harness and core dependencies through their public package exports. The app
// does not declare a direct dependency on either, and must not depend on workspace/dist layout.
const serverRequire = createRequire(import.meta.resolve("@kinquiria/workbench-server"));
const {
  layoutPath,
  projectState,
  sayIt,
}: {
  layoutPath(root: string, entry: "projectFile" | "applicationFolder"): string;
  projectState(root: string): "project" | "legacy" | "none";
  sayIt(said: Said): string;
} = await import(pathToFileURL(serverRequire.resolve("@kinquiria/core")).href);
const {
  jsonText,
  writeWhole,
}: {
  jsonText(value: unknown): string;
  writeWhole(file: string, content: string, options: { readonly mode: number }): void;
} = await import(pathToFileURL(serverRequire.resolve("@kinquiria/core/write-file")).href);
const {
  readProject,
  writeProject,
  syncProject,
  leaveOutOfVersionControl,
  planMigration,
  applyMigration,
  describeMigration,
  appConfigHome,
  appDataHome,
}: {
  leaveOutOfVersionControl(root: string): void;
  readProject(workspace: string): { readonly locations?: Record<string, { path: string }> };
  writeProject(workspace: string, descriptor: object): void;
  planMigration(root: string): unknown;
  applyMigration(root: string): MigrationOutcome;
  describeMigration(plan: unknown): Omit<Methods["project.migration"]["result"], "path" | "name">;
  syncProject(options: { workspace: string; registry?: string }): unknown;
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

import { createApplicationBackend } from "./application-backend.ts";

/** The harness's answer to a migration, as far as the lifecycle reads it (the app has no direct harness dependency). */
type MigrationOutcome =
  | { ok: true }
  | { ok: false; code: "blocked"; blockers: { message: string }[] }
  | { ok: false; code: "failed"; message: string; rolledBack: boolean };
type Project = NonNullable<Methods["project.session"]["result"]["active"]>;
type Session = Methods["project.session"]["result"];
type Recent = Session["recent"][number];
type Holds = NonNullable<Recent["holds"]>;
type Migration = Methods["project.migration"]["result"];
interface History {
  version: 1;
  recent: Recent[];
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
  /** The folder of the example the application comes with (ADR-0102). */
  example?: string;
  /** Resolves with a connected candidate, not yet the active project. Must dispose on abort. */
  start(path: string, signal: AbortSignal): Promise<ProjectBackend>;
  /** An explicit project that main will open through `restore(path)`: the last project is not offered meanwhile. */
  explicit?: boolean;
  /** Starts the server that answers with no project open (Welcome, Settings). Absent: every other method says `no_project`. */
  application?(): Promise<ProjectBackend>;
  now?(): Date;
}
/** Preparations of one open that may be repeated because the project changed under them. */
const MAX_PREPARE_ATTEMPTS = 3;
/** What a refusal of the server carries, passed on whole. */
type Refused = Extract<WorkbenchResponse, { ok: false }>["error"];
type Said = NonNullable<Refused["said"]>;
class ProjectError extends Error {
  readonly code: string;
  /** The sentence as it is written here, which the page says in the person's language (`scripts/i18n.mjs` lists them). */
  readonly said: Said;
  constructor(code: string, text: string, values?: Said["values"]) {
    const said: Said = values === undefined ? { text } : { text, values };
    super(sayIt(said));
    this.code = code;
    this.said = said;
  }
}
const cancelled = () => new ProjectError("cancelled", "Project opening cancelled");
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const keys = (v: Record<string, unknown>, names: string[]) =>
  Object.keys(v).every((key) => names.includes(key));
const isProject = (v: unknown, more: string[] = []): v is Project =>
  record(v) &&
  keys(v, ["path", "name", ...more]) &&
  typeof v.path === "string" &&
  isAbsolute(v.path) &&
  resolve(v.path) === v.path &&
  typeof v.name === "string";
const isCount = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
const isRecent = (v: unknown): v is Recent => {
  if (!isProject(v, ["openedAt", "holds"])) return false;
  const { openedAt, holds } = v as { openedAt?: unknown; holds?: unknown };
  return (
    (openedAt === undefined ||
      (typeof openedAt === "string" && !Number.isNaN(Date.parse(openedAt)))) &&
    (holds === undefined ||
      (record(holds) &&
        keys(holds, ["references", "manuscripts", "notebooks"]) &&
        isCount(holds.references) &&
        isCount(holds.manuscripts) &&
        isCount(holds.notebooks)))
  );
};
/** How long a project that closes is given to say what it holds: the list is a help, never something to wait for. */
const HOLDS_MS = 2000;

/** What the project holds, for the list of recent projects; `undefined` when it does not say in time. */
async function holdsOf(backend: ProjectBackend): Promise<Holds | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = async <M extends "library.libraries" | "manuscript.list" | "notebook.list">(
    method: M,
  ): Promise<Methods[M]["result"]> => {
    const answer = await backend.request(method, {});
    if (validateResult(method, answer).length) throw new Error(`${method}: invalid answer`);
    return answer as Methods[M]["result"];
  };
  try {
    return await Promise.race([
      (async () => {
        const [libraries, manuscripts, notebooks] = await Promise.all([
          ask("library.libraries"),
          ask("manuscript.list"),
          ask("notebook.list"),
        ]);
        return {
          references: libraries.path.reduce((sum, library) => sum + (library.sourceCount ?? 0), 0),
          manuscripts: manuscripts.files.filter(({ document }) => document).length,
          notebooks: notebooks.notebooks.length,
        };
      })(),
      new Promise<undefined>((done) => {
        timer = setTimeout(() => done(undefined), HOLDS_MS);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function readHistory(path: string): History {
  if (!existsSync(path)) return { version: 1, recent: [], last: null };
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (
      !record(value) ||
      !keys(value, ["version", "recent", "last"]) ||
      value.version !== 1 ||
      !Array.isArray(value.recent) ||
      !value.recent.every(isRecent) ||
      new Set(value.recent.map((p) => p.path)).size !== value.recent.length ||
      !(value.last === null || isProject(value.last))
    )
      throw new Error();
    return value as unknown as History;
  } catch {
    throw new ProjectError("invalid_history", "Project history is invalid");
  }
}
const writeHistory = (path: string, history: History): void =>
  writeWhole(path, jsonText(history), { mode: 0o600 });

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
  // A project is a folder (ADR-0067 d.2): the person names the folder, never the descriptor inside it.
  return resolve(path);
}

/** Put a project descriptor back as it was before an open that did not commit. */
function restoreDescriptor(path: string, prior: string): void {
  try {
    if (!existsSync(path) || readFileSync(path, "utf8") !== prior) writeFileSync(path, prior);
  } catch {
    /* Best effort: the original failure is the one to report. */
  }
}

/** The folder a new project is put in. */
function parentFolder(chosen: string | undefined): string {
  try {
    const parent = realpathSync(chosen ?? "");
    if (statSync(parent).isDirectory()) return parent;
  } catch {
    // Said below.
  }
  throw new ProjectError("invalid_project", "Parent folder does not exist or is not a directory");
}

/** What the folder of the example is called; a second one gets a number. */
const EXAMPLE = "Metabolic scaling";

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
    home: homedir(),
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
  const application =
    options.application === undefined
      ? undefined
      : createApplicationBackend({
          start: options.application,
          emit,
          replaced: () => backend !== undefined,
        });
  const writable = () => {
    if (historyError) throw new ProjectError("invalid_history", historyError);
    // A history file damaged by another writer is never silently replaced by our cached state.
    readHistory(options.history);
  };

  function folderOf(path: string): string {
    try {
      const canonical = realpathSync(path);
      if (!statSync(canonical).isDirectory()) throw new Error();
      return canonical;
    } catch {
      throw new ProjectError(
        "invalid_project",
        "Project folder does not exist or is not a directory",
      );
    }
  }

  /** A folder of the person that is not a project, and that is of one work only (ADR-0113). */
  function folderToBegin(path: string): string {
    const canonical = folderOf(path);
    if (canonical === dirname(canonical) || canonical === realpathSync(homedir()))
      throw new ProjectError(
        "too_wide",
        "This folder holds more than one work. Choose the folder of the one you want to work on.",
      );
    if (projectState(canonical) !== "none")
      throw new ProjectError("invalid_project", "This folder is a project already.");
    return canonical;
  }

  /** What migrating the old-layout project at `path` would do. Nothing is changed. */
  function migration(path: string): Migration {
    const canonical = folderOf(path);
    if (projectState(canonical) !== "legacy")
      throw new ProjectError("invalid_project", "This project does not need to be migrated.");
    return {
      path: canonical,
      name: basename(canonical),
      ...describeMigration(planMigration(canonical)),
    };
  }

  /** Migrate the old-layout project at `path`, then open it. A migration that cannot finish changes nothing. */
  function migrate(path: string, signal: AbortSignal): Promise<Session> {
    writable();
    const canonical = folderOf(path);
    if (projectState(canonical) !== "legacy")
      throw new ProjectError("invalid_project", "This project does not need to be migrated.");
    const result = applyMigration(canonical);
    if (!result.ok) {
      if (result.code === "blocked")
        throw new ProjectError(
          "migration_blocked",
          "This project cannot be migrated. {reasons} Nothing in the folder was changed.",
          { reasons: result.blockers.map((b) => b.message).join(" ") },
        );
      throw result.rolledBack
        ? new ProjectError(
            "migration_failed",
            "The migration failed: {reason}. Nothing in the folder was changed.",
            { reason: result.message },
          )
        : new ProjectError(
            "migration_failed",
            "The migration failed: {reason}. The folder could not be put back as it was; open the project again to continue or undo the migration.",
            { reason: result.message },
          );
    }
    return open(canonical, signal);
  }

  async function open(path: string, signal: AbortSignal): Promise<Session> {
    writable();
    if (signal.aborted || closed) throw cancelled();
    const canonical = folderOf(path);
    // The server takes seconds to start on a large project: say at once that this project is being prepared.
    emit({
      event: "project.preparing",
      data: { projectPath: canonical, stage: { stage: "libraries", status: "loading" } },
    });
    // A project is a folder with the descriptor in the application's folder (ADR-0067 d.2). Nothing is written to
    // a folder that is not one: a folder of the layout before ADR-0067 waits for its migration (L6), so a second
    // descriptor is never made inside an old project.
    const state = projectState(canonical);
    if (state === "legacy")
      throw new ProjectError(
        "needs_migration",
        "This project was made by an earlier version and needs to be migrated before it can be opened. Nothing in the folder was changed.",
      );
    if (state === "none")
      throw new ProjectError(
        "not_project",
        "This folder is not a project yet. Nothing in it was changed.",
      );
    const descriptor = layoutPath(canonical, "projectFile");
    const prior = readFileSync(descriptor, "utf8");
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
        recent: [
          {
            ...history.recent.find((p) => p.path === canonical),
            ...project,
            openedAt: (options.now?.() ?? new Date()).toISOString(),
          },
          ...history.recent.filter((p) => p.path !== canonical),
        ],
      };
      // Disk commit precedes the no-await in-memory handover. Failure retains the old backend.
      writeHistory(options.history, updated);
      const previous = backend;
      const left = active;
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
      application?.retire();
      try {
        await remember(left, previous);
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

  /** Writes down what a project holds as it is left, for the list of recent projects. Nothing is lost when it cannot. */
  async function remember(project: Project | null, from: ProjectBackend | undefined) {
    if (!project || !from) return;
    const holds = await holdsOf(from);
    if (holds === undefined || !history.recent.some((p) => p.path === project.path)) return;
    try {
      const updated = {
        ...history,
        recent: history.recent.map((p) => (p.path === project.path ? { ...p, holds } : p)),
      };
      writable();
      writeHistory(options.history, updated);
      history = updated;
    } catch {
      /* The list keeps what it had. */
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

  async function host(
    method: string,
    params: Record<string, string>,
  ): Promise<Session | Migration | Methods["project.look"]["result"]> {
    switch (method) {
      case "project.session":
        return session();
      case "project.cancel":
        generation++;
        candidate?.abort();
        return session();
      case "project.migration":
        return migration(params.path ?? "");
      case "project.migrate":
        return enqueue((signal) => migrate(params.path ?? "", signal));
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
      case "project.openExample":
        return enqueue(async (signal) => {
          writable();
          const { example } = options;
          if (example === undefined || !existsSync(example))
            throw new ProjectError("unavailable", "This copy of the application has no example.");
          const parent = parentFolder(params.parent);
          let path = join(parent, EXAMPLE);
          for (let n = 2; existsSync(path); n++) path = join(parent, `${EXAMPLE} ${n}`);
          try {
            cpSync(example, path, { recursive: true, errorOnExist: true, force: false });
            return await open(path, signal);
          } catch (failure) {
            // Only what this call made, and nobody has written in it.
            rmSync(path, { recursive: true, force: true });
            throw failure;
          }
        });
      case "project.openReview":
        return enqueue(async (signal) => {
          writable();
          const file = params.file ?? "";
          if (!isAbsolute(file))
            throw new ProjectError("invalid_params", "file must be a full path");
          const { unpackReviewCopy } = await import("@kinquiria/workbench-server");
          const { path, made } = await unpackReviewCopy(file);
          try {
            if (made) syncProject({ workspace: path, registry: options.registry });
            return await open(path, signal);
          } catch (failure) {
            // Only what this call made, and nobody has written in it.
            if (made) rmSync(path, { recursive: true, force: true });
            throw failure;
          }
        });
      case "project.look": {
        const path = folderToBegin(params.path ?? "");
        const { lookAtFolder } = await import("@kinquiria/workbench-server");
        return { path, name: basename(path), ...(await lookAtFolder(path)) };
      }
      case "project.begin":
        return enqueue(async (signal) => {
          writable();
          const path = folderToBegin(params.path ?? "");
          const { manuscript } = params;
          if (manuscript !== undefined && !existsSync(join(path, manuscript)))
            throw new ProjectError("invalid_params", "the main document is not in the folder");
          const added = layoutPath(path, "applicationFolder");
          if (existsSync(added))
            throw new ProjectError("invalid_project", "The folder .kinquiria is there already.");
          try {
            // With no list of libraries it opens with one of its own: this work has its own references.
            syncProject({ workspace: path });
            if (manuscript !== undefined) {
              const descriptor = readProject(path);
              writeProject(path, {
                ...descriptor,
                locations: { ...descriptor.locations, manuscript: { path: manuscript } },
              });
            }
            const { bringWritingHabits } = await import("@kinquiria/workbench-server");
            await bringWritingHabits(path, manuscript);
            leaveOutOfVersionControl(path);
            return await open(path, signal);
          } catch (failure) {
            // Only what this call added: the work is the person's.
            rmSync(added, { recursive: true, force: true });
            throw failure;
          }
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
          const parent = parentFolder(params.parent);
          const path = join(parent, name);
          try {
            mkdirSync(path);
          } catch (failure) {
            if ((failure as NodeJS.ErrnoException).code === "EEXIST")
              throw new ProjectError("project_exists", "Project folder already exists");
            throw failure;
          }
          // A new project is an empty folder with the application's folder and the descriptor in it, and nothing
          // else (ADR-0067 d.5). Both are this call's own, so a failed open removes both and leaves nothing behind.
          const created = layoutPath(path, "applicationFolder");
          try {
            try {
              syncProject({ workspace: path, registry: options.registry });
            } catch (failure) {
              throw new ProjectError("invalid_project", (failure as Error).message);
            }
            leaveOutOfVersionControl(path);
            return await open(path, signal);
          } catch (failure) {
            try {
              rmSync(created, { recursive: true, force: true });
              rmdirSync(path);
            } catch {
              /* The folder holds something else by now: never remove anything but what this call made. */
            }
            throw failure;
          }
        });
      default:
        throw new ProjectError("unknown_method", `unknown method: ${method}`);
    }
  }

  /** The open project's server answers; with none open, or for a download it still runs, the application's does. */
  async function relay(method: string, params: unknown): Promise<unknown> {
    if (!backend || application?.owns(method, params)) {
      if (!application) throw new ProjectError("no_project", "Open or create a project first");
      return application.request(method, params);
    }
    const signal = activeRequests.signal;
    try {
      const result = await abortable(backend.request(method, params), signal);
      const kept = method === "tasks.list" ? (application?.tasks() ?? []) : [];
      return kept.length === 0
        ? result
        : { tasks: [...(result as Methods["tasks.list"]["result"]).tasks, ...kept] };
    } catch (failure) {
      if (signal.aborted) throw new ProjectError("project_changed", "The active project changed");
      throw failure;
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
          result = await relay(method, params);
        }
        return { id, ok: true, result };
      } catch (failure) {
        const e = failure as Partial<Refused>;
        return {
          id,
          ok: false,
          error: {
            code: e.code ?? "project_failed",
            message: e.message ?? String(failure),
            ...(e.data ? { data: e.data } : {}),
            // The sentence and its values: the page writes it in the person's language.
            ...(e.said ? { said: e.said } : {}),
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
      await application?.close();
      await remember(active, backend);
      await backend?.close();
      backend = undefined;
      listeners.clear();
    },
  };
}

/**
 * All that is done on other computers for a project, put together (ADR-0087, ADR-0108): the computers with their jobs, the
 * folders where an analysis is, what was run in them and their terminals. What one of them changes for the others is said here.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { type ComputersOptions, createComputers } from "./computers.js";
import type { FarJob } from "./computers-methods.js";
import { refusal } from "./errors.js";
import { createFarAnalyses } from "./far-analyses-port.js";
import { createFarCopies, type FarCopiesOptions } from "./far-copies.js";
import { createFarFolders } from "./far-folders.js";
import { createFarNotebooks, type FarNotebooksOptions } from "./far-notebooks.js";
import { createFarRuns } from "./far-runs.js";
import { createFarTerminals } from "./far-terminals.js";
import { createFarViews } from "./far-views.js";
import { createFoldersPort, insideOf } from "./folders-port.js";
import type { Methods, WorkbenchEvent } from "./protocol.js";
import { remoteServices } from "./services/registry.js";

export interface RemoteWorkOptions {
  readonly projectDir: string;
  readonly configDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now: () => Date;
  readonly emit: (event: WorkbenchEvent) => void;
  /** Where what is copied from there goes, and where it is said that it came from there. */
  readonly project: Pick<FarCopiesOptions, "documents" | "cameFrom"> &
    Pick<FarNotebooksOptions, "notes">;
  /** The limits of a cell and of a kernel, as the settings say now. */
  readonly limits: FarNotebooksOptions["limits"];
  /** What the jobs need of the analysis of the project. */
  readonly analysis: Pick<ComputersOptions, "code" | "files" | "packs" | "stays" | "waiting">;
}

/** What reaches the Python of a folder with something of the project, or begins it there. */
const GOES_TO_PYTHON: ReadonlySet<Methods["folders.python"]["params"]["method"]> = new Set([
  "notebook.save",
  "notebook.run",
  "notebook.input",
  "notebook.restart",
  "scripts.run",
  "console.run",
  "console.input",
  "console.restart",
] as const);

/** The same service, where these acts are refused while `refuse` throws. */
function guarded<S extends object>(service: S, acts: readonly (keyof S)[], refuse: () => void): S {
  const same = { ...service };
  for (const act of acts) {
    const does = service[act] as (...given: unknown[]) => unknown;
    // The answer is a promise in all of them, so the refusal is one too.
    same[act] = (async (...given: unknown[]) => {
      refuse();
      return does(...given);
    }) as S[keyof S];
  }
  return same;
}

export function createRemoteWork({
  projectDir,
  configDir,
  env,
  now,
  emit,
  project,
  limits,
  analysis,
}: RemoteWorkOptions) {
  const farTask = ({ id, name, path, state }: FarJob) => ({
    id,
    kind: "job" as const,
    owner: "app" as const,
    state:
      state === "finished"
        ? ("done" as const)
        : state === "stopped"
          ? ("cancelled" as const)
          : state === "failed" || state === "unsent"
            ? ("failed" as const)
            : ("running" as const),
    name,
    path,
    far: true,
  });
  const ownEnv = Object.fromEntries(
    Object.entries(env).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
  );
  const computers = createComputers({
    projectDir: projectDir,
    configDir,
    services: remoteServices({
      ssh: {
        env: ownEnv,
        home: ownEnv.HOME ?? homedir(),
        ...(env.KINQUIRIA_SSH === undefined ? {} : { program: env.KINQUIRIA_SSH }),
      },
      colab: {
        env: ownEnv,
        configDir,
        keepDir: join(layoutPath(projectDir, "jobs"), "elsewhere"),
        ...(env.KINQUIRIA_COLAB === undefined ? {} : { program: env.KINQUIRIA_COLAB }),
        ...(env.KINQUIRIA_COLAB_SSH === undefined ? {} : { ssh: env.KINQUIRIA_COLAB_SSH }),
      },
    }),
    now,
    ...analysis,
    changed: (path) =>
      emit({ event: "computers.changed", data: path === undefined ? {} : { path } }),
    emit: (job) => emit({ event: "task.updated", data: { task: farTask(job) } }),
  });

  const stays = () => analysis.stays?.() === true;
  /**
   * Nothing of a project that stays on this computer goes to another one, by a person or by the agent (ADR-0108, decision 12).
   * What is there already can still be read, brought, stopped and deleted.
   */
  const mayGo = () => {
    if (stays())
      throw refusal(
        "rejected",
        "The settings of this project say that nothing of it goes to another computer.",
      );
  };
  const everyFolder = createFarFolders({
    listFile: join(layoutPath(projectDir, "jobs"), "folders.json"),
    computers: computers.withFiles,
    open: computers.filesOf,
    toolsOf: computers.toolsOf,
    machineOf: computers.machineOf,
    gone(id) {
      farTerminals.leave({ folder: id });
      farRuns.leave(id);
      farNotebooks.leave(id);
      farViews.leave(id);
    },
    knownFile: join(configDir, "far-computers.json"),
    now,
  });

  const farFolders = guarded(everyFolder, ["add", "write", "create", "mkdir"], mayGo);

  const farViews = createFarViews({
    dir: join(layoutPath(projectDir, "jobs"), "seen"),
    at: farFolders.at,
    reading: (data) => emit({ event: "folders.reading", data }),
  });

  const everyRun = createFarRuns({
    dir: join(layoutPath(projectDir, "jobs"), "in-folders"),
    folder: farFolders.find,
    head: farFolders.head,
    place: computers.runsOf,
    has: (computer) => computers.withFiles().includes(computer),
    now,
    changed: (id) => emit({ event: "folders.changed", data: { id } }),
  });

  const farRuns = guarded(everyRun, ["run"], mayGo);

  const everyCopy = createFarCopies({
    projectDir,
    folder: farFolders.find,
    at: farFolders.at,
    ranBefore: farRuns.before,
    ...project,
    now,
    copied: (data) => emit({ event: "folders.copied", data }),
  });

  const farCopies = guarded(everyCopy, ["send"], mayGo);

  const toldPython: FarNotebooksOptions["told"] = (id, event, data) =>
    emit({ event: "folders.python", data: { id, event, data } });
  const everyNotebook = createFarNotebooks({
    projectDir,
    folders: farFolders,
    place: computers.sessionsOf,
    asksFile: join(layoutPath(projectDir, "jobs"), "sessions-ask.json"),
    takenFile: join(layoutPath(projectDir, "jobs"), "sessions-taken.json"),
    ownDir: join(layoutPath(projectDir, "jobs"), "sessions"),
    limits,
    now,
    notes: project.notes,
    told: toldPython,
  });

  const farNotebooks: typeof everyNotebook = {
    ...everyNotebook,
    async python(params) {
      if (GOES_TO_PYTHON.has(params.method)) mayGo();
      return everyNotebook.python(params);
    },
    forAgent(id) {
      const its = everyNotebook.forAgent(id);
      return {
        ...its,
        service: guarded(its.service, ["save", "run"], mayGo),
        begin: guarded(its, ["begin"], mayGo).begin,
      };
    },
  };

  const everyTerminal = createFarTerminals({
    folder: farFolders.find,
    place: computers.toolsOf,
    said: (data) => emit({ event: "folders.said", data }),
    ended: (data) => emit({ event: "folders.hungup", data }),
  });

  const farTerminals = guarded(everyTerminal, ["open", "type"], mayGo);

  /** What is open on a computer ends while it can still be reached in the way that it was. */
  const leave = async (computer: string): Promise<void> => {
    farTerminals.leave({ computer });
    await farNotebooks.changed(computer);
  };

  const handlers = {
    "folders.list": () => ({
      ...farFolders.list(),
      ...(stays() ? { stays: true as const } : {}),
    }),
    "folders.look": async (params) => {
      if (params.make) mayGo();
      return farFolders.look(params);
    },
    "folders.add": (params) => farFolders.add(params),
    "folders.modules": (params) => farFolders.modules(params),
    "folders.words": (params) => farFolders.words(params),
    "folders.known": () => farFolders.known(),
    "folders.prepare": (params) => farFolders.prepare(params),
    "folders.attempt": (params) => farFolders.attempt(params),
    "folders.remove": (params) => farFolders.remove(params),
    "folders.machine": (params) => farFolders.machine(params),
    "folders.send": (params) => farCopies.send(params),
    "folders.tree": (params) => farFolders.tree(params),
    "folders.read": async (params) =>
      (await farViews.read(params)) ?? (await farFolders.read(params)),
    "folders.fetch": (params) => farViews.fetch(params),
    "folders.unfetch": (params) => farViews.unfetch(params),
    "folders.view": (params) => farViews.view(params),
    "folders.write": (params) => farFolders.write(params),
    "folders.create": (params) => farFolders.create(params),
    "folders.mkdir": (params) => farFolders.mkdir(params),
    "folders.duplicate": (params) => farFolders.duplicate(params),
    "folders.rename": async (params) => {
      const renamed = await farFolders.rename(params);
      farNotebooks.moved(params.id, params.from);
      return renamed;
    },
    "folders.delete": async (params) => {
      const deleted = await farFolders.delete(params);
      farNotebooks.moved(params.id, params.path);
      return deleted;
    },
    "folders.measure": (params) => farCopies.measure(params),
    "folders.bring": (params) => farCopies.bring(params),
    "folders.leave": (params) => farCopies.leave(params),
    "folders.line": (params) => farRuns.line(params),
    "folders.run": (params) => farRuns.run(params),
    "folders.python": (params) => farNotebooks.python(params),
    "folders.session": (params) => farNotebooks.session(params),
    "folders.sessionAsks": (params) => farNotebooks.ask(params),
    "folders.terminal": (params) => farTerminals.open(params),
    "folders.type": (params) => farTerminals.type(params),
    "folders.resize": (params) => farTerminals.resize(params),
    "folders.hangup": (params) => farTerminals.hangUp(params),
    "folders.runs": (params) => farRuns.runs(params),
    "folders.printed": (params) => farRuns.printed(params),
    "folders.ask": (params) => farRuns.ask(params),
    "folders.stop": (params) => farRuns.stop(params),
    "folders.forget": (params) => farRuns.forget(params),
    "computers.list": () => computers.list(),
    "computers.look": (params) => computers.look(params),
    "computers.signIn": (params) => computers.signIn(params),
    "computers.signInCode": (params) => computers.signInCode(params),
    "computers.signInCancel": (params) => computers.signInCancel(params),
    "computers.written": (params) => computers.written(params),
    "computers.add": async (params) => {
      const added = await computers.add(params);
      farRuns.resume();
      return added;
    },
    "computers.change": async (params) => {
      if (!computers.sameWay(params)) await leave(params.name);
      const changed = await computers.change(params);
      farFolders.changed(params.name);
      return changed;
    },
    "computers.remove": async ({ name }) => {
      computers.mayRemove(name);
      await leave(name);
      farFolders.changed(name);
      return computers.remove(name);
    },
    "computers.read": ({ name }) => computers.read(name),
    "computers.ask": ({ name }) => computers.ask(name),
    "computers.inputs": (params) => computers.inputs(params),
    "computers.send": (params) => computers.send(params),
    "computers.jobs": ({ path }) => computers.jobs(path),
    "computers.job": ({ id }) => computers.job(id),
    "computers.stop": ({ id }) => computers.stop(id),
    "computers.queued": ({ name, id }) => computers.queued(name, id),
    "computers.manage": (params) => computers.manage(params),
    "computers.again": (params) => computers.again(params),
    "computers.drop": ({ name }) => computers.drop(name),
    "computers.forget": ({ id, there }) => computers.forget(id, there),
    "computers.files": ({ id }) => computers.files(id),
    "computers.bring": (params) => computers.bring(params),
  } satisfies {
    [M in Extract<keyof Methods, `folders.${string}` | `computers.${string}`>]: (
      params: Methods[M]["params"],
    ) => Methods[M]["result"] | Promise<Methods[M]["result"]>;
  };

  return {
    handlers,
    /** For the agent. */
    port: computers.port,
    computerOf: (folder: string) =>
      farFolders.list().folders.find(({ id }) => id === folder)?.computer,
    foldersPort: createFoldersPort({
      folders: farFolders,
      runs: farRuns,
      copies: farCopies,
      analyses: createFarAnalyses({
        folders: farFolders,
        notebooks: farNotebooks,
        inside: insideOf(farFolders),
        wrote: (id, path, revision) =>
          toldPython(id, "files.changed", { paths: [path], revisions: { [path]: revision } }),
      }),
    }),
    /** The jobs that are on their way, wait or run, among the tasks of the application. */
    tasks: () => computers.active().map(farTask),
    /** Goes on asking about what was sent or run another day. */
    resume(): void {
      computers.resume();
      farFolders.resume();
      farRuns.resume();
      farNotebooks.resume();
    },
    /** What was sent goes on there. */
    async close(): Promise<void> {
      const seen = farViews.close();
      computers.close();
      farCopies.close();
      farFolders.close();
      farRuns.close();
      farTerminals.close();
      farNotebooks.close();
      await seen;
    },
  };
}

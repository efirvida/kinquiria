import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { messageOf, sayPlain } from "../../bridge/refusal.ts";

export type Session = Methods["project.session"]["result"];
export type Project = NonNullable<Session["active"]>;
export type Recent = Session["recent"][number];
export type Migration = Methods["project.migration"]["result"];
export type FolderLook = Methods["project.look"]["result"];
type Stage = Methods["project.prepare"]["result"]["stages"][number];
export interface StartupState {
  desktop: boolean | undefined;
  session: Session | undefined;
  /**
   * `begin` asks whether to start a project in a folder that has work; `migrate` asks to migrate an earlier project;
   * `migrating` is it running, or what failed (`error`).
   */
  view: "closed" | "selector" | "new" | "begin" | "loading" | "migrate" | "migrating";
  target: Project | undefined;
  /** What migrating the target would do, while `view` is `migrate`. */
  migration: Migration | undefined;
  /** What the folder has, while `view` is `begin`. */
  look: FolderLook | undefined;
  /** The document that a project just begun opens with; the others open in their files. */
  first: string | undefined;
  stages: Stage[];
  error: string | undefined;
  /** The code of the refusal behind `error`. */
  code?: string | undefined;
  generation: number;
}
/** Why the last project did not open, as the main process said it. */
const toldBy = ({ error }: Session): string | undefined =>
  error === null ? undefined : sayPlain(error);

/** Candidate preparation is deliberately separate from committed workspace identity. */
export function createStartup(bridge: WorkbenchBridge) {
  let state: StartupState = {
    desktop: undefined,
    session: undefined,
    view: "closed",
    target: undefined,
    migration: undefined,
    look: undefined,
    first: undefined,
    stages: [],
    error: undefined,
    generation: 0,
  };
  const listeners = new Set<() => void>();
  let epoch = 0;
  let started: Promise<void> | undefined;
  let operation: (() => Promise<Session>) | undefined;
  /** What is done in the project once it is open; with "Try again" too. */
  let after: (() => void) | undefined;
  /** The card the operation shows while it runs: opening a project, or migrating it. */
  let running: "loading" | "migrating" = "loading";
  const update = (change: Partial<StartupState>) => {
    state = { ...state, ...change };
    for (const fn of listeners) fn();
  };
  const adopt = (session: Session) =>
    update({
      session,
      generation: state.generation + (session.active?.path !== state.session?.active?.path ? 1 : 0),
    });
  const stop = bridge.subscribe((event) => {
    if (event.event === "project.changed") {
      const session = event.data as Session;
      adopt(session);
      // A project that opened on its own (an explicit one) ends the progress the renderer showed for it.
      if (!operation && session.active && (state.view === "loading" || state.view === "selector"))
        update({ view: "closed", target: undefined, stages: [], error: undefined });
      else if (
        !operation &&
        !session.active &&
        session.error &&
        (state.view === "loading" || state.view === "selector")
      )
        update({ view: "selector", target: undefined, stages: [], error: toldBy(session) });
    }
    if (event.event === "project.preparing") {
      const data = event.data as { projectPath: string; stage: Stage };
      // Progress for a project nobody asked for here is one main opened on its own: show it.
      if (!operation && state.view !== "loading" && !state.session?.active) {
        update({
          view: "loading",
          stages: [],
          error: undefined,
          target: {
            path: data.projectPath,
            name: data.projectPath.split(/[\\/]/).at(-1) ?? data.projectPath,
          },
        });
      }
      if (state.view !== "loading" || data.projectPath !== state.target?.path) return;
      update({ stages: [...state.stages.filter((s) => s.stage !== data.stage.stage), data.stage] });
    }
  });
  /** Another project is asked for: nothing of the one asked for before goes with it. */
  const begins = (change: Pick<StartupState, "target"> & { first?: string | undefined }) => {
    after = undefined;
    running = "loading";
    update({ first: undefined, ...change });
  };
  async function run() {
    if (!operation) return;
    const version = ++epoch;
    update({
      view: running,
      migration: undefined,
      look: undefined,
      stages: [],
      error: undefined,
      code: undefined,
    });
    try {
      const session = await operation();
      if (version !== epoch) return;
      adopt(session);
      update({ view: "closed", error: toldBy(session) });
      const next = after;
      after = undefined;
      if (session.active !== null) next?.();
    } catch (e) {
      if (version !== epoch) return;
      // An earlier project is not an error: the person is told what migrating it does, and decides.
      if (
        running === "loading" &&
        (e as { code?: string }).code === "needs_migration" &&
        state.target
      )
        try {
          const migration = await bridge.request("project.migration", { path: state.target.path });
          if (version === epoch) update({ view: "migrate", migration, error: undefined });
          return;
        } catch (failure) {
          e = failure;
        }
      // A folder with work that is not a project yet is not an error either (ADR-0113).
      if (running === "loading" && (e as { code?: string }).code === "not_project" && state.target)
        try {
          const look = await bridge.request("project.look", { path: state.target.path });
          if (version === epoch) update({ view: "begin", look, error: undefined });
          return;
        } catch (failure) {
          e = failure;
        }
      const code = (e as { code?: string }).code;
      // The folder is taken: the form comes back with what was written in it.
      if (version === epoch)
        update({
          error: messageOf(e),
          code,
          ...(code === "project_exists" ? { view: "new" } : {}),
        });
    }
  }
  return {
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    start() {
      started ??= (async () => {
        try {
          const session = await bridge.request("project.session", {});
          adopt(session);
          // Launch never opens a project on its own (ADR-0037): Welcome shows the recent list.
          // Only a history failure opens the selector, so its error is visible.
          update({
            desktop: true,
            view: !session.active && session.error ? "selector" : "closed",
            error: toldBy(session),
          });
        } catch (e) {
          const code = (e as { code?: string }).code;
          // Only the explicit unsupported-method refusal identifies a fixed HTTP workspace.
          if (code === "unknown_method" || code === "unsupported_method")
            update({ desktop: false, view: "closed" });
          else update({ desktop: true, view: "selector", error: messageOf(e) });
        }
      })();
      return started;
    },
    show(view: "selector" | "new") {
      update({ view, error: undefined });
    },
    async open(project: Project) {
      begins({ target: project });
      operation = () => bridge.request("project.open", { path: project.path });
      await run();
    },
    /** A copy of the example, in a folder of its own inside the one they chose. Whether it opened. */
    async openExample(parent: string): Promise<boolean> {
      begins({ target: { path: parent, name: "Metabolic scaling" } });
      operation = () => bridge.request("project.openExample", { parent });
      await run();
      return state.view === "closed" && state.session?.active !== null;
    },
    /** A copy to review: it becomes a project in a folder of its own. */
    async openReview(file: string) {
      const name = (file.split(/[\\/]/).at(-1) ?? file).replace(/\.kqreview$/i, "");
      begins({ target: { path: file.replace(/\.kqreview$/i, ""), name } });
      operation = () => bridge.request("project.openReview", { file });
      await run();
    },
    /** Confirmed: the folder becomes a project where it is, and opens; `then` is done in it once it is open. */
    async begin(then?: () => void): Promise<void> {
      const { look } = state;
      if (!look) return;
      const { path, name, manuscript } = look;
      begins({ target: { path, name }, first: manuscript });
      after = then;
      operation = () =>
        bridge.request("project.begin", {
          path,
          ...(manuscript === undefined ? {} : { manuscript }),
        });
      await run();
    },
    /** Confirmed: migrate the earlier project, then open it. */
    async migrate() {
      const project = state.target;
      if (!project) return;
      running = "migrating";
      operation = () => bridge.request("project.migrate", { path: project.path });
      await run();
    },
    async create(parent: string, name: string) {
      begins({ target: { path: `${parent.replace(/[\\/]$/, "")}/${name}`, name } });
      operation = () => bridge.request("project.create", { parent, name });
      await run();
    },
    retry: () => run(),
    async clearRecent() {
      try {
        adopt(await bridge.request("project.clearRecent", {}));
      } catch (e) {
        update({ error: messageOf(e) });
      }
    },
    async cancel() {
      ++epoch;
      try {
        adopt(await bridge.request("project.cancel", {}));
        update({
          view: "closed",
          error: undefined,
          target: undefined,
          migration: undefined,
          look: undefined,
          stages: [],
        });
      } catch (e) {
        update({ error: messageOf(e) });
      }
    },
    dispose() {
      ++epoch;
      stop();
      listeners.clear();
    },
  };
}

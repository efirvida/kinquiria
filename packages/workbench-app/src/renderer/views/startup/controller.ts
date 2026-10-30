import type { Methods, WorkbenchBridge } from "@kinquiria/workbench-server/protocol";

export type Session = Methods["project.session"]["result"];
export type Project = NonNullable<Session["active"]>;
type Stage = Methods["project.prepare"]["result"]["stages"][number];
export interface StartupState {
  desktop: boolean | undefined;
  session: Session | undefined;
  view: "closed" | "selector" | "new" | "loading";
  target: Project | undefined;
  stages: Stage[];
  error: string | undefined;
  generation: number;
}
const message = (e: unknown) =>
  e instanceof Error ? e.message.replace(/^[a-z_]+: /, "") : String(e);

/** Candidate preparation is deliberately separate from committed workspace identity. */
export function createStartup(bridge: WorkbenchBridge) {
  let state: StartupState = {
    desktop: undefined,
    session: undefined,
    view: "closed",
    target: undefined,
    stages: [],
    error: undefined,
    generation: 0,
  };
  const listeners = new Set<() => void>();
  let epoch = 0;
  let started: Promise<void> | undefined;
  let operation: (() => Promise<Session>) | undefined;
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
        update({ view: "selector", target: undefined, stages: [], error: session.error });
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
  async function run(restoring = false) {
    if (!operation) return;
    const version = ++epoch;
    update({ view: "loading", stages: [], error: undefined });
    try {
      const session = await operation();
      if (version !== epoch) return;
      adopt(session);
      update({ view: restoring ? "selector" : "closed", error: session.error ?? undefined });
    } catch (e) {
      if (version === epoch) update({ error: message(e) });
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
          update({
            desktop: true,
            view: session.active ? "closed" : "selector",
            error: session.error ?? undefined,
          });
          if (!session.active && session.last && !session.error) {
            const { last } = session;
            update({ target: last });
            operation = () => bridge.request("project.open", { path: last.path });
            await run(true);
          }
        } catch (e) {
          const code = (e as { code?: string }).code;
          // Only the explicit unsupported-method refusal identifies a fixed HTTP workspace.
          if (code === "unknown_method" || code === "unsupported_method")
            update({ desktop: false, view: "closed" });
          else update({ desktop: true, view: "selector", error: message(e) });
        }
      })();
      return started;
    },
    show(view: "selector" | "new") {
      update({ view, error: undefined });
    },
    async open(project: Project) {
      update({ target: project });
      operation = () => bridge.request("project.open", { path: project.path });
      await run();
    },
    async create(parent: string, name: string) {
      update({ target: { path: `${parent.replace(/[\\/]$/, "")}/${name}`, name } });
      operation = () => bridge.request("project.create", { parent, name });
      await run();
    },
    retry: () => run(),
    async clearRecent() {
      try {
        adopt(await bridge.request("project.clearRecent", {}));
      } catch (e) {
        update({ error: message(e) });
      }
    },
    async cancel() {
      ++epoch;
      try {
        adopt(await bridge.request("project.cancel", {}));
        update({ view: "closed", error: undefined, target: undefined, stages: [] });
      } catch (e) {
        update({ error: message(e) });
      }
    },
    dispose() {
      ++epoch;
      stop();
      listeners.clear();
    },
  };
}

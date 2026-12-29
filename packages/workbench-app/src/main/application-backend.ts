import type { Task, WorkbenchEvent } from "@kinquiria/workbench-server/protocol";
import type { ProjectBackend } from "./project-lifecycle.js";

/** The downloads the application runs, by the task they become; the open project's server has the same methods. */
const DOWNLOADS: Readonly<Record<string, (task: Task) => boolean>> = {
  "environments.pixi.download": (task) => task.kind === "managed_tool" && task.tool === "pixi",
  "manuscript.tectonic.download": (task) =>
    task.kind === "managed_tool" && task.tool === "tectonic",
  "manuscript.ltex.download": (task) => task.kind === "managed_tool" && task.tool === "ltex-plus",
  "manuscript.pandoc.download": (task) => task.kind === "managed_tool" && task.tool === "pandoc",
  "memory.engram.download": (task) => task.kind === "managed_tool" && task.tool === "engram",
  "proofs.lean.download": (task) => task.kind === "managed_tool" && task.tool === "lean",
  "settings.index.model.download": (task) =>
    task.kind === "embedding" && task.phase === "downloading_model",
};
const live = (task: Task) => task.state === "queued" || task.state === "running";

/**
 * The server that answers with no project open: Welcome and Settings. It is started by the first request that needs it. A
 * project that opens takes its place, except for a download it is still running: that one goes on, is listed with the
 * project's tasks, and the process ends with it. Two servers never fetch the same thing at once.
 */
export function createApplicationBackend(options: {
  start(): Promise<ProjectBackend>;
  emit(event: WorkbenchEvent): void;
  /** Whether a project is open: then the server is only kept for the downloads it runs. */
  replaced(): boolean;
}) {
  let starting: Promise<ProjectBackend> | undefined;
  const tasks = new Map<string, Task>();
  const running = () => [...tasks.values()].filter(live);

  function connect(): Promise<ProjectBackend> {
    if (starting !== undefined) return starting;
    const mine = options.start().then((backend) => {
      backend.subscribe((event) => {
        if (event.event === "task.updated") {
          const { task } = event.data as { task: Task };
          tasks.set(task.id, task);
        }
        options.emit(event);
        retire();
      });
      return backend;
    });
    starting = mine;
    // A server that did not start is tried again by the next request.
    mine.catch(() => {
      if (starting === mine) starting = undefined;
    });
    return mine;
  }

  async function close(): Promise<void> {
    const closing = starting;
    starting = undefined;
    await (await closing?.catch(() => undefined))?.close();
  }

  /** Ends the process once a project is open and nothing runs in it. */
  function retire(): void {
    if (options.replaced() && running().length === 0) void close().catch(() => undefined);
  }

  return {
    request: async (method: string, params: unknown): Promise<unknown> =>
      (await connect()).request(method, params),
    /** Whether a request made with a project open is about a download that this server runs. */
    owns(method: string, params: unknown): boolean {
      if (starting === undefined) return false;
      const { taskId } = (params ?? {}) as { taskId?: unknown };
      if (typeof taskId === "string" && tasks.has(taskId)) return true;
      const matches = Object.hasOwn(DOWNLOADS, method) ? DOWNLOADS[method] : undefined;
      return matches !== undefined && running().some(matches);
    },
    /** Every download it ran since the application started, for the list of tasks. */
    tasks: (): readonly Task[] => [...tasks.values()],
    retire,
    close,
  };
}

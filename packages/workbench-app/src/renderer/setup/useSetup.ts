import type { Task } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../bridge/bridge";
import { isTaskOf, METHODS_OF, SETUP_IDS, type SetupId, type SetupTask } from "./setup-items";

export interface Setup {
  /** What this computer has; `undefined` while it is looked at for the first time. */
  readonly found: ReturnType<typeof useRequest<"startup.readiness">>;
  /** The last download of an item. */
  task(id: SetupId): SetupTask | undefined;
  /** What the application answered to the last press on an item, when it refused. */
  readonly refused: Readonly<Partial<Record<SetupId, string>>>;
  /** `choice`: which one, of an item that gives several to choose from. */
  download(id: SetupId, choice?: string): void;
  cancel(id: SetupId): void;
  remove(id: SetupId): void;
}

/** What the application can download, live: what is on this computer, and the downloads that run in the background. */
export function useSetup(): Setup {
  const bridge = useBridge();
  const found = useRequest("startup.readiness", {});
  const listed = useRequest("tasks.list", {});
  const [tasks, setTasks] = useState<Partial<Record<SetupId, SetupTask>>>({});
  /** Downloads that are done, until the computer has been looked at again: they are still shown as arriving. */
  const [arrived, setArrived] = useState<readonly SetupId[]>([]);
  const [refused, setRefused] = useState<Partial<Record<SetupId, string>>>({});
  const { reload, data } = found;

  const keep = useCallback((all: readonly Task[], over: boolean) => {
    const last: Partial<Record<SetupId, SetupTask>> = {};
    for (const task of all) for (const id of SETUP_IDS) if (isTaskOf(id, task)) last[id] = task;
    if (Object.keys(last).length > 0)
      setTasks((known) => (over ? { ...known, ...last } : { ...last, ...known }));
  }, []);
  useEffect(() => {
    if (listed.data !== undefined) keep(listed.data.tasks, false);
  }, [listed.data, keep]);
  useEvent("task.updated", ({ task }) => {
    keep([task], true);
    const id = SETUP_IDS.find((candidate) => isTaskOf(candidate, task));
    if (id === undefined || task.state !== "done") return;
    setArrived((known) => [...known, id]);
    reload();
  });
  useEvent("environments.changed", reload);
  useEvent("providers.changed", reload);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the new answer is the reason.
  useEffect(() => setArrived([]), [data]);

  const act = useCallback((id: SetupId, work: () => Promise<unknown>) => {
    setRefused(({ [id]: _, ...rest }) => rest);
    work().catch((error: unknown) => setRefused((known) => ({ ...known, [id]: messageOf(error) })));
  }, []);
  return {
    found,
    task: (id) => {
      const task = tasks[id];
      return task && arrived.includes(id) ? { ...task, state: "running" } : task;
    },
    refused,
    download: (id, choice) =>
      act(id, () =>
        id === "meaning" && choice !== undefined
          ? bridge.request(METHODS_OF[id].download, { consent: true, model: choice })
          : bridge.request(METHODS_OF[id].download, { consent: true }),
      ),
    cancel: (id) => {
      const task = tasks[id];
      if (task) act(id, () => bridge.request(METHODS_OF[id].cancel, { taskId: task.id }));
    },
    remove: (id) =>
      act(id, async () => {
        await bridge.request(METHODS_OF[id].remove, {});
        reload();
      }),
  };
}

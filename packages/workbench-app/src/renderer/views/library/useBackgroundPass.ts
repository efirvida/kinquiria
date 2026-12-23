import { useEffect, useState } from "react";
import { messageOf, refusalOf, useEvent, useRequest } from "../../bridge/bridge";

type Pass = { id: string; kind: string; libraryId: string; state: string };

/**
 * A pass over the shown library (or every writable one of the project) that runs in the server: it is started and then
 * followed. A pass already running for the library is followed, never started twice, and the ones the server already
 * holds (`tasks.list`) are found again after a reload.
 */
export function useBackgroundPass<T extends Pass>(
  kind: T["kind"],
  libraryId: string | null,
  begin: () => Promise<{ taskId: string }>,
) {
  const [taskId, setTaskId] = useState<string>();
  const [tasks, setTasks] = useState<Record<string, T>>({});
  const [refusal, setRefusal] = useState<{ code: string | undefined; message: string }>();
  const listed = useRequest("tasks.list", {});
  useEffect(() => {
    const known = (listed.data?.tasks ?? []).filter((task) => task.kind === kind) as unknown as T[];
    setTasks((current) => ({ ...Object.fromEntries(known.map((t) => [t.id, t])), ...current }));
  }, [listed.data, kind]);
  useEvent("task.updated", ({ task }) => {
    if (task.kind === kind)
      setTasks((current) => ({ ...current, [task.id]: task as unknown as T }));
  });

  const running = Object.values(tasks).find(
    (task) =>
      task.libraryId === (libraryId ?? "") && (task.state === "queued" || task.state === "running"),
  );
  const task = taskId === undefined ? running : tasks[taskId];

  const start = async () => {
    setRefusal(undefined);
    if (running !== undefined) {
      setTaskId(running.id);
      return;
    }
    setTaskId(undefined);
    try {
      setTaskId((await begin()).taskId);
    } catch (failure) {
      setRefusal({ code: refusalOf(failure).code, message: messageOf(failure) });
    }
  };
  return {
    task,
    running,
    refusal,
    start,
    /** Lets go of a pass that ended, so the next one is asked for from the beginning. */
    forget: () => {
      if (running === undefined) setTaskId(undefined);
      setRefusal(undefined);
    },
  };
}

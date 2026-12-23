import { type ReactNode, useEffect, useState } from "react";
import { messageOf, useEvent, useRequest } from "../../bridge/bridge";
import { Icon, type IconName } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";

/**
 * The progress block of a library-wide pass that runs in the server (docs/design/mockups/library.html #fta, and
 * library-enrichment.html #enr share it): where it is, the bar, the reference being looked up, what went wrong, the running
 * counts. `children` are what a pass adds between the error and the counts (a site waiting for the person).
 */
export function TaskRun({
  label,
  state,
  done,
  total,
  current,
  verb,
  error,
  counts,
  children,
}: {
  /** Names the bar: "Getting full texts". */
  label: string;
  state: "queued" | "running" | "done" | "failed" | "cancelled" | undefined;
  done: number;
  total: number;
  /** The references being looked up now, as `library:source`. */
  current: readonly string[];
  /** What is being done to them: "Looking up". */
  verb: string;
  error: string | undefined;
  counts: readonly { tone: Tone; icon: IconName; label: string; value: number }[];
  children?: ReactNode;
}) {
  const finished = state !== undefined && state !== "queued" && state !== "running";
  const percent = total === 0 ? (finished ? 100 : 0) : Math.round((done / total) * 100);
  return (
    <div className="fta-run">
      <div className="prog-top">
        {finished ? (
          <>
            <b>
              {done} of {total} done
            </b>
            {state === "done" && (
              <StatusLabel tone="on" icon="check-circle">
                Finished
              </StatusLabel>
            )}
            {state === "cancelled" && (
              <StatusLabel tone="off" icon="minus-circle">
                Cancelled
              </StatusLabel>
            )}
            {state === "failed" && (
              <StatusLabel tone="error" icon="x-circle">
                Failed
              </StatusLabel>
            )}
          </>
        ) : (
          <>
            <b>
              Reference {Math.min(done + 1, Math.max(total, 1))} of {total}
            </b>
            <StatusLabel tone="on" icon="clock">
              Running in the background
            </StatusLabel>
          </>
        )}
        <span className="meta">{percent} %</span>
      </div>
      <span
        className="progress"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={`Reference ${done} of ${total}`}
      >
        <span style={{ width: `${percent}%` }} />
      </span>
      {!finished && current[0] !== undefined && (
        <p className="current-file">
          <Icon name="file-text" />
          <span>{verb}</span>
          <code>{current[0]}</code>
          {current.length > 1 && (
            <span className="meta">and {current.length - 1} more at the same time</span>
          )}
        </p>
      )}
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {!finished && children}
      <dl className="counts" aria-label="Running counts">
        {counts.map((count) => (
          <div key={count.label}>
            <dt>
              <StatusLabel tone={count.tone} icon={count.icon}>
                {count.label}
              </StatusLabel>
            </dt>
            <dd>{count.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type Pass = { id: string; kind: string; libraryId: string; state: string };

/**
 * A pass the toolbar starts for the shown library (or every writable one on the path) and follows: the dialog
 * opens on the click, a pass already running for the library is shown again rather than started twice, and
 * the passes the server already holds (`tasks.list`) are found again after a reload.
 */
export function useBackgroundPass<T extends Pass>(
  kind: T["kind"],
  libraryId: string | null,
  begin: () => Promise<{ taskId: string }>,
  /** Called when a new pass is about to start. */
  reset?: () => void,
) {
  const [open, setOpen] = useState(false);
  const [taskId, setTaskId] = useState<string>();
  const [tasks, setTasks] = useState<Record<string, T>>({});
  const [error, setError] = useState<string>();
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
    setError(undefined);
    setOpen(true);
    if (running !== undefined) {
      setTaskId(running.id);
      return;
    }
    setTaskId(undefined);
    reset?.();
    try {
      setTaskId((await begin()).taskId);
    } catch (failure) {
      setOpen(false);
      setError(messageOf(failure));
    }
  };
  return { open, close: () => setOpen(false), task, running, error, start };
}

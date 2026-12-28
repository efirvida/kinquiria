import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useBridge, useEvent } from "../../bridge/bridge";
import { Modal } from "../../ui/Modal";
import { unsavedGuard } from "../../unsaved";

interface Asking {
  /** The jobs that ran when it was asked. */
  readonly names: readonly string[];
  go(): void;
  cancelled(): void;
}

/**
 * The question before leaving a project with jobs running (analysis.html#leave): closing it stops them. The names of the jobs are kept up
 * to date in the guard, which holds the window's close.
 */
export function useJobsAsk(project: string | undefined): {
  /** Goes on at once when nothing runs. */
  ask(go: () => void, cancelled?: () => void): void;
  dialog: ReactNode;
} {
  const { t } = useLingui();
  const bridge = useBridge();
  const [asking, setAsking] = useState<Asking>();
  /** The names of the jobs that run, by their ids. */
  const running = useRef(new Map<string, string>());
  const tell = useCallback(() => unsavedGuard.setJobs([...running.current.values()]), []);
  useEvent("task.updated", ({ task }) => {
    // One on another computer goes on there.
    if (task.kind !== "job" || task.far === true) return;
    if (task.state === "running") running.current.set(task.id, task.name);
    else running.current.delete(task.id);
    tell();
  });
  useEffect(() => {
    if (project === undefined) return;
    let here = true;
    // A page that is loaded again finds what already runs.
    bridge.request("tasks.list", {}).then(
      ({ tasks }) => {
        if (!here) return;
        for (const task of tasks)
          if (task.kind === "job" && task.far !== true) running.current.set(task.id, task.name);
        tell();
      },
      () => undefined,
    );
    return () => {
      here = false;
      running.current.clear();
      tell();
    };
  }, [bridge, project, tell]);
  const ask = useCallback((go: () => void, cancelled: () => void = () => undefined) => {
    const names = unsavedGuard.jobs();
    if (names.length === 0) go();
    else setAsking({ names, go, cancelled });
  }, []);
  const end = (then: (() => void) | undefined) => {
    setAsking(undefined);
    then?.();
  };
  const [name] = asking?.names ?? [];
  const many = asking?.names.length ?? 0;
  const dialog = asking !== undefined && (
    <Modal
      title={many === 1 ? t`Close with a job running?` : t`Close with ${many} jobs running?`}
      alert
      className="an-dialog"
      onCancel={() => end(asking.cancelled)}
    >
      <p className="dialog-note">
        {many === 1
          ? t`“${name}” is stopped when the project closes. It has a few seconds to save what it has, and what it had written is kept.`
          : t`They are stopped when the project closes. They have a few seconds to save what they have, and what they had written is kept.`}
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={() => end(asking.cancelled)}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          data-autofocus
          onClick={() => end(asking.go)}
        >
          {many === 1 ? t`Stop it and close` : t`Stop them and close`}
        </button>
      </div>
    </Modal>
  );
  return { ask, dialog };
}

import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Modal } from "../../ui/Modal";
import type { RestartThen } from "./restart";
import { variablesLost } from "./words";

/** What the person asked of the kernel: a restart and what follows it, or to stop it. */
export type KernelAsk = RestartThen | "stop";

/**
 * The question before a restart or a stop (notebook.html#restart, #restart-run, #restart-clear, #shutdown; ADR-0064): what is lost, and
 * for a restart "Do not ask me again". Its words count the variables the kernel holds now.
 */
export function KernelDialog({
  ask,
  path,
  running,
  onCancel,
  onConfirm,
}: {
  ask: KernelAsk;
  path: string;
  /** A cell is running: it stops too. */
  running: boolean;
  onCancel(): void;
  /** `never`: the person does not want to be asked again. */
  onConfirm(never: boolean): void;
}) {
  const { t } = useLingui();
  const held = useRequest("notebook.variables", { path });
  const [never, setNever] = useState(false);
  const count = held.data?.variables.length ?? 0;
  const lost = variablesLost(count);
  const title = {
    restart: t`Restart the kernel?`,
    runAll: t`Restart the kernel and run all cells?`,
    clearOutputs: t`Restart the kernel and clear all outputs?`,
    stop: t`Stop the kernel?`,
  }[ask];
  const confirm = {
    restart: t`Restart`,
    runAll: t`Restart and run all`,
    clearOutputs: t`Restart and clear outputs`,
    stop: t`Stop`,
  }[ask];
  const now = running ? t`The cell that is running stops.` : t`Nothing is running.`;
  return (
    <Modal title={title} alert className="an-dialog" onCancel={onCancel}>
      <p className="dialog-note">
        {ask === "clearOutputs"
          ? t`The variables and every output of this notebook are lost. The text and what you kept stay.`
          : ask === "runAll"
            ? t`${lost} Then all cells run from the first line.`
            : ask === "stop"
              ? t`${lost} It starts again by itself with the next run.`
              : `${lost} ${now}`}
      </p>
      {ask !== "stop" && (
        <label className="ask-remember">
          <input
            type="checkbox"
            checked={never}
            onChange={(event) => setNever(event.target.checked)}
          />
          <span>
            <Trans>Do not ask me again</Trans>
          </span>
        </label>
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          data-autofocus
          onClick={() => onConfirm(never)}
        >
          {confirm}
        </button>
      </div>
    </Modal>
  );
}

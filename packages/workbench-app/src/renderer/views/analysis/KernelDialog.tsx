import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Modal } from "../../ui/Modal";
import { variablesLost } from "../notebook/words";
import { type KernelSource, useVariables } from "./kernelSource";
import type { RestartThen } from "./restart";

/** What the person asked of the kernel: a restart and what follows it, or to stop it. */
export type KernelAsk = RestartThen | "stop";

/**
 * The question before a restart or a stop (analysis.html and notebook.html: #restart, #restart-run, #restart-clear, #shutdown): what is lost, and
 * for a restart "Do not ask me again". Its words count the variables the kernel holds now.
 */
export function KernelDialog({
  ask,
  source,
  running,
  onCancel,
  onConfirm,
}: {
  ask: KernelAsk;
  source: KernelSource;
  /** Something is running: it stops too. */
  running: boolean;
  onCancel(): void;
  /** `never`: the person does not want to be asked again. */
  onConfirm(never: boolean): void;
}) {
  const { t } = useLingui();
  const script = "console" in source;
  const held = useVariables(source);
  const [never, setNever] = useState(false);
  const count = held.data?.variables.length ?? 0;
  const lost = variablesLost(count, script);
  const title = {
    restart: t`Restart the kernel?`,
    runAll: script ? t`Restart and run the file?` : t`Restart the kernel and run all cells?`,
    clearOutputs: t`Restart the kernel and clear all outputs?`,
    stop: t`Stop the kernel?`,
  }[ask];
  const confirm = {
    restart: t`Restart`,
    runAll: script ? t`Restart and run` : t`Restart and run all`,
    clearOutputs: t`Restart and clear outputs`,
    stop: t`Stop`,
  }[ask];
  const now = !running
    ? t`Nothing is running.`
    : script
      ? t`What is running stops.`
      : t`The cell that is running stops.`;
  return (
    <Modal title={title} alert className="an-dialog" onCancel={onCancel}>
      <p className="dialog-note">
        {ask === "clearOutputs"
          ? t`The variables and every output of this notebook are lost. The text and what you kept stay.`
          : ask === "runAll"
            ? script
              ? t`${lost} Then the file runs from the first line.`
              : t`${lost} Then all cells run from the first line.`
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

import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { baseName } from "../../outputs/types";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { when } from "../../ui/when";
import { duration } from "../notebook/runrecord";

/** The arguments a script is run with and the folder it runs in, kept for the file (analysis.html#arguments). */
export function ArgumentsDialog({
  path,
  kept,
  onClose,
}: {
  path: string;
  kept: { readonly arguments: string; readonly folder: string };
  /** `saved` when what is kept changed. */
  onClose(saved: boolean): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const home = t`the project folder`;
  const [args, setArgs] = useState(kept.arguments);
  const [folder, setFolder] = useState(kept.folder === "" ? home : kept.folder);
  const [failure, setFailure] = useState<string>();
  const save = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await bridge.request("scripts.configure", {
        path,
        arguments: args,
        folder: folder.trim() === home ? "" : folder,
      });
      onClose(true);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  return (
    <Modal title={t`Arguments and folder`} className="an-dialog" onCancel={() => onClose(false)}>
      <p className="dialog-note">
        <Trans>They are kept for this file.</Trans>
      </p>
      <form onSubmit={(event) => void save(event)}>
        <div className="dialog-field">
          <label className="field-label" htmlFor={`${id}-line`}>
            <Trans>Arguments</Trans>
          </label>
          <input
            className="input mono"
            id={`${id}-line`}
            data-autofocus
            placeholder="--batch B1 --plot"
            spellCheck={false}
            value={args}
            onChange={(event) => setArgs(event.target.value)}
          />
        </div>
        <div className="dialog-field">
          <label className="field-label" htmlFor={`${id}-dir`}>
            <Trans>Folder it runs in</Trans>
          </label>
          <input
            className="input mono"
            id={`${id}-dir`}
            spellCheck={false}
            value={folder}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setFolder(event.target.value)}
          />
        </div>
        {failure !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={() => onClose(false)}>
            <Trans>Cancel</Trans>
          </button>
          <button className="btn btn-primary" type="submit">
            <Trans>Save</Trans>
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Every run of a script that the project's record has, the last one first (analysis.html#runs). */
export function RunsDialog({ path, onClose }: { path: string; onClose(): void }) {
  const { t } = useLingui();
  const list = useRequest("scripts.runs", { path });
  const name = baseName(path);
  const runs = list.data?.runs ?? [];
  const results = { ok: t`Finished`, error: t`Failed`, cancelled: t`Stopped` };
  return (
    <Modal title={t`Runs of ${name}`} className="an-dialog is-wide" onCancel={onClose}>
      <p className="dialog-note">
        <Trans>A run from a clean start does not depend on what ran before it.</Trans>
      </p>
      {list.error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {list.error}
        </p>
      )}
      {list.data !== undefined && runs.length === 0 ? (
        <p className="meta an-none">
          <Trans>This file has not run yet.</Trans>
        </p>
      ) : (
        <div className="tbl an-runs">
          <table className="table runs-table" aria-label={t`Runs`}>
            <colgroup>
              <col />
              <col />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">
                  <Trans context="the number of a run">Run</Trans>
                </th>
                <th scope="col">
                  <Trans>What</Trans>
                </th>
                <th scope="col">
                  <Trans>When</Trans>
                </th>
                <th scope="col">
                  <Trans>Time</Trans>
                </th>
                <th scope="col">
                  <Trans>Result</Trans>
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const { from, to, job } = run;
                return (
                  <tr key={run.run}>
                    <td className="tnum">{String(run.run).padStart(4, "0")}</td>
                    <td>
                      {job !== undefined
                        ? t`Job: ${job}`
                        : from === undefined || to === undefined
                          ? run.clean
                            ? t`The file, clean start`
                            : t`The file`
                          : from === to
                            ? t`Line ${from}`
                            : t`Lines ${from} to ${to}`}
                    </td>
                    <td className="tnum">{when(run.at)}</td>
                    <td className="tnum">{duration(run.seconds)}</td>
                    <td>{results[run.status]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

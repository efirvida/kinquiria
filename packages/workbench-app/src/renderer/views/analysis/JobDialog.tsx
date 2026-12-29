import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useId, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { baseName } from "../../outputs/types";
import { Field } from "../../ui/Field";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { PickFile } from "../../ui/PickFile";
import { FarFields, useFarJob } from "../computers/FarFields";
import type { FarJob } from "../computers/types";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
/** The value of "This computer" in the list: every other has a name. */
const HERE = "";

function Pick({
  label,
  value,
  choices,
  onPick,
}: {
  label: string;
  value: number;
  choices: readonly (readonly [number, string])[];
  onPick(value: number): void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select
          className="select"
          id={id}
          value={value}
          onChange={(event) => onPick(Number(event.target.value))}
        >
          {choices.map(([seconds, words]) => (
            <option key={seconds} value={seconds}>
              {words}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/**
 * Makes a job of a script, or of a notebook down to one of its cells (analysis.html#job, notebook.html#job): its name, when it is stopped
 * at the latest and the time it then has to save. With another computer added, it also says where (#job-cluster, ADR-0087).
 */
export function JobDialog({
  path,
  cell,
  again,
  ready,
  onClose,
}: {
  path: string;
  /** Of a notebook: the last cell that runs, counted from one. */
  cell?: number;
  /** A job that was sent to another computer and is sent again: what it asked for is what is shown. */
  again?: FarJob | undefined;
  /** Saves what is on the screen, because what runs is the file; false when it cannot be saved. */
  ready(): Promise<boolean>;
  onClose(started: boolean): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const file = baseName(path);
  const stem = file.replace(/\.[^.]+$/, "");
  const [name, setName] = useState(
    again?.name ?? (cell === undefined ? stem : t`${stem}, cell ${cell}`),
  );
  const [where, setWhere] = useState(again?.computer ?? HERE);
  const [most, setMost] = useState(2 * HOUR);
  const [grace, setGrace] = useState(MINUTE);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const others = useRequest("computers.list", {}).data;
  const stays = others?.stays === true;
  const computers = (others?.computers ?? []).map(({ computer }) => computer);
  const there = stays ? undefined : computers.find(({ name: one }) => one === where);
  const computer = there?.name;
  const { runsOn, holder = "" } = there?.traits ?? {};
  const far = useFarJob(there, path, again);
  const start = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailure(undefined);
    try {
      if (!(await ready())) {
        setFailure(t`The file could not be saved, and a job runs what is saved.`);
        return;
      }
      const said = { path, name: name.trim() === "" ? stem : name };
      const cells = cell === undefined ? {} : { cells: cell };
      if (computer !== undefined) {
        if (far.asks === undefined) return;
        await bridge.request("computers.send", { computer, ...said, ...far.asks, ...cells });
        onClose(true);
        return;
      }
      const answer = await bridge.request("jobs.start", {
        ...said,
        maxSeconds: most,
        graceSeconds: grace,
        ...cells,
      });
      if ("reason" in answer) setFailure(answer.reason);
      else onClose(true);
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Modal
        title={cell === undefined ? t`Run ${file} as a job` : t`Run cell ${cell} as a job`}
        className="an-dialog"
        onCancel={() => onClose(false)}
      >
        <p className="dialog-note">
          {runsOn === "own-machines"
            ? t`It is sent to ${holder} with the files below, and runs on a machine of its own. It starts clean. When it ends, what it made is copied here: if the application is closed for long then, ${holder} ends the machine and that is lost.`
            : computer !== undefined
              ? t`It is sent to ${computer} and goes on there, even with this computer off. It starts clean.`
              : cell === undefined
                ? t`A job goes on in the background until you close the application, even if you close this file. It starts clean: it does not see the variables you have now.`
                : t`A job goes on in the background until you close the application, even if you close this notebook. It starts clean and runs the cells above first: it does not see the variables you have now.`}
        </p>
        <form onSubmit={(event) => void start(event)}>
          <div className="dialog-field">
            <label className="field-label" htmlFor={`${id}-name`}>
              <Trans>Name</Trans>
            </label>
            <input
              className="input"
              id={`${id}-name`}
              data-autofocus
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          {computers.length > 0 && (
            <Field
              label={t`Where it runs`}
              {...(stays
                ? {
                    help: t`The settings of this project say that no job is sent to another computer.`,
                  }
                : {})}
            >
              {(field) => (
                <select
                  className="select"
                  id={field}
                  disabled={stays}
                  value={computer ?? HERE}
                  onChange={(event) => setWhere(event.target.value)}
                >
                  <option value={HERE}>{t`This computer`}</option>
                  {computers.map(({ name: one }) => (
                    <option key={one} value={one}>
                      {one}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          {computer !== undefined ? (
            <FarFields far={far} path={path} />
          ) : (
            <>
              <Pick
                label={t`Stop it at the latest after`}
                value={most}
                onPick={setMost}
                choices={[
                  [30 * MINUTE, t`30 minutes`],
                  [2 * HOUR, t`2 hours`],
                  [8 * HOUR, t`8 hours`],
                  [24 * HOUR, t`1 day`],
                  [72 * HOUR, t`3 days`],
                ]}
              />
              <Fold
                label={<span className="label">{t`More`}</span>}
                end={<span className="meta">{t`time to finish`}</span>}
              >
                <Pick
                  label={t`When the time is over, wait this long so that it can save`}
                  value={grace}
                  onPick={setGrace}
                  choices={[
                    [10, t`10 seconds`],
                    [MINUTE, t`60 seconds`],
                    [5 * MINUTE, t`5 minutes`],
                  ]}
                />
              </Fold>
            </>
          )}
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
            <button
              className="btn btn-primary"
              type="submit"
              disabled={busy || (computer !== undefined && far.asks === undefined)}
            >
              {computer === undefined ? t`Start the job` : t`Send the job`}
            </button>
          </div>
        </form>
      </Modal>
      {far.adding && (
        <PickFile
          title={t`Send another file`}
          action={t`Add`}
          without={path}
          onPick={(one) => {
            far.setAdding(false);
            far.add(one);
          }}
          onClose={() => far.setAdding(false)}
        />
      )}
    </>
  );
}

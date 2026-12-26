import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { PrintedOutput } from "../../outputs/Outputs";
import { baseName } from "../../outputs/types";
import { Fold } from "../../ui/Fold";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { Modal } from "../../ui/Modal";
import { openInFiles } from "../../ui/open-file";
import { clock, when } from "../../ui/when";
import { duration, memory } from "../notebook/runrecord";

type Job = Methods["jobs.list"]["result"]["jobs"][number];

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** A time of the clock, with its day when it is another one. */
const hourOf = (iso: string): string => {
  const at = new Date(iso);
  return at.toDateString() === new Date().toDateString() ? clock(at) : when(iso);
};

/**
 * Makes a job of a script, or of a notebook down to one of its cells (analysis.html#job, notebook.html#job): its name, when it is stopped
 * at the latest and the time it then has to save.
 */
export function JobDialog({
  path,
  cell,
  ready,
  onClose,
}: {
  path: string;
  /** Of a notebook: the last cell that runs, counted from one. */
  cell?: number;
  /** Saves what is on the screen, because what runs is the file; false when it cannot be saved. */
  ready(): Promise<boolean>;
  onClose(started: boolean): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const file = baseName(path);
  const stem = file.replace(/\.[^.]+$/, "");
  const [name, setName] = useState(cell === undefined ? stem : t`${stem}, cell ${cell}`);
  const [most, setMost] = useState(2 * HOUR);
  const [grace, setGrace] = useState(MINUTE);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const start = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailure(undefined);
    try {
      if (!(await ready())) {
        setFailure(t`The file could not be saved, and a job runs what is saved.`);
        return;
      }
      const answer = await bridge.request("jobs.start", {
        path,
        name: name.trim() === "" ? stem : name,
        maxSeconds: most,
        graceSeconds: grace,
        ...(cell === undefined ? {} : { cells: cell }),
      });
      if ("reason" in answer) setFailure(answer.reason);
      else onClose(true);
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const pick = (
    of: string,
    label: ReactNode,
    value: number,
    set: (value: number) => void,
    choices: readonly (readonly [number, string])[],
  ) => (
    <div className="dialog-field">
      <label className="field-label" htmlFor={`${id}-${of}`}>
        {label}
      </label>
      <select
        className="select"
        id={`${id}-${of}`}
        value={value}
        onChange={(event) => set(Number(event.target.value))}
      >
        {choices.map(([seconds, words]) => (
          <option key={seconds} value={seconds}>
            {words}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <Modal
      title={cell === undefined ? t`Run ${file} as a job` : t`Run cell ${cell} as a job`}
      className="an-dialog"
      onCancel={() => onClose(false)}
    >
      <p className="dialog-note">
        {cell === undefined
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
        {pick("max", <Trans>Stop it at the latest after</Trans>, most, setMost, [
          [30 * MINUTE, t`30 minutes`],
          [2 * HOUR, t`2 hours`],
          [8 * HOUR, t`8 hours`],
          [24 * HOUR, t`1 day`],
          [72 * HOUR, t`3 days`],
        ])}
        <Fold
          label={<span className="label">{t`More`}</span>}
          end={<span className="meta">{t`time to finish`}</span>}
        >
          {pick(
            "grace",
            <Trans>When the time is over, wait this long so that it can save</Trans>,
            grace,
            setGrace,
            [
              [10, t`10 seconds`],
              [MINUTE, t`60 seconds`],
              [5 * MINUTE, t`5 minutes`],
            ],
          )}
        </Fold>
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
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <Trans>Start the job</Trans>
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** What a job printed and drew. It is asked for when the person opens it, and again when `job` says there is more. */
function Printed({ id, version }: { id: string; version: number }) {
  const read = useRequest("jobs.read", { id });
  const { reload } = read;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` says that it printed more
  useEffect(reload, [version, reload]);
  const outputs = read.data?.outputs ?? [];
  if (read.data === undefined) return <p className="meta">{read.error}</p>;
  if (outputs.length === 0)
    return (
      <p className="meta">
        <Trans>Nothing yet.</Trans>
      </p>
    );
  return outputs.map((output, at) =>
    output.output_type === "error" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: what was printed has no identity but its place
      <pre key={at} className="out-text is-error">
        {`${output.ename}: ${output.evalue}`}
      </pre>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: as above
      <PrintedOutput key={at} output={output} />
    ),
  );
}

function JobCard({
  job,
  version,
  onFailure,
}: {
  job: Job;
  version: number;
  onFailure(problem: unknown): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [open, setOpen] = useState(false);
  const { id, name, state, files = [], seconds = 0, cpuSeconds, peakRssKb } = job;
  const took = duration(seconds);
  const limit = duration(job.maxSeconds);
  const said = {
    running: t`running`,
    finished: t`finished`,
    failed: t`failed`,
    stopped: t`stopped`,
    limit: t`stopped`,
    closed: t`stopped`,
  }[state];
  const kept = files.length > 0;
  const count = plural(files.length, { one: "# file", other: "# files" });
  const all = size(files.reduce((sum, file) => sum + file.bytes, 0));
  const words = (): string => {
    switch (state) {
      case "running": {
        const at = hourOf(job.at);
        const by = job.endsBy ?? job.at;
        const end = hourOf(by);
        const left = Math.max(0, (Date.parse(by) - Date.now()) / 1000);
        const rest = duration(left < MINUTE ? left : Math.round(left / MINUTE) * MINUTE);
        return left === 0
          ? t`Started ${at}. Its time is over, and it is saving what it has.`
          : t`Started ${at}. It stops at ${end} at the latest, in ${rest}.`;
      }
      case "finished":
        return kept ? t`${took}, ${count}, ${all}` : took;
      case "limit":
        return kept
          ? t`It reached its limit of ${limit}. What it had written is kept.`
          : t`It reached its limit of ${limit}.`;
      case "failed":
        return t`It failed after ${took}.`;
      case "stopped":
        return kept
          ? t`You stopped it after ${took}. What it had written is kept.`
          : t`You stopped it after ${took}.`;
      case "closed":
        return t`The application was closed while it ran.`;
    }
  };
  const processor = duration(cpuSeconds ?? 0);
  const most = memory(peakRssKb ?? 0);
  const first = files[0];
  const opening = (
    <>
      <Icon name="folder-open" />
      <Trans>Open its files</Trans>
    </>
  );
  return (
    <article className="job" aria-label={name}>
      <div className="job-head">
        <span className="job-name">{name}</span>
        <span
          className={`job-state${state === "finished" ? " is-ok" : state === "running" ? "" : " is-fail"}`}
        >
          <Icon name={state === "finished" ? "check" : state === "running" ? "clock" : "alert"} />
          {said}
        </span>
      </div>
      <p className="meta tnum">{words()}</p>
      <div className="card-actions">
        {state === "running" ? (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => void bridge.request("jobs.stop", { id }).catch(onFailure)}
          >
            <Trans>Stop the job</Trans>
          </button>
        ) : (
          <>
            {first !== undefined &&
              (files.length === 1 ? (
                <button
                  className="btn btn-sm"
                  type="button"
                  title={first.path}
                  onClick={() => openInFiles(first.path)}
                >
                  {opening}
                </button>
              ) : (
                <MenuButton
                  look="analysis"
                  className="btn btn-sm"
                  label={t`Files of ${name}`}
                  rows={() =>
                    files.map((file) => ({
                      label: file.path,
                      hint: size(file.bytes),
                      run: () => openInFiles(file.path),
                    }))
                  }
                >
                  {opening}
                </MenuButton>
              ))}
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              onClick={() => void bridge.request("jobs.forget", { id }).catch(onFailure)}
            >
              <Trans>Take out of the list</Trans>
            </button>
          </>
        )}
      </div>
      <Fold
        label={<span className="label">{t`What it printed`}</span>}
        end={
          <span className="meta">
            {cpuSeconds === undefined || cpuSeconds === 0
              ? ""
              : t`${processor} of processor, ${most}`}
          </span>
        }
        onToggle={setOpen}
      >
        {open && <Printed id={id} version={version} />}
      </Fold>
    </article>
  );
}

/** The jobs of a script or of a notebook, in its Results (analysis.html#jobs). With none, nothing is drawn. */
export function Jobs({
  path,
  of,
  started,
}: {
  path: string;
  of: "script" | "notebook";
  /** How many jobs the person started here: the list comes into sight with each. */
  started: number;
}) {
  const { t } = useLingui();
  const list = useRequest("jobs.list", { path });
  const { reload } = list;
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState<string>();
  useEvent("jobs.changed", (changed) => {
    if (changed.path !== path) return;
    reload();
    setVersion((now) => now + 1);
  });
  const jobs = list.data?.jobs ?? [];
  const place = useRef<HTMLElement>(null);
  const seen = useRef(started);
  const newest = jobs[0]?.id;
  useEffect(() => {
    if (newest === undefined || seen.current === started) return;
    seen.current = started;
    place.current?.querySelector(".job")?.scrollIntoView({ block: "nearest" });
  }, [newest, started]);
  // The time that is left is said to the minute.
  const running = jobs.some(({ state }) => state === "running");
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((now) => now + 1), 20_000);
    return () => clearInterval(timer);
  }, [running]);
  const problem = failure ?? list.error;
  if (jobs.length === 0 && problem === undefined) return null;
  return (
    <section
      ref={place}
      aria-label={of === "script" ? t`Jobs of this script` : t`Jobs of this notebook`}
    >
      <div className="an-h an-vars">
        <h2 className="section-label">
          {of === "script" ? t`Jobs of this script` : t`Jobs of this notebook`}
        </h2>
      </div>
      {problem !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {problem}
        </p>
      )}
      {jobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          version={version}
          onFailure={(error) => setFailure(messageOf(error))}
        />
      ))}
    </section>
  );
}

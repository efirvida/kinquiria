import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { Tabs } from "../../ui/Tabs";
import { hourOf } from "../analysis/hour";
import { ChangeComputer, RemoveComputer } from "./ComputerDialogs";
import { StateOf } from "./FarJob";
import type { About, FarJob } from "./types";
import { isActive, longest, sofar, span } from "./words";

type Tab = "jobs" | "queues" | "details";
const WIDTHS = [undefined, 120, 90, 170];

function JobTable({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  const { t } = useLingui();
  return (
    <div className="tbl">
      <table className="table" aria-labelledby={labelledBy}>
        <colgroup>
          {WIDTHS.map((width) => (
            <col key={width ?? 0} {...(width === undefined ? {} : { style: { width } })} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {[t`Job`, t`State`, t`Queue`, t`Time`].map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** One computer (computers.html): the jobs that were sent, the others of the account, its queues, and how it is reached. */
export function ComputerPage({
  about,
  chosen,
  onChoose,
  onNew,
}: {
  about: About;
  chosen: string | undefined;
  onChoose(id: string): void;
  onNew(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [tab, setTab] = useState<Tab>("jobs");
  const [asking, setAsking] = useState<"change" | "remove">();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { computer, jobs, others, queues } = about;
  const { name, folder, version, answered, silent } = computer;
  const before = computer.before.trim();
  const at = answered === undefined ? "" : hourOf(answered);
  const since = silent === undefined ? "" : hourOf(silent.since);
  const said = silent?.said ?? "";
  const held = computer.bytes === undefined ? undefined : size(computer.bytes);
  // Between two answers the time goes on.
  const gone = answered === undefined ? 0 : Math.max(0, (Date.now() - Date.parse(answered)) / 1000);
  const timeOf = (job: { state: FarJob["state"]; seconds?: number; maxSeconds?: number }) => {
    if (silent !== undefined && isActive(job)) return t`since ${since}`;
    const active = job.state === "running" || job.state === "waiting";
    const time = active ? sofar((job.seconds ?? 0) + gone) : span(job.seconds ?? 0);
    if (job.state === "sending" || job.state === "unsent") return "";
    if (job.state === "waiting") return t`for ${time}`;
    if (job.state !== "running" || job.maxSeconds === undefined) return time;
    const most = span(job.maxSeconds);
    return t`${time} of ${most}`;
  };
  const ask = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("computers.ask", { name });
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const panel = (id: Tab, label: string, children: ReactNode) => (
    <section
      className="env-panel cp-panel"
      role="tabpanel"
      id={`panel-computer-${id}`}
      aria-labelledby={`tab-computer-${id}`}
      aria-label={label}
      hidden={tab !== id}
    >
      {children}
    </section>
  );
  const names = { jobs: t`Jobs`, queues: t`Queues`, details: t`Details` };
  const taken = (many: number | undefined, most: number | undefined) => {
    const now = many ?? 0;
    return most === undefined ? String(now) : t`${now} of ${most}`;
  };
  return (
    <div className="env-scroll">
      <header className="env-head">
        <div className="grow">
          <div className="env-title-row">
            <h1>{name}</h1>
          </div>
          <p className="meta">
            {silent !== undefined && at !== ""
              ? t`Slurm ${version}, last answer at ${at}`
              : at === ""
                ? t`Slurm ${version}, asking it now`
                : t`Slurm ${version}, asked at ${at}`}
          </p>
        </div>
        <button className="btn btn-sm" type="button" disabled={busy} onClick={() => void ask()}>
          <Icon name="refresh" />
          <Trans>Ask now</Trans>
        </button>
        <MenuButton
          look="analysis"
          className="btn btn-ghost btn-icon btn-sm"
          label={t`Computer`}
          name={t`More actions`}
          title={t`More actions`}
          rows={() => [
            { label: t`Change…`, icon: "pencil", run: () => setAsking("change") },
            { label: t`Add a computer…`, icon: "plus", run: onNew },
            "-",
            { label: t`Take it out…`, icon: "trash", run: () => setAsking("remove") },
          ]}
        >
          <Icon name="more" />
        </MenuButton>
      </header>
      <Tabs<Tab>
        prefix="computer"
        label={t`About this computer`}
        look="sub"
        tabs={(["jobs", "queues", "details"] as const).map((id) => ({ id, label: names[id] }))}
        selected={tab}
        onSelect={setTab}
      />
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      {panel(
        "jobs",
        names.jobs,
        <>
          {silent !== undefined && (
            <div className="notice is-warn" role="status">
              <Icon name="alert" />
              <div className="conflict-body">
                <h2 className="conflict-title">{t`${name} has not answered since ${since}`}</h2>
                <p>
                  <Trans>
                    What its jobs do now is not known. They go on there without this computer.
                  </Trans>{" "}
                  {said !== "" && t`ssh says: ${said}`}
                </p>
              </div>
            </div>
          )}
          <section aria-labelledby="cp-sent-t">
            <h2 className="section-label" id="cp-sent-t">
              <Trans>Sent from this project</Trans>
            </h2>
            {jobs.length === 0 ? (
              <p className="meta">
                <Trans>
                  None yet. Send one from a script or a notebook: Run, More ways to run, Run as a
                  job.
                </Trans>
              </p>
            ) : (
              <JobTable labelledBy="cp-sent-t">
                {jobs.map((job) => (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the name in the row is a button
                  <tr
                    key={job.id}
                    className="is-link"
                    data-job={job.id}
                    aria-selected={job.id === chosen}
                    onClick={() => onChoose(job.id)}
                  >
                    <td className="cell-title">
                      <button className="cp-name" type="button">
                        {job.name}
                      </button>
                    </td>
                    <td>
                      <StateOf job={job} silent={silent !== undefined} />
                    </td>
                    <td>{job.queue}</td>
                    <td className="tnum">{timeOf(job)}</td>
                  </tr>
                ))}
              </JobTable>
            )}
          </section>
          {others.length > 0 && (
            <section aria-labelledby="cp-other-t">
              <h2 className="section-label" id="cp-other-t">
                <Trans>Others of your account</Trans>
              </h2>
              <p className="meta">
                <Trans>
                  They were not sent from this project. Here they are only seen: nothing on this
                  page stops or changes them.
                </Trans>
              </p>
              <JobTable labelledBy="cp-other-t">
                {others.map((job) => (
                  <tr key={job.number}>
                    <td className="cell-title">{job.name}</td>
                    <td>
                      <StateOf job={job} silent={silent !== undefined} />
                    </td>
                    <td>{job.queue}</td>
                    <td className="tnum">{timeOf(job)}</td>
                  </tr>
                ))}
              </JobTable>
            </section>
          )}
        </>,
      )}
      {panel(
        "queues",
        names.queues,
        <>
          <p className="meta">
            <Trans>
              The places are of your account: a job sent from here takes one of them from your
              others.
            </Trans>
          </p>
          <div className="tbl">
            <table className="table" aria-label={t`Queues`}>
              <colgroup>
                <col />
                <col style={{ width: 190 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 120 }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">
                    <Trans>Queue</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Longest time</Trans>
                  </th>
                  <th scope="col" className="r">
                    <Trans>Free nodes</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Yours running</Trans>
                  </th>
                  <th scope="col">
                    <Trans>Yours in all</Trans>
                  </th>
                </tr>
              </thead>
              <tbody>
                {queues.map((queue) => (
                  <tr key={queue.name}>
                    <td className="cell-title">{queue.name}</td>
                    <td>{longest(queue)}</td>
                    <td className="r tnum">{queue.freeNodes}</td>
                    <td className="tnum">{taken(queue.running, queue.mostRunning)}</td>
                    <td className="tnum">{taken(queue.inAll, queue.mostInAll)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>,
      )}
      {panel(
        "details",
        names.details,
        <>
          <div className="run-details">
            <dl>
              <dt>
                <Trans>Connection</Trans>
              </dt>
              <dd>
                <Trans>
                  <code>ssh {name}</code>, with your keys and your settings
                </Trans>
              </dd>
              <dt>
                <Trans>Folder there</Trans>
              </dt>
              <dd>
                <code>{folder}</code>
                {held === undefined ? "" : `, ${held}`}
              </dd>
              <dt>
                <Trans>Before each job</Trans>
              </dt>
              <dd>{before === "" ? t`nothing` : <code>{before}</code>}</dd>
              <dt>
                <Trans>Asked</Trans>
              </dt>
              <dd>
                <Trans>once a minute, while a job waits or runs</Trans>
              </dd>
              <dt>
                <Trans>Runs with</Trans>
              </dt>
              <dd>
                <Trans>your account there; it is not a sandbox</Trans>
              </dd>
            </dl>
          </div>
          <div className="card-actions">
            <button className="btn btn-sm" type="button" onClick={() => setAsking("change")}>
              <Trans>Change…</Trans>
            </button>
          </div>
        </>,
      )}
      {asking === "change" && (
        <ChangeComputer computer={computer} onClose={() => setAsking(undefined)} />
      )}
      {asking === "remove" && (
        <RemoveComputer
          computer={computer}
          going={jobs.filter(isActive).length}
          onClose={() => setAsking(undefined)}
        />
      )}
    </div>
  );
}

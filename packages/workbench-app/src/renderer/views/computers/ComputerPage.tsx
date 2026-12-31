import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { saySentence } from "../../i18n/server-said";
import { HREF } from "../../route";
import { Failure } from "../../ui/Failure";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { Tabs } from "../../ui/Tabs";
import { when } from "../../ui/when";
import { hourOf } from "../analysis/hour";
import { ChangeComputer, DropEnvironments, RemoveComputer } from "./ComputerDialogs";
import { StateOf } from "./FarJob";
import type { AccountJob } from "./QueuedJob";
import { SignIn } from "./SignIn";
import type { About, FarJob, Offer, Queue } from "./types";
import { has, isActive, limit, longest, room, sofar, span, whole } from "./words";

type Tab = "jobs" | "queues" | "details";
const WIDTHS = [undefined, 120, 90, 170];
const WIDTHS_ENDED = [undefined, 120, 90, 110, 140];

function JobTable({
  labelledBy,
  where,
  ended = false,
  children,
}: {
  labelledBy: string;
  /** What the third column is called: a queue, or a machine. */
  where: string;
  /** They have a column with when they did. */
  ended?: boolean;
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <div className="tbl">
      <table className="table" aria-labelledby={labelledBy}>
        <colgroup>
          {(ended ? WIDTHS_ENDED : WIDTHS).map((width) => (
            <col key={width ?? 0} {...(width === undefined ? {} : { style: { width } })} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {[t`Job`, t`State`, where, t`Time`, ...(ended ? [t`Ended`] : [])].map((name) => (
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

/** One of the account that was not sent from this project. */
function AccountRow({
  job,
  silent,
  chosen,
  onChoose,
  children,
}: {
  job: AccountJob;
  silent: boolean;
  chosen: boolean;
  onChoose(id: string): void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the name in the row is a button
    <tr
      className="is-link"
      data-job={job.id}
      aria-selected={chosen}
      onClick={() => onChoose(job.id)}
    >
      <td className="cell-title">
        <button className="cp-name" type="button">
          {job.name}
        </button>
      </td>
      <td>
        <StateOf job={job} silent={silent} />
      </td>
      <td>{job.queue}</td>
      {children}
    </tr>
  );
}

/** One computer (computers.html): the jobs that were sent, the others of the account, its queues, and how it is reached. */
/** What a computer with no queue has, and what is in use there (computers.html#ssh-computer). */
function OneMachine({ system, machine }: { system: string; machine: Queue | undefined }) {
  const { t } = useLingui();
  if (machine === undefined) return null;
  const { cores, busyCores = 0, memoryGb, freeMemoryGb = 0, gpus } = machine;
  const rows = [
    [t`System`, system],
    [t`Cores`, t`${cores}, ${busyCores} in use`],
    [t`Memory`, t`${memoryGb} GB, ${freeMemoryGb} GB free`],
    ...(gpus === 0 ? [] : [[t`GPUs`, String(gpus)]]),
  ];
  return (
    <>
      <p className="meta">
        <Trans>
          It has no queue: a job starts at once, beside what others do there. Nothing shares out the
          cores, so ask for some of the free ones.
        </Trans>
      </p>
      <div className="run-details">
        <dl>
          {rows.map(([label, value]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </Fragment>
          ))}
        </dl>
      </div>
    </>
  );
}

/** The machines of a service that gives one to each job (computers.html#colab-machines). */
function Machines({ about, machines }: { about: string; machines: readonly Queue[] }) {
  const { t } = useLingui();
  return (
    <>
      <p className="meta">{saySentence(about)}</p>
      <div className="tbl">
        <table className="table" aria-label={t`Machines`}>
          <colgroup>
            <col />
            <col style={{ width: 220 }} />
            <col style={{ width: 190 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <Trans>Machine</Trans>
              </th>
              <th scope="col">
                <Trans>What it has</Trans>
              </th>
              <th scope="col">
                <Trans>Longest time</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {machines.map((machine) => (
              <tr key={machine.name}>
                <td className="cell-title">{machine.name}</td>
                <td>{has(machine)}</td>
                <td>{machine.maxSeconds === undefined ? "" : limit(machine.maxSeconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ComputerPage({
  about,
  services,
  stays,
  chosen,
  onChoose,
  onNew,
  onWork,
}: {
  about: About;
  services: readonly Offer[];
  /** The settings say that no job of this project is sent. */
  stays: boolean;
  chosen: string | undefined;
  onChoose(id: string): void;
  onNew(): void;
  /** The person wants to work in a folder of it. */
  onWork(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [tab, setTab] = useState<Tab>("jobs");
  const [asking, setAsking] = useState<"change" | "remove" | "drop">();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { computer, jobs, others, past, queues } = about;
  const { name, folder, version, answered, silent } = computer;
  const before = computer.before.trim();
  const { line } = computer;
  const { runsOn, voice, holder } = computer.traits;
  const ends = runsOn === "own-machines";
  const alone = runsOn === "machine";
  const where = { "own-machines": t`Machine`, machine: t`Cores`, queues: t`Queue` }[runsOn];
  const program = `${computer.traits.program} ${version}`.trim();
  const at = answered === undefined ? "" : hourOf(answered);
  const since = silent === undefined ? "" : hourOf(silent.since);
  const said = silent?.said ?? "";
  const environments = computer.environmentBytes ? size(computer.environmentBytes) : undefined;
  const { space } = computer;
  const free = space === undefined ? "" : room(space.free);
  const total = space === undefined ? "" : room(space.total);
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
  const names = {
    jobs: t`Jobs`,
    queues: { "own-machines": t`Machines`, machine: t`Computer`, queues: t`Queues` }[runsOn],
    details: t`Details`,
  };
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
              ? t`${program}, last answer at ${at}`
              : at === ""
                ? t`${program}, asking it now`
                : free === ""
                  ? t`${program}, asked at ${at}`
                  : t`${program}, asked at ${at}, ${free} free`}
          </p>
        </div>
        <div className="env-head-do">
          <button
            className="btn btn-sm"
            type="button"
            {...(stays
              ? {
                  "aria-disabled": true,
                  title: t`The settings of this project keep it on this computer.`,
                }
              : { onClick: onWork })}
          >
            <Icon name="monitor" />
            <Trans>Work in a folder there…</Trans>
          </button>
          <button className="btn btn-sm" type="button" disabled={busy} onClick={() => void ask()}>
            <Icon name="refresh" />
            <Trans>Ask now</Trans>
          </button>
          <MenuButton
            commands={t`This computer`}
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
        </div>
      </header>
      <Tabs<Tab>
        prefix="computer"
        label={t`About this computer`}
        look="sub"
        tabs={(["jobs", "queues", "details"] as const).map((id) => ({ id, label: names[id] }))}
        selected={tab}
        onSelect={setTab}
      />
      {failure !== undefined && <Failure>{failure}</Failure>}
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
                  {said !== "" && t`${voice} says: ${said}`}
                </p>
                {silent.signIn === true && (
                  <SignIn service={computer.service} onDone={() => void ask()} />
                )}
              </div>
            </div>
          )}
          {stays && (
            <p className="notice" role="status">
              <Icon name="lock" />
              <span>
                <Trans>
                  Nothing of this project goes to another computer: its settings say so.{" "}
                  <a className="cite" href={HREF["settings-notebooks"]}>
                    Change it in Settings
                  </a>
                </Trans>
              </span>
            </p>
          )}
          <section aria-labelledby="cp-sent-t">
            <h2 className="section-label" id="cp-sent-t">
              <Trans>Sent from this project</Trans>
            </h2>
            {jobs.length === 0 ? (
              <p className="meta">
                <Trans>
                  None yet. Work in a folder there, or send one from a script or a notebook: Run,
                  More ways to run, Run as a job.
                </Trans>
              </p>
            ) : (
              <JobTable labelledBy="cp-sent-t" where={where}>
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
                    <td>{alone ? job.cores : job.queue}</td>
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
                  Sent from a terminal, from a folder in Analysis or from another project. You
                  manage them here; the agent does not.
                </Trans>
              </p>
              <JobTable labelledBy="cp-other-t" where={where}>
                {others.map((job) => (
                  <AccountRow
                    key={job.id}
                    job={job}
                    silent={silent !== undefined}
                    chosen={job.id === chosen}
                    onChoose={onChoose}
                  >
                    <td className="tnum">{timeOf(job)}</td>
                  </AccountRow>
                ))}
              </JobTable>
            </section>
          )}
          {past.length > 0 && (
            <section aria-labelledby="cp-past-t">
              <h2 className="section-label" id="cp-past-t">
                <Trans>Ended in the last 7 days</Trans>
              </h2>
              <JobTable labelledBy="cp-past-t" where={where} ended>
                {past.map((job) => (
                  <AccountRow
                    key={job.id}
                    job={job}
                    silent={silent !== undefined}
                    chosen={job.id === chosen}
                    onChoose={onChoose}
                  >
                    <td className="tnum">{whole(job.seconds)}</td>
                    <td className="tnum">{job.at === undefined ? "" : when(job.at)}</td>
                  </AccountRow>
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
          {ends ? (
            <Machines about={computer.traits.about} machines={queues} />
          ) : alone ? (
            <OneMachine system={version} machine={queues[0]} />
          ) : (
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
            </>
          )}
        </>,
      )}
      {panel(
        "details",
        names.details,
        <>
          <div className="run-details">
            <dl>
              {ends ? (
                <>
                  <dt>
                    <Trans>Connection</Trans>
                  </dt>
                  <dd>
                    <Trans>
                      <code>{computer.traits.program}</code>, the program of {holder}, with your{" "}
                      {holder} account
                    </Trans>
                  </dd>
                  <dt>
                    <Trans>Before each job</Trans>
                  </dt>
                  <dd>{before === "" ? t`nothing` : <code>{before}</code>}</dd>
                  <dt>
                    <Trans>Asked</Trans>
                  </dt>
                  <dd>
                    <Trans>once a minute, while a job runs</Trans>
                  </dd>
                  <dt>
                    <Trans>When a job ends</Trans>
                  </dt>
                  <dd>
                    <Trans>
                      what it made is copied to this computer, and its machine is given back
                    </Trans>
                  </dd>
                  <dt>
                    <Trans>If the application is closed then</Trans>
                  </dt>
                  <dd>
                    <Trans>
                      {holder} ends a machine that does nothing after a while, and what the job made
                      is lost
                    </Trans>
                  </dd>
                </>
              ) : (
                <>
                  <dt>
                    <Trans>Connection</Trans>
                  </dt>
                  <dd>
                    <Trans>
                      <code>{line}</code>, with your keys and your settings
                    </Trans>
                  </dd>
                  <dt>
                    <Trans>Folder there</Trans>
                  </dt>
                  <dd>
                    <code>{folder}</code>
                    {held === undefined ? "" : `, ${held}`}
                  </dd>
                  {space !== undefined && (
                    <>
                      <dt>
                        <Trans>Free there</Trans>
                      </dt>
                      <dd>
                        {space.own
                          ? t`${free} of the ${total} of your account`
                          : t`${free} of ${total}`}
                      </dd>
                    </>
                  )}
                  {environments !== undefined && (
                    <>
                      <dt>
                        <Trans>Environments there</Trans>
                      </dt>
                      <dd>
                        {environments}{" "}
                        <button
                          className="btn btn-sm"
                          type="button"
                          onClick={() => setAsking("drop")}
                        >
                          <Trans>Delete them…</Trans>
                        </button>
                      </dd>
                    </>
                  )}
                  <dt>
                    <Trans>Before each job</Trans>
                  </dt>
                  <dd>{before === "" ? t`nothing` : <code>{before}</code>}</dd>
                  <dt>
                    <Trans>Asked</Trans>
                  </dt>
                  <dd>
                    {alone ? (
                      <Trans>once a minute, while a job runs</Trans>
                    ) : (
                      <Trans>once a minute, while a job waits or runs</Trans>
                    )}
                  </dd>
                  <dt>
                    <Trans>Runs with</Trans>
                  </dt>
                  <dd>
                    <Trans>your account there; it is not a sandbox</Trans>
                  </dd>
                </>
              )}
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
        <ChangeComputer
          computer={computer}
          services={services}
          onClose={() => setAsking(undefined)}
        />
      )}
      {asking === "drop" && (
        <DropEnvironments computer={computer} onClose={() => setAsking(undefined)} />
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

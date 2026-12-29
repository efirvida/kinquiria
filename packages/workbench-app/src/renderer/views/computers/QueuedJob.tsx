import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { Asking } from "../../ui/Asking";
import { Field } from "../../ui/Field";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { when } from "../../ui/when";
import { LOOK, StopJob } from "./ComputerDialogs";
import { StateOf } from "./FarJob";
import type { About, Queue } from "./types";
import { isHeld, limit, sofar, span, whole, whyWaits } from "./words";

type Waiting = About["others"][number];
type Past = About["past"][number];
/** A job of the account that was not sent from this project: in the queue, or ended lately. */
export type AccountJob = Waiting | Past;
const isPast = (job: AccountJob): job is Past => job.state !== "waiting" && job.state !== "running";

function useStory(job: AccountJob, silent: boolean): string {
  const { t } = useLingui();
  if (isPast(job)) {
    const took = whole(job.seconds);
    const { exitCode } = job;
    if (job.state === "finished") return t`It took ${took}.`;
    if (job.state === "stopped") return t`It was stopped after ${took}.`;
    if (job.why === "memory") return t`It ran out of memory after ${took}.`;
    if (job.why === "time") return t`It reached its limit of time after ${took}.`;
    if (job.why === "node") return t`The computer where it ran went down or was restarted.`;
    return exitCode === undefined
      ? t`It failed after ${took}.`
      : t`It ended with code ${exitCode} after ${took}.`;
  }
  if (silent) return t`What it does now is not known.`;
  const time = sofar(job.seconds);
  if (job.state === "running") {
    const most = job.maxSeconds === undefined ? undefined : span(job.maxSeconds);
    return most === undefined
      ? t`Running for ${time}.`
      : t`Running for ${time}. It can take ${most}.`;
  }
  const begins = job.begins === undefined ? undefined : when(job.begins);
  return [
    t`Waiting for ${time}.`,
    whyWaits(job.reason),
    begins === undefined ? "" : t`The queue expects to start it ${begins}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

const UNITS = [60, 3600, 86_400] as const;
/** The biggest unit in which a time is a whole number. */
const unitOf = (seconds: number): number => UNITS.findLast((one) => seconds % one === 0) ?? 60;

/** Another queue or another time for one that waits (computers.html#change-job). */
function ChangeQueued({
  computer,
  id,
  name,
  queue: was,
  maxSeconds,
  queues,
  onClose,
}: {
  computer: string;
  id: string;
  name: string;
  queue: string;
  maxSeconds: number | undefined;
  queues: readonly Queue[];
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [queue, setQueue] = useState(was);
  const [unit, setUnit] = useState(unitOf(maxSeconds ?? 3600));
  const [text, setText] = useState(maxSeconds === undefined ? "" : String(maxSeconds / unit));
  const most = queues.find((one) => one.name === queue)?.maxSeconds;
  const asked = Math.round(Number(text.trim().replace(",", ".")) * unit);
  const same = queue === was && (text.trim() === "" || asked === maxSeconds);
  const wrong = text.trim() !== "" && !(asked >= 60);
  const longest = most === undefined ? undefined : limit(most);
  // One that asks for several queues starts in the first that can.
  const names = [...new Set([was, ...queues.map((one) => one.name)])];
  return (
    <Asking
      title={t`Change ${name}`}
      look={LOOK}
      note={t`Only while it waits. Some queues do not let you ask for more time than it had.`}
      go={t`Change it`}
      blocked={same || wrong || (most !== undefined && asked > most)}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.manage", {
          name: computer,
          id,
          does: "change",
          ...(queue === was ? {} : { queue }),
          ...(text.trim() === "" || asked === maxSeconds ? {} : { maxSeconds: asked }),
        });
        onClose();
      }}
    >
      <Field label={t`Queue`}>
        {(field) => (
          <select
            className="select"
            id={field}
            data-autofocus
            value={queue}
            onChange={(event) => setQueue(event.target.value)}
          >
            {names.map((one) => (
              <option key={one}>{one}</option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={t`Longest time`}
        {...(longest === undefined ? {} : { help: t`${queue} gives ${longest} at most.` })}
      >
        {(field) => (
          <span className="cp-key">
            <input
              className="input"
              id={field}
              inputMode="decimal"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <select
              className="select"
              aria-label={t`Unit of the time`}
              value={unit}
              onChange={(event) => setUnit(Number(event.target.value))}
            >
              <option value={60}>{t`minutes`}</option>
              <option value={3600}>{t`hours`}</option>
              <option value={86_400}>{t`days`}</option>
            </select>
          </span>
        )}
      </Field>
    </Asking>
  );
}

/** What is done with one that waits, whoever sent it: hold it or let it go, and change what it asks for. */
export function QueueActs({
  computer,
  id,
  name,
  queue,
  maxSeconds,
  reason,
  queues,
  onFailure,
}: {
  computer: string;
  id: string;
  name: string;
  queue: string;
  maxSeconds: number | undefined;
  reason: string | undefined;
  queues: readonly Queue[];
  onFailure(problem: unknown): void;
}) {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState(false);
  const held = isHeld(reason);
  const turn = async () => {
    setBusy(true);
    try {
      await bridge.request("computers.manage", {
        name: computer,
        id,
        does: held ? "release" : "hold",
      });
    } catch (error) {
      onFailure(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button className="btn btn-sm" type="button" disabled={busy} onClick={() => void turn()}>
        {held ? <Trans>Let it go</Trans> : <Trans>Hold</Trans>}
      </button>
      <button className="btn btn-sm" type="button" onClick={() => setChanges(true)}>
        <Trans>Change…</Trans>
      </button>
      {changes && (
        <ChangeQueued
          {...{ computer, id, name, queue, maxSeconds, queues }}
          onClose={() => setChanges(false)}
        />
      )}
    </>
  );
}

/** One that ended is sent as a new one, with the line that sent it (computers.html#again-job). */
function SendAgain({
  computer,
  name,
  folder,
  line: was,
  onClose,
}: {
  computer: string;
  name: string;
  folder: string;
  line: string;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [line, setLine] = useState(was);
  return (
    <Asking
      title={t`Send ${name} again`}
      look={LOOK}
      note={t`It is a new job of ${computer}, sent from ${folder}.`}
      go={t`Send it`}
      blocked={line.trim() === ""}
      onCancel={onClose}
      onGo={async () => {
        await bridge.request("computers.again", { name: computer, folder, line });
        onClose();
      }}
    >
      <Field
        label={t`The line that sends it`}
        help={t`The queue does not keep the values that were written before it: write them again, as in LEVEL=2 sbatch …`}
      >
        {(field) => (
          <input
            className="input mono"
            id={field}
            data-autofocus
            spellCheck={false}
            value={line}
            onChange={(event) => setLine(event.target.value)}
          />
        )}
      </Field>
    </Asking>
  );
}

/** A job of the account that was not sent from this project (computers.html#other, #past). */
export function QueuedJobCard({ job, about }: { job: AccountJob; about: About }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [asking, setAsking] = useState<"stop" | "again">();
  const [failure, setFailure] = useState<string>();
  const { name: computer, answered } = about.computer;
  const silent = about.computer.silent !== undefined;
  const { id, name } = job;
  const seen = useRequest("computers.queued", silent ? null : { name: computer, id });
  const { reload } = seen;
  // Its computer answered again: there may be more to read of it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `answered` says so
  useEffect(reload, [answered, reload]);
  const story = useStory(job, silent);
  const past = isPast(job);
  const { data } = seen;
  const text = [data?.printed, data?.errors].filter(Boolean).join("\n").trimEnd();
  const nodes = data?.nodes ?? 1;
  const cores = data?.cores ?? 0;
  const gpus = data?.gpus ?? 0;
  const most = past || job.maxSeconds === undefined ? undefined : span(job.maxSeconds);
  const asked =
    data?.cores === undefined
      ? most
      : [
          t`${plural(cores, { one: "# core", other: "# cores" })} in ${plural(nodes, { one: "# node", other: "# nodes" })}`,
          ...(gpus === 0 ? [] : [plural(gpus, { one: "# GPU", other: "# GPUs" })]),
          data.memory,
          most,
        ]
          .filter(Boolean)
          .join(", ");
  const code = (value: string | undefined) => value && <code>{value}</code>;
  const rows: (readonly [string, ReactNode])[] = [
    [t`Queue`, job.queue],
    [t`Asked for`, asked],
    [t`Number there`, id],
    [t`Node`, data?.node ?? (past ? undefined : job.node)],
    [t`Folder`, code(data?.folder)],
    [t`Sent with`, code(data?.line)],
  ];
  return (
    <article className="cp-job" aria-label={name}>
      <div className="job-head">
        <h2 className="job-name">{name}</h2>
        <StateOf job={job} silent={silent} />
      </div>
      <p className="meta tnum">{story}</p>
      {failure !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      )}
      {about.manages && !silent && (
        <div className="card-actions">
          {job.state === "waiting" && (
            <QueueActs
              {...{ computer, id, name }}
              queue={job.queue}
              maxSeconds={job.maxSeconds}
              reason={job.reason}
              queues={about.queues}
              onFailure={(error) => setFailure(messageOf(error))}
            />
          )}
          {!past && (
            <button className="btn btn-sm" type="button" onClick={() => setAsking("stop")}>
              <Trans>Stop the job…</Trans>
            </button>
          )}
          {past && data?.folder !== undefined && data.line !== undefined && (
            <button className="btn btn-sm" type="button" onClick={() => setAsking("again")}>
              <Trans>Send it again…</Trans>
            </button>
          )}
        </div>
      )}
      {seen.error !== undefined && data === undefined && <p className="meta">{seen.error}</p>}
      {job.state !== "waiting" && data !== undefined && (
        <Fold label={t`What it printed`} end={<span className="meta" />} opened>
          {text === "" ? (
            <p className="meta">
              {past ? <Trans>Nothing that can be read.</Trans> : <Trans>Nothing yet.</Trans>}
            </p>
          ) : (
            <pre className="out-text">{text}</pre>
          )}
        </Fold>
      )}
      <Fold label={t`Details`} end={<span className="meta" />}>
        <div className="run-details">
          <dl>
            {rows.map(
              ([label, value]) =>
                value !== undefined &&
                value !== "" && (
                  <div key={label} style={{ display: "contents" }}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
        </div>
      </Fold>
      {asking === "stop" && (
        <StopJob
          name={name}
          computer={computer}
          onStop={() => bridge.request("computers.manage", { name: computer, id, does: "stop" })}
          onClose={() => setAsking(undefined)}
        />
      )}
      {asking === "again" && data?.folder !== undefined && data.line !== undefined && (
        <SendAgain
          {...{ computer, name }}
          folder={data.folder}
          line={data.line}
          onClose={() => setAsking(undefined)}
        />
      )}
    </article>
  );
}

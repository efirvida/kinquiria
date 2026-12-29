import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { goNotebook, HREF } from "../../route";
import { Fold } from "../../ui/Fold";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { when } from "../../ui/when";
import { hourOf } from "../analysis/hour";
import { OpenFiles } from "../analysis/OpenFiles";
import { memory } from "../notebook/runrecord";
import { BringFiles, ForgetJob, StopJob } from "./ComputerDialogs";
import { QueueActs } from "./QueuedJob";
import type { FarJob, Queue } from "./types";
import { goSendAgain } from "./wanted-job";
import { has, isActive, isHeld, limit, span, whyWaits } from "./words";

export { isActive } from "./words";

/** The state of a job with its icon. `silent`: its computer does not answer, so what it does now is not known. */
export function StateOf({
  job,
  silent,
}: {
  job: { readonly state: FarJob["state"] | "lost"; readonly reason?: string };
  silent: boolean;
}) {
  const { t } = useLingui();
  const unknown = job.state === "lost" || (silent && isActive(job));
  const words = {
    sending: t`being sent`,
    waiting: t`waiting`,
    running: t`running`,
    finished: t`finished`,
    failed: t`failed`,
    stopped: t`stopped`,
    unsent: t`not sent`,
    lost: t`not known`,
  }[job.state];
  const held = !unknown && job.state === "waiting" && isHeld(job.reason);
  const failed = ["failed", "stopped", "unsent"].includes(job.state);
  return (
    <span className={`job-state${job.state === "finished" ? " is-ok" : failed ? " is-fail" : ""}`}>
      <Icon
        name={
          held
            ? "lock"
            : unknown || failed
              ? "alert"
              : job.state === "finished"
                ? "check"
                : ("clock" as const)
        }
      />
      {unknown ? t`not known` : held ? t`held` : words}
    </span>
  );
}

/** What a job does or how it ended, in a sentence or two. `answered` is when its computer last said it. */
function useStory(job: FarJob, answered: string | undefined, silent: boolean): string {
  const { t } = useLingui();
  const { seconds = 0, maxSeconds, memoryGb, files, brought, said = "" } = job;
  const took = span(seconds);
  const known = answered === undefined ? Date.now() : Date.parse(answered);
  const began = when(new Date(known - seconds * 1000).toISOString());
  const most = limit(maxSeconds);
  const sent = when(job.at);
  const since = hourOf(answered ?? job.at);
  const { runsOn, voice, holder } = job.traits;
  const ends = runsOn === "own-machines";
  const alone = runsOn === "machine";
  const { computer } = job;
  const name = job.environment?.name ?? "";
  const gone = size(job.progress?.sent);
  const whole = size(job.progress?.of);
  if (silent && isActive(job))
    return job.state === "running"
      ? t`Not known since ${since}. Then it was running, since ${began}.`
      : t`Not known since ${since}. Then it was waiting.`;
  switch (job.state) {
    case "sending":
      if (job.step === "packing")
        return t`The environment ${name} is being packed on this computer. It is done once for ${computer}.`;
      if (job.step === "environment")
        return [
          t`The environment ${name} is on its way. It is sent once to ${computer}.`,
          job.progress === undefined
            ? ""
            : job.progress.of === undefined
              ? t`${gone} sent.`
              : t`${gone} of about ${whole} sent.`,
        ]
          .filter(Boolean)
          .join(" ");
      return t`It is on its way since ${sent}.`;
    case "waiting":
      return [t`Sent ${sent}.`, whyWaits(job.reason)].filter(Boolean).join(" ");
    case "running": {
      const by = known + (maxSeconds - seconds) * 1000;
      const end = hourOf(new Date(by).toISOString());
      const left = span(Math.max(0, Math.round((by - Date.now()) / 60_000) * 60));
      return t`Started ${began}. It stops at ${end} at the latest, in ${left}.`;
    }
    case "finished": {
      if (files.length === 0) return t`${took}. It made no files.`;
      const made = plural(files.length, { one: "# file", other: "# files" });
      const all = size(files.reduce((sum, file) => sum + file.bytes, 0));
      if (ends && brought.length === 0)
        return t`${took}. It made ${made}, ${all}. ${plural(files.length, { one: "It is on this computer, and not in the project yet.", other: "They are on this computer, and not in the project yet." })}`;
      return brought.length === 0
        ? t`${took}. It made ${made}, ${all}, ${plural(files.length, { one: "which is still there", other: "which are still there" })}.`
        : t`${took}. It made ${made}, ${all}; ${plural(brought.length, { one: "# is in the project", other: "# are in the project" })}.`;
    }
    case "stopped":
      return files.length === 0
        ? t`You stopped it after ${took}.`
        : t`You stopped it after ${took}. What it had written is still there.`;
    case "unsent":
      if (job.why === "environment") return t`The environment ${name} did not get there: ${said}`;
      return job.why === "refused"
        ? ends
          ? t`${voice} did not take it. It says: ${said}`
          : alone
            ? t`It could not start there. The computer says: ${said}`
            : t`The queue did not take it. It says: ${said}`
        : t`It did not get there. Send it again.`;
    case "failed":
      switch (job.why) {
        case "memory":
          return alone
            ? t`It ran out of memory after ${took}: the computer has ${memoryGb} GB, for all that runs there.`
            : t`It ran out of memory after ${took}: it had ${memoryGb} GB. Send it again with more.`;
        case "time":
          return t`It reached its limit of ${most}. Send it again with more time.`;
        case "node":
          return ends
            ? t`${holder} ended its machine after ${took}, and what it had made is lost. Send it again.`
            : alone
              ? t`The computer was restarted after ${took}. Send it again.`
              : t`The node where it ran failed after ${took}. Send it again.`;
        case "environment":
          return t`The environment ${name} could not be made there. What it printed says why.`;
        case "before":
          return t`The lines before the job failed. What it printed says why.`;
        case "cancelled":
          return t`It was stopped there after ${took}, and not from here.`;
        case "lost":
          return alone
            ? t`There is nothing of it there any more, and it is not known how it ended.`
            : t`The queue does not know it any more, and does not say how it ended.`;
        default:
          return t`It failed after ${took}.`;
      }
  }
}

function PrintedThere({ id, version }: { id: string; version: string }) {
  const read = useRequest("computers.job", { id });
  const { reload } = read;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` says that its computer answered again
  useEffect(reload, [version, reload]);
  const printed = read.data?.printed ?? "";
  if (read.data === undefined) return <p className="meta">{read.error}</p>;
  return printed.trim() === "" ? (
    <p className="meta">
      <Trans>Nothing yet.</Trans>
    </p>
  ) : (
    <pre className="out-text">{printed}</pre>
  );
}

function DetailsOf({ job }: { job: FarJob }) {
  const { t } = useLingui();
  const { before } = job;
  const ends = job.traits.runsOn === "own-machines";
  const alone = job.traits.runsOn === "machine";
  const lines = before.trim();
  const asked = [
    alone ? plural(job.cores, { one: "# core", other: "# cores" }) : has(job),
    span(job.maxSeconds),
  ].join(", ");
  const rows: (readonly [string, string | undefined])[] = [
    [ends ? t`Machine` : t`Queue`, alone ? undefined : job.queue],
    [t`Asked for`, asked],
    [t`Most memory`, job.peakRssKb === undefined ? undefined : memory(job.peakRssKb)],
    [
      t`Waited`,
      ends || alone || job.waited === undefined || isActive(job) ? undefined : span(job.waited),
    ],
    [alone ? t`Process there` : t`Number there`, ends ? undefined : job.number],
    [t`Node`, ends ? undefined : job.node],
    [
      t`Environment`,
      job.environment !== undefined
        ? t`${job.environment.name}, with the versions it had when it was sent`
        : isActive(job)
          ? undefined
          : t`${[job.python === undefined ? "" : `Python ${job.python}`, lines].filter(Boolean).join(", ") || job.computer}; its versions are not pinned`,
    ],
  ];
  return (
    <div className="run-details">
      <dl>
        <dt>
          <Trans>Script</Trans>
        </dt>
        <dd>
          <a
            className="cite"
            href={HREF.notebook}
            onClick={(event) => {
              event.preventDefault();
              goNotebook(job.path);
            }}
          >
            {baseName(job.path)}
          </a>
        </dd>
        {rows.map(
          ([name, value]) =>
            value !== undefined && (
              <div key={name} style={{ display: "contents" }}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}

/**
 * A job that was sent to another computer (computers.html, the dock), or the same `beside` its script (analysis.html#jobs-cluster), with
 * the jobs that run here.
 */
export function FarJobCard({
  job,
  answered,
  silent = false,
  beside = false,
  queues,
  onFailure,
}: {
  job: FarJob;
  answered?: string | undefined;
  silent?: boolean;
  beside?: boolean;
  /** The queues to which one that waits can be moved, where that is done. */
  queues?: readonly Queue[] | undefined;
  onFailure(problem: unknown): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [asking, setAsking] = useState<"stop" | "bring" | "forget">();
  const [open, setOpen] = useState(false);
  const { id, name, state, computer, files, brought, sent } = job;
  const about = useStory(job, answered, silent);
  const active = isActive(job);
  const here = files.filter(({ path }) => brought.includes(path));
  const count = plural(sent.length, { one: "# file", other: "# files" });
  const all = size(sent.reduce((sum, file) => sum + file.bytes, 0));
  const stoppable = active && job.number !== undefined && !silent;
  const bringable = !active && files.length > 0;
  return (
    <article className={beside ? "job" : "cp-job"} aria-label={name}>
      <div className="job-head">
        {beside ? <span className="job-name">{name}</span> : <h2 className="job-name">{name}</h2>}
        <StateOf job={job} silent={silent} />
      </div>
      <p className="meta tnum">
        {beside && (
          <>
            <Trans>
              On{" "}
              <a className="cite" href={HREF.computers}>
                {computer}
              </a>
              .
            </Trans>{" "}
          </>
        )}
        {about}
      </p>
      {(stoppable || !active) && (
        <div className="card-actions">
          {stoppable && state === "waiting" && job.number !== undefined && queues !== undefined && (
            <QueueActs
              {...{ computer, name, queues, onFailure }}
              id={job.number}
              queue={job.queue}
              maxSeconds={job.maxSeconds}
              reason={job.reason}
            />
          )}
          {stoppable && (
            <button className="btn btn-sm" type="button" onClick={() => setAsking("stop")}>
              <Trans>Stop the job…</Trans>
            </button>
          )}
          {!active && (
            <>
              <OpenFiles name={name} files={here} />
              {bringable && (
                <button
                  className={`btn btn-sm${here.length === 0 && state === "finished" ? " btn-primary" : ""}`}
                  type="button"
                  onClick={() => setAsking("bring")}
                >
                  <Trans>Bring its files…</Trans>
                </button>
              )}
              {(state === "failed" || state === "unsent") && (
                <button className="btn btn-sm" type="button" onClick={() => goSendAgain(job)}>
                  <Trans>Send it again…</Trans>
                </button>
              )}
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                onClick={() =>
                  state === "unsent"
                    ? void bridge.request("computers.forget", { id }).catch(onFailure)
                    : setAsking("forget")
                }
              >
                {state === "unsent" ? (
                  <Trans>Take out of the list</Trans>
                ) : (
                  <Trans>Take out of the list…</Trans>
                )}
              </button>
            </>
          )}
        </div>
      )}
      {state !== "waiting" && state !== "sending" && state !== "unsent" && (
        <Fold label={t`What it printed`} end={<span className="meta" />} onToggle={setOpen}>
          {open && <PrintedThere id={id} version={`${state} ${answered ?? ""}`} />}
        </Fold>
      )}
      {!beside && (
        <>
          <Fold label={t`What was sent`} end={<span className="meta">{`${count}, ${all}`}</span>}>
            <ul className="dialog-list">
              {sent.map((file) => (
                <li key={file.path}>
                  <span className="mono">{file.path}</span>
                  <span className="year">{size(file.bytes)}</span>
                </li>
              ))}
            </ul>
          </Fold>
          <Fold label={t`Details`} end={<span className="meta" />}>
            <DetailsOf job={job} />
          </Fold>
        </>
      )}
      {asking === "stop" && (
        <StopJob
          {...{ name, computer }}
          ends={job.traits.runsOn === "own-machines"}
          onStop={() => bridge.request("computers.stop", { id })}
          onClose={() => setAsking(undefined)}
        />
      )}
      {asking === "forget" && <ForgetJob job={job} onClose={() => setAsking(undefined)} />}
      {asking === "bring" && <BringFiles job={job} onClose={() => setAsking(undefined)} />}
    </article>
  );
}

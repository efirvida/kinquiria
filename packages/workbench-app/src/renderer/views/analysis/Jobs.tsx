import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { PrintedOutput } from "../../outputs/Outputs";
import { baseName } from "../../outputs/types";
import { Fold } from "../../ui/Fold";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { FarJobCard, isActive } from "../computers/FarJob";
import { duration, memory } from "../notebook/runrecord";
import { hourOf } from "./hour";
import { OpenFiles } from "./OpenFiles";

type Job = Methods["jobs.list"]["result"]["jobs"][number];

const MINUTE = 60;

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
            <OpenFiles name={name} files={files} />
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
  const far = useRequest("computers.jobs", { path });
  const { reload: reloadFar } = far;
  useEvent("computers.changed", (changed) => {
    if (changed.path === undefined || changed.path === path) reloadFar();
  });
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
  const away = far.data?.jobs ?? [];
  const newest = [jobs[0], away[0]]
    .flatMap((one) => one ?? [])
    .sort((a, b) => b.at.localeCompare(a.at))[0]?.id;
  useEffect(() => {
    if (newest === undefined || seen.current === started) return;
    seen.current = started;
    place.current?.querySelector(".job")?.scrollIntoView({ block: "nearest" });
  }, [newest, started]);
  // The time that is left is said to the minute.
  const running = jobs.some(({ state }) => state === "running") || away.some(isActive);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((now) => now + 1), 20_000);
    return () => clearInterval(timer);
  }, [running]);
  const problem = failure ?? list.error;
  if (jobs.length === 0 && away.length === 0 && problem === undefined) return null;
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
      {away.map((job) => (
        <FarJobCard
          key={job.id}
          job={job}
          beside
          onFailure={(error) => setFailure(messageOf(error))}
        />
      ))}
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

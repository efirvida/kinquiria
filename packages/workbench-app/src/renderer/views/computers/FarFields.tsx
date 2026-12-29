import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { Field } from "../../ui/Field";
import { Fold } from "../../ui/Fold";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import type { Computer, FarJob, Queue } from "./types";
import { has, limit } from "./words";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const TIMES = [20 * MINUTE, 2 * HOUR, 8 * HOUR, 24 * HOUR, 96 * HOUR];

const whole = (text: string, least: number): number | undefined => {
  const value = Number(text.trim());
  return Number.isInteger(value) && value >= least ? value : undefined;
};
/** The times that a queue lets a job take: its longest is always one. */
const timesOf = (queue: Queue | undefined): number[] => {
  const most = queue?.maxSeconds;
  if (most === undefined) return TIMES;
  return [...TIMES.filter((one) => one < most), most];
};

/** What a job asks of another computer, while the person writes it. `asks` is undefined until all of it is there. */
export function useFarJob(where: Computer | undefined, path: string, again: FarJob | undefined) {
  const computer = where?.name;
  const traits = where?.traits;
  const read = useRequest("computers.read", computer === undefined ? null : { name: computer });
  const { reload } = read;
  useEvent("computers.changed", reload);
  const [picked, setPicked] = useState(again?.queue);
  const [time, setTime] = useState(again?.maxSeconds ?? 2 * HOUR);
  const [cores, setCores] = useState(String(again?.cores ?? 4));
  const [memoryGb, setMemoryGb] = useState(String(again?.memoryGb ?? 8));
  const [gpus, setGpus] = useState<string | undefined>(
    again === undefined ? undefined : String(again.gpus),
  );
  const [lines, setLines] = useState<string | undefined>(again?.before);
  const [withOurs, setWithOurs] = useState<boolean | undefined>(
    again === undefined ? undefined : again.environment !== undefined,
  );
  const [more, setMore] = useState<readonly string[]>(again?.sent.map((file) => file.path) ?? []);
  const [without, setWithout] = useState<readonly string[]>([]);
  // The window that chooses another file: it is drawn over this one, and not in its form, where Enter would send the job.
  const [adding, setAdding] = useState(false);
  const inputs = useRequest("computers.inputs", computer === undefined ? null : { path, more });
  const about = read.data?.computer.name === computer ? read.data : undefined;
  const queues = about?.queues ?? [];
  // The queue of the last job, or the first with no GPU where two hours are allowed.
  const queue =
    queues.find(({ name }) => name === (picked ?? about?.jobs[0]?.queue)) ??
    queues.find((one) => one.gpus === 0 && (one.maxSeconds ?? time) >= time) ??
    queues[0];
  const times = timesOf(queue);
  const maxSeconds = times.includes(time)
    ? time
    : (times.findLast((one) => one <= time) ?? times[0]);
  const gpusText = gpus ?? ((queue?.gpus ?? 0) > 0 ? "1" : "0");
  const before = lines ?? about?.computer.before ?? "";
  const files = inputs.data?.files ?? [];
  // As the last job there, or with what is there.
  const environment = traits?.takesEnvironment === false ? undefined : inputs.data?.environment;
  const ours = environment !== undefined && (withOurs ?? about?.jobs[0]?.environment !== undefined);
  const there =
    environment !== undefined &&
    about?.computer.environmentBytes !== 0 &&
    about?.jobs.some((one) => one.environment?.lock === environment.lock && one.number) === true;
  const sent = files.filter((file) => file.path === path || !without.includes(file.path));
  const numbers = {
    cores: whole(cores, 1),
    memoryGb: whole(memoryGb, 1),
    gpus: whole(gpusText, 0),
  };
  const asks =
    queue === undefined ||
    maxSeconds === undefined ||
    inputs.data === undefined ||
    numbers.cores === undefined ||
    numbers.memoryGb === undefined ||
    numbers.gpus === undefined
      ? undefined
      : {
          queue: queue.name,
          maxSeconds,
          cores: numbers.cores,
          memoryGb: numbers.memoryGb,
          gpus: numbers.gpus,
          before,
          files: sent.map((file) => file.path),
          ...(ours ? { environment: true } : {}),
        };
  return {
    asks,
    computer,
    environment,
    ours,
    there,
    setWithOurs,
    traits,
    queue,
    queues,
    times,
    maxSeconds,
    files,
    sent,
    before,
    cores,
    memoryGb,
    gpus: gpusText,
    without,
    problem: read.error ?? inputs.error,
    silent: about?.computer.silent?.said,
    setPicked,
    setTime,
    setCores,
    setMemoryGb,
    setGpus,
    setLines,
    setWithout,
    adding,
    setAdding,
    add: (one: string) => setMore([...more, one]),
  };
}

/** The part of the window that is of another computer (analysis.html#job-cluster). */
export function FarFields({ far, path }: { far: ReturnType<typeof useFarJob>; path: string }) {
  const { t } = useLingui();
  const { queue, sent, files } = far;
  const { runsOn, voice = "" } = far.traits ?? {};
  const inQueues = runsOn === "queues";
  const number = (label: string, value: string, set: (text: string) => void) => (
    <Field label={label}>
      {(id) => (
        <input
          className="input"
          id={id}
          inputMode="numeric"
          required
          value={value}
          onChange={(event) => set(event.target.value)}
        />
      )}
    </Field>
  );
  const facts = (one: Queue): string => {
    const { name, running = 0, inAll = 0, mostRunning, mostInAll } = one;
    if (runsOn === "own-machines") {
      const most = limit(one.maxSeconds ?? 0);
      return one.cores === 0
        ? t`${name}: ${has(one)}, up to ${most}. Only if your plan has it.`
        : t`${name}: ${has(one)}, up to ${most}.`;
    }
    if (runsOn === "machine") {
      const { busyCores = 0, freeMemoryGb = 0 } = one;
      const all = plural(one.cores, { one: "# core", other: "# cores" });
      return t`It starts at once. It has ${all}, ${busyCores} in use now, and ${freeMemoryGb} GB of memory free.`;
    }
    const free = plural(one.freeNodes, { one: "# node free", other: "# nodes free" });
    const time = one.maxSeconds === undefined ? undefined : limit(one.maxSeconds);
    return [
      time === undefined ? t`${name}: ${free}.` : t`${name}: up to ${time}, ${free}.`,
      mostRunning === undefined || mostInAll === undefined
        ? t`You have ${running} running there and ${inAll} in all.`
        : t`You have ${running} of ${mostRunning} places running and ${inAll} of ${mostInAll} in all.`,
    ].join(" ");
  };
  const count = plural(sent.length, { one: "# file", other: "# files" });
  const all = size(sent.reduce((sum, file) => sum + file.bytes, 0));
  const { silent, environment, computer = "" } = far;
  const large = environment?.bytes === undefined ? undefined : size(environment.bytes);
  const problem =
    far.problem ??
    (silent === undefined
      ? undefined
      : silent === ""
        ? t`It does not answer now.`
        : t`${voice} says: ${silent}`);
  return (
    <>
      <div className="cp-pair">
        {runsOn === "machine" ? (
          number(t`Cores`, far.cores, far.setCores)
        ) : (
          <Field label={runsOn === "own-machines" ? t`Machine` : t`Queue`}>
            {(id) => (
              <select
                className="select"
                id={id}
                value={queue?.name ?? ""}
                onChange={(event) => {
                  far.setPicked(event.target.value);
                  far.setGpus(undefined);
                }}
              >
                {far.queues.map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t`Stop it at the latest after`}>
          {(id) => (
            <select
              className="select"
              id={id}
              value={far.maxSeconds}
              onChange={(event) => far.setTime(Number(event.target.value))}
            >
              {far.times.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {limit(seconds)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {inQueues && (
          <>
            {number(t`Cores`, far.cores, far.setCores)}
            {number(t`Memory, in GB`, far.memoryGb, far.setMemoryGb)}
          </>
        )}
      </div>
      {problem !== undefined ? (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {problem}
        </p>
      ) : (
        <p className="meta">{queue === undefined ? t`Asking it what it has…` : facts(queue)}</p>
      )}
      {environment !== undefined && (
        <Field label={t`Packages`}>
          {(id) => (
            <select
              className="select"
              id={id}
              value={far.ours ? "ours" : "theirs"}
              onChange={(event) => far.setWithOurs(event.target.value === "ours")}
            >
              <option value="theirs">{t`Those of ${computer}`}</option>
              <option value="ours">{t`Those of this project (${environment.name})`}</option>
            </select>
          )}
        </Field>
      )}
      {far.ours && (
        <p className="meta">
          {far.there
            ? t`The environment is there already.`
            : large === undefined
              ? t`The environment goes there the first time. The jobs after it use the same one.`
              : t`The environment goes there the first time, about ${large}. The jobs after it use the same one.`}
        </p>
      )}
      <Fold label={t`What is sent`} end={<span className="meta">{`${count}, ${all}`}</span>}>
        <ul className="dialog-list" aria-label={t`Files that are sent`}>
          {files.map((file) => (
            <li key={file.path}>
              {file.path === path ? (
                <span className="mono">{file.path}</span>
              ) : (
                <label className="ask-remember">
                  <input
                    type="checkbox"
                    checked={!far.without.includes(file.path)}
                    onChange={(event) =>
                      far.setWithout(
                        event.target.checked
                          ? far.without.filter((one) => one !== file.path)
                          : [...far.without, file.path],
                      )
                    }
                  />
                  <span className="mono">{file.path}</span>
                </label>
              )}
              <span className="year">{size(file.bytes)}</span>
            </li>
          ))}
        </ul>
        <p className="meta">
          {files.length > 1 ? (
            <Trans>The files it read the last time it ran here.</Trans>
          ) : (
            <Trans>It is not known what it reads: it has not run here. Add what it needs.</Trans>
          )}
        </p>
        <button className="btn btn-sm" type="button" onClick={() => far.setAdding(true)}>
          <Trans>Add a file…</Trans>
        </button>
      </Fold>
      <Fold label={t`More`} end={<span className="meta">{t`lines before the job`}</span>}>
        {inQueues && number(t`GPUs`, far.gpus, far.setGpus)}
        <Field label={t`Lines before the job`}>
          {(id) => (
            <textarea
              className="textarea mono"
              id={id}
              rows={2}
              spellCheck={false}
              value={far.before}
              onChange={(event) => far.setLines(event.target.value)}
            />
          )}
        </Field>
      </Fold>
    </>
  );
}

import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { Field } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import type { Computer, Queue } from "./types";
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

/** What is asked of a queue, or of a computer with none. */
export interface QueueAsks {
  readonly queue: string;
  readonly maxSeconds: number;
  readonly cores: number;
  readonly memoryGb: number;
  readonly gpus: number;
}

/**
 * What a job or a kernel asks of another computer, while the person writes it. `asks` is undefined until all of it is there.
 * Without `again`, it begins with the queue of the last job, or with the first one that fits.
 */
export function useQueueAsks(
  where: Pick<Computer, "name" | "traits"> | undefined,
  again: QueueAsks | undefined,
) {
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
  const numbers = {
    cores: whole(cores, 1),
    memoryGb: whole(memoryGb, 1),
    gpus: whole(gpusText, 0),
  };
  const asks: QueueAsks | undefined =
    queue === undefined ||
    maxSeconds === undefined ||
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
        };
  return {
    asks,
    about,
    traits,
    queue,
    queues,
    times,
    maxSeconds,
    cores,
    memoryGb,
    gpus: gpusText,
    problem: read.error,
    silent: about?.computer.silent?.said,
    setPicked,
    setTime,
    setCores,
    setMemoryGb,
    setGpus,
  };
}

/** A whole number that has to be there. */
export function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(text: string): void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          className="input"
          id={id}
          inputMode="numeric"
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

/** What is asked of the queue (analysis.html#job-cluster, notebook.html#far-start), and what that queue has now. */
export function QueueFields({
  far,
  problem: other,
  gpus = false,
}: {
  far: ReturnType<typeof useQueueAsks>;
  /** What went wrong with the rest of the window. */
  problem?: string | undefined;
  /** The GPUs are asked here, and not further down. */
  gpus?: boolean;
}) {
  const { t } = useLingui();
  const { queue } = far;
  const { runsOn, voice = "" } = far.traits ?? {};
  const inQueues = runsOn === "queues";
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
  const { silent } = far;
  const problem =
    far.problem ??
    other ??
    (silent === undefined
      ? undefined
      : silent === ""
        ? t`It does not answer now.`
        : t`${voice} says: ${silent}`);
  return (
    <>
      <div className="cp-pair">
        {runsOn === "machine" ? (
          <NumberField label={t`Cores`} value={far.cores} onChange={far.setCores} />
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
            <NumberField label={t`Cores`} value={far.cores} onChange={far.setCores} />
            <NumberField label={t`Memory, in GB`} value={far.memoryGb} onChange={far.setMemoryGb} />
            {gpus && <NumberField label={t`GPUs`} value={far.gpus} onChange={far.setGpus} />}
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
    </>
  );
}

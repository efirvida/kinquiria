import { plural, t } from "@lingui/core/macro";
import { size } from "../../ui/file-size";
import { duration } from "../notebook/runrecord";
import type { FarJob, Queue } from "./types";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const isActive = ({ state }: { readonly state: FarJob["state"] | "lost" }): boolean =>
  state === "sending" || state === "waiting" || state === "running";

/** The person holds it, or who runs the cluster does. */
export const isHeld = (reason: string | undefined): boolean => /^JobHeld/.test(reason ?? "");

/** What is free in a disk: `312 GB`, `1.4 TB`. */
export const room = (bytes: number): string =>
  bytes >= 1e12
    ? `${Number((bytes / 1e12).toFixed(1))} TB`
    : bytes >= 1e10
      ? `${Math.round(bytes / 1e9)} GB`
      : size(bytes);

/** A time that can be of days, short: `41 s`, `1 h 12 min`, `3 d 4 h`, `10 d`. */
export function span(seconds: number): string {
  if (seconds < DAY)
    return duration(seconds < HOUR ? seconds : Math.floor(seconds / MINUTE) * MINUTE);
  const hours = Math.floor(seconds / HOUR);
  const rest = hours % 24;
  return `${Math.floor(hours / 24)} d${rest === 0 ? "" : ` ${rest} h`}`;
}

/** A time that is counted there in whole seconds. */
export const whole = (seconds: number): string => {
  const all = Math.max(1, Math.round(seconds));
  return all < MINUTE ? `${all} s` : span(all);
};

/** A time that goes on: the seconds are said only in its first minute. */
export const sofar = (seconds: number): string =>
  span(seconds < MINUTE ? seconds : Math.floor(seconds / MINUTE) * MINUTE);

/** A limit of time in whole words: `20 minutes`, `2 hours`, `4 days`. */
export function limit(seconds: number): string {
  if (seconds >= DAY && seconds % DAY === 0)
    return plural(seconds / DAY, { one: "# day", other: "# days" });
  if (seconds >= HOUR && seconds % HOUR === 0)
    return plural(seconds / HOUR, { one: "# hour", other: "# hours" });
  return seconds % MINUTE === 0
    ? plural(seconds / MINUTE, { one: "# minute", other: "# minutes" })
    : span(seconds);
}

/** What a machine of Colab has. Of some it is not known before one is given. */
export const has = ({
  cores,
  memoryGb,
  gpus,
}: Pick<Queue, "cores" | "memoryGb" | "gpus">): string =>
  [
    ...(cores === 0 ? [] : [plural(cores, { one: "# core", other: "# cores" })]),
    ...(memoryGb === 0 ? [] : [`${memoryGb} GB`]),
    ...(gpus === 0 ? [] : [plural(gpus, { one: "# GPU", other: "# GPUs" })]),
  ].join(", ");

/** The longest time of a queue, in its table: `20 min`, `4 days`. */
export const longest = ({ maxSeconds, gpus }: Queue): string => {
  const time =
    maxSeconds === undefined
      ? t`no limit`
      : maxSeconds < HOUR
        ? span(maxSeconds)
        : limit(maxSeconds);
  return gpus === 0
    ? time
    : t`${time}, ${plural(gpus, { one: "# GPU each", other: "# GPUs each" })}`;
};

/** What a queue says of why a job waits, in words where it is known. */
export function whyWaits(reason: string | undefined): string {
  if (reason === undefined) return "";
  if (reason === "Priority") return t`Others with more priority go first.`;
  if (reason === "Resources") return t`It waits for a node that is free.`;
  // These do not pass by waiting.
  if (/^(PartitionTimeLimit|QOSMaxWall|AssocMaxWall)/.test(reason))
    return t`It asks for more time than its queue gives: it will not start. Stop it, and send it with less time or to another queue.`;
  if (reason === "PartitionNodeLimit")
    return t`It asks for more nodes than its queue gives: it will not start. Stop it, and send it with fewer nodes or to another queue.`;
  if (/^(QOS|Assoc)Max.*PerJob/i.test(reason))
    return t`It asks for more than one job of your account can have: it will not start. Stop it, and send it asking for less.`;
  if (
    /^(QOS|Assoc)Max(Submit)?(Jobs|Node|Cpu|GRES|TRES)?.*(PerUser|PerAccount|PU|Limit)/i.test(
      reason,
    )
  )
    return t`Your account has all its places taken there: it starts when another of your jobs ends.`;
  if (/^(ReqNodeNotAvail|Reservation|NodeDown|PartitionDown)/.test(reason))
    return t`The nodes that it needs are reserved or out of service.`;
  if (/^JobHeldAdmin/.test(reason))
    return t`Who runs the cluster holds it: only they can let it go.`;
  if (isHeld(reason)) return t`It is held: it does not start until it is let go.`;
  if (/^Dependency/.test(reason)) return t`It waits for another job to end.`;
  return t`The queue says: ${reason}.`;
}

/** How something that was run there ended, in a sentence: for a run in a folder and for a job of the account. */
export function endedStory({
  state,
  why,
  exitCode,
  seconds = 0,
}: {
  readonly state: "finished" | "stopped" | "failed";
  readonly why?: string;
  readonly exitCode?: number;
  readonly seconds?: number;
}): string {
  const took = whole(seconds);
  if (state === "finished") return t`It took ${took}.`;
  if (state === "stopped") return t`It was stopped after ${took}.`;
  if (why === "memory") return t`It ran out of memory after ${took}.`;
  if (why === "time") return t`It reached its limit of time after ${took}.`;
  if (why === "node") return t`The computer where it ran went down or was restarted.`;
  if (why === "before") return t`The lines to run before it failed.`;
  return exitCode === undefined
    ? t`It failed after ${took}.`
    : t`It ended with code ${exitCode} after ${took}.`;
}

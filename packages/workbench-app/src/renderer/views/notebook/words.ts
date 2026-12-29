import { plural, t } from "@lingui/core/macro";
import type { Outcome } from "../../outputs/cellchrome";
import type { KernelInfo } from "../../outputs/types";
import { duration } from "./runrecord";

/** The words of a notebook, in one place: the names of cells for a screen reader, how a run ended, where the code runs. */

/** The accessible name of a cell: what it is, its place, how it ran, and whether it is selected (notebook.html). */
export function cellName(cell: {
  kind: "code" | "markdown" | "raw";
  /** Its place, counted from one. */
  number: number;
  heading: boolean;
  side: boolean;
  agent: boolean;
  empty: boolean;
  count: number | null;
  outcome: Outcome;
  waiting: boolean;
  asking: boolean;
  selected: boolean;
}): string {
  const parts: string[] = [];
  if (cell.kind === "markdown") {
    parts.push(t`Text cell`);
    if (cell.side) parts.push(t`beside its source`);
    else if (cell.heading) parts.push(t`heading`);
  } else if (cell.kind === "raw") parts.push(t`Plain text cell`);
  else {
    const { number, count } = cell;
    parts.push(t`Code cell ${number}`);
    if (cell.agent && cell.outcome === "none") parts.push(t`written by the agent`);
    if (cell.outcome === "running") {
      parts.push(cell.waiting ? t`waiting` : t`running`);
      if (cell.asking) parts.push(t`asking for input`);
    } else if (count !== null) parts.push(t`run ${count}`);
    else if (cell.outcome === "none") parts.push(cell.empty ? t`empty` : t`not run`);
    if (cell.outcome === "fail") parts.push(t`failed`);
  }
  if (cell.selected) parts.push(t`selected`);
  return parts.join(", ");
}

/** How a run ended and how long it took: `Finished in 1.2 s`. */
export function endedIn(outcome: Outcome, seconds: number): string {
  const time = duration(seconds);
  return outcome === "fail"
    ? t`Failed after ${time}`
    : outcome === "stopped"
      ? t`Stopped after ${time}`
      : t`Finished in ${time}`;
}

export type Whereabouts =
  | "idle"
  | "running"
  | "stopped"
  | "none"
  // On another computer: it did not begin, it waits for its turn, and nothing is known of it.
  | "unstarted"
  | "waiting"
  | "away";

/** What the kernel does now: it runs, it waits, it is stopped, or there is none. A kernel that has not started yet waits. */
export function whereabouts(kernel: KernelInfo | undefined, running: boolean): Whereabouts {
  if (kernel?.asksFirst === true) return "unstarted";
  if (kernel?.available !== true) return "none";
  if (kernel.awaySince !== undefined) return "away";
  if (kernel.waitsFor !== undefined) return "waiting";
  if (running) return "running";
  if (kernel.ended === true) return "stopped";
  return kernel.computer !== undefined && kernel.running !== true ? "unstarted" : "idle";
}

/** Where the code runs and what it does now, in one line: `fatigue-fe · idle`. */
export function whereText(kernel: KernelInfo | undefined, running: boolean): string {
  const state = whereabouts(kernel, running);
  if (kernel === undefined || state === "none")
    return kernel?.available === false && kernel.needsEnvironment !== true
      ? t`no kernel`
      : t`no environment`;
  const name = kernel.computer ?? kernel.environment ?? kernel.language ?? "Python";
  const does = {
    idle: t`idle`,
    running: t`running`,
    stopped: t`stopped`,
    unstarted: t`not started`,
    waiting: t`waits`,
    away: t`does not answer`,
  }[state];
  return `${name} · ${does}`;
}

/** What a restart takes away, of a notebook's kernel or of a console's; without a number while it is not known. */
export const variablesLost = (count: number | undefined, console = false): string => {
  if (count === undefined)
    return console
      ? t`The variables of the console are lost.`
      : t`The variables of this notebook are lost. The text and the outputs stay.`;
  return console
    ? plural(count, {
        0: "The console has no variables.",
        one: "The # variable of the console is lost.",
        other: "The # variables of the console are lost.",
      })
    : plural(count, {
        0: "This notebook has no variables. The text and the outputs stay.",
        one: "The # variable of this notebook is lost. The text and the outputs stay.",
        other: "The # variables of this notebook are lost. The text and the outputs stay.",
      });
};

/** A length of time in words, for the time without use: `30 minutes`. */
export function idleTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return plural(hours, { one: "# hour", other: "# hours" });
  }
  return minutes < 1
    ? plural(Math.round(seconds), { one: "# second", other: "# seconds" })
    : plural(minutes, { one: "# minute", other: "# minutes" });
}

/** A kernel of there that did not begin yet: with a reason it is in the queue, and with none it was just sent. */
export const waitsIn = (computer: string, reason: string | undefined): string =>
  reason ? t`Python waits in the queue of ${computer}` : t`Python starts on ${computer}`;

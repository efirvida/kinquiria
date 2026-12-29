/**
 * What is run in a folder of another computer (ADR-0108, decision 15): a line, as the person would write it there. What a
 * line gives to a queue is followed by the number that the queue says. A queue is a part of its own, so another system of
 * queues is another file, and a computer with none has none.
 */
export interface LineThere {
  readonly id: string;
  /** Where what is known of it is written there: never the folder of the person. */
  readonly keep: string;
}
export interface JobThere {
  readonly id: string;
  readonly number: string;
  /** What the queue said of it when it was first seen: with the number, it is no other. */
  readonly mark?: string;
  /** The files where it prints, once they are known. */
  readonly out?: string;
  readonly err?: string;
}
export type RunState = "waiting" | "running" | "finished" | "failed" | "stopped" | "lost";
export type RunWhy = "memory" | "time" | "node" | "before" | "script" | "cancelled";
export interface RunSaid {
  /** Nothing when it is not known there now. */
  readonly state?: RunState;
  readonly why?: RunWhy;
  readonly seconds?: number;
  readonly exitCode?: number;
  /** Why it waits, as the queue says it. */
  readonly reason?: string;
  readonly printed?: string;
  /** What it printed apart, as errors. */
  readonly errors?: string;
  readonly mark?: string;
  readonly out?: string;
  readonly err?: string;
}
export interface PlaceRuns {
  /** The line that runs a file, as it is written from its folder; nothing for what is not run. `text` is how it begins. */
  lineOf(path: string, text: string): string | undefined;
  /** The jobs that a line gave to the queue, by what it printed. */
  numbersIn(printed: string): readonly string[];
  /** Runs a line in a folder, after what goes before it, and only if each part of it ends well; it goes on when the connection is cut. */
  start(
    name: string,
    run: LineThere & {
      readonly folder: string;
      readonly line: string;
      readonly before: readonly string[];
    },
    signal: AbortSignal,
  ): Promise<RunSaid>;
  ask(
    name: string,
    lines: readonly LineThere[],
    jobs: readonly JobThere[],
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, RunSaid>>;
  /** Ends one, and only while it is still the same; false when it is not there any more. */
  stop(name: string, run: LineThere | JobThere, signal: AbortSignal): Promise<boolean>;
}

/** A system of queues: the words with which it is asked, for `sh`. Nothing here connects to anything. */
export interface BatchQueue {
  /** The line that gives it a script, for a file that is one of its scripts. */
  lineOf(path: string, text: string): string | undefined;
  /** Whether a line gives something to it. */
  takes(line: string): boolean;
  numbersIn(printed: string): readonly string[];
  /** Says how some jobs are. It has a function `file`, that says `file <id> <out|err> <path>` and its end. */
  ask(jobs: readonly JobThere[]): string;
  read(jobs: readonly JobThere[], lines: readonly string[]): ReadonlyMap<string, RunSaid>;
  /** Ends one job by its number, while it has its mark; it says `stopped`. */
  stop(job: JobThere): string;
}

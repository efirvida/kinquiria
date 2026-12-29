/**
 * What a kind of computer does for the jobs that are sent to it (ADR-0087 decision 2): a cluster with Slurm, a
 * computer by SSH with no queue, or Google Colab. What is written down, when it is asked and what is shown is the same for all, and lives in `computers.ts`.
 */

import type { FarJob } from "./computers-methods.js";
import type { FarArch } from "./environment-pack.js";
import type { Joined } from "./far-link.js";
import type { Ended, FileThere, Queue, QueuedJob, Space, StageRead } from "./far-script.js";

/** What a place needs of a job: which service has it is not its business. */
export type PlaceJob = Omit<FarJob, "kind" | "traits">;

/** What a computer says of everything at once. */
export interface PlaceAnswer {
  readonly queues: readonly Queue[];
  /** What waits or runs in the account, ours or not. */
  readonly jobs: readonly QueuedJob[];
  /** The jobs that ended, by their number there. */
  readonly ended: ReadonlyMap<string, Ended>;
  /** The number of one whose number never came, by its name there. */
  readonly numberOf: ReadonlyMap<string, string>;
  readonly stage: (id: string) => StageRead;
  readonly printed: (id: string) => string;
  /** The files of its folder there. */
  readonly files: (id: string) => readonly FileThere[];
  /** What the folder of the application holds there, when it was asked. */
  readonly bytes?: number;
  /** Of that, the environments that were sent. */
  readonly environmentBytes?: number;
  /** What is free where that folder is. */
  readonly space?: Space;
}

export interface Parcel {
  readonly job: PlaceJob;
  /** The folder of the job there. */
  readonly folder: string;
  /** What goes to its folder `work`. */
  readonly packs: readonly { readonly from: string; readonly files: readonly string[] }[];
  /** An empty folder of here, for what has to be written first. */
  readonly own: string;
  /** What runs, from `work`. */
  readonly file: string;
  readonly args: readonly string[];
  readonly runsIn: string;
  /** The packed environment that is there for it. */
  readonly environment?: { readonly id: string; readonly folder: string; readonly lock: string };
}

/** `refused` is what it said. With neither, it is not known: the next question looks for its name. */
export type Delivered = { readonly number: string } | { readonly refused: string } | undefined;

export type SessionThere =
  | { readonly state: "open" }
  | { readonly state: "waits"; readonly why: string }
  | { readonly state: "ended"; readonly said: string };

export interface FarPlace {
  /** What it has, or `undefined` when it answers and is not of this kind. */
  look(
    name: string,
    signal: AbortSignal,
  ): Promise<
    { readonly version: string; readonly folder: string; readonly queues: Queue[] } | undefined
  >;
  /** Makes the folder of the work there; false when it cannot be written. */
  makeFolder(name: string, folder: string, signal: AbortSignal): Promise<boolean>;
  ask(
    name: string,
    ours: readonly { readonly job: PlaceJob; readonly folder: string }[],
    now: Date,
    /** The folder of the application there, when its size is asked too. */
    measured: string | undefined,
    signal: AbortSignal,
  ): Promise<PlaceAnswer>;
  deliver(name: string, parcel: Parcel, signal: AbortSignal): Promise<Delivered>;
  /** Ends one of ours, by its number; false when that number is not ours any more. */
  stop(
    name: string,
    job: PlaceJob,
    number: string,
    /** Its folder there. */
    folder: string,
    signal: AbortSignal,
  ): Promise<boolean>;
  /** Copies files of its folder `work` to a folder of here; the answer is why it could not. */
  bring(
    name: string,
    job: PlaceJob,
    folder: string,
    paths: readonly string[],
    into: string,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  /** The kernel of an environment of there (ADR-0108): what was delivered is `kernel_host.py`, and it goes on alone. */
  readonly session?: {
    /** Whether it can be joined; if not, for what it waits, or what it said when it ended. */
    look(
      name: string,
      id: string,
      number: string,
      folder: string,
      /** How long it may wait there for it to open. */
      seconds: number,
      signal: AbortSignal,
    ): Promise<SessionThere>;
    join(name: string, number: string, folder: string, signal: AbortSignal): Promise<Joined>;
  };
  /** Deletes its folder there, with all that is in it; false when it could not. Absent where nothing outlives its job. */
  discard?(name: string, id: string, folder: string, signal: AbortSignal): Promise<boolean>;
  /** The packed environments of a computer. Absent where it has its own Python and takes none. */
  readonly environments?: {
    /** Its processor, when an environment can be made for it, and whether this one is there. */
    look(
      name: string,
      folder: string,
      lock: string,
      signal: AbortSignal,
    ): Promise<{ readonly arch: FarArch | undefined; readonly there: boolean }>;
    /** Sends the pack that is in a folder of here; the answer is why it could not. */
    send(
      name: string,
      folder: string,
      lock: string,
      from: string,
      signal: AbortSignal,
      /** Told now and then how many bytes have gone. */
      sent: (bytes: number) => void,
    ): Promise<string | undefined>;
    /** Deletes all of them there; false when it could not. */
    drop(name: string, folder: string, signal: AbortSignal): Promise<boolean>;
  };
  /** The job is taken out of the list. */
  forget?(id: string): void;
  /** The most that can be sent at once. */
  readonly mostSentBytes: number;
}

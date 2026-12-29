/** What is kept of a job sent to another computer, and what is known of each computer while the application runs. */
import type { FarJob } from "./computers-methods.js";
import type { Queue, QueuedJob, Space } from "./far-script.js";
import type { PastJob } from "./places/place-queue.js";

/** The states of a job that has not ended. */
export const ACTIVE: readonly FarJob["state"][] = ["sending", "waiting", "running"];

export interface SentFile {
  readonly path: string;
  readonly bytes: number;
  readonly hash: string;
  /** The seconds of its last change here. */
  readonly changed: number;
}
export interface Kept {
  readonly job: FarJob;
  readonly sent: readonly SentFile[];
  /** What was brought, by its path, as it was when it was brought. */
  readonly brought: Readonly<Record<string, string>>;
  readonly printed: string;
  /** The folder of the job there: the one of the computer may change later. */
  readonly folder: string;
  /** Since when neither the queue nor its accounts say anything of it. */
  readonly goneSince?: string;
}
export interface Known {
  queues: readonly Queue[];
  jobs: readonly QueuedJob[];
  bytes?: number;
  environmentBytes?: number;
  space?: Space;
  /** Of the account, those that ended lately. */
  past?: readonly PastJob[];
  answered?: Date;
  silent?: { since: string; said: string; signIn?: boolean };
}

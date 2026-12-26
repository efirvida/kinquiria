/** Jobs: long work beside a script or a notebook (ADR-0053 decision 4). Browser-safe: no Node import. */
import { empty, isRecord } from "./common-schemas.js";
import { notebookOutput, unavailable } from "./notebook-methods.js";
import { array, type Infer, int, nonEmpty, num, object, oneOf, type Schema } from "./schema.js";

/** `limit`: its time was over. `closed`: the application was closed under it. */
export const JOB_STATES = ["running", "finished", "failed", "stopped", "limit", "closed"] as const;
/** The most a job may take, and the most it may have to finish once its time is over, in seconds. */
export const JOB_LIMITS = { maxSeconds: 72 * 3600, graceSeconds: 3600 } as const;

const job = object(
  {
    id: nonEmpty(),
    /** The script or the notebook it is of. */
    path: nonEmpty(),
    name: nonEmpty(),
    state: oneOf(JOB_STATES),
    at: nonEmpty(),
    maxSeconds: num(),
  },
  {
    /** While it runs: when its time is over. */
    endsBy: nonEmpty(),
    /** How long it took, the processor time it used and the most memory it had, once it ended. */
    seconds: num(),
    cpuSeconds: num(),
    peakRssKb: num(),
    /** The files of the project it wrote that are there, and their size. */
    files: array(object({ path: nonEmpty(), bytes: int() })),
    /** Of a notebook: it ran the cells from the first to this one, counted from 1. */
    cells: int(),
  },
);
export type Job = Infer<typeof job>;

const started: Schema<
  { readonly id: string } | { readonly status: "kernel_unavailable"; readonly reason: string }
> = {
  check: (value, path, problems) =>
    (isRecord(value) && value.id !== undefined ? object({ id: nonEmpty() }) : unavailable).check(
      value,
      path,
      problems,
    ),
};

export const JOBS_METHODS = {
  // Runs a script as it is on disk, or the code cells among the first `cells` of a notebook, in a process of its
  // own that ends with it. When `maxSeconds` are over it is interrupted, and `graceSeconds` later it is ended.
  "jobs.start": {
    params: object(
      { path: nonEmpty(), name: nonEmpty(), maxSeconds: int(), graceSeconds: int() },
      { cells: int() },
    ),
    result: started,
  },
  // The jobs of a script or a notebook, the newest first.
  "jobs.list": { params: object({ path: nonEmpty() }), result: object({ jobs: array(job) }) },
  // What a job printed and drew, also while it runs.
  "jobs.read": {
    params: object({ id: nonEmpty() }),
    result: object({ job, outputs: array(notebookOutput) }),
  },
  // Ends its time now: it is interrupted, and has its time to finish.
  "jobs.stop": { params: object({ id: nonEmpty() }), result: empty },
  // Takes one that ended out of the list. The files it wrote stay.
  "jobs.forget": { params: object({ id: nonEmpty() }), result: empty },
} as const;

export const JOBS_EVENTS = {
  /** A job of this script or notebook began, printed something or ended. */
  "jobs.changed": object({ path: nonEmpty() }),
} as const;

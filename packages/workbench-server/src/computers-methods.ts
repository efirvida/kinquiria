/** Other computers where a job can run (ADR-0087): the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import { array, bool, type Infer, int, nonEmpty, num, object, oneOf, str } from "./schema.js";

/** `sending`: it was written down and there is no number yet. `unsent`: it never got there. */
export const FAR_STATES = [
  "sending",
  "waiting",
  "running",
  "finished",
  "failed",
  "stopped",
  "unsent",
] as const;
/** `environment`: the one that was sent could not be made there. `before`: the lines before the script failed. `cancelled`: somebody ended it there. `lost`: the queue no longer knows it. */
export const FAR_WHY = [
  "memory",
  "time",
  "node",
  "environment",
  "before",
  "script",
  "cancelled",
  "refused",
  "lost",
] as const;

const file = object({ path: nonEmpty(), bytes: int() });
const farJob = object(
  {
    id: nonEmpty(),
    computer: nonEmpty(),
    path: nonEmpty(),
    name: nonEmpty(),
    state: oneOf(FAR_STATES),
    at: nonEmpty(),
    queue: nonEmpty(),
    maxSeconds: int(),
    cores: int(),
    memoryGb: int(),
    gpus: int(),
    before: str(),
    sent: array(file),
    /** The files of its folder there that are new, or that changed. */
    files: array(file),
    /** Those of them that were brought. */
    brought: array(nonEmpty()),
  },
  {
    cells: int(),
    number: nonEmpty(),
    /** How long it has waited, has run or ran, when the computer last answered. */
    seconds: num(),
    waited: num(),
    /** Why it waits, as the queue says it. */
    reason: nonEmpty(),
    why: oneOf(FAR_WHY),
    /** What the queue said when it did not take it. */
    said: nonEmpty(),
    exitCode: int(),
    node: nonEmpty(),
    peakRssKb: num(),
    cpuSeconds: num(),
    python: nonEmpty(),
    endedAt: nonEmpty(),
    /** The environment of the project that was sent for it, by its name and the hash of its lock. */
    environment: object({ name: nonEmpty(), lock: nonEmpty() }),
    /** While it is being sent: the environment is packed here, or on its way. */
    step: oneOf(["packing", "environment"]),
    /** The bytes of the environment that have gone, of about how many. */
    progress: object({ sent: num() }, { of: num() }),
  },
);
export type FarJob = Infer<typeof farJob>;

/**
 * How a computer is reached. What is left out is as the settings of `ssh` say; `host` can be a name of those settings. `key` is
 * the path of a key file, that is never read here; `through`, the computer to go through first.
 */
const connection = object(
  { host: nonEmpty() },
  { user: nonEmpty(), port: int(), key: nonEmpty(), through: nonEmpty() },
);
export type Connection = Infer<typeof connection>;

const COMPUTER_KINDS = ["slurm", "ssh", "colab"] as const;
const computer = object(
  {
    // `ssh`: a computer with no queue. `colab`: Google Colab, one machine for each job.
    kind: oneOf(COMPUTER_KINDS),
    name: nonEmpty(),
    folder: nonEmpty(),
    before: str(),
    version: nonEmpty(),
  },
  {
    /** Absent in Colab, and in one of before 2026-12-29, whose name is what `ssh` is given. */
    connection,
    /** What its folder there holds. */
    bytes: num(),
    /** Of that, the environments that were sent there. */
    environmentBytes: num(),
    /** When it last answered. */
    answered: nonEmpty(),
    /** What `ssh` says when it does not, and since when. */
    silent: object({ since: nonEmpty(), said: str() }),
  },
);
export type Computer = Infer<typeof computer>;

const queue = object(
  { name: nonEmpty(), freeNodes: int(), cores: int(), memoryGb: int(), gpus: int() },
  {
    maxSeconds: int(),
    /** The most the account can have there, and what it has. */
    mostRunning: int(),
    mostInAll: int(),
    running: int(),
    inAll: int(),
    /** Of a computer with no queue: what is in use there now, by anybody. */
    busyCores: int(),
    freeMemoryGb: int(),
  },
);
const other = object(
  {
    name: str(),
    number: nonEmpty(),
    state: oneOf(["waiting", "running"]),
    queue: nonEmpty(),
    seconds: num(),
  },
  { maxSeconds: int() },
);
const about = object({
  computer,
  asking: bool(),
  jobs: array(farJob),
  /** Of the same account and not sent from this project: they are only seen. */
  others: array(other),
  queues: array(queue),
});
const named = object({ name: nonEmpty() });
const byId = object({ id: nonEmpty() });
const kept = object({ name: nonEmpty(), folder: nonEmpty(), before: str() }, { connection });

export const COMPUTERS_METHODS = {
  "computers.list": {
    params: empty,
    result: object({
      // Google's program does not run on Windows.
      offersColab: bool(),
      // The settings say that no job of the project leaves this computer.
      stays: bool(),
      computers: array(object({ computer, running: int(), waiting: int() })),
    }),
  },
  // Connects for the first time: what it has, and a folder that its nodes may see. Nothing is written there.
  "computers.look": {
    params: object({ name: nonEmpty() }, { connection }),
    result: object(
      { kind: oneOf(COMPUTER_KINDS), version: nonEmpty(), folder: str(), queues: int() },
      // Of a computer with no queue.
      { cores: int(), memoryGb: int() },
    ),
  },
  // Makes the folder there, and keeps the computer.
  "computers.add": { params: kept, result: empty },
  "computers.change": { params: kept, result: empty },
  // Forgets it here. Nothing changes there.
  "computers.remove": { params: named, result: empty },
  // What is known of it. It asks by itself when that is old.
  "computers.read": { params: named, result: about },
  // Asks now, and waits for the answer.
  "computers.ask": { params: named, result: about },
  // The files of the project that a script or a notebook read the last time it ran.
  "computers.inputs": {
    params: object({ path: nonEmpty() }, { more: array(nonEmpty()) }),
    result: object(
      { files: array(file) },
      // The environment of the project, which can be sent with it; `bytes` is about its size, once.
      { environment: object({ name: nonEmpty(), lock: nonEmpty() }, { bytes: num() }) },
    ),
  },
  // Deletes the environments that were sent there: the next job that needs one sends it again.
  "computers.drop": { params: named, result: empty },
  "computers.send": {
    params: object(
      {
        computer: nonEmpty(),
        path: nonEmpty(),
        name: nonEmpty(),
        queue: nonEmpty(),
        maxSeconds: int(),
        cores: int(),
        memoryGb: int(),
        gpus: int(),
        before: str(),
        files: array(nonEmpty()),
      },
      // `environment`: it runs with the environment of the project, and not with what is there.
      { cells: int(), environment: bool() },
    ),
    result: byId,
  },
  // The jobs that were sent of a script or a notebook, the newest first.
  "computers.jobs": {
    params: object({ path: nonEmpty() }),
    result: object({ jobs: array(farJob) }),
  },
  "computers.job": { params: byId, result: object({ job: farJob, printed: str() }) },
  // Ends one job that was sent from here, by its number.
  "computers.stop": { params: byId, result: empty },
  // Takes it out of the list; with `there`, its folder on its computer is deleted first.
  "computers.forget": { params: object({ id: nonEmpty() }, { there: bool() }), result: empty },
  // What it made, beside what the project has: `changed`, the one here is another and was not the one sent.
  "computers.files": {
    params: byId,
    result: object({
      files: array(
        object({ path: nonEmpty(), bytes: int(), here: oneOf(["none", "same", "changed"]) }),
      ),
    }),
  },
  "computers.bring": {
    params: object({ id: nonEmpty(), paths: array(nonEmpty()) }),
    result: object({ brought: array(nonEmpty()) }),
  },
} as const;

export const COMPUTERS_EVENTS = {
  /** Something is known of a computer or of its jobs that was not. */
  "computers.changed": object({}, { path: nonEmpty() }),
} as const;

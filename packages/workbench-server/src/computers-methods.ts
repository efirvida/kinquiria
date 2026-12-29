/** Other computers where a job can run (ADR-0087): the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import {
  array,
  bool,
  type Infer,
  int,
  nonEmpty,
  num,
  object,
  oneOf,
  record,
  str,
} from "./schema.js";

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

/** Of a computer with queues, of one with none, or of a service that gives each job a machine that ends with it. */
export const RUNS_ON = ["queues", "machine", "own-machines"] as const;
/**
 * What the application has to know of a kind of remote service to show it and to use it (ADR-0108 decision 13): this is asked,
 * and never its name. `""` where there is nothing to say.
 */
const traits = object({
  runsOn: oneOf(RUNS_ON),
  /** What takes the jobs there, before its version. */
  program: str(),
  /** Who speaks when it does not answer: "ssh says…". */
  voice: nonEmpty(),
  /** Who has the machines, when the files go to a company. */
  holder: str(),
  /** Whether the environment of the project can be sent. */
  takesEnvironment: bool(),
  /** Of its machines: a sentence of the server. */
  about: str(),
});
export type RemoteTraits = Infer<typeof traits>;

const file = object({ path: nonEmpty(), bytes: int() });
const farJob = object(
  {
    id: nonEmpty(),
    computer: nonEmpty(),
    /** The backend that has it, which goes on being so when its computer is taken out of the list. */
    kind: nonEmpty(),
    traits,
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

/** What is written in the fields of a service, by the id of each field. */
const settings = record(str());
export type RemoteSettings = Infer<typeof settings>;

/** The sentences of a service are of the server, and the interface says them in the person's language (ADR-0076). */
export const sentence = object({ text: nonEmpty() }, { values: record(str()) });
const need = object(
  {
    title: nonEmpty(),
    done: bool(),
    note: sentence,
    /** For a terminal: the person runs them, and never the application. */
    lines: array(nonEmpty()),
  },
  /** It is done here, with `computers.signIn`. */
  { signIn: bool() },
);
export type Need = Infer<typeof need>;
const field = object(
  {
    id: nonEmpty(),
    label: nonEmpty(),
    example: str(),
    /** `needed`: the first, that cannot be empty. `rare`: under "More". */
    is: oneOf(["needed", "text", "number", "file", "rare"]),
  },
  { help: nonEmpty() },
);
export type ServiceField = Infer<typeof field>;
const offer = object(
  {
    id: nonEmpty(),
    name: nonEmpty(),
    /** What to know before adding one. */
    note: str(),
    fields: array(field),
    /** What it needs on this computer, as it is said while that is looked at. */
    needs: array(need),
  },
  {
    /** There is only one, and this is its name. */
    only: nonEmpty(),
    /** What is under "More". */
    rare: nonEmpty(),
  },
);
export type ServiceOffer = Infer<typeof offer>;

const computer = object(
  {
    /** What it was added as. */
    service: nonEmpty(),
    /** The backend of the service that recognised it. */
    kind: nonEmpty(),
    traits,
    name: nonEmpty(),
    folder: nonEmpty(),
    before: str(),
    version: nonEmpty(),
    settings,
  },
  {
    /** The line for a terminal that connects in the same way. */
    line: nonEmpty(),
    /** What its folder there holds. */
    bytes: num(),
    /** Of that, the environments that were sent there. */
    environmentBytes: num(),
    /** When it last answered. */
    answered: nonEmpty(),
    /** What is said when it does not, and since when. */
    /** `signIn`: nobody is signed in to its service, which can be done here. */
    silent: object({ since: nonEmpty(), said: str() }, { signIn: bool() }),
    /** What is free where its folder is; `own`: of what the account may use there. */
    space: object({ free: num(), total: num(), own: bool() }),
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
    /** As its queue names it. */
    id: nonEmpty(),
    queue: nonEmpty(),
    seconds: num(),
  },
  { maxSeconds: int(), reason: nonEmpty(), node: nonEmpty(), begins: nonEmpty() },
);
const past = object(
  {
    id: nonEmpty(),
    name: str(),
    state: oneOf(["finished", "failed", "stopped"]),
    queue: nonEmpty(),
    seconds: num(),
  },
  { why: oneOf(["memory", "time", "node", "script"]), exitCode: int(), at: nonEmpty() },
);
const about = object({
  computer,
  asking: bool(),
  jobs: array(farJob),
  /** Of the same account and not sent from this project. */
  others: array(other),
  /** The jobs of the account that ended lately and were not sent from this project, the newest first. */
  past: array(past),
  /** The person can hold, change, end and send again what is in its queue. */
  manages: bool(),
  queues: array(queue),
});
const named = object({ name: nonEmpty() });
const byId = object({ id: nonEmpty() });
const kept = { name: nonEmpty(), folder: nonEmpty(), before: str() };

export const COMPUTERS_METHODS = {
  "computers.list": {
    params: empty,
    result: object({
      /** The services that can be added on this computer. */
      services: array(offer),
      // The settings say that no job of the project leaves this computer.
      stays: bool(),
      computers: array(object({ computer, running: int(), waiting: int() })),
    }),
  },
  // Connects for the first time: what it has, and a folder that its nodes may see. Nothing is written there.
  // Without `settings`, its name is its address. Without `found`, `needs` says what the person has to do here first.
  "computers.look": {
    params: object({ service: nonEmpty(), name: nonEmpty() }, { settings }),
    result: object(
      { needs: array(need) },
      {
        found: object(
          { traits, version: nonEmpty(), folder: str(), queues: int() },
          // Of a computer with no queue.
          { cores: int(), memoryGb: int() },
        ),
      },
    ),
  },
  // Begins to sign in to the account that a service is used with: `url` is the page to open, and with none the person was
  // signed in already. A second one ends the first.
  "computers.signIn": {
    params: object({ service: nonEmpty() }),
    result: object({}, { url: nonEmpty() }),
  },
  // The code that the page shows. It is given to the program of the service, and is not kept.
  "computers.signInCode": {
    params: object({ service: nonEmpty(), code: nonEmpty() }),
    result: empty,
  },
  "computers.signInCancel": { params: object({ service: nonEmpty() }), result: empty },
  // What was pasted in one field, put in each of its own.
  "computers.written": {
    params: object({ service: nonEmpty(), settings }),
    result: object({ settings }),
  },
  // Makes the folder there, and keeps the computer.
  "computers.add": {
    params: object({ service: nonEmpty(), ...kept }, { settings }),
    result: empty,
  },
  "computers.change": { params: object(kept, { settings }), result: empty },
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
  // What the queue says of one job of the account, by its name there, and what it printed.
  "computers.queued": {
    params: object({ name: nonEmpty(), id: nonEmpty() }),
    result: object(
      { printed: str(), errors: str() },
      {
        folder: nonEmpty(),
        script: nonEmpty(),
        line: nonEmpty(),
        cores: int(),
        nodes: int(),
        memory: nonEmpty(),
        gpus: int(),
        node: nonEmpty(),
      },
    ),
  },
  // Does one thing with one job of the account, while it is the one that was seen.
  "computers.manage": {
    params: object(
      {
        name: nonEmpty(),
        id: nonEmpty(),
        does: oneOf(["stop", "hold", "release", "change"]),
      },
      { queue: nonEmpty(), maxSeconds: int() },
    ),
    result: empty,
  },
  // Sends one again, with a line, from the folder it was sent from.
  "computers.again": {
    params: object({ name: nonEmpty(), folder: nonEmpty(), line: nonEmpty() }),
    result: object({ numbers: array(nonEmpty()) }),
  },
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

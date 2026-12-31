/** Analysis in a folder of another computer (ADR-0108, decision 14): the schemas of the protocol. Browser-safe: no Node import. */

import { TEXT_ENCODINGS } from "@kinquiria/formats";
import { empty } from "./common-schemas.js";
import { sentence } from "./computers-methods.js";
import { documentRead, fileEntry } from "./files-methods.js";
import {
  anything,
  array,
  bool,
  type Infer,
  int,
  lit,
  nonEmpty,
  num,
  object,
  oneOf,
  str,
} from "./schema.js";

const farFolder = object({
  id: nonEmpty(),
  computer: nonEmpty(),
  /** The whole path there. */
  path: nonEmpty(),
  /** The last part of it. */
  name: nonEmpty(),
  /** The modules that are loaded before what is run in it, in this order. */
  modules: array(nonEmpty()),
  /** The lines after them. */
  before: str(),
});

/** One that a batch script can ask for: `write` ends where its value begins, and `also` are its other ways. */
const batchOption = object(
  { write: nonEmpty(), also: array(nonEmpty()), about: nonEmpty() },
  {
    /** What is known of its value. */
    value: oneOf(["queue", "time", "account", "cores", "gpus"]),
    /** Values that anybody uses. */
    offers: array(nonEmpty()),
  },
);
/** The words of a batch script of there, with what that computer really has. */
const queueWords = object(
  {
    /** What a line begins with to ask the queue for something: `#SBATCH`. */
    mark: nonEmpty(),
    options: array(batchOption),
    queues: array(
      object(
        { name: nonEmpty(), cores: int(), memoryGb: int(), gpus: int() },
        /** The longest time, and how a script writes it. */
        { maxSeconds: int(), longest: nonEmpty() },
      ),
    ),
    accounts: array(nonEmpty()),
    /** The graphics cards of a queue: how one is asked for, and how many a node has. */
    cards: array(object({ queue: nonEmpty(), write: nonEmpty(), most: int() })),
  },
  /** The queue of who says none. */
  { first: nonEmpty() },
);
export type BatchOption = Infer<typeof batchOption>;
export type QueueWords = Infer<typeof queueWords>;

/** A line that the person ran in a folder, or one of the jobs that it gave to the queue of there. */
const farRun = object(
  {
    id: nonEmpty(),
    folder: nonEmpty(),
    computer: nonEmpty(),
    /** The file it was run from. */
    path: nonEmpty(),
    line: nonEmpty(),
    at: nonEmpty(),
    /** `lost`: nothing there says how it ended. */
    state: oneOf(["waiting", "running", "finished", "failed", "stopped", "lost"]),
  },
  {
    /** Of a job, the one that its queue gave it. */
    number: nonEmpty(),
    seconds: num(),
    /** `before`: the lines before it failed. */
    why: oneOf(["memory", "time", "node", "before", "script", "cancelled"]),
    exitCode: int(),
    /** Why it waits, as the queue says it. */
    reason: nonEmpty(),
  },
);

/** What is asked of a notebook of a folder: the methods of those of the project, with the same params and results. */
/** What is asked of a notebook of the folder, or of the console that its scripts run in. */
/** What a viewer asks of the file that it shows. */
export const SEEN_THERE = [
  "files.read",
  "files.rows",
  "hdf5.tree",
  "hdf5.window",
  "hdf5.attributes",
  "mesh.open",
  "mesh.values",
  "mesh.cut",
  "fits.open",
  "fits.window",
  "fits.picture",
] as const;

const OF_PYTHON = [
  "notebook.read",
  "notebook.save",
  "notebook.run",
  "notebook.cancel",
  "notebook.input",
  "notebook.restart",
  "notebook.shutdown",
  "notebook.help",
  "notebook.complete",
  "notebook.variables",
  "notebook.variable",
  "notebook.keepOutput",
  "notebook.artifacts",
  "references.create",
  "scripts.run",
  "console.read",
  "console.run",
  "console.clear",
  "console.cancel",
  "console.input",
  "console.restart",
  "console.shutdown",
  "console.help",
  "console.complete",
  "console.variables",
  "console.variable",
  "console.keepOutput",
] as const;
const TOLD_OF_PYTHON = [
  // The agent changed the text of a file of there.
  "files.changed",
  "notebook.changed",
  "notebook.kernel",
  "notebook.output",
  "notebook.output.clear",
  "notebook.input.request",
  "notebook.run.done",
  "console.entry",
  "console.output",
  "console.output.clear",
  "console.cleared",
  "console.kernel",
] as const;
/** What a kernel asks of the queue of there. */
const sessionAsks = object({
  queue: nonEmpty(),
  maxSeconds: int(),
  cores: int(),
  memoryGb: int(),
  gpus: int(),
});

const screen = { cols: int(), rows: int() };

/** What is 0 is not known before it is given. */
const machineKind = object({ name: nonEmpty(), cores: int(), memoryGb: int(), gpus: int() });

/** `path` is inside of the folder, with `/` between its parts, whatever that computer uses. */
export const FOLDERS_METHODS = {
  /** The folders of other computers that this project works in, and the computers that can have one. */
  "folders.list": {
    params: object({}),
    result: object(
      {
        folders: array(farFolder),
        computers: array(nonEmpty()),
        /** Of them, those that give a machine for the folder, with the kinds that can be asked for. */
        machines: array(object({ computer: nonEmpty(), kinds: array(machineKind) })),
      },
      /** The settings of the project say that nothing of it goes to another computer. */
      { stays: lit(true) },
    ),
  },
  /**
   * What folders are in one of a computer, to choose one. With no path, the one where the person begins there. `make`: one that is
   * not there is made first.
   */
  "folders.look": {
    params: object({ computer: nonEmpty() }, { path: str(), make: bool() }),
    result: object({ path: nonEmpty(), folders: array(nonEmpty()) }, { above: nonEmpty() }),
  },
  "folders.add": {
    params: object({ computer: nonEmpty(), path: nonEmpty() }),
    result: object({ folder: farFolder }),
  },
  /** Asks for a machine, and works in its folder. The one that ended is taken out of the list. `folders.remove` gives it back. */
  "folders.machine": {
    params: object({ computer: nonEmpty(), kind: nonEmpty() }),
    result: object({ folder: farFolder }),
  },
  /** The modules that its computer has, as they were at that time; nothing when it has none. With `again`, they are asked now. */
  "folders.modules": {
    params: object({ id: nonEmpty() }, { again: bool() }),
    result: object({ at: nonEmpty() }, { modules: array(nonEmpty()) }),
  },
  /** What a batch script of there can say, as it was at that time; nothing where there is no queue. */
  "folders.words": {
    params: object({ id: nonEmpty() }, { again: bool() }),
    result: object({ at: nonEmpty() }, { words: queueWords }),
  },
  /**
   * What the scripts of the project can say, for each computer of its folders that has a queue: what was learnt in its folders, and
   * nothing is asked of any computer. `loaded`: the modules that those folders load before each run.
   */
  "folders.known": {
    params: object({}),
    result: object({
      computers: array(
        object(
          { computer: nonEmpty(), at: nonEmpty(), words: queueWords, loaded: array(nonEmpty()) },
          { modules: array(nonEmpty()) },
        ),
      ),
    }),
  },
  /** Says what is loaded before what is run in it. */
  "folders.prepare": {
    params: object({ id: nonEmpty(), modules: array(nonEmpty()), before: str() }),
    result: empty,
  },
  /** Loads them there, to see whether they can: what is loaded then, or what it said. */
  "folders.attempt": {
    params: object({ id: nonEmpty(), modules: array(nonEmpty()), before: str() }),
    result: object({}, { loaded: array(nonEmpty()), said: nonEmpty() }),
  },
  /** It is only forgotten here: nothing changes there. */
  "folders.remove": { params: object({ id: nonEmpty() }), result: empty },
  "folders.tree": {
    params: object({ id: nonEmpty() }, { dir: str() }),
    result: object({ entries: array(fileEntry) }),
  },
  /**
   * As `files.read2`. What has a viewer (a table, a picture) is brought whole first, which is told by `folders.reading`, and a
   * very large one only after `folders.fetch`: until then it is of no format, with a `limit`. Of a very long text, its last part.
   */
  "folders.read": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: documentRead },
  /** Brings a large file that a viewer shows, because the person asked for it. */
  "folders.fetch": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  /** Stops bringing it. */
  "folders.unfetch": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  /** `params` and the answer are those of that method. */
  "folders.view": {
    params: object({ id: nonEmpty(), method: oneOf(SEEN_THERE), params: anything() }),
    result: anything(),
  },
  "folders.write": {
    params: object(
      { id: nonEmpty(), path: nonEmpty(), text: str(), baseRevision: nonEmpty() },
      { encoding: oneOf(TEXT_ENCODINGS) },
    ),
    result: object({ revision: nonEmpty() }),
  },
  /** Empty, or with `batch` as a batch script to be completed, with the modules of the folder. */
  "folders.create": {
    params: object({ id: nonEmpty(), path: nonEmpty() }, { batch: bool() }),
    result: empty,
  },
  "folders.mkdir": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  "folders.rename": {
    params: object({ id: nonEmpty(), from: nonEmpty(), to: nonEmpty() }),
    result: empty,
  },
  /** A copy beside it, under the first name that is free. */
  "folders.duplicate": {
    params: object({ id: nonEmpty(), path: nonEmpty() }),
    result: object({ path: nonEmpty() }),
  },
  /** A file, a link or an empty folder; for good. */
  "folders.delete": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  /** How much a file or a folder of there is. */
  "folders.measure": {
    params: object({ id: nonEmpty(), path: nonEmpty() }),
    result: object({ files: int(), bytes: int() }),
  },
  /** Copies it to the folder `to` of the project, with where it came from. Who asks names the copy: it is told by `folders.copied`. */
  "folders.bring": {
    params: object({ copy: nonEmpty(), id: nonEmpty(), path: nonEmpty(), to: str() }),
    result: object({ path: nonEmpty() }),
  },
  /** Copies a file or a folder of the project to the folder `to` of there. Nothing of there is written over. */
  "folders.send": {
    params: object({ copy: nonEmpty(), id: nonEmpty(), path: nonEmpty(), to: str() }),
    /** Where it is there, and how many files went. */
    result: object({ path: nonEmpty(), files: int() }),
  },
  /** Stops a copy: what it has copied stays. */
  "folders.leave": { params: object({ copy: nonEmpty() }), result: empty },
  /** The line that runs a file in the folder: the last one of the person, or the usual one; nothing for what is not run. */
  "folders.line": {
    params: object({ id: nonEmpty(), path: nonEmpty() }),
    result: object({}, { line: nonEmpty() }),
  },
  /** Runs a line in the folder. The answer has one for each job that it gave to a queue. */
  "folders.run": {
    params: object({ id: nonEmpty(), path: nonEmpty(), line: nonEmpty() }),
    result: object({ runs: array(nonEmpty()) }),
  },
  /** `params` and the answer are those of that method. */
  "folders.python": {
    params: object({ id: nonEmpty(), method: oneOf(OF_PYTHON), params: anything() }),
    result: anything(),
  },
  /** What the kernels of the folder ask of the queue; nothing until the person says it, or where there is no queue. */
  "folders.session": {
    params: object({ id: nonEmpty() }),
    result: object({ queued: bool() }, { asks: sessionAsks }),
  },
  "folders.sessionAsks": {
    params: object({ id: nonEmpty(), asks: sessionAsks }),
    result: empty,
  },
  /** The terminal of the folder: a new one, or the one that is open with what it printed last. */
  "folders.terminal": {
    params: object({ id: nonEmpty(), ...screen }),
    result: object({ terminal: nonEmpty(), printed: str() }),
  },
  /** What the person types in it. */
  "folders.type": { params: object({ terminal: nonEmpty(), text: str() }), result: empty },
  "folders.resize": { params: object({ terminal: nonEmpty(), ...screen }), result: empty },
  "folders.hangup": { params: object({ id: nonEmpty() }), result: empty },
  /** The newest first. `silent`: why nothing is known of them now. */
  "folders.runs": {
    params: object({ id: nonEmpty() }),
    result: object({ runs: array(farRun) }, { silent: sentence }),
  },
  /** The last part of what it printed. */
  "folders.printed": {
    params: object({ run: nonEmpty() }),
    result: object({ printed: str(), errors: str() }),
  },
  /** Asks now, and waits for the answer. */
  "folders.ask": { params: object({ id: nonEmpty() }), result: empty },
  /** Ends one, and only while it is still the same there. */
  "folders.stop": { params: object({ run: nonEmpty() }), result: empty },
  /** Takes one that ended out of the list. */
  "folders.forget": { params: object({ run: nonEmpty() }), result: empty },
} as const;

export const FOLDERS_EVENTS = {
  /** Something is known of what was run in a folder that was not. */
  "folders.changed": object({ id: nonEmpty() }),
  /** What was told of a notebook or of the console of the folder, as the event of those of the project. */
  "folders.python": object({
    id: nonEmpty(),
    event: oneOf(TOLD_OF_PYTHON),
    data: anything(),
  }),
  /** How much of a copy is here. */
  "folders.copied": object({ copy: nonEmpty(), bytes: int() }, { of: int() }),
  /** How much of a file that is being opened is here. */
  "folders.reading": object({ id: nonEmpty(), path: nonEmpty(), bytes: int(), of: int() }),
  /** A terminal printed this. */
  "folders.said": object({ terminal: nonEmpty(), folder: nonEmpty(), text: str() }),
  "folders.hungup": object({ terminal: nonEmpty() }),
} as const;

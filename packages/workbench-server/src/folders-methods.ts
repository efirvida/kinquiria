/** Analysis in a folder of another computer (ADR-0108, decision 14): the schemas of the protocol. Browser-safe: no Node import. */
import { TEXT_ENCODINGS } from "@kinquiria/formats";
import { empty } from "./common-schemas.js";
import { documentRead, fileEntry } from "./files-methods.js";
import { array, bool, int, nonEmpty, num, object, oneOf, str } from "./schema.js";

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

/** `path` is inside of the folder, with `/` between its parts, whatever that computer uses. */
export const FOLDERS_METHODS = {
  /** The folders of other computers that this project works in, and the computers that can have one. */
  "folders.list": {
    params: object({}),
    result: object({ folders: array(farFolder), computers: array(nonEmpty()) }),
  },
  /** What folders are in one of a computer, to choose one. With no path, the one where the person begins there. */
  "folders.look": {
    params: object({ computer: nonEmpty() }, { path: str() }),
    result: object({ path: nonEmpty(), folders: array(nonEmpty()) }, { above: nonEmpty() }),
  },
  "folders.add": {
    params: object({ computer: nonEmpty(), path: nonEmpty() }),
    result: object({ folder: farFolder }),
  },
  /** The modules that its computer has, as they were at that time; nothing when it has none. With `again`, they are asked now. */
  "folders.modules": {
    params: object({ id: nonEmpty() }, { again: bool() }),
    result: object({ at: nonEmpty() }, { modules: array(nonEmpty()) }),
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
  /** As `files.read2`: a text, or what it is with no content. Of a very long text, its last part, that is not changed here. */
  "folders.read": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: documentRead },
  "folders.write": {
    params: object(
      { id: nonEmpty(), path: nonEmpty(), text: str(), baseRevision: nonEmpty() },
      { encoding: oneOf(TEXT_ENCODINGS) },
    ),
    result: object({ revision: nonEmpty() }),
  },
  "folders.create": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  "folders.mkdir": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
  "folders.rename": {
    params: object({ id: nonEmpty(), from: nonEmpty(), to: nonEmpty() }),
    result: empty,
  },
  /** A file, a link or an empty folder; for good. */
  "folders.delete": { params: object({ id: nonEmpty(), path: nonEmpty() }), result: empty },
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
  /** The newest first. `silent`: why nothing is known of them now. */
  "folders.runs": {
    params: object({ id: nonEmpty() }),
    result: object({ runs: array(farRun) }, { silent: nonEmpty() }),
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
} as const;

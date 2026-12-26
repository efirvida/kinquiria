/** Scripts and the console: the schemas of the protocol. Browser-safe: no Node import. */
import { empty, isRecord, revision } from "./common-schemas.js";
import {
  completions,
  inConsole,
  kernelInfo,
  kernelVariable,
  kernelVariables,
  nameHelp,
  notebookOutput,
  plotInConsole,
  unavailable,
} from "./notebook-methods.js";
import { array, bool, int, lit, nonEmpty, num, object, oneOf, type Schema, str } from "./schema.js";

/** A run that started, or the reason none can: told apart by `runId`. */
/** One thing that ran in a console (ADR-0073): a script's file or some of its lines, or code typed there. */
const consoleEntry = object(
  {
    id: nonEmpty(),
    console: nonEmpty(),
    kind: oneOf(["file", "lines", "typed"]),
    at: nonEmpty(),
    status: oneOf(["running", "ok", "error", "cancelled"]),
    outputs: array(notebookOutput),
  },
  {
    path: nonEmpty(),
    // The lines that ran, counted from 1; an error's line in a cell counts from `from`.
    from: int(),
    to: int(),
    // What was typed.
    source: str(),
    by: lit("agent"),
    seconds: num(),
    // While it runs: what `console.cancel` stops, and the `input()` it waits on.
    runId: nonEmpty(),
    question: object({ prompt: str(), password: bool() }),
    // The console was emptied: only its plots are kept, for Results.
    hidden: lit(true),
  },
);

const scriptState = object({
  // The arguments as they are typed, and the folder it runs in (empty: the project's own).
  arguments: str(),
  folder: str(),
  // The console it runs in, and every console there is.
  console: nonEmpty(),
  consoles: array(nonEmpty()),
});

const consoleRunStart: Schema<
  | { readonly runId: string; readonly console: string; readonly id: string }
  | { readonly status: "kernel_unavailable"; readonly reason: string }
> = {
  check: (value, path, problems) => {
    const branch =
      isRecord(value) && value.runId !== undefined
        ? object({ runId: nonEmpty(), ...inConsole, id: nonEmpty() })
        : unavailable;
    branch.check(value, path, problems);
  },
};

export const SCRIPTS_METHODS = {
  // The project's scripts (ADR-0073): its `.py` files, in any folder.
  "scripts.list": {
    params: empty,
    result: object({ scripts: array(object({ path: nonEmpty() })) }, { truncated: lit(true) }),
  },
  // A new empty script in the folder new notebooks go in, named `Untitled.py` or the first free `Untitled-N.py`.
  // `data`: a CSV or TSV file of the project the new script reads.
  "scripts.create": {
    params: object({}, { data: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  // A notebook with the script's code beside it, one cell for each `# %%`; the script stays.
  "scripts.asNotebook": {
    params: object({ path: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  "scripts.read": { params: object({ path: nonEmpty() }), result: scriptState },
  // What is kept for the script, and the console it runs in from now on. `rejected` when the folder is not in the
  // project or the arguments have a quote that is not closed.
  "scripts.configure": {
    params: object({ path: nonEmpty() }, { arguments: str(), folder: str(), console: nonEmpty() }),
    result: scriptState,
  },
  // Runs the file as it is on disk, or some of its lines (`columns` when it is a part of one line, both counted from
  // 1), in the script's console. `clean` starts the kernel again first.
  "scripts.run": {
    params: object(
      { path: nonEmpty() },
      {
        lines: object({ from: int(), to: int() }, { columns: object({ from: int(), to: int() }) }),
        clean: bool(),
      },
    ),
    result: consoleRunStart,
  },
  // The runs of a script that are in the project's record, the newest first. `clean`: the whole file, in a kernel
  // nothing had run in before.
  "scripts.runs": {
    params: object({ path: nonEmpty() }),
    result: object({
      runs: array(
        object(
          {
            run: int(),
            at: nonEmpty(),
            clean: bool(),
            status: oneOf(["ok", "error", "cancelled"]),
            seconds: num(),
          },
          { from: int(), to: int(), by: lit("agent"), job: nonEmpty() },
        ),
      ),
    }),
  },
  // A console: what ran in it and what it printed, and its kernel. It is kept while the project is open.
  "console.create": { params: empty, result: object(inConsole) },
  "console.read": {
    params: object(inConsole),
    result: object({ entries: array(consoleEntry), kernel: kernelInfo }),
  },
  "console.run": { params: object({ ...inConsole, source: str() }), result: consoleRunStart },
  "console.clear": { params: object(inConsole), result: empty },
  "console.cancel": { params: object({ runId: nonEmpty() }), result: empty },
  "console.input": { params: object({ runId: nonEmpty(), value: str() }), result: empty },
  "console.restart": { params: object(inConsole), result: object({ restarted: bool() }) },
  "console.shutdown": { params: object(inConsole), result: object({ stopped: bool() }) },
  "console.complete": {
    params: object({ ...inConsole, source: str(), cursor: int() }),
    result: completions,
  },
  "console.help": {
    params: object({ ...inConsole, source: str(), cursor: int() }),
    result: nameHelp,
  },
  "console.variables": { params: object(inConsole), result: kernelVariables },
  "console.variable": {
    params: object({ ...inConsole, name: nonEmpty() }),
    result: kernelVariable,
  },
  // A plot kept as a file in `artifacts/`, with its hash and the run it came from.
  "console.keepOutput": {
    params: object(plotInConsole),
    result: object({ artifact: object({ name: nonEmpty(), file: nonEmpty() }) }),
  },
} as const;

export const SCRIPTS_EVENTS = {
  // A console: a run was added to it or what is known of it changed, one output of a run (as `notebook.output`),
  // `clear_output` in it, the console was emptied (read it again), or its kernel started, restarted or stopped.
  "console.entry": object({ entry: consoleEntry }),
  "console.output": object({ ...inConsole, id: nonEmpty(), output: notebookOutput }),
  "console.output.clear": object({ ...inConsole, id: nonEmpty(), wait: bool() }),
  "console.cleared": object(inConsole),
  "console.kernel": object(inConsole),
} as const;

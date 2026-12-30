/** Notebooks and the kernels that run them: the schemas of the protocol. Browser-safe: no Node import. */
import {
  annotation,
  annotationAnchor,
  annotationColor,
  annotationKind,
  annotationTags,
  annotationWhere,
} from "./annotations-methods.js";
import { empty, isRecord, revision } from "./common-schemas.js";
import { type NbOutput, type Notebook, validateNotebook, validateOutput } from "./ipynb.js";
import { textAnchor } from "./manuscript-methods.js";
import {
  array,
  bool,
  int,
  lit,
  nonEmpty,
  num,
  object,
  oneOf,
  type Schema,
  str,
  variants,
} from "./schema.js";

const artifactView = object(
  {
    name: nonEmpty(),
    file: nonEmpty(),
    kind: oneOf(["figure", "table", "text"]),
    mime: nonEmpty(),
    bytes: int(),
    hash: nonEmpty(),
    createdAt: nonEmpty(),
    intact: bool(),
    cellIndex: int(),
    output: int(),
  },
  { cellId: nonEmpty(), executionCount: int(), environment: nonEmpty(), lockDigest: nonEmpty() },
);

/**
 * An nbformat 4 notebook. Only the first problem is reported, so it is also the message of an
 * `invalid_params`. Unknown keys are allowed at every level: the file outlives the app.
 */
const notebook: Schema<Notebook> = {
  check: (value, path, problems) => {
    const [first] = validateNotebook(value);
    if (first !== undefined) problems.push(`${path}: ${first}`);
  },
};

/** One cell output, as nbformat stores it. */
export const notebookOutput: Schema<NbOutput> = {
  check: (value, path, problems) => {
    const [first] = validateOutput(value, path);
    if (first !== undefined) problems.push(first);
  },
};

const started = object({ runId: nonEmpty() });

export const unavailable = object({ status: lit("kernel_unavailable"), reason: nonEmpty() });

export const kernelInfo = object(
  { available: bool() },
  {
    language: nonEmpty(),
    reason: nonEmpty(),
    python: nonEmpty(),
    environment: nonEmpty(),
    lockfile: nonEmpty(),
    sandboxed: bool(),
    needsEnvironment: bool(),
    // The version of the language, when it is not Python (`python` says that one).
    version: nonEmpty(),
    // The environment has kernels, and none for this language: the one the notebook is written in.
    missingLanguage: nonEmpty(),
    // JupyterLab is installed in the environment (`notebook.openLab`).
    jupyterLab: bool(),
    // Its process: whether there is one, since when, and that the last one stopped by itself after this long
    // without use; `ended` says that one ran and there is none now (ADR-0053 decision 1). Absent when the kernel cannot say.
    running: bool(),
    startedAt: str(),
    stoppedAfterSeconds: num(),
    ended: bool(),
    idleSeconds: num(),
    // It runs on another computer (ADR-0108): in a queue, it has to be said first what it asks for; then why it
    // waits, and since when it does not answer.
    computer: nonEmpty(),
    asksFirst: bool(),
    waitsFor: str(),
    awaySince: nonEmpty(),
    // Its Python lacks this package, so no cell can run there.
    missingPackage: nonEmpty(),
  },
);

export const completions = object(
  {
    completions: array(object({ name: nonEmpty(), kind: str(), detail: str() })),
    from: int(),
  },
  { busy: bool() },
);

export const nameHelp = object({ found: bool() }, { text: str(), busy: bool() });

export const kernelVariables = object(
  {
    running: bool(),
    variables: array(object({ name: nonEmpty(), type: str(), summary: str(), size: int() })),
  },
  { busy: bool() },
);

export const kernelVariable = object(
  { found: bool() },
  {
    name: nonEmpty(),
    type: str(),
    summary: str(),
    size: int(),
    text: str(),
    table: object({
      columns: array(str()),
      rows: array(array(str())),
      shape: array(int()),
    }),
  },
);

export const inConsole = { console: nonEmpty() };

export const plotInConsole = { ...inConsole, id: nonEmpty(), output: int() };

const runStart: Schema<
  { readonly runId: string } | { readonly status: "kernel_unavailable"; readonly reason: string }
> = {
  check: (value, path, problems) => {
    const branch = isRecord(value) && value.runId !== undefined ? started : unavailable;
    branch.check(value, path, problems);
  },
};

/**
 * The two addresses `notebook.run` accepts for a cell, of which it takes exactly one: `cellId`,
 * the nbformat `id` the cell carries (the canonical address), or `cellIndex`, its zero-based place
 * in the document's own order — the only address a notebook whose cells carry no ids has. Giving
 * both, or neither, is a problem that says which (feature agent-notebook-tools, S2).
 */
type CellAddress = { readonly cellId: string } | { readonly cellIndex: number };

const notebookRunParams: Schema<{ readonly path: string } & CellAddress> = {
  check: (value, path, problems) => {
    if (!isRecord(value)) return void problems.push(`${path}: expected an object`);
    for (const key of Object.keys(value))
      if (key !== "path" && key !== "cellId" && key !== "cellIndex")
        problems.push(`${path}.${key}: unknown field`);
    if (value.path === undefined) problems.push(`${path}.path: required`);
    else nonEmpty().check(value.path, `${path}.path`, problems);
    const byId = value.cellId !== undefined;
    const byIndex = value.cellIndex !== undefined;
    if (byId && byIndex)
      return void problems.push(`${path}: expected cellId or cellIndex, not both`);
    if (!byId && !byIndex) return void problems.push(`${path}: expected cellId or cellIndex`);
    if (byId) nonEmpty().check(value.cellId, `${path}.cellId`, problems);
    else int().check(value.cellIndex, `${path}.cellIndex`, problems);
  },
};

export const NOTEBOOK_METHODS = {
  "notebook.list": {
    params: empty,
    // `truncated`: more notebooks exist than were listed (the scan is bounded).
    result: object(
      {
        notebooks: array(
          object(
            { path: nonEmpty(), cells: int(), revision },
            // `agentCells`: how many code cells the agent wrote and nobody has run, when there are any.
            { language: nonEmpty(), problem: str(), agentCells: int() },
          ),
        ),
      },
      { truncated: lit(true) },
    ),
  },
  "notebook.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      notebook,
      revision,
      kernel: kernelInfo,
    }),
  },
  "notebook.save": {
    params: object({ path: nonEmpty(), notebook, baseRevision: nonEmpty() }),
    result: object({ revision }),
  },
  // A new empty notebook in the folder new notebooks go in (`locations.notebooks`, else `analysis/`), named
  // `untitled.ipynb` or the first free `untitled-N.ipynb`.
  // `data`: a CSV or TSV file of the project the new notebook reads in its first cell.
  "notebook.create": {
    params: object({}, { data: nonEmpty() }),
    result: object({ path: nonEmpty(), revision }),
  },
  "notebook.run": { params: notebookRunParams, result: runStart },
  "notebook.cancel": { params: object({ runId: nonEmpty() }), result: empty },
  // The person's answer to the `input()` / `getpass()` a running cell is waiting on (event `notebook.input.request`).
  // `not_found` when the run is not waiting (it ended, was cancelled, or was already answered). Cancelling a run that
  // waits for input ends the wait (ADR-0064 decision 3).
  "notebook.input": { params: object({ runId: nonEmpty(), value: str() }), result: empty },
  // What can follow the cursor in a cell, from the names the kernel holds (no model, no network).
  "notebook.complete": {
    params: object({ path: nonEmpty(), source: str(), cursor: int() }),
    result: completions,
  },
  // What the name at the cursor is (Jupyter's Shift+Tab): signature and documentation, as the kernel writes them.
  "notebook.help": {
    params: object({ path: nonEmpty(), source: str(), cursor: int() }),
    result: nameHelp,
  },
  // The names the kernel holds now; a kernel that never ran has none.
  "notebook.variables": {
    params: object({ path: nonEmpty() }),
    result: kernelVariables,
  },
  // One variable looked at: a table of its first rows, or its text.
  "notebook.variable": {
    params: object({ path: nonEmpty(), name: nonEmpty() }),
    result: kernelVariable,
  },
  // An output of a cell kept as a file in `artifacts/`, with its hash and where it came from (not a claim).
  "notebook.keepOutput": {
    params: object({ path: nonEmpty(), cellIndex: int(), output: int() }, { name: str() }),
    result: object({ artifact: artifactView }),
  },
  // The artifacts kept from a notebook, and whether each still has the bytes it was kept with.
  "notebook.artifacts": {
    params: object({ path: nonEmpty() }),
    result: object({
      artifacts: array(artifactView),
      candidates: array(
        object({
          cellIndex: int(),
          output: int(),
          file: nonEmpty(),
          kind: oneOf(["figure", "table", "text"]),
          mime: nonEmpty(),
          bytes: int(),
          hash: nonEmpty(),
        }),
      ),
    }),
  },
  /**
   * A note made by a person from text of a grounded answer (ADR-0029 decision 8, ADR-0063 decision 10). `messageId` is
   * the answer's text item. `answer` quotes `quote` (text of the answer, citations as `[n]`); `source-passage` is
   * anchored on citation `citation` of the answer (a library passage, not stale); `note` is free. The note's origin
   * is the agent and the session: it wrote the text. Making the same note twice returns the first (`existing`).
   */
  "references.create": {
    params: variants("from", {
      answer: object(
        {
          sessionId: nonEmpty(),
          messageId: nonEmpty(),
          type: oneOf(["answer", "source-passage", "note"]),
          title: nonEmpty(),
          text: str(),
          tags: array(str()),
        },
        { citation: int(), quote: str() },
      ),
      // A note: a Markdown file in `notes/`, free or made from a cell or an output of a notebook (not a claim).
      // Its type (note, cell, figure, table) follows from the anchor.
      notebook: object(
        { title: nonEmpty(), text: str(), tags: array(str()) },
        {
          anchor: object(
            { notebook: nonEmpty(), cellIndex: int() },
            { output: int(), artifact: nonEmpty() },
          ),
        },
      ),
      // A note about a plot of a script's run: the plot is kept with it.
      console: object({ ...plotInConsole, title: nonEmpty(), text: str(), tags: array(str()) }),
      // An annotation of a PDF (ADR-0056): a `source-passage` note anchored on the page, with its view.
      pdf: object(
        { kind: annotationKind, anchor: annotationAnchor },
        {
          ...annotationWhere,
          text: str(),
          title: str(),
          color: annotationColor,
          tags: annotationTags,
        },
      ),
      // A note of the person's own on some words of a manuscript: listed beside its comments, and in no copy that is sent.
      manuscript: object({ path: nonEmpty(), anchor: textAnchor, text: nonEmpty() }),
    }),
    result: object(
      { id: nonEmpty(), path: nonEmpty(), title: str(), existing: bool() },
      { annotation },
    ),
  },
  "notebook.restart": {
    params: object({ path: nonEmpty() }),
    result: object({ restarted: bool() }),
  },
  // Cancels the notebook's runs and stops its kernel, so its memory is free; false when it had none.
  // The notebook's file in the JupyterLab of the environment: starts it on this computer when it is not running yet, and
  // answers the address to open in the browser.
  "notebook.openLab": {
    params: object({ path: nonEmpty() }),
    result: object({ url: nonEmpty() }),
  },
  "notebook.shutdown": {
    params: object({ path: nonEmpty() }),
    result: object({ stopped: bool() }),
  },
  // What the person chose to stop being asked about (ADR-0052); granted only by an answer to a confirmation.
  "notebook.permissions.list": {
    params: empty,
    result: object({
      permissions: array(
        object(
          {
            kind: oneOf([
              "run",
              "edit",
              "run-script",
              "edit-script",
              "restart",
              "site",
              "connector",
            ]),
            scope: oneOf(["notebook", "project", "everywhere"]),
            grantedAt: nonEmpty(),
          },
          { notebook: nonEmpty(), site: nonEmpty(), tool: nonEmpty() },
        ),
      ),
    }),
  },
  "notebook.permissions.forget": {
    params: object(
      {
        kind: oneOf(["run", "edit", "run-script", "edit-script", "restart", "site", "connector"]),
        scope: oneOf(["notebook", "project", "everywhere"]),
      },
      { notebook: nonEmpty(), site: nonEmpty(), tool: nonEmpty() },
    ),
    result: object({ forgotten: bool() }),
  },
  // "Do not ask me again" on the restart question of the notebook (ADR-0064): the person's own answer, remembered everywhere.
  // It grants only this kind; the agent's run and edit are granted by its own confirmation (ADR-0052).
  "notebook.permissions.grant": {
    params: object({ kind: oneOf(["restart"]) }),
    result: object({ granted: bool() }),
  },
} as const;

export const NOTEBOOK_EVENTS = {
  "notebook.changed": object({ path: nonEmpty(), revision }),
  // A notebook's kernel started, restarted or stopped: `notebook.read` says how it is now. One on another computer says it
  // here, because its file cannot be read again while that computer does not answer.
  "notebook.kernel": object({ path: nonEmpty() }, { kernel: kernelInfo }),
  // One output of a running cell, the moment the kernel produced it (ADR-0064): stream chunks (ANSI escapes kept),
  // display_data, execute_result, error. A display_data may carry `display_id`; one that also carries `update: true`
  // is an `update_display_data`: it replaces the earlier output of that cell with the same `display_id`. The outputs
  // of a run, applied in order (with `notebook.output.clear`), are exactly the cell's final outputs.
  "notebook.output": object({ runId: nonEmpty(), cellId: nonEmpty(), output: notebookOutput }),
  // `clear_output(wait)` in a running cell: clear the cell's outputs now, or (wait) when the next output arrives.
  "notebook.output.clear": object({ runId: nonEmpty(), cellId: nonEmpty(), wait: bool() }),
  // The running cell called `input()` / `getpass()` (`password` true): show a field, answer with `notebook.input`.
  "notebook.input.request": object({
    runId: nonEmpty(),
    cellId: nonEmpty(),
    prompt: str(),
    password: bool(),
  }),
  "notebook.run.done": object(
    {
      runId: nonEmpty(),
      status: oneOf(["ok", "error", "cancelled"]),
    },
    {
      executionCount: int(),
      usage: object({ wallSeconds: num(), cpuSeconds: num(), peakRssKb: num() }),
      // The project files the run opened, when its kernel can say (ADR-0043); `via` says how they were seen.
      files: object(
        {
          via: lit("python-audit-hook"),
          entries: array(
            object(
              { path: nonEmpty(), role: oneOf(["read", "written"]) },
              { bytes: int(), mtime: str() },
            ),
          ),
        },
        { dropped: int() },
      ),
    },
  ),
} as const;

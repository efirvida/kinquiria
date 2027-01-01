/**
 * The Notebook view's server side (ADR-0013 decisions 10, 12, 13 and 20; ADR-0015 decision 3):
 * notebooks are nbformat 4 files (`*.ipynb`) in the project. This reads and lists them, saves a
 * person's edit, and runs one cell through an injected `Kernel`. This build has no managed
 * environment and no Jupyter server, so by default there is no kernel and a run says so; nothing
 * here spawns a process. A run never writes the file: outputs stream as events and the view saves
 * the ones a person keeps through `notebook.save`. Running as the agent would need the sandbox
 * (decision 13) and is not built. Notebooks are project files: every path must resolve inside the
 * project and outside hidden folders, the same set `list` shows. Revisions are the `sha256:…` of the file's bytes, as for the manuscript.
 */
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { dataRead } from "./data-read.js";
import { createDocumentService, type DocumentService, revisionOf } from "./documents.js";
import { domainAsync, InvalidParams, refusal } from "./errors.js";
import { errno } from "./file-io.js";
import { inTurn } from "./in-turn.js";
import {
  emptyNotebook,
  languageOf,
  type NbCell,
  type NbOutput,
  type Notebook,
  parseNotebook,
  serializeNotebook,
  sourceText,
  validateNotebook,
} from "./ipynb.js";
import type { JobCode } from "./jobs.js";
import {
  createKernelSessions,
  type KernelInfo,
  type KernelSessions,
  type KernelSessionsOptions,
  NO_KERNEL_REASON,
} from "./kernel-sessions.js";
import { type EnvironmentKernel, wantedKernel } from "./kernelspecs.js";
import type { Events, Methods } from "./methods.js";
import {
  type ArtifactRecord,
  type CellProvenance,
  describeCandidate,
  type FarProvenance,
  fromCell,
  intact,
  keepArtifact,
  listArtifacts,
  noteOrigin,
  type There,
  writeNote,
} from "./notebook-notes.js";
import { confineToProject, type ProjectPath } from "./project-path.js";
import {
  createProjectScanner,
  defaultFolder,
  nameFor,
  type ProjectScanner,
} from "./project-scan.js";
import { decodeText, readBounded } from "./read-text.js";

/** Runs one cell's source and yields what it prints, returns and raises, as nbformat outputs. */
export interface Kernel {
  readonly language: string;
  /**
   * Outputs are yielded as the kernel produces them (a long cell shows what it has printed so far). `hooks` carries what
   * is not an output: `clear_output`, and an `input()` request that waits for a person (ADR-0064 decision 3).
   */
  run(source: string, signal: AbortSignal, hooks?: RunHooks): AsyncIterable<NbOutput>;
  /** What the cell that just ended counted and cost, when the kernel measures it (ADR-0044 decision 5). */
  lastRun?(): RunReport | undefined;
  /** What can follow the cursor, from the names the kernel holds; empty and `busy` while a cell runs. */
  complete?(source: string, cursor: number): Promise<CompleteAnswer>;
  /** What the name at the cursor is: its signature and its documentation, from the kernel (Jupyter's Shift+Tab). */
  help?(source: string, cursor: number): Promise<HelpAnswer>;
  /** Whether there is a process now, since when, and why the last one stopped. Absent: nothing is known of it. */
  process?(): KernelProcess;
  /** Stops the process and frees its memory; the next cell starts a new one. False when there was none. */
  shutdown?(): boolean;
  /** The names the kernel holds now (never starts it, and never runs a person's code). */
  variables?(): Promise<VariablesAnswer>;
  /** A look at one variable: a table for frames, series and arrays, else its text. */
  inspect?(name: string): Promise<VariableDetail | undefined>;
}

/** What a running cell can ask of the caller besides emitting outputs. */
export interface RunHooks {
  /** `clear_output(wait)`: the cell's outputs so far are to be cleared (at once, or when the next output arrives). */
  clear?(wait: boolean): void;
  /** The cell called `input()` or `getpass()`: resolves with the person's answer. A cancelled run never answers. */
  input?(prompt: string, password: boolean): Promise<string>;
  /** The source is a script's code, or some lines of it (ADR-0073): what Python must know of the file first. */
  readonly script?: ScriptRun;
  /** A job (ADR-0053 decision 4): what says that its time is over, in place of the time limit of a cell. */
  readonly limit?: RunLimit;
  /** It runs only in a process that is running when its turn comes; this says why, when there is none. */
  readonly onlyIfRunning?: string;
}

export interface RunLimit {
  readonly over: AbortSignal;
  /** How long the code has to end by itself after it is interrupted. */
  readonly graceMs: number;
}

export interface ScriptRun {
  /** The file, relative to the project. */
  readonly path: string;
  /** The whole file runs, from disk, as `python file.py` would; without it the source is some of its lines. */
  readonly whole: boolean;
  /** `sys.argv[1:]`. */
  readonly args: readonly string[];
  /** Where it runs, relative to the project; the project's own folder when it is empty. */
  readonly folder: string;
}

export interface Completion {
  readonly name: string;
  readonly kind: string;
  readonly detail: string;
}
export interface CompleteAnswer {
  readonly completions: readonly Completion[];
  /** The offset where the text the completion replaces begins. */
  readonly from: number;
  readonly busy?: boolean;
}
export interface HelpAnswer {
  readonly found: boolean;
  readonly text?: string;
  readonly busy?: boolean;
}
export interface KernelProcess {
  readonly running: boolean;
  /** When the variables it holds began: its start, or its last restart. */
  readonly startedAt?: string;
  /** A process ran and there is none now; false before the first one. */
  readonly ended?: boolean;
  /** On another computer: what it waits for before it begins, and since when it does not answer. */
  readonly waitsFor?: string;
  readonly awaySince?: string;
  /** The version of its Python, once it ran; or the package that this Python lacks to run cells at all. */
  readonly python?: string;
  readonly missing?: string;
  /** It stopped by itself because nobody used it, after this long (ADR-0053 decision 1). */
  readonly stopped?: { readonly why: "idle"; readonly afterSeconds: number };
}
export interface VariableRow {
  readonly name: string;
  readonly type: string;
  readonly summary: string;
  readonly size: number;
}
export interface VariablesAnswer {
  /** The kernel has a process: with none there is nothing to list. */
  readonly running: boolean;
  /** A cell is running: the list is not asked for and the view keeps what it has. */
  readonly busy?: boolean;
  readonly variables: readonly VariableRow[];
}
export interface VariableDetail extends VariableRow {
  readonly text?: string;
  readonly table?: {
    readonly columns: readonly string[];
    readonly rows: readonly (readonly string[])[];
    readonly shape: readonly number[];
  };
}

/** What one finished cell counted and cost: stored with the cell by the view (ADR-0043). */
export interface RunReport {
  readonly executionCount?: number;
  readonly wallSeconds: number;
  readonly cpuSeconds: number;
  readonly peakRssKb: number;
  /** The project files the run read and wrote, when the kernel observes them (ADR-0043); absent when it does not. */
  readonly files?: RunFiles;
}

/** One project file a run opened: its path relative to the project (`/` separated), and what the run did with it. */
export interface RunFile {
  readonly path: string;
  /** `written` is any open that can change the file (write, append, create, truncate, update); the rest are `read`. */
  readonly role: "read" | "written";
  /** Size and modification time when the run ended; absent when the file was not there (a read that failed). */
  readonly bytes?: number;
  readonly mtime?: string;
}

/**
 * What a kernel saw of a run's files, and how it saw it. `python-audit-hook` is Python's own `open` events in
 * the kernel process: files a subprocess or native code opens are not seen, and this record says so. `sent-and-found`: it
 * ran on another computer, and these are the files that were sent to it and the ones found there that were new or changed.
 */
export interface RunFiles {
  readonly via: "python-audit-hook" | "sent-and-found";
  /** In the order the run first touched them, at most 100. */
  readonly entries: readonly RunFile[];
  /** How many more distinct files the run touched than the list holds. */
  readonly dropped?: number;
}

/**
 * One kernel per notebook (ADR-0044 decision 1): the host makes a kernel the first time a notebook
 * runs and hands the same one back after, so a notebook's cells share a namespace and two
 * notebooks do not. `dispose` stops every kernel it made.
 */
export interface KernelHost {
  readonly language: string;
  kernelFor(path: string): Kernel;
  /** Stop this notebook's kernel so its next run starts fresh; false when it has none. Optional. */
  restart?(path: string): boolean;
  /** Notebooks have other names now: each kernel goes on under what `after` says of its path. */
  moved?(after: (path: string) => string): void;
  dispose(): void;
}

/** The files a cell opened the last time it ran, as the notebook keeps it. */
function openedIn(cell: NbCell): readonly RunFile[] {
  const mark = cell.metadata?.kinquiria as
    | { run?: { files?: { entries?: RunFile[] } } }
    | undefined;
  const entries = mark?.run?.files?.entries;
  return Array.isArray(entries) ? entries : [];
}

/** A cell, named by its nbformat `id` or by its index in the document. */
export type CellAddress = { readonly cellId: string } | { readonly cellIndex: number };

/** The position a cell address names, or a refusal that says which address was wrong. */
export function cellPosition(cells: readonly NbCell[], address: CellAddress): number {
  if ("cellId" in address) {
    const index = cells.findIndex((cell) => cell.id === address.cellId);
    if (index < 0) throw refusal("not_found", "no such cell");
    return index;
  }
  const { cellIndex } = address;
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= cells.length)
    throw refusal("not_found", "no cell at index {cellIndex}: the notebook has {count} cells", {
      cellIndex,
      count: cells.length,
    });
  return cellIndex;
}

export interface KernelDescription {
  readonly python?: string;
  /** Absent on another computer: there it is what its modules and its lines load. */
  readonly environment?: string;
  /** It runs on another computer, this one. */
  readonly computer?: string;
  /** The first 8 characters of the environment's lock digest. */
  readonly lockfile?: string;
  readonly sandboxed: boolean;
  /** What the kernel runs, in lower case; the host's own language when it is not said. */
  readonly language?: string;
  /** The version of a language that is not Python. */
  readonly version?: string;
  /** JupyterLab is installed where the kernel runs. */
  readonly jupyterLab?: boolean;
}

export interface KernelGate {
  readonly reason?: string;
  /** The reason is that no environment exists: the view offers to create one (ADR-0050). */
  readonly needsEnvironment?: boolean;
  /** The person has to say first what it asks of a queue. */
  readonly asksFirst?: boolean;
  /** The reason is that the environment has no kernel for this language. */
  readonly missingLanguage?: string;
  readonly description?: KernelDescription;
}

// Stored outputs can hold images: a notebook is allowed to be larger than a map.
const MAX_NOTEBOOK_BYTES = 32 * 1024 * 1024;

export type RunStatus = Events["notebook.run.done"]["status"];

export interface NotebookServiceOptions extends KernelSessionsOptions {
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: () => ReadonlySet<string>;
  readonly projectDir: string;
  /** The files are not those of the project but of a folder of another computer (ADR-0108), which checks each path. */
  readonly elsewhere?: {
    read(path: string): Promise<Buffer>;
    write(path: string, bytes: Buffer, baseRevision: string): Promise<{ revision: string }>;
    /** Where it is, for what is kept from it. */
    origin(): There;
  };
  /** The shared walk that finds the project's files by type; one of its own, without a cache, when absent. */
  readonly scanner?: ProjectScanner;
  /** The kernels, when the server shares them with the consoles; its own from the options when absent. */
  readonly sessions?: KernelSessions;
  /** The clock, for what is written with a time; default the system's. */
  readonly now?: () => Date;
  readonly changed: (path: string, revision: string) => void;
  /** The address of a notebook in the environment's JupyterLab, which it starts. */
  readonly openLab?: (path: string) => Promise<string>;
  /** The kernel a new notebook is written for; Python's when nothing says it. */
  readonly newKernel?: () => EnvironmentKernel | undefined;
  /** The project's document service. Without one the service makes its own and reports saves through `changed`. */
  readonly documents?: DocumentService;
  readonly output: (runId: string, cellId: string, output: NbOutput) => void;
  readonly done: (runId: string, status: RunStatus, report?: RunReport) => void;
  /** `clear_output` of a running cell (ADR-0064): the view clears the cell's outputs, now or with the next output. */
  readonly clear?: (runId: string, cellId: string, wait: boolean) => void;
  /** The running cell asked for `input()`: the view shows a field and answers with `notebook.input`. */
  readonly inputRequested?: (
    runId: string,
    cellId: string,
    prompt: string,
    password: boolean,
  ) => void;
}

/** A run that ended, as it is told. */
export const runDone = (runId: string, status: RunStatus, report: RunReport | undefined) => ({
  runId,
  status,
  ...(report === undefined
    ? {}
    : {
        ...(report.executionCount === undefined ? {} : { executionCount: report.executionCount }),
        usage: {
          wallSeconds: report.wallSeconds,
          cpuSeconds: report.cpuSeconds,
          peakRssKb: report.peakRssKb,
        },
        ...(report.files === undefined ? {} : { files: report.files }),
      }),
});

const isNotebook = (path: string) => extname(path).toLowerCase() === ".ipynb";
/** The revision of a file `list` did not read: it names no content a save could be based on. */
const UNREAD = "unread";

/** A code cell the agent wrote (ADR-0033 decision 2) that nobody has run: it has no count and no output. */
const agentLeft = (cell: NbCell): boolean => {
  const mark = (cell.metadata as Readonly<Record<string, unknown>> | undefined)?.kinquiria;
  return (
    cell.cell_type === "code" &&
    (mark as { origin?: unknown } | undefined)?.origin === "agent" &&
    cell.execution_count == null &&
    cell.outputs.length === 0
  );
};

export function createNotebookService(options: NotebookServiceOptions) {
  const sessions = options.sessions ?? createKernelSessions(options);
  const scanner = options.scanner ?? createProjectScanner({ projectDir: options.projectDir });
  const documents =
    options.documents ??
    createDocumentService({
      projectDir: options.projectDir,
      changed: (paths, revisions) => {
        for (const path of paths) options.changed(path, revisions[path] as string);
      },
    });
  // A notebook is a project file outside hidden folders, the same set `list` shows.
  const { elsewhere } = options;
  const confine = (path: string): Pick<ProjectPath, "rel" | "target"> => {
    const place =
      elsewhere === undefined
        ? confineToProject(options.projectDir, path, "visible")
        : { rel: path, target: path };
    if (!isNotebook(place.target)) throw refusal("rejected", "not a .ipynb file");
    return place;
  };

  /** The file's bytes, once it is known to be a regular file small enough to hold in memory. */
  async function readBytes(target: string): Promise<Buffer> {
    if (elsewhere !== undefined) return elsewhere.read(target);
    return readBounded(target, MAX_NOTEBOOK_BYTES);
  }

  // Saves touch the same files: take them one at a time.
  const serial = inTurn();

  async function list(): Promise<Methods["notebook.list"]["result"]> {
    return domainAsync(async () => {
      const root = realpathSync(options.projectDir);
      const scanned = await scanner.scan();
      const notebooks: Methods["notebook.list"]["result"]["notebooks"][number][] = [];
      for (const path of scanned.files.notebook) {
        const full = join(root, path);
        let bytes: Buffer;
        try {
          const stat = await lstat(full);
          if (stat.size > MAX_NOTEBOOK_BYTES) {
            notebooks.push({ path, cells: 0, revision: UNREAD, problem: "file too large" });
            continue;
          }
          bytes = await readFile(full);
        } catch (error) {
          if (errno(error) === "ENOENT") continue; // Gone since the scan.
          // One file that cannot be read must not take the whole list with it.
          const why = errno(error) === "EACCES" ? "permission denied" : "could not be read";
          notebooks.push({ path, cells: 0, revision: UNREAD, problem: `file ${why}` });
          continue;
        }
        const revision = revisionOf(bytes);
        try {
          const notebook = parseNotebook(decodeText(bytes));
          const nbLanguage = languageOf(notebook);
          const agentCells = notebook.cells.filter(agentLeft).length;
          notebooks.push({
            path,
            cells: notebook.cells.length,
            ...(nbLanguage === undefined ? {} : { language: nbLanguage }),
            revision,
            ...(agentCells === 0 ? {} : { agentCells }),
          });
        } catch (error) {
          // Still listed: a notebook that cannot be opened is better shown than dropped.
          const problem = error instanceof Error ? error.message : "not a notebook";
          notebooks.push({ path, cells: 0, revision, problem });
        }
      }
      return { notebooks, ...(scanned.truncated.notebook ? { truncated: true as const } : {}) };
    });
  }

  async function read(
    params: Methods["notebook.read"]["params"],
  ): Promise<Methods["notebook.read"]["result"]> {
    return domainAsync(async () => {
      const { target, rel } = confine(params.path);
      const bytes = await readBytes(target);
      const notebook = parseNotebook(decodeText(bytes));
      sessions.want(rel, wantedKernel(notebook.metadata));
      return { notebook, revision: revisionOf(bytes), kernel: sessions.info(rel) };
    });
  }

  const clock = () => options.now?.() ?? new Date();

  /** The cell and, when asked, the output of a notebook the person is looking at, by place. */
  async function look(path: string, cellIndex: number, output?: number) {
    const { target, rel } = confine(path);
    const notebook = parseNotebook(decodeText(await readBytes(target)));
    const cell = notebook.cells[cellIndex];
    if (cell === undefined)
      throw refusal("not_found", "no cell at index {cellIndex}", { cellIndex });
    const outputs = cell.cell_type === "code" ? cell.outputs : [];
    const out = output === undefined ? undefined : outputs[output];
    if (output !== undefined && out === undefined)
      throw refusal("not_found", "cell {cell} has no output {output}", {
        cell: cellIndex + 1,
        output: output + 1,
      });
    return { rel, notebook, cell, out };
  }

  type FromFarCell = FarProvenance & { readonly cellIndex: number };
  type InCell = CellProvenance | FromFarCell;
  const fromFarCell = (
    record: ArtifactRecord,
  ): record is ArtifactRecord & { readonly source: FromFarCell } =>
    "there" in record.source && record.source.cellIndex !== undefined;
  const artifactView = (record: ArtifactRecord & { readonly source: InCell }) => ({
    name: record.name,
    file: record.file,
    kind: record.kind,
    mime: record.mime,
    bytes: record.bytes,
    hash: record.hash,
    createdAt: record.createdAt,
    intact: intact(options.projectDir, record),
    cellIndex: record.source.cellIndex,
    output: record.source.output,
    ...(record.source.cellId === undefined ? {} : { cellId: record.source.cellId }),
    ...(record.source.executionCount === undefined
      ? {}
      : { executionCount: record.source.executionCount }),
    ...(!("environment" in record.source) || record.source.environment === undefined
      ? {}
      : { environment: record.source.environment }),
    ...(!("lockDigest" in record.source) || record.source.lockDigest === undefined
      ? {}
      : { lockDigest: record.source.lockDigest }),
  });

  /**
   * The files that were opened up to the run of a cell, in the order the cells ran: a table is read in one cell and drawn in
   * another. A cell with a higher number ran after it, or before the kernel began again: what it read is not in this output.
   */
  function openedBy(notebook: Notebook, cell: NbCell): readonly RunFile[] {
    const ran = (one: NbCell) => (one.cell_type === "code" ? one.execution_count : null);
    const last = ran(cell);
    return last === null
      ? openedIn(cell)
      : notebook.cells
          .flatMap((one) => {
            const at = ran(one);
            return at === null || at > last ? [] : [{ one, at }];
          })
          .sort((a, b) => a.at - b.at)
          .flatMap(({ one }) => openedIn(one));
  }

  /** Keeps one output of a cell as a file with its hash and where it came from. */
  function keepOutput(
    params: Methods["notebook.keepOutput"]["params"],
  ): Promise<Methods["notebook.keepOutput"]["result"]> {
    return domainAsync(async () => {
      const { rel, notebook, cell, out } = await look(params.path, params.cellIndex, params.output);
      if (out === undefined) throw refusal("not_found", "no such output");
      const info = sessions.info(rel);
      const place = {
        cellIndex: params.cellIndex,
        ...(cell.id === undefined ? {} : { cellId: cell.id }),
        output: params.output,
        ...(cell.cell_type === "code" && cell.execution_count !== null
          ? { executionCount: cell.execution_count }
          : {}),
      };
      const source: InCell =
        elsewhere !== undefined
          ? { there: { ...elsewhere.origin(), path: rel }, ...place }
          : {
              notebook: rel,
              ...place,
              ...(info.available && info.environment !== undefined
                ? { environment: info.environment }
                : {}),
              ...(info.available && info.lockfile !== undefined
                ? { lockDigest: info.lockfile }
                : {}),
            };
      const record = await keepArtifact(options.projectDir, {
        output: out,
        ...(params.name === undefined ? {} : { name: params.name }),
        now: clock(),
        source,
        // What was read there is not a file of the project.
        ...(elsewhere !== undefined
          ? {}
          : { data: await dataRead(options.projectDir, openedBy(notebook, cell), rel) }),
      });
      return { artifact: artifactView({ ...record, source }) };
    });
  }

  /** The artifacts kept from this notebook. */
  function artifacts(
    params: Methods["notebook.artifacts"]["params"],
  ): Promise<Methods["notebook.artifacts"]["result"]> {
    return domainAsync(async () => {
      const { target, rel } = confine(params.path);
      const origin = elsewhere?.origin();
      const kept =
        origin === undefined
          ? listArtifacts(options.projectDir)
              .filter(fromCell)
              .filter((record) => record.source.notebook === rel)
          : listArtifacts(options.projectDir)
              .filter(fromFarCell)
              .filter(
                ({ source: { there } }) =>
                  there.path === rel &&
                  there.computer === origin.computer &&
                  there.folder === origin.folder,
              );
      // Figures and tables of the notebook that are not kept yet, as they would be kept.
      const notebook = parseNotebook(decodeText(await readBytes(target)));
      // A cell is the one with its id, wherever it is now: cells are added and moved after an output is kept.
      const placeNow = ({ cellId, cellIndex }: InCell): number => {
        const at = cellId === undefined ? -1 : notebook.cells.findIndex(({ id }) => id === cellId);
        return at < 0 ? cellIndex : at;
      };
      const candidates = notebook.cells.flatMap((cell, cellIndex) =>
        cell.cell_type !== "code"
          ? []
          : cell.outputs.flatMap((output, index) => {
              const described = describeCandidate(options.projectDir, output, {
                notebook: rel,
                cellIndex,
                output: index,
              });
              const already = kept.some(
                (record) =>
                  placeNow(record.source) === cellIndex &&
                  record.source.output === index &&
                  record.hash === described?.hash,
              );
              return described === undefined || already
                ? []
                : [{ cellIndex, output: index, ...described }];
            }),
      );
      return {
        artifacts: kept.map((record) => ({
          ...artifactView(record),
          cellIndex: placeNow(record.source),
        })),
        candidates,
      };
    });
  }

  /** A note made from the notebook, or free: a Markdown file in `notes/` that says where it came from. */
  function makeNote(
    params: Extract<Methods["references.create"]["params"], { from: "notebook" }>,
  ): Promise<{ path: string }> {
    return domainAsync(async () => {
      if (params.title.trim() === "") throw refusal("rejected", "a note needs a title");
      const anchored =
        params.anchor === undefined
          ? undefined
          : await look(params.anchor.notebook, params.anchor.cellIndex, params.anchor.output);
      const artifact =
        params.anchor?.artifact === undefined
          ? undefined
          : listArtifacts(options.projectDir).find(
              (record) => record.name === params.anchor?.artifact,
            );
      const path = await writeNote(
        options.projectDir,
        {
          title: params.title.trim(),
          text: params.text,
          tags: params.tags.map((tag) => tag.trim()).filter((tag) => tag !== ""),
          ...(anchored === undefined || params.anchor === undefined
            ? {}
            : {
                anchor: {
                  notebook: anchored.rel,
                  ...(elsewhere === undefined ? {} : { there: elsewhere.origin() }),
                  cell: anchored.cell,
                  cellIndex: params.anchor.cellIndex,
                  ...(anchored.out === undefined || params.anchor.output === undefined
                    ? {}
                    : { output: anchored.out, outputIndex: params.anchor.output }),
                  ...(artifact === undefined ? {} : { artifact }),
                },
              }),
          now: clock(),
          origin: noteOrigin(options.projectDir),
        },
        options.takenNotes?.(),
      );
      return { path };
    });
  }

  function save(
    params: Methods["notebook.save"]["params"],
  ): Promise<Methods["notebook.save"]["result"]> {
    const [problem] = validateNotebook(params.notebook);
    if (problem !== undefined) throw new InvalidParams(`params.notebook: ${problem}`);
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        const bytes = Buffer.from(serializeNotebook(params.notebook), "utf8");
        const tooLarge = () => refusal("rejected", "notebook too large");
        if (elsewhere !== undefined && bytes.length > MAX_NOTEBOOK_BYTES) throw tooLarge();
        if (elsewhere !== undefined) return elsewhere.write(rel, bytes, params.baseRevision);
        return documents.commit({
          rel,
          target,
          bytes,
          baseRevision: params.baseRevision,
          limit: MAX_NOTEBOOK_BYTES,
          tooLarge,
        });
      }),
    );
  }

  /**
   * A new notebook in the folder new notebooks go in (`locations.notebooks`, else `analysis/`; ADR-0067 d.5): `Untitled.ipynb`, else `Untitled-2.ipynb`, and so on. A file
   * that exists (or appears meanwhile) is never overwritten: the next name is taken instead. With `data`, its first cell reads that table and it has the name of the table.
   */
  function create({
    data,
  }: Methods["notebook.create"]["params"]): Promise<Methods["notebook.create"]["result"]> {
    return domainAsync(async () => {
      const folder = defaultFolder(options.projectDir, "notebooks");
      const first = data === undefined ? undefined : (await documents.codeReading(data)).trimEnd();
      // Written for the environment's own language; one that reads a table has code in Python.
      const empty = emptyNotebook(
        randomUUID().slice(0, 8),
        data === undefined ? options.newKernel?.() : undefined,
      );
      return documents.createFree(
        (number) =>
          confine(`${folder}/${nameFor(data)}${number === 1 ? "" : `-${number}`}.ipynb`).rel,
        {
          json:
            first === undefined
              ? empty
              : { ...empty, cells: empty.cells.map((cell) => ({ ...cell, source: first })) },
        },
        () => refusal("rejected", "the notebook could not be created"),
      );
    });
  }

  /** Who else wants a run's outputs and end: the agent's port, which keeps them when no view is open. */
  const watchers = new Map<
    string,
    {
      readonly output: (output: NbOutput) => void;
      readonly done: (status: RunStatus, report: RunReport | undefined) => void;
    }
  >();
  /** Watch one run from its start; call right after `run` answers, before its first event. */
  const watch = (
    runId: string,
    watcher: {
      readonly output: (output: NbOutput) => void;
      readonly done: (status: RunStatus, report: RunReport | undefined) => void;
    },
  ): void => {
    watchers.set(runId, watcher);
  };

  /**
   * The cell an address names, and the address its events carry: the cell's nbformat `id` when it
   * has one, or else the decimal index the caller passed and can pass again. `cellIndex` counts in
   * the document's own order, so a notebook whose cells carry no ids is runnable without inventing
   * one: nothing here writes the file (feature agent-notebook-tools, S2).
   */
  function resolveCell(
    notebook: Notebook,
    params: Methods["notebook.run"]["params"],
  ): { cell: NbCell; address: string } {
    const position = cellPosition(notebook.cells, params);
    const cell = notebook.cells[position] as NbCell;
    return { cell, address: "cellId" in params ? params.cellId : (cell.id ?? String(position)) };
  }

  async function run(
    params: Methods["notebook.run"]["params"],
    of: Pick<RunHooks, "onlyIfRunning"> = {},
  ): Promise<Methods["notebook.run"]["result"]> {
    const refused = (info: KernelInfo) => ({
      status: "kernel_unavailable" as const,
      reason: info.reason ?? NO_KERNEL_REASON,
    });
    // No kernel at all is said before the file is looked at; the kernel of its language is known only once it is read.
    const any = sessions.info();
    if (!any.available && any.missingLanguage === undefined) return refused(any);
    return domainAsync(async () => {
      const { target, rel } = confine(params.path);
      const notebook = parseNotebook(decodeText(await readBytes(target)));
      sessions.want(rel, wantedKernel(notebook.metadata));
      const info = sessions.info(rel);
      if (!info.available) return refused(info);
      const { cell, address } = resolveCell(notebook, params);
      if (cell.cell_type !== "code") throw refusal("rejected", "not a code cell");
      const runId = sessions.start(
        rel,
        sourceText(cell),
        {
          output: (output) => {
            options.output(runId, address, output);
            watchers.get(runId)?.output(output);
          },
          clear: (wait) => options.clear?.(runId, address, wait),
          inputRequested: (prompt, password) =>
            options.inputRequested?.(runId, address, prompt, password),
          done: (status, report) => {
            options.done(runId, status, report);
            const watcher = watchers.get(runId);
            watchers.delete(runId);
            watcher?.done(status, report);
          },
        },
        of,
      );
      return { runId };
    });
  }

  /** The code cells among the first `cells`, or all, as a job runs them (jobs.ts); of `bytes` when they are not the file's. */
  async function jobCode(path: string, most?: number, bytes?: Buffer): Promise<JobCode> {
    const { target } = confine(path);
    const notebook = parseNotebook(decodeText(bytes ?? (await readBytes(target))));
    const cells = most ?? notebook.cells.length;
    if (cells < 1 || cells > notebook.cells.length)
      throw refusal("not_found", "no cell at index {cellIndex}: the notebook has {count} cells", {
        cellIndex: cells - 1,
        count: notebook.cells.length,
      });
    const parts = notebook.cells
      .slice(0, cells)
      .map((cell, index) => ({ cell, index }))
      .filter(({ cell }) => cell.cell_type === "code" && sourceText(cell).trim() !== "")
      .map(({ cell, index }) => ({
        source: sourceText(cell),
        cell: {
          ...(cell.id === undefined ? {} : { id: cell.id }),
          index,
          mayFail:
            Array.isArray(cell.metadata?.tags) && cell.metadata.tags.includes("raises-exception"),
        },
      }));
    if (parts.length === 0) throw refusal("rejected", "there is no code to run");
    return { parts, kernel: wantedKernel(notebook.metadata) };
  }

  /** The files its cells opened the last time each ran, as the notebook keeps it. */
  async function lastFiles(path: string): Promise<readonly RunFile[]> {
    return parseNotebook(decodeText(await readBytes(confine(path).target))).cells.flatMap(openedIn);
  }

  function cancel(params: Methods["notebook.cancel"]["params"]): Record<string, never> {
    sessions.cancel(params.runId);
    return {};
  }

  /** The person's answer to the `input()` a running cell is waiting on. */
  function input(params: Methods["notebook.input"]["params"]): Record<string, never> {
    sessions.input(params.runId, params.value);
    return {};
  }

  /** The watcher saw these project paths change: announce the `.ipynb` ones that are new to us. */
  const noteChanged = (paths: readonly string[]): Promise<void> =>
    documents.noticed(paths.filter(isNotebook), options.changed);

  return {
    list,
    read,
    save,
    create,
    run,
    jobCode,
    lastFiles,
    watch,
    cancel,
    input,
    /** Cancel the notebook's runs and start its kernel again, or stop it. */
    restart: (params: Methods["notebook.restart"]["params"]) =>
      sessions.restart(confine(params.path).rel),
    shutdown: (params: Methods["notebook.shutdown"]["params"]) =>
      sessions.shutdown(confine(params.path).rel),
    /** The same file in JupyterLab; one that is not there, or is outside the project, is refused before anything starts. */
    openLab: (params: Methods["notebook.openLab"]["params"]) =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        await readBytes(target);
        if (options.openLab === undefined)
          throw refusal("rejected", "no managed environment or Jupyter server in this build");
        return { url: await options.openLab(rel) };
      }),
    complete: (params: Methods["notebook.complete"]["params"]) =>
      domainAsync(async () =>
        sessions.complete(confine(params.path).rel, params.source, params.cursor),
      ),
    help: (params: Methods["notebook.help"]["params"]) =>
      domainAsync(async () =>
        sessions.help(confine(params.path).rel, params.source, params.cursor),
      ),
    variables: (params: Methods["notebook.variables"]["params"]) =>
      domainAsync(async () => sessions.variables(confine(params.path).rel)),
    variable: (params: Methods["notebook.variable"]["params"]) =>
      domainAsync(async () => sessions.variable(confine(params.path).rel, params.name)),
    keepOutput,
    artifacts,
    makeNote,
    noteChanged,
    close: sessions.close,
  };
}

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
import { lstat, mkdir, open, readFile, unlink } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { workspacePath } from "@kinquiria/harness";
import { createDocumentService, type DocumentService, revisionOf } from "./documents.js";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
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
  validateOutput,
} from "./ipynb.js";
import type { Events, Methods } from "./methods.js";
import {
  type ArtifactRecord,
  describeCandidate,
  intact,
  keepArtifact,
  listArtifacts,
  noteOrigin,
  writeNote,
} from "./notebook-notes.js";
import {
  createProjectScanner,
  defaultFolder,
  type ProjectScanner,
  skippedPath,
} from "./project-scan.js";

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
  /** It stopped by itself because nobody used it, after this long (ADR-0053 decision 1). */
  /** A process ran and there is none now; false before the first one. */
  readonly ended?: boolean;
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
 * the kernel process: files a subprocess or native code opens are not seen, and this record says so.
 */
export interface RunFiles {
  readonly via: "python-audit-hook";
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
  dispose(): void;
}

/** A cell, named by its nbformat `id` or by its index in the document. */
export type CellAddress = { readonly cellId: string } | { readonly cellIndex: number };

/** The position a cell address names, or a refusal that says which address was wrong. */
export function cellPosition(cells: readonly NbCell[], address: CellAddress): number {
  if ("cellId" in address) {
    const index = cells.findIndex((cell) => cell.id === address.cellId);
    if (index < 0) throw new MethodError("not_found", "no such cell");
    return index;
  }
  const { cellIndex } = address;
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= cells.length)
    throw new MethodError(
      "not_found",
      `no cell at index ${cellIndex}: the notebook has ${cells.length} cells`,
    );
  return cellIndex;
}

export interface KernelDescription {
  readonly python?: string;
  readonly environment: string;
  /** The first 8 characters of the environment's lock digest. */
  readonly lockfile?: string;
  readonly sandboxed: boolean;
}

export interface KernelGate {
  readonly reason?: string;
  /** The reason is that no environment exists: the view offers to create one (ADR-0050). */
  readonly needsEnvironment?: boolean;
  readonly description?: KernelDescription;
}

export const NO_KERNEL_REASON = "no managed environment or Jupyter server in this build";

// Stored outputs can hold images: a notebook is allowed to be larger than a map.
const MAX_NOTEBOOK_BYTES = 32 * 1024 * 1024;
/** Names tried for a new notebook (`Untitled.ipynb`, `Untitled-2.ipynb`, ...). */
const MAX_UNTITLED = 1000;

type RunStatus = Events["notebook.run.done"]["status"];

export interface NotebookServiceOptions {
  readonly projectDir: string;
  /** The shared walk that finds the project's files by type; one of its own, without a cache, when absent. */
  readonly scanner?: ProjectScanner;
  /** One kernel for every notebook (tests, injection). Wins over `kernels`. */
  readonly kernel?: Kernel;
  /** A kernel per notebook, made on its first run and disposed by `close`. */
  readonly kernels?: KernelHost;
  /** Why there is no kernel, when the answer is not simply "this build has none" (ADR-0044). */
  readonly kernelUnavailableReason?: string;
  /** What the host kernel is, for the Kernel card: said as it is, never guessed (ADR-0043). */
  readonly kernelDescription?: KernelDescription;
  /**
   * Asked each time a notebook is read or a cell run: the kernel can be unavailable now and available later (the
   * default environment is created, changed or removed). A reason refuses the run with it; the description is
   * what the Kernel card says.
   */
  readonly kernelGate?: () => KernelGate;
  /** The clock, for what is written with a time; default the system's. */
  readonly now?: () => Date;
  /** After how long without use a kernel stops, as the settings say now (ADR-0053). */
  readonly idleSeconds?: () => number | undefined;
  readonly changed: (path: string, revision: string) => void;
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

const posix = (path: string) => path.split(sep).join("/");
const isNotebook = (path: string) => extname(path).toLowerCase() === ".ipynb";
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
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
  const { kernel, kernels } = options;
  const scanner = options.scanner ?? createProjectScanner({ projectDir: options.projectDir });
  const documents =
    options.documents ??
    createDocumentService({
      projectDir: options.projectDir,
      changed: (paths, revisions) => {
        for (const path of paths) options.changed(path, revisions[path] as string);
      },
    });
  const language = kernel?.language ?? kernels?.language;
  const perNotebook = new Map<string, Kernel>();
  const kernelOf = (rel: string): Kernel | undefined => {
    if (kernel !== undefined) return kernel;
    if (kernels === undefined) return undefined;
    let made = perNotebook.get(rel);
    if (made === undefined) {
      made = kernels.kernelFor(rel);
      perNotebook.set(rel, made);
    }
    return made;
  };

  const outside = (rel: string) => rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);

  const confine = (path: string): { target: string; rel: string } => {
    if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
    const root = realpathSync(options.projectDir);
    // The harness's `workspacePath` also admits the library roots: a notebook is a project file.
    const lexical = relative(root, resolve(root, path));
    if (outside(lexical)) throw new MethodError("rejected", "path must remain inside the project");
    const target = workspacePath(options.projectDir, path);
    const real = relative(root, target);
    if (outside(real)) throw new MethodError("rejected", "path must remain inside the project");
    if (skippedPath(lexical) || skippedPath(real))
      throw new MethodError("rejected", "path is in a hidden folder");
    if (!isNotebook(target)) throw new MethodError("rejected", "not a .ipynb file");
    return { target, rel: posix(real) };
  };

  /** The file's bytes, once it is known to be a regular file small enough to hold in memory. */
  async function readBytes(target: string): Promise<Buffer> {
    try {
      const stat = await lstat(target);
      if (!stat.isFile()) throw new MethodError("rejected", "not a file");
      if (stat.size > MAX_NOTEBOOK_BYTES) throw new MethodError("rejected", "file too large");
      return await readFile(target);
    } catch (error) {
      if (errno(error) === "ENOTDIR") throw new MethodError("not_found", "not found");
      throw error;
    }
  }

  const decode = (bytes: Buffer): string => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new MethodError("rejected", "not UTF-8 text");
    }
  };

  // Saves touch the same files: take them one at a time.
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = tail.then(operation, operation);
    tail = run.catch(() => undefined);
    return run;
  };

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
          const notebook = parseNotebook(decode(bytes));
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
      const bytes = await readBytes(confine(params.path).target);
      const notebook = parseNotebook(decode(bytes));
      return {
        notebook,
        revision: revisionOf(bytes),
        kernel: kernelInfo(confine(params.path).rel),
      };
    });
  }

  const clock = () => options.now?.() ?? new Date();

  /** The cell and, when asked, the output of a notebook the person is looking at, by place. */
  async function look(path: string, cellIndex: number, output?: number) {
    const { target, rel } = confine(path);
    const notebook = parseNotebook(decode(await readBytes(target)));
    const cell = notebook.cells[cellIndex];
    if (cell === undefined) throw new MethodError("not_found", `no cell at index ${cellIndex}`);
    const outputs = cell.cell_type === "code" ? cell.outputs : [];
    const out = output === undefined ? undefined : outputs[output];
    if (output !== undefined && out === undefined)
      throw new MethodError("not_found", `cell ${cellIndex + 1} has no output ${output + 1}`);
    return { rel, notebook, cell, out };
  }

  const artifactView = (record: ArtifactRecord) => ({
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
    ...(record.source.environment === undefined ? {} : { environment: record.source.environment }),
    ...(record.source.lockDigest === undefined ? {} : { lockDigest: record.source.lockDigest }),
  });

  /** Keeps one output of a cell as a file with its hash and where it came from. */
  function keepOutput(
    params: Methods["notebook.keepOutput"]["params"],
  ): Promise<Methods["notebook.keepOutput"]["result"]> {
    return domainAsync(async () => {
      const { rel, cell, out } = await look(params.path, params.cellIndex, params.output);
      if (out === undefined) throw new MethodError("not_found", "no such output");
      const info = kernelInfo();
      const record = await keepArtifact(options.projectDir, {
        output: out,
        ...(params.name === undefined ? {} : { name: params.name }),
        now: clock(),
        source: {
          notebook: rel,
          cellIndex: params.cellIndex,
          ...(cell.id === undefined ? {} : { cellId: cell.id }),
          output: params.output,
          ...(cell.cell_type === "code" && cell.execution_count !== null
            ? { executionCount: cell.execution_count }
            : {}),
          ...(info.available && info.environment !== undefined
            ? { environment: info.environment }
            : {}),
          ...(info.available && info.lockfile !== undefined ? { lockDigest: info.lockfile } : {}),
        },
      });
      return { artifact: artifactView(record) };
    });
  }

  /** The artifacts kept from this notebook. */
  function artifacts(
    params: Methods["notebook.artifacts"]["params"],
  ): Promise<Methods["notebook.artifacts"]["result"]> {
    return domainAsync(async () => {
      const { target, rel } = confine(params.path);
      const kept = listArtifacts(options.projectDir).filter(
        (record) => record.source.notebook === rel,
      );
      // Figures and tables of the notebook that are not kept yet, as they would be kept.
      const notebook = parseNotebook(decode(await readBytes(target)));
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
                  record.source.cellIndex === cellIndex &&
                  record.source.output === index &&
                  record.hash === described?.hash,
              );
              return described === undefined || already
                ? []
                : [{ cellIndex, output: index, ...described }];
            }),
      );
      return { artifacts: kept.map(artifactView), candidates };
    });
  }

  /** A note made from the notebook, or free: a Markdown file in `notes/` that says where it came from. */
  function makeNote(
    params: Extract<Methods["references.create"]["params"], { from: "notebook" }>,
  ): Promise<{ path: string }> {
    return domainAsync(async () => {
      if (params.title.trim() === "") throw new MethodError("rejected", "a note needs a title");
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
      const path = await writeNote(options.projectDir, {
        title: params.title.trim(),
        text: params.text,
        tags: params.tags.map((tag) => tag.trim()).filter((tag) => tag !== ""),
        ...(anchored === undefined || params.anchor === undefined
          ? {}
          : {
              anchor: {
                notebook: anchored.rel,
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
      });
      return { path };
    });
  }

  /** What the Kernel card says now: the gate is asked each time, so a new environment shows at once. */
  /** What the running kernels were started in: the default environment can change under a kernel that goes on. */
  const startedIn = new Map<string, KernelDescription>();
  /** A kernel started, restarted or stopped: what the process runs in is what the gate says at its start. */
  function noteProcess(rel: string): void {
    const running = kernelOf(rel)?.process?.().running === true;
    const described = options.kernelGate?.().description;
    if (!running) startedIn.delete(rel);
    else if (!startedIn.has(rel) && described !== undefined) startedIn.set(rel, described);
  }

  function kernelInfo(rel?: string): Methods["notebook.read"]["result"]["kernel"] {
    if (language === undefined)
      return { available: false, reason: options.kernelUnavailableReason ?? NO_KERNEL_REASON };
    const gate = options.kernelGate?.();
    if (gate?.reason !== undefined)
      return {
        available: false,
        reason: gate.reason,
        ...(gate.needsEnvironment === true ? { needsEnvironment: true } : {}),
      };
    const active = rel === undefined ? undefined : (kernel ?? perNotebook.get(rel));
    const process = active?.process?.();
    const idleSeconds = options.idleSeconds?.();
    return {
      available: true,
      language,
      ...((rel === undefined ? undefined : startedIn.get(rel)) ??
        gate?.description ??
        options.kernelDescription ??
        {}),
      // A host that keeps kernels and has none for this notebook has no process: that is known, not guessed.
      ...(process === undefined
        ? kernels === undefined || kernel !== undefined
          ? {}
          : { running: false }
        : {
            running: process.running,
            ...(process.ended === true ? { ended: true } : {}),
            ...(process.startedAt === undefined ? {} : { startedAt: process.startedAt }),
            ...(process.stopped === undefined
              ? {}
              : { stoppedAfterSeconds: process.stopped.afterSeconds }),
          }),
      ...(idleSeconds === undefined ? {} : { idleSeconds }),
    };
  }

  function save(
    params: Methods["notebook.save"]["params"],
  ): Promise<Methods["notebook.save"]["result"]> {
    const [problem] = validateNotebook(params.notebook);
    if (problem !== undefined) throw new InvalidParams(`params.notebook: ${problem}`);
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        return documents.commit({
          rel,
          target,
          bytes: Buffer.from(serializeNotebook(params.notebook), "utf8"),
          baseRevision: params.baseRevision,
          limit: MAX_NOTEBOOK_BYTES,
          tooLarge: "notebook too large",
        });
      }),
    );
  }

  /**
   * A new notebook in the folder new notebooks go in (`locations.notebooks`, else `analysis/`; ADR-0067 d.5): `Untitled.ipynb`, else `Untitled-2.ipynb`, and so on. Each
   * name is tried with the exclusive flag, so a file that exists (or appears meanwhile) is never
   * overwritten: the next name is taken instead.
   */
  function create(): Promise<Methods["notebook.create"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const bytes = Buffer.from(serializeNotebook(emptyNotebook(randomUUID())), "utf8");
        const folder = defaultFolder(options.projectDir, "notebooks");
        for (let number = 1; number <= MAX_UNTITLED + 1; number++) {
          const { target, rel } = confine(
            `${folder}/${number === 1 ? "Untitled.ipynb" : `Untitled-${number}.ipynb`}`,
          );
          await mkdir(dirname(target), { recursive: true }).catch(() => {
            throw new MethodError("rejected", "the notebook could not be created");
          });
          let handle: Awaited<ReturnType<typeof open>>;
          try {
            handle = await open(target, "wx", 0o644);
          } catch (error) {
            if (errno(error) === "EEXIST") continue;
            throw new MethodError("rejected", "the notebook could not be created");
          }
          try {
            await handle.writeFile(bytes);
          } catch {
            await handle.close().catch(() => undefined);
            await unlink(target).catch(() => undefined);
            throw new MethodError("rejected", "the notebook could not be written");
          }
          await handle.close();
          const revision = revisionOf(bytes);
          documents.announce(rel, revision);
          return { path: rel, revision };
        }
        throw new MethodError("rejected", "too many untitled notebooks");
      }),
    );
  }

  const runs = new Map<string, { readonly controller: AbortController; readonly path: string }>();
  /** A run that waits for the person's answer to `input()`; cancelling the run leaves the wait behind. */
  const inputs = new Map<string, (value: string) => void>();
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

  /** Pass the kernel's outputs on, in order, until it ends, fails, is cancelled or says something invalid. */
  async function execute(
    runId: string,
    cellId: string,
    source: string,
    active: Kernel,
    controller: AbortController,
  ): Promise<void> {
    const { signal } = controller;
    let status: RunStatus = "ok";
    let iterator: AsyncIterator<NbOutput> | undefined;
    try {
      // The caller learns the run id before the first event.
      await new Promise((resolve) => setImmediate(resolve));
      const aborted = new Promise<"aborted">((resolve) => {
        signal.addEventListener("abort", () => resolve("aborted"), { once: true });
      });
      const hooks: RunHooks = {
        clear: (wait) => options.clear?.(runId, cellId, wait),
        input: (prompt, password) =>
          new Promise<string>((resolve) => {
            inputs.set(runId, resolve);
            options.inputRequested?.(runId, cellId, prompt, password);
          }),
      };
      iterator = active.run(source, signal, hooks)[Symbol.asyncIterator]();
      for (;;) {
        if (signal.aborted) {
          status = "cancelled";
          break;
        }
        // A kernel that ignores the signal cannot hold a cancelled run open.
        const pending = iterator.next();
        pending.catch(() => undefined);
        const next = await Promise.race([pending, aborted]);
        if (next === "aborted") {
          status = "cancelled";
          break;
        }
        if (next.done) break;
        if (validateOutput(next.value).length > 0) {
          status = "error";
          break;
        }
        options.output(runId, cellId, next.value);
        watchers.get(runId)?.output(next.value);
        if (next.value.output_type === "error") status = "error";
      }
    } catch {
      // What the kernel threw can hold paths or code: only the fact leaves.
      status = signal.aborted ? "cancelled" : "error";
    } finally {
      runs.delete(runId);
      inputs.delete(runId);
      void Promise.resolve(iterator?.return?.()).catch(() => undefined);
      // A cancelled run has no count to keep; a finished or failed one has.
      const report = status === "cancelled" ? undefined : active.lastRun?.();
      options.done(runId, status, report);
      const watcher = watchers.get(runId);
      watchers.delete(runId);
      watcher?.done(status, report);
    }
  }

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
  ): Promise<Methods["notebook.run"]["result"]> {
    const info = kernelInfo();
    if (!info.available)
      return {
        status: "kernel_unavailable",
        reason: info.reason ?? NO_KERNEL_REASON,
      };
    return domainAsync(async () => {
      const { target, rel } = confine(params.path);
      const notebook = parseNotebook(decode(await readBytes(target)));
      const { cell, address } = resolveCell(notebook, params);
      if (cell.cell_type !== "code") throw new MethodError("rejected", "not a code cell");
      const active = kernelOf(rel);
      if (active === undefined) throw new MethodError("rejected", NO_KERNEL_REASON);
      const runId = randomUUID();
      const controller = new AbortController();
      runs.set(runId, { controller, path: rel });
      void execute(runId, address, sourceText(cell), active, controller);
      return { runId };
    });
  }

  function cancel(params: Methods["notebook.cancel"]["params"]): Record<string, never> {
    const entry = runs.get(params.runId);
    if (entry === undefined) throw new MethodError("not_found", "no such run");
    entry.controller.abort();
    return {};
  }

  /** The person's answer to the `input()` a running cell is waiting on. */
  function input(params: Methods["notebook.input"]["params"]): Record<string, never> {
    const waiting = inputs.get(params.runId);
    if (waiting === undefined)
      throw new MethodError("not_found", "the run is not waiting for input");
    inputs.delete(params.runId);
    waiting(params.value);
    return {};
  }

  /** Cancel the notebook's runs and stop its kernel: the namespace is lost, the next run starts fresh. */
  function restart(
    params: Methods["notebook.restart"]["params"],
  ): Methods["notebook.restart"]["result"] {
    const { rel } = confine(params.path);
    for (const entry of runs.values()) if (entry.path === rel) entry.controller.abort();
    return { restarted: kernels?.restart?.(rel) ?? false };
  }

  /** Cancel the notebook's runs and stop its process: the memory is free, and the next run starts a new kernel. */
  function shutdown(
    params: Methods["notebook.shutdown"]["params"],
  ): Methods["notebook.shutdown"]["result"] {
    const { rel } = confine(params.path);
    for (const entry of runs.values()) if (entry.path === rel) entry.controller.abort();
    return { stopped: (kernel ?? perNotebook.get(rel))?.shutdown?.() ?? false };
  }

  /** The watcher saw these project paths change: announce the `.ipynb` ones that are new to us. */
  async function noteChanged(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      if (!isNotebook(path) || skippedPath(path)) continue;
      try {
        const { target, rel } = confine(path);
        const revision = await readFile(target).then(revisionOf, (error: unknown) => {
          if (errno(error) === "ENOENT") return "absent";
          throw error;
        });
        if (documents.announced(rel) !== revision) {
          documents.note(rel, revision);
          options.changed(rel, revision);
        }
      } catch {
        // Outside the project, a symlink, unreadable: not ours to announce.
      }
    }
  }

  /** Stop every run still going (each ends as cancelled), then stop the kernels. */
  function close(): void {
    for (const entry of runs.values()) entry.controller.abort();
    perNotebook.clear();
    kernels?.dispose();
  }

  /** What can follow the cursor in a cell: the kernel's answer, empty when there is no kernel or it is busy. */
  function complete(
    params: Methods["notebook.complete"]["params"],
  ): Promise<Methods["notebook.complete"]["result"]> {
    return domainAsync(async () => {
      const { rel } = confine(params.path);
      if (!kernelInfo().available) return { completions: [], from: params.cursor };
      const active = kernelOf(rel);
      if (active?.complete === undefined) return { completions: [], from: params.cursor };
      const answer = await active.complete(params.source, params.cursor);
      return {
        completions: answer.completions.map((c) => ({
          name: c.name,
          kind: c.kind,
          detail: c.detail,
        })),
        from: answer.from,
        ...(answer.busy === true ? { busy: true } : {}),
      };
    });
  }

  /** What the name at the cursor is: the kernel's answer, nothing when there is no kernel or it is busy. */
  function help(
    params: Methods["notebook.help"]["params"],
  ): Promise<Methods["notebook.help"]["result"]> {
    return domainAsync(async () => {
      const { rel } = confine(params.path);
      const active = kernelInfo().available ? kernelOf(rel) : undefined;
      const answer = await active?.help?.(params.source, params.cursor);
      return {
        found: answer?.found ?? false,
        ...(answer?.text === undefined ? {} : { text: answer.text }),
        ...(answer?.busy === true ? { busy: true } : {}),
      };
    });
  }

  /** The kernel's variables. A notebook whose kernel never started has none, and asking does not start it. */
  function variables(
    params: Methods["notebook.variables"]["params"],
  ): Promise<Methods["notebook.variables"]["result"]> {
    return domainAsync(async () => {
      const { rel } = confine(params.path);
      const active = kernel ?? perNotebook.get(rel);
      if (active?.variables === undefined) return { running: false, variables: [] };
      const answer = await active.variables();
      return {
        running: answer.running,
        ...(answer.busy === true ? { busy: true } : {}),
        variables: answer.variables.map((v) => ({
          name: v.name,
          type: v.type,
          summary: v.summary,
          size: v.size,
        })),
      };
    });
  }

  /** One variable, looked at: a table of its first rows, or its text. */
  function variable(
    params: Methods["notebook.variable"]["params"],
  ): Promise<Methods["notebook.variable"]["result"]> {
    return domainAsync(async () => {
      const { rel } = confine(params.path);
      const active = kernel ?? perNotebook.get(rel);
      const detail = await active?.inspect?.(params.name);
      if (detail === undefined) return { found: false };
      return {
        found: true,
        name: detail.name,
        type: detail.type,
        summary: detail.summary,
        size: detail.size,
        ...(detail.text === undefined ? {} : { text: detail.text }),
        ...(detail.table === undefined
          ? {}
          : {
              table: {
                columns: [...detail.table.columns],
                rows: detail.table.rows.map((row) => [...row]),
                shape: [...detail.table.shape],
              },
            }),
      };
    });
  }

  return {
    list,
    read,
    save,
    create,
    run,
    watch,
    cancel,
    input,
    restart,
    shutdown,
    noteProcess,
    complete,
    help,
    variables,
    variable,
    keepOutput,
    artifacts,
    makeNote,
    noteChanged,
    close,
  };
}

/**
 * The Notebook view's server side (ADR-0013 decisions 10, 12, 13 and 20; ADR-0015 decision 3):
 * notebooks are nbformat 4 files (`*.ipynb`) in the project. This reads and lists them, saves a
 * person's edit, and runs one cell through an injected `Kernel`. This build has no managed
 * environment and no Jupyter server, so by default there is no kernel and a run says so; nothing
 * here spawns a process. A run never writes the file: outputs stream as events and the view saves
 * the ones a person keeps through `notebook.save`. Running as the agent would need the sandbox
 * (decision 13) and is not built. Every path is confined to the project by the harness's
 * `workspacePath`. Revisions are the `sha256:…` of the file's bytes, as for the manuscript.
 */
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { workspacePath } from "@kinquiria/harness";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import {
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

/** Runs one cell's source and yields what it prints, returns and raises, as nbformat outputs. */
export interface Kernel {
  readonly language: string;
  run(source: string, signal: AbortSignal): AsyncIterable<NbOutput>;
}

export const NO_KERNEL_REASON = "no managed environment or Jupyter server in this build";

// Stored outputs can hold images: a notebook is allowed to be larger than a map.
const MAX_NOTEBOOK_BYTES = 32 * 1024 * 1024;
const MAX_FILES = 1000;

type RunStatus = Events["notebook.run.done"]["status"];

export interface NotebookServiceOptions {
  readonly projectDir: string;
  /** Absent in this build: a run then answers `kernel_unavailable`. */
  readonly kernel?: Kernel;
  /** Why there is no kernel, when the answer is not simply "this build has none" (ADR-0044). */
  readonly kernelUnavailableReason?: string;
  readonly changed: (path: string, revision: string) => void;
  readonly output: (runId: string, cellId: string, output: NbOutput) => void;
  readonly done: (runId: string, status: RunStatus) => void;
}

const posix = (path: string) => path.split(sep).join("/");
const isNotebook = (path: string) => extname(path).toLowerCase() === ".ipynb";
const hiddenName = (name: string) => name.startsWith(".") || name === "node_modules";
const errno = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
const revisionOf = (bytes: Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

export function createNotebookService(options: NotebookServiceOptions) {
  const { kernel } = options;

  const confine = (path: string): { target: string; rel: string } => {
    if (path.includes("\0")) throw new InvalidParams("path must not contain a NUL byte");
    const root = realpathSync(options.projectDir);
    const target = workspacePath(options.projectDir, path);
    if (!isNotebook(target)) throw new MethodError("rejected", "not a .ipynb file");
    return { target, rel: posix(relative(root, target)) };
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

  // The revision last announced per file, so the watcher does not repeat what a save announced.
  const announced = new Map<string, string>();
  const announce = (path: string, revision: string) => {
    announced.set(path, revision);
    options.changed(path, revision);
  };

  async function list(): Promise<Methods["notebook.list"]["result"]> {
    return domainAsync(async () => {
      const root = realpathSync(options.projectDir);
      const rows: Methods["notebook.list"]["result"][number][] = [];
      const walk = async (dir: string): Promise<void> => {
        for (const dirent of await readdir(dir, { withFileTypes: true })) {
          if (rows.length >= MAX_FILES) return;
          if (hiddenName(dirent.name)) continue;
          // Symlinks are neither listed nor followed: nothing here can lead out of the project.
          const full = join(dir, dirent.name);
          if (dirent.isDirectory()) await walk(full);
          else if (dirent.isFile() && isNotebook(dirent.name)) {
            const bytes = await readFile(full);
            const path = posix(relative(root, full));
            const revision = revisionOf(bytes);
            try {
              const notebook = parseNotebook(decode(bytes));
              const language = languageOf(notebook);
              rows.push({
                path,
                cells: notebook.cells.length,
                ...(language === undefined ? {} : { language }),
                revision,
              });
            } catch (error) {
              // Still listed: a notebook that cannot be opened is better shown than dropped.
              const problem = error instanceof Error ? error.message : "not a notebook";
              rows.push({ path, cells: 0, revision, problem });
            }
          }
        }
      };
      await walk(root);
      return rows.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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
        kernel:
          kernel === undefined
            ? { available: false, reason: NO_KERNEL_REASON }
            : { available: true, language: kernel.language },
      };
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
        if (bytes.length > MAX_NOTEBOOK_BYTES)
          throw new MethodError("rejected", "notebook too large");
        const current = revisionOf(await readBytes(target));
        if (current !== params.baseRevision)
          throw new MethodError("conflict", "the file changed since it was read", {
            revision: current,
          });
        // A temporary file beside the target, then a rename: a reader sees the old file or the new.
        const mode = (await lstat(target)).mode & 0o777;
        const temporary = `${target}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, bytes, { flag: "wx", mode });
          await rename(temporary, target);
        } catch (error) {
          await unlink(temporary).catch(() => undefined);
          throw error;
        }
        const revision = revisionOf(bytes);
        announce(rel, revision);
        return { revision };
      }),
    );
  }

  const runs = new Map<string, AbortController>();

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
      iterator = active.run(source, signal)[Symbol.asyncIterator]();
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
        if (next.value.output_type === "error") status = "error";
      }
    } catch {
      // What the kernel threw can hold paths or code: only the fact leaves.
      status = signal.aborted ? "cancelled" : "error";
    } finally {
      runs.delete(runId);
      void Promise.resolve(iterator?.return?.()).catch(() => undefined);
      options.done(runId, status);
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
    if ("cellId" in params) {
      const cell = notebook.cells.find((candidate) => candidate.id === params.cellId);
      if (cell === undefined) throw new MethodError("not_found", "no such cell");
      return { cell, address: params.cellId };
    }
    const { cellIndex } = params;
    const cell = notebook.cells[cellIndex];
    if (cell === undefined)
      throw new MethodError(
        "not_found",
        `no cell at index ${cellIndex}: the notebook has ${notebook.cells.length} cells`,
      );
    return { cell, address: cell.id ?? String(cellIndex) };
  }

  async function run(
    params: Methods["notebook.run"]["params"],
  ): Promise<Methods["notebook.run"]["result"]> {
    if (kernel === undefined)
      return {
        status: "kernel_unavailable",
        reason: options.kernelUnavailableReason ?? NO_KERNEL_REASON,
      };
    return domainAsync(async () => {
      const notebook = parseNotebook(decode(await readBytes(confine(params.path).target)));
      const { cell, address } = resolveCell(notebook, params);
      if (cell.cell_type !== "code") throw new MethodError("rejected", "not a code cell");
      const runId = randomUUID();
      const controller = new AbortController();
      runs.set(runId, controller);
      void execute(runId, address, sourceText(cell), kernel, controller);
      return { runId };
    });
  }

  function cancel(params: Methods["notebook.cancel"]["params"]): Record<string, never> {
    const controller = runs.get(params.runId);
    if (controller === undefined) throw new MethodError("not_found", "no such run");
    controller.abort();
    return {};
  }

  /** The watcher saw these project paths change: announce the `.ipynb` ones that are new to us. */
  async function noteChanged(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      if (!isNotebook(path) || path.split("/").some(hiddenName)) continue;
      try {
        const { target, rel } = confine(path);
        const revision = await readFile(target).then(revisionOf, (error: unknown) => {
          if (errno(error) === "ENOENT") return "absent";
          throw error;
        });
        if (announced.get(rel) !== revision) announce(rel, revision);
      } catch {
        // Outside the project, a symlink, unreadable: not ours to announce.
      }
    }
  }

  /** Stop every run still going; each ends as cancelled. */
  function close(): void {
    for (const controller of runs.values()) controller.abort();
  }

  return { list, read, save, run, cancel, noteChanged, close };
}

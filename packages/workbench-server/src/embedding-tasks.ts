/**
 * Vectors for a library's search index, as background tasks (the `embedding` kind of `tasks.list`).
 *
 * Embedding is the expensive part of the index, so it is never started by a retrieval call: a person starts it
 * (`settings.index.embed`), or it follows a change to a library once the model is on this machine. Runs are
 * serialised, one at a time and one per library, so a big library cannot starve the rest; a run is resumable
 * (`embedMissing` only embeds the chunks that lack a vector) and cancellable. The model is never downloaded by a
 * run: that takes `settings.index.model.download` with the person's consent.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type AvailableProvider,
  configuredEmbedder,
  EMBEDDING_MODELS,
  type EmbedderAvailability,
  type EmbeddingModel,
  embeddingModelDirectory,
  embeddingRuntimeAvailable,
  embedLibraryIndex,
  installedEmbeddingModel,
  isEmbeddingModelInstalled,
  libraryIndexStatus,
  type ProvisionProgress,
  provisionEmbeddingModel,
} from "@kinquiria/harness";
import { refusal, safeMessage } from "./errors.js";
import { isOffline } from "./managed-tool.js";
import type { EmbeddingTask, Methods } from "./methods.js";

/** Where the models come from. */
export const EMBEDDING_MODEL_HOST = "huggingface.co";

/** What the tasks need of the embedding model and its runtime; a test passes a fake. */
export interface EmbeddingSupport {
  /** The one that is installed, or the first of `models` when none is. */
  readonly model: string;
  /** What a person can choose from, the best first. */
  readonly models: readonly Pick<EmbeddingModel, "id" | "bytes" | "licence" | "found" | "pace">[];
  readonly directory: string;
  /** The provider the index is embedded and queried with. Safe to ask for before the model is installed. */
  provider(): AvailableProvider;
  /** Whether the model's files are on this machine: a look at the disk. */
  installed(): boolean;
  /** Whether the runtime loads. */
  runtime(): Promise<EmbedderAvailability>;
  /** Fetches a model. Called only with the person's consent. */
  download(options: {
    model: string;
    onProgress: (progress: ProvisionProgress) => void;
    signal: AbortSignal;
  }): Promise<void>;
}

/** `@huggingface/transformers` and the model under `<app home>/models/embeddings` (or `KINQUIRIA_EMBEDDINGS_DIR`). */
export function transformersSupport(env: NodeJS.ProcessEnv, home: string): EmbeddingSupport {
  const directory = embeddingModelDirectory({ ...env, KINQUIRIA_HOME: home });
  let runtime: EmbedderAvailability | undefined;
  return {
    get model() {
      return installedEmbeddingModel(directory);
    },
    models: EMBEDDING_MODELS,
    directory,
    provider: () =>
      configuredEmbedder({ dir: directory, looked: [directory] }) as AvailableProvider,
    installed: () => isEmbeddingModelInstalled(directory, installedEmbeddingModel(directory)),
    async runtime() {
      if (runtime?.available) return runtime;
      runtime = await embeddingRuntimeAvailable();
      return runtime;
    },
    async download({ model, onProgress, signal }) {
      await provisionEmbeddingModel({ directory, model, allowDownload: true, onProgress, signal });
    },
  };
}

type Start = Methods["settings.index.embed"]["result"];
type Library = { id: string; root: string };

export interface EmbeddingTasksOptions {
  /** Absent when no project is open: only the model itself can then be fetched and removed. */
  readonly projectDir?: string;
  /** What the ids of the tasks begin with, when two servers of the application list theirs together. Default `E`. */
  readonly idPrefix?: string;
  readonly support: EmbeddingSupport;
  readonly emit: (task: EmbeddingTask) => void;
  /** Resolves a library to its root; throws `not_found` itself. */
  readonly target: (libraryId: string) => { root: string };
  /** The libraries on the project's path, in order; the first is the one the agent searches. */
  readonly libraries: () => readonly Library[];
  /** Quiet time after a change before the library is looked at. Default 2000 ms. */
  readonly autoDelayMs?: number;
  /** Chunks per provider call. Default 16: small, so cancelling and retrieval stay responsive. */
  readonly batchSize?: number;
}

interface Entry {
  task: EmbeddingTask;
  readonly controller: AbortController;
  done: Promise<void>;
}

const active = (task: EmbeddingTask) => task.state === "queued" || task.state === "running";
/** Progress events are at most this often, whatever the batch rate. */
const PROGRESS_INTERVAL_MS = 250;

export function createEmbeddingTasks(options: EmbeddingTasksOptions) {
  const { support } = options;
  const workspace = (): string => {
    if (options.projectDir === undefined)
      throw refusal("no_project", "Open or create a project first");
    return options.projectDir;
  };
  const entries = new Map<string, Entry>();
  const settled = new Map<string, string>();
  const pending = new Set<string>();
  let counter = 0;
  let tail: Promise<void> = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  const publish = (entry: Entry, change: Partial<EmbeddingTask>): void => {
    entry.task = { ...entry.task, ...change } as EmbeddingTask;
    options.emit(entry.task);
  };
  const create = (libraryId: string, phase: NonNullable<EmbeddingTask["phase"]>): Entry => {
    const id = `${options.idPrefix ?? "E"}-${String(++counter).padStart(4, "0")}`;
    const entry: Entry = {
      task: { id, kind: "embedding", owner: "app", state: "queued", libraryId, phase },
      controller: new AbortController(),
      done: Promise.resolve(),
    };
    entries.set(id, entry);
    options.emit(entry.task);
    return entry;
  };
  const running = (libraryId: string, phase: EmbeddingTask["phase"]) =>
    [...entries.values()].find(
      (e) => e.task.libraryId === libraryId && e.task.phase === phase && active(e.task),
    );
  const request = (library: Library) => ({ workspace: workspace(), libraryRoot: library.root });
  const status = (library: Library) =>
    libraryIndexStatus(request(library), { provider: support.provider() });

  const signature = (s: Awaited<ReturnType<typeof status>>) =>
    `${s.state}:${s.sources}:${s.notIndexed}:${s.chunks}:${s.vectors.state}:${s.vectors.embedded}`;

  async function runEmbedding(entry: Entry, library: Library, auto: boolean): Promise<void> {
    const { signal } = entry.controller;
    if (signal.aborted) return publish(entry, { state: "cancelled" });
    publish(entry, { state: "running" });
    let last = 0;
    try {
      // Yield first: the answer to the request that queued this run goes out before any work.
      await new Promise<void>((resolve) => setImmediate(resolve));
      const report = await embedLibraryIndex(request(library), support.provider(), {
        signal,
        batchSize: options.batchSize ?? 16,
        onProgress: ({ embedded, total }) => {
          const at = Date.now();
          if (at - last < PROGRESS_INTERVAL_MS) return;
          last = at;
          publish(entry, { progress: { done: embedded, total } });
        },
      });
      const after = await status(library);
      publish(entry, {
        state: report.cancelled ? "cancelled" : "done",
        progress: { done: after.vectors.embedded, total: after.chunks },
      });
      if (auto) settled.set(library.id, signature(after));
    } catch (error) {
      publish(entry, {
        state: "failed",
        error: safeMessage(error, "embedding the library failed"),
      });
      if (auto) settled.set(library.id, `failed:${entry.task.id}`);
    }
  }

  /** Queues a run behind the others. */
  function enqueue(library: Library, auto: boolean): Entry {
    const entry = create(library.id, "embedding");
    entry.done = tail = tail.then(() => runEmbedding(entry, library, auto));
    return entry;
  }

  async function runDownload(entry: Entry, model: string): Promise<void> {
    const { signal } = entry.controller;
    if (signal.aborted) return publish(entry, { state: "cancelled" });
    publish(entry, { state: "running" });
    const files = new Map<string, { loaded: number; total: number }>();
    let last = 0;
    try {
      await support.download({
        model,
        signal,
        onProgress: (p) => {
          if (p.file !== undefined && p.total !== undefined)
            files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
          const at = Date.now();
          if (at - last < PROGRESS_INTERVAL_MS) return;
          last = at;
          const sum = (key: "loaded" | "total") =>
            [...files.values()].reduce((n, file) => n + file[key], 0);
          publish(entry, { progress: { done: sum("loaded"), total: sum("total") } });
        },
      });
      // One model at a time: the one before is not read again, and its room is given back.
      for (const { id } of support.models)
        if (id !== model) await rm(join(support.directory, id), { recursive: true, force: true });
      publish(entry, { state: "done" });
      scheduleAll();
    } catch (error) {
      publish(
        entry,
        signal.aborted
          ? { state: "cancelled" }
          : {
              state: "failed",
              error: safeMessage(error, "downloading the model failed"),
              ...(isOffline(error) ? { offline: true } : {}),
            },
      );
    }
  }

  /** Whether an automatic run has anything to do for the library. */
  async function behind(library: Library): Promise<boolean> {
    const s = await status(library);
    if (s.sources === 0) return false;
    const lacking =
      s.state === "not_built" || s.notIndexed > 0 || (s.chunks > 0 && s.vectors.state !== "ready");
    return lacking && settled.get(library.id) !== signature(s);
  }

  async function autoEmbed(libraryId: string): Promise<void> {
    if (closed || !support.installed() || !(await support.runtime()).available) return;
    const library = options.libraries().find((l) => l.id === libraryId);
    if (library === undefined || running(libraryId, "embedding") !== undefined) return;
    if (await behind(library)) enqueue(library, true);
  }

  function flush(): void {
    timer = undefined;
    const ids = [...pending];
    pending.clear();
    // Silent on purpose: a library that went away or a model that cannot load is not the person's concern here.
    for (const id of ids) void autoEmbed(id).catch(() => undefined);
  }

  /** A library changed: after a quiet moment, embed what is new. Does nothing without the model. */
  function schedule(libraryId: string): void {
    if (closed) return;
    pending.add(libraryId);
    clearTimeout(timer);
    timer = setTimeout(flush, options.autoDelayMs ?? 2000);
    timer.unref();
  }
  function scheduleAll(): void {
    for (const library of options.libraries()) schedule(library.id);
  }

  return {
    schedule,
    scheduleAll,

    async start(params: Methods["settings.index.embed"]["params"]): Promise<Start> {
      const library =
        params.libraryId === undefined
          ? options.libraries()[0]
          : { id: params.libraryId, root: options.target(params.libraryId).root };
      if (library === undefined)
        return { status: "nothing_to_embed", reason: "No library is available to index." };
      if (!support.installed())
        return {
          status: "model_missing",
          reason: `The embedding model ${support.model} is not on this machine; nothing was downloaded.`,
        };
      const runtime = await support.runtime();
      if (!runtime.available) return { status: "runtime_missing", reason: runtime.reason };
      const existing = running(library.id, "embedding");
      if (existing !== undefined) return { status: "running", taskId: existing.task.id };
      return { status: "started", taskId: enqueue(library, false).task.id };
    },

    download(params: { model?: string } = {}): { taskId: string } {
      const model = params.model ?? support.models[0]?.id ?? support.model;
      if (!support.models.some(({ id }) => id === model))
        throw refusal("not_found", "unknown search model: {model}", { model });
      const existing = running("", "downloading_model");
      if (existing !== undefined) return { taskId: existing.task.id };
      const entry = create("", "downloading_model");
      entry.done = new Promise<void>((resolve) => setImmediate(resolve)).then(() =>
        runDownload(entry, model),
      );
      return { taskId: entry.task.id };
    },

    /** Deletes the files of the model. The vectors made with it stay with their libraries. */
    async remove(): Promise<Record<string, never>> {
      if ([...entries.values()].some((entry) => active(entry.task)))
        throw refusal("conflict", "the search model is in use: wait or cancel first");
      for (const { id } of support.models)
        await rm(join(support.directory, id), { recursive: true, force: true });
      return {};
    },

    cancel(params: { taskId: string }): { taskId: string; state: EmbeddingTask["state"] } {
      const entry = entries.get(params.taskId);
      if (entry === undefined)
        throw refusal("not_found", "unknown task: {taskId}", { taskId: params.taskId });
      if (active(entry.task)) entry.controller.abort();
      return { taskId: params.taskId, state: entry.task.state };
    },

    list: (): EmbeddingTask[] => [...entries.values()].map((entry) => entry.task),

    async close(): Promise<void> {
      closed = true;
      clearTimeout(timer);
      for (const entry of entries.values()) entry.controller.abort();
      await Promise.all([...entries.values()].map((entry) => entry.done));
    },
  };
}
export type EmbeddingTasks = ReturnType<typeof createEmbeddingTasks>;

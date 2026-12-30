import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HttpClient } from "@kinquiria/discovery";
import type { BrowserSession, CitationScanner, MemoryOptions } from "@kinquiria/harness";
import { buildAnchor } from "@kinquiria/library";
import type { AgentOptions } from "./agent-setup.js";
import type { EmbeddingSupport } from "./embedding-tasks.js";
import { fakeEngram } from "./fake-engram.js";
import { createFixtureProject, type FixtureProject } from "./fixture.js";
import type { PythonKernelRequest } from "./kernel.js";
import type { PackagePort } from "./plugins.js";
import type { FolderImportTask } from "./protocol.js";
import {
  type MethodName,
  type Methods,
  type Task,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
  type WorkbenchResponse,
} from "./protocol.js";
import {
  createWorkbenchServer,
  type ProjectServer,
  type WorkbenchServerOptions,
} from "./server.js";

/** An in-memory plugin environment: nothing is installed, downloaded or run. Every package adds the "Acme AI" provider. */
export function fakePackages(): PackagePort {
  const installed: { source: string; installedPath: string }[] = [];
  return {
    any: () => installed.length > 0,
    list: async () => installed.map((p) => ({ ...p })),
    addLocal: async (path) => void installed.push({ source: path, installedPath: path }),
    install: async (source) =>
      void installed.push({ source, installedPath: `/fake/${source.replace(/^npm:/, "")}` }),
    remove: async (source) => {
      const at = installed.findIndex((p) => p.source === source);
      if (at >= 0) installed.splice(at, 1);
    },
    search: async () => [{ name: "pi-acme-provider", version: "1.0.0", description: "Acme AI" }],
    load: async () => ({
      entries: [
        {
          id: "acme",
          name: "Acme AI",
          apiKey: true,
          signIn: undefined,
          baseUrl: undefined,
          models: [],
        },
      ],
      errors: [],
    }),
  };
}

const DIMENSION = 8;
const bagOfWords = (text: string): Float32Array => {
  const vector = new Float32Array(DIMENSION);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const at = [...word].reduce((n, c) => n + c.charCodeAt(0), 0) % DIMENSION;
    vector[at] = (vector[at] ?? 0) + 1;
  }
  return vector;
};

/** An embedding model that exists only in memory: no runtime, no disk, no network. */
export interface FakeEmbedding {
  readonly support: EmbeddingSupport;
  installed: boolean;
  runtimeAvailable: boolean;
  /** Times the model was "downloaded". */
  downloads: number;
  /** Which models, in order. */
  readonly downloaded: string[];
  /** Texts embedded so far, across calls. */
  embeddedTexts: number;
  /** When set, `embedPassages` waits for it before each call after the first `free` calls. */
  gate: { free: number; release: Promise<void> } | undefined;
}

export function fakeEmbedding(installed = false): FakeEmbedding {
  const fake: FakeEmbedding = {
    installed,
    runtimeAvailable: true,
    downloads: 0,
    downloaded: [],
    embeddedTexts: 0,
    gate: undefined,
    support: {
      model: "fake/bag-of-words",
      models: [
        { id: "fake/bag-of-words", bytes: 10, licence: "MIT", found: 50, pace: 9 },
        { id: "fake/other", bytes: 5, licence: "MIT", found: 40, pace: 20 },
      ],
      directory: "/fake/models/embeddings",
      provider: () => {
        let calls = 0;
        return {
          id: "fake",
          model: "fake/bag-of-words",
          dimension: DIMENSION,
          embedPassages: async (texts: string[]) => {
            if (fake.gate !== undefined && calls++ >= fake.gate.free) await fake.gate.release;
            fake.embeddedTexts += texts.length;
            return texts.map(bagOfWords);
          },
          embedQueries: async (texts: string[]) => texts.map(bagOfWords),
        };
      },
      installed: () => fake.installed,
      runtime: async () =>
        fake.runtimeAvailable
          ? { available: true }
          : { available: false, reason: "runtime is not installed" },
      download: async ({ model, onProgress, signal }) => {
        fake.downloads++;
        fake.downloaded.push(model);
        onProgress({ phase: "downloading", file: "model.onnx", loaded: 5, total: 10 });
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (signal.aborted) throw new Error("the model download was cancelled");
        fake.installed = true;
      },
    },
  };
  return fake;
}

export const NOW = new Date("2026-10-25T12:00:00.000Z");

export interface Harness {
  readonly fixture: FixtureProject;
  readonly server: ProjectServer;
  readonly events: WorkbenchEvent[];
  /** Call a method; assert the response and every event so far honour the contract. */
  call<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  raw(method: string, params: unknown): Promise<WorkbenchResponse>;
  /** Resolve when the task `id` reaches a final state; a folder import unless `kind` says otherwise. */
  finished<K extends Task["kind"] = "folder_import">(
    id: string,
    kind?: K,
  ): Promise<Extract<Task, { kind: K }>>;
}

let counter = 0;

export async function withHarness(
  run: (harness: Harness) => Promise<void>,
  options: {
    defaultLibraryRoot?: string;
    http?: HttpClient;
    /** After how long the new references are completed by themselves; a minute by default, so no test meets it by chance. */
    completeDelayMs?: number;
    completeRestMs?: number;
    /** When the references are asked about a retraction by themselves; a minute after the start by default. */
    retractionWatch?: WorkbenchServerOptions["retractionWatch"];
    environments?: Parameters<typeof createWorkbenchServer>[0]["environments"];
    browser?: BrowserSession;
    embedding?: { support: EmbeddingSupport; autoDelayMs?: number; batchSize?: number };
    agent?: AgentOptions;
    /** What the agent remembers; nothing by default, and never the person's. */
    memory?: MemoryOptions;
    citationScanners?: readonly CitationScanner[];
    /** What reads the pages of a scan. */
    scanEngine?: NonNullable<WorkbenchServerOptions["scanEngine"]>;
    pythonKernel?: PythonKernelRequest;
    /** The clock; it stands still at NOW by default. */
    now?: () => Date;
    /** The server's environment; default none. `PATH` is where the build looks for latexmk and Tectonic. */
    env?: Record<string, string | undefined>;
  } = {},
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "wb-library-"));
  const fixture = await createFixtureProject(dir, { now: () => NOW });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    env: options.env ?? {},
    memory: options.memory ?? fakeEngram(),
    ...(options.citationScanners === undefined
      ? {}
      : { citationScanners: options.citationScanners }),
    ...(options.scanEngine === undefined ? {} : { scanEngine: options.scanEngine }),
    ...(options.http === undefined ? {} : { http: options.http }),
    completeDelayMs: options.completeDelayMs ?? 60_000,
    ...(options.completeRestMs === undefined ? {} : { completeRestMs: options.completeRestMs }),
    ...(options.retractionWatch === undefined ? {} : { retractionWatch: options.retractionWatch }),
    ...(options.environments === undefined ? {} : { environments: options.environments }),
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    ...(options.embedding === undefined ? {} : { embedding: options.embedding }),
    ...(options.agent === undefined ? {} : { agent: options.agent }),
    ...(options.pythonKernel === undefined ? {} : { pythonKernel: options.pythonKernel }),
    credentialsPath: join(dir, "user-secrets", "credentials.json"),
    now: options.now ?? (() => NOW),
    packages: fakePackages(),
    providerNetwork: { online: () => true, test: async () => {}, models: async () => [] },
    // No real browser sign-in server is ever started by a test.
    subscriptions: {
      signIn: async (_provider, _path, onUrl) => onUrl("https://auth.example/login"),
      signedIn: async () => true,
      signOut: async () => {},
    },
    ...(options.defaultLibraryRoot === undefined
      ? {}
      : { defaultLibraryRoot: options.defaultLibraryRoot }),
  });
  const events: WorkbenchEvent[] = [];
  server.subscribe((event) => events.push(event));
  const raw = (method: string, params: unknown) =>
    server.handle({ id: `r${++counter}`, method, params });
  const call = async <M extends MethodName>(method: M, params: Methods[M]["params"]) => {
    assert.deepEqual(validateParams(method, params), [], `params of ${method}`);
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    if (!response.ok) throw new Error("unreachable");
    assert.deepEqual(validateResult(method, response.result), [], `result of ${method}`);
    return response.result as Methods[M]["result"];
  };
  const finished = async <K extends Task["kind"] = "folder_import">(id: string, _kind?: K) => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const { tasks } = await call("tasks.list", {});
      const found = tasks.find((task) => task.id === id);
      if (found && !["queued", "running"].includes(found.state))
        return found as Extract<Task, { kind: K }>;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`task ${id} did not finish`);
  };
  try {
    await run({ fixture, server, events, call, raw, finished });
    for (const event of events) assert.deepEqual(validateEvent(event), [], event.event);
  } finally {
    await server.close();
    // Something may still end a write as the server closes, and the folder is then not empty for a moment.
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

/**
 * S14: a bibliography file goes to the documents to review, and nothing enters a library by itself. A seed
 * imports the file into the inbox, then promotes each document the file produced into `libraryId`, in entry
 * order. Returns the import report (what the file held) and the source ids the promotions made.
 */
export async function importBibliography(
  call: Harness["call"],
  path: string,
  libraryId: string,
): Promise<{ report: Methods["library.importFile"]["result"]; sourceIds: string[] }> {
  const report = await call("library.importFile", { path, libraryId });
  const sourceIds: string[] = [];
  for (const id of report.documentIds) {
    const promoted = await call("imports.promote", { id, libraryId });
    sourceIds.push(promoted.sourceId);
  }
  return { report, sourceIds };
}

/**
 * S14 (T61): the PDFs a folder import reads wait in the documents to review, and nothing enters a library by
 * itself. A seed runs the folder import into `libraryId`, then promotes each waiting PDF the run read from
 * `folder`, in list order. A promotion the library refuses (a possible duplicate, say) leaves its document
 * waiting and gets no source id. Returns the finished task, each file carrying the `sourceId` its promotion made.
 */
export async function importFolderPdfs(
  harness: Pick<Harness, "call" | "finished" | "raw">,
  folder: string,
  libraryId: string,
): Promise<FolderImportTask> {
  const { call, finished, raw } = harness;
  const { taskId } = await call("import.folder.start", {
    folder,
    libraryId,
    lookupOnline: false,
  });
  const task = (await finished(taskId)) as FolderImportTask;
  const { documents } = await call("imports.list", {});
  const sourceIds = new Map<string, string>();
  for (const document of documents) {
    if (
      document.format !== "pdf" ||
      document.libraryId !== libraryId ||
      document.state !== "waiting" ||
      !document.source.startsWith(`${folder}/`)
    )
      continue;
    const response = await raw("imports.promote", { id: document.id, libraryId });
    if (response.ok)
      sourceIds.set(
        document.source.slice(folder.length + 1),
        (response.result as { sourceId: string }).sourceId,
      );
  }
  return {
    ...task,
    ...(task.result === undefined
      ? {}
      : {
          result: {
            ...task.result,
            files: task.result.files.map((file) => {
              const sourceId = sourceIds.get(file.path);
              return sourceId === undefined ? file : { ...file, sourceId };
            }),
          },
        }),
  };
}

export const errorOf = (response: WorkbenchResponse) => {
  assert.equal(response.ok, false, JSON.stringify(response));
  return response.ok ? { code: "", message: "" } : response.error;
};

/** The words of the fixture's first PDF, or words it does not have, marked as a note or a highlight on its page. */
export async function markPassage(
  { call }: Pick<Harness, "call">,
  quote: string,
  options: { text?: string; qualifiedRef?: string; path?: string } = {},
) {
  const { text = "", qualifiedRef = "thesis:S-0001", path } = options;
  const where = path === undefined ? { qualifiedRef } : { path };
  const { byteHash } = await call("reader.open", where);
  const { annotation } = await call("references.create", {
    from: "pdf",
    ...where,
    kind: text === "" ? "highlight" : "note",
    text,
    anchor: buildAnchor({
      asset: byteHash,
      page: 1,
      rects: [[50, 60, 100, 12]],
      quote: { pageText: `Before ${quote} after`, start: 7, end: 7 + quote.length },
    }) as never,
  });
  assert.ok(annotation);
  return annotation;
}

/** Asks Lean about a file of proofs and waits until it has answered. */
export async function checkProofs(
  { call, events }: Pick<Harness, "call" | "events">,
  path: string,
): Promise<void> {
  const ended = () =>
    events.filter(
      ({ event, data }) =>
        event === "proofs.changed" && (data as { state: string }).state === "ended",
    ).length;
  const before = ended();
  await call("proofs.check", { path });
  for (let n = 0; n < 200 && ended() === before; n++)
    await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(ended(), before + 1);
}

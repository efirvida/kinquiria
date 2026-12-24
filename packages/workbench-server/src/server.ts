import type { watch } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { layoutPath, projectState } from "@kinquiria/core";
import type { HttpClient } from "@kinquiria/discovery";
import type { CatalogEntry } from "@kinquiria/driver/catalog";
import type { BrowserSession, CitationScanner } from "@kinquiria/harness";
import {
  appConfigHome,
  appDataHome,
  credentialsFile,
  currentThemes,
  LIBRARY_REGISTRY_ENV,
  listConcepts,
  writeSessionConstraints,
} from "@kinquiria/harness";
import { type AgentOptions, configuredAgent, createAgentService } from "./agent.js";
import { createAnnotationsService } from "./annotations.js";
import { createCitationsService } from "./citations.js";
import { createCredentialsStore } from "./credentials.js";
import { createDiscoverService, refusingHttp } from "./discover.js";
import {
  askConstraints,
  buildAskPrompt,
  buildReassessPrompt,
  buildScreenExpansionPrompt,
} from "./discover-ask.js";
import { validateKeys, validateYears } from "./discover-state.js";
import { createDocumentService } from "./documents.js";
import {
  createEmbeddingTasks,
  type EmbeddingSupport,
  transformersSupport,
} from "./embedding-tasks.js";
import { createEnrichmentService } from "./enrichment.js";
import { createEnvironments, type EnvironmentsOptions } from "./environments.js";
import { domainAsync, type ErrorData, InvalidParams, MethodError } from "./errors.js";
import { createFilesService } from "./files.js";
import { createFolderImportActions } from "./folder-import.js";
import { createFullTextService } from "./fulltext.js";
import { createGrammarStore } from "./grammar-store.js";
import { createGroundedSources, type GroundedSources } from "./grounded-sources.js";
import { createImportTasks } from "./import-tasks.js";
import {
  createPythonKernelHost,
  type PythonKernelRequest,
  pythonKernelAvailability,
} from "./kernel.js";
import { createKernelSessions } from "./kernel-sessions.js";
import { createKeywordInferenceService } from "./keyword-inference.js";
import { createKeywordProvenanceService } from "./keyword-provenance.js";
import { createKeywordSelectionService } from "./keyword-selection.js";
import { createKeywordVariantsService } from "./keyword-variants.js";
import { createKeywordsService } from "./keywords.js";
import { createLedgerService } from "./ledger-service.js";
import { createLibraryScopes } from "./library-scope.js";
import { createLibraryService } from "./library-service.js";
import { createLtexChecker } from "./ltex-checker.js";
import { DEFAULT_LANGUAGE, isLtexLanguage } from "./ltex-languages.js";
import { createLtexTool } from "./ltex-tool.js";
import { createManuscriptService } from "./manuscript.js";
import { createMapService } from "./map.js";
import type { PROJECT_METHODS } from "./methods/project.js";
import { ENDPOINT_PROVIDERS } from "./methods.js";
import {
  createNotebookService,
  type Kernel,
  type KernelGate,
  type KernelHost,
} from "./notebook.js";
import { createNotebookPermissions } from "./notebook-permissions.js";
import { createNotebookPort, createScriptPort } from "./notebook-port.js";
import { createNotesService } from "./notes.js";
import { createNoteTagsService } from "./notes-tags.js";
import { driverPackagePort } from "./package-port.js";
import { createPixiTool } from "./pixi-tool.js";
import { createPluginsService, type PackagePort } from "./plugins.js";
import { createDescriptorKeeper } from "./project-descriptor.js";
import { createProjectPreparation } from "./project-preparation.js";
import { createProjectScanner } from "./project-scan.js";
import {
  type AppInfo,
  type Methods,
  PROTOCOL_VERSION,
  parseRequest,
  validateParams,
  type WorkbenchEvent,
  type WorkbenchResponse,
} from "./protocol.js";
import { defaultCatalog } from "./provider-catalog.js";
import {
  createProvidersService,
  type ProviderNetwork,
  type SubscriptionPort,
} from "./providers.js";
import { createReaderService } from "./reader.js";
import { apaText, bibtexOf, manuscriptsCiting, mapsNaming } from "./reference-uses.js";
import { createReferencesService } from "./references.js";
import { createRoutingService } from "./routing.js";
import { consoleOf, createScriptsService } from "./scripts.js";
import { createSettingsStore } from "./settings.js";
import { createTectonicTool } from "./tectonic-tool.js";
import { createThemeProposalsService } from "./theme-proposals.js";
import { createViewerSettings } from "./viewers.js";
import { createVocabularyService } from "./vocabulary.js";
import { createVocabularyMigrationService } from "./vocabulary-migration.js";
import { createVocabularyProposalsService } from "./vocabulary-proposals.js";
import { createVocabularyTaxonomyService } from "./vocabulary-taxonomy.js";

export interface WorkbenchServerOptions {
  projectDir: string;
  /** Test seam: the places that can refer to a keyword (default: the harness's, which is none today, ADR-0039). */
  citationScanners?: readonly CitationScanner[];
  now?: () => Date;
  /** The library registry file; the Electron main passes `<userData>/libraries.json`. */
  registry?: string;
  /** User-level app data directory. Default: directory containing --registry. */
  dataDir?: string;
  /** Where settings, keys, providers and the app's Pi live; default: beside `dataDir`/`registry` when given, else the OS configuration folder. */
  configDir?: string;
  /** Keep agent conversations under the project's sessions folder (the layout names it) so they survive a restart. The app sets it. */
  keepSessions?: boolean;
  /** Explicitly granted provider actions; absent means offline without a request. */
  providerNetwork?: ProviderNetwork;
  /** The providers the model library (Pi) offers. Default: Pi's own built-in list. */
  catalog?: readonly CatalogEntry[];
  /** The app's own plugin packages. Default: the driver's Pi package manager over `<data>/pi`. */
  packages?: PackagePort;
  /** Sign-in with a subscription account. Default: the driver's Pi sign-in, used only on an explicit press. */
  subscriptions?: SubscriptionPort;
  /** Used as one unnamed library when the project has no `libraries.json`. Default `<project>/library`. */
  defaultLibraryRoot?: string;
  /** Watch the project dir for `files.changed`. Default true; `false` never starts a watcher. */
  watch?: boolean;
  /** Replaces `fs.watch`; tests use it to stand in for a platform without recursive watch. */
  watchFn?: typeof watch;
  /** Environment the provider keys are read from. Default `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
  /** The provider credentials file. Default `KINQUIRIA_CREDENTIALS` or the user config dir. */
  credentialsPath?: string;
  /** Reaches discovery providers. Default refuses every request; only app entry points opt into live explicit actions. */
  http?: HttpClient;
  /** The client for full-text lookups: longer waits than Discover's, and a failed request is one location failing. */
  lookupHttp?: HttpClient;
  /** The embedding model and runtime for the search index's vectors. Default: `@huggingface/transformers` and the model under the app's data directory. */
  embedding?: { support: EmbeddingSupport; autoDelayMs?: number; batchSize?: number };
  /** The workbench's browser, from Electron's main process: a robot check is the person's to pass. */
  browser?: BrowserSession;
  /** Workspace-relative proposals directory. Default `proposals`, the one the harness uses. */
  proposalsRoot?: string;
  /** Reaches the model. Absent means the agent is unavailable (ADR-0013 decision 20). */
  agent?: AgentOptions;
  /** What a grounded session can be scoped to. Default: the project's libraries and notes; tests may stand in. */
  groundedSources?: GroundedSources;
  /** Runs notebook cells. Absent in this build: a run then answers `kernel_unavailable` (ADR-0013 decisions 10, 12). */
  kernel?: Kernel;
  /**
   * Hosts a local Python kernel for notebook cells (ADR-0044). Opt-in: absent means a run answers
   * `kernel_unavailable`. The kernel is not sandboxed; when the interpreter is missing the reason says so.
   */
  pythonKernel?: PythonKernelRequest;
  /** How environments are found and made; a test passes a fake `exec` and its own folders. */
  environments?: Pick<
    EnvironmentsOptions,
    "exec" | "env" | "home" | "platform" | "arch" | "now" | "fetchJson"
  >;
}

export interface WorkbenchServer {
  handle(raw: unknown): Promise<WorkbenchResponse>;
  subscribe(listener: (event: WorkbenchEvent) => void): () => void;
  close(): Promise<void>;
}

const fail = (id: string, code: string, message: string, data?: ErrorData): WorkbenchResponse => ({
  id,
  ok: false,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});

type Handler = (params: never) => unknown;

export function createWorkbenchServer(options: WorkbenchServerOptions): WorkbenchServer {
  // Opening writes the descriptor (ADR-0067 d.2): in a folder of the layout before ADR-0067 that would make it read
  // as a new project, so its migration would never be offered and its settings would be ignored. The app migrates
  // after the person confirms; a server never opens such a folder.
  if (projectState(options.projectDir) === "legacy")
    throw new Error(
      "This project was made by an earlier version and needs to be migrated before it can be opened. Nothing in the folder was changed.",
    );
  const now = options.now ?? (() => new Date());
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  let closed = false;
  let projectRevision = 0;
  /** Agent sessions that were asked for keyword variants: when one stops, the proposals it recorded are announced. */
  const variantTasks = new Set<string>();

  const emit = (event: WorkbenchEvent): void => {
    if (
      event.event.endsWith(".changed") ||
      event.event === "agent.state" ||
      event.event === "agent.item"
    ) {
      projectRevision++;
      descriptor.sync();
    }
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // One broken subscriber must not stop the others or fail the request.
      }
    }
    if (event.event === "agent.state") {
      const { sessionId, state } = event.data as { sessionId: string; state: string };
      if (variantTasks.has(sessionId) && (state === "idle" || state === "error")) {
        variantTasks.delete(sessionId);
        emit({ event: "vocabulary.proposals.changed", data: {} });
      }
    }
  };

  const env = options.env ?? process.env;
  // Two folders: what is configuration (settings, keys, providers, the app's Pi) and what is the person's data
  // (libraries, the embedding model). An explicit data folder or registry keeps both beside it (tests, isolated runs).
  const dataDir =
    options.dataDir ?? (options.registry ? dirname(options.registry) : appDataHome(env));
  const configDir =
    options.configDir ?? (options.dataDir || options.registry ? dataDir : appConfigHome(env));
  const registryPath = options.registry ?? layoutPath(options.projectDir, "libraryRegistry");
  const descriptor = createDescriptorKeeper({
    projectDir: options.projectDir,
    registry: registryPath,
  });
  // The registry lives outside the project; the agent's library tools read it from here (ADR-0025).
  process.env[LIBRARY_REGISTRY_ENV] = registryPath;
  const changed = (libraryId: string) => {
    emit({ event: "library.changed", data: { libraryId } });
    // New text to embed, once the model is here; a no-op otherwise.
    embeddings.schedule(libraryId);
  };
  const embeddingSupport =
    options.embedding?.support ?? transformersSupport(options.env ?? process.env, dataDir);
  descriptor.sync();
  const library = createLibraryService({
    projectDir: options.projectDir,
    registry: registryPath,
    defaultLibraryRoot:
      options.defaultLibraryRoot ?? layoutPath(options.projectDir, "defaultLibrary"),
    libraryHome: join(dataDir, "libraries"),
    now,
    changed,
    embedding: embeddingSupport,
    // A metadata-provider lookup (imports.lookupDoi) goes through the app's client; absent, nobody is asked.
    ...(options.http === undefined ? {} : { http: options.http }),
  });
  const embeddings = createEmbeddingTasks({
    projectDir: options.projectDir,
    support: embeddingSupport,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    target: library.importTarget,
    libraries: library.searchTargets,
    ...(options.embedding?.autoDelayMs === undefined
      ? {}
      : { autoDelayMs: options.embedding.autoDelayMs }),
    ...(options.embedding?.batchSize === undefined
      ? {}
      : { batchSize: options.embedding.batchSize }),
  });
  const imports = createImportTasks({
    projectDir: options.projectDir,
    now,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    target: library.importTarget,
    ...(options.http === undefined ? {} : { http: options.http }),
  });

  const folderImport = createFolderImportActions({
    projectDir: options.projectDir,
    now,
    changed,
    target: library.importTarget,
  });

  const credentialsPath = options.credentialsPath ?? credentialsFile(env, configDir);
  const baseCatalog = options.catalog ?? defaultCatalog;
  const plugins = createPluginsService({
    port: options.packages ?? driverPackagePort(configDir),
    env,
    online: () => options.providerNetwork?.online() ?? false,
    changed: () => emit({ event: "providers.changed", data: {} }),
  });
  const catalog = (): readonly CatalogEntry[] => [
    ...baseCatalog,
    ...plugins.entries().filter((e) => !baseCatalog.some((b) => b.id === e.id)),
  ];
  const credentials = createCredentialsStore(credentialsPath, env, () => [
    ...catalog().map((c) => c.id),
    ...ENDPOINT_PROVIDERS,
  ]);
  const settings = createSettingsStore({ dataDir: configDir, projectDir: options.projectDir });
  const routing = createRoutingService(settings);
  // Providers ask for a contact address to be polite (OpenAlex, Crossref, Unpaywall). The person's
  // setting in Settings > Data sources is used unless the environment already names one.
  const providerEnv = new Proxy(env, {
    get(target, key) {
      if (key !== "KINQUIRIA_MAILTO") return Reflect.get(target, key);
      const own = target.KINQUIRIA_MAILTO;
      if (own) return own;
      const saved = settings.get({ scope: "user" }).values["sources.contactEmail"]?.value;
      return typeof saved === "string" && saved.trim() !== "" ? saved.trim() : undefined;
    },
  });
  const providers = createProvidersService({
    path: join(configDir, "providers.json"),
    credentials,
    catalog,
    plugins: plugins.paths,
    isPluginProvider: (id) => plugins.entries().some((e) => e.id === id),
    subscriptionsPath: join(dirname(credentialsPath), "subscriptions.json"),
    ...(options.subscriptions ? { subscriptions: options.subscriptions } : {}),
    ...(options.providerNetwork ? { network: options.providerNetwork } : {}),
  });
  // Plugins load after the window opens; once they have, sign in the ones already usable here.
  void plugins.ready.then(() => providers.connectAmbient()).catch(() => undefined);
  const fullText = createFullTextService({
    projectDir: resolve(options.projectDir),
    env: providerEnv,
    credentialsPath,
    http: options.http ?? refusingHttp(),
    ...(options.lookupHttp ? { lookupHttp: options.lookupHttp } : {}),
    now,
    target: library.importTarget,
    writable: library.writableTargets,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
    ...(options.browser ? { browser: options.browser } : {}),
  });
  const enrichment = createEnrichmentService({
    http: options.http ?? refusingHttp(),
    now,
    target: library.importTarget,
    writable: library.writableTargets,
    changed,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
  });
  const discover = createDiscoverService({
    env: providerEnv,
    credentialsPath,
    credentials: credentials.discovery,
    http: options.http ?? refusingHttp(),
    now,
    projectDir: resolve(options.projectDir),
    library,
    libraryChanged: changed,
    changed: (data) => emit({ event: "discover.changed", data }),
    progress: (data) => emit({ event: "discover.progress", data }),
  });
  const citations = createCitationsService({
    projectDir: resolve(options.projectDir),
    library,
    http: options.http ?? refusingHttp(),
    now,
    env: providerEnv,
    credentialsPath,
    credentials: credentials.discovery,
    changed: (libraryId) => emit({ event: "discover.citations.changed", data: { libraryId } }),
  });

  const keywords = createKeywordsService({
    workspace: options.projectDir,
    now,
    concepts: () => discover.concepts({}),
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });

  // A library owns its vocabulary (ADR-0038): every vocabulary service works on a library of the path.
  const scopes = createLibraryScopes(() => library.scopes());

  // Late-bound: the provenance service lends its keyword list to the selection, which it reads back for `inProject`.
  const selection: { current?: ReturnType<typeof createKeywordSelectionService> } = {};
  const membership = () => {
    if (selection.current === undefined) throw new Error("the project selection is not ready");
    return selection.current.membership();
  };

  const keywordProvenance = createKeywordProvenanceService({
    scopes,
    now,
    sources: (params) => library.sources(params),
    changed: () => emit({ event: "keywords.changed", data: {} }),
    membership,
  });
  selection.current = createKeywordSelectionService({
    workspace: options.projectDir,
    scopes,
    now,
    forms: (libraryId) => keywordProvenance.forms(libraryId),
    ...(options.citationScanners === undefined ? {} : { scanners: options.citationScanners }),
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });
  const keywordSelection = selection.current;

  const vocabulary = createVocabularyService({
    scopes,
    sources: (params) => library.sources(params),
    now,
    changed: () => emit({ event: "vocabulary.changed", data: {} }),
    membership,
  });

  const vocabularyProposals = createVocabularyProposalsService({
    scopes,
    now,
    sources: (params) => library.sources(params),
    proposalsChanged: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
    vocabularyChanged: () => emit({ event: "vocabulary.changed", data: {} }),
  });

  const migration = createVocabularyMigrationService({
    workspace: options.projectDir,
    scopes,
    sources: (params) => library.sources(params),
    now,
    changed: () => emit({ event: "vocabulary.changed", data: {} }),
  });
  const taxonomy = createVocabularyTaxonomyService({
    scopes,
    now,
    sources: (params) => library.sources(params),
    changed: () => emit({ event: "taxonomy.changed", data: {} }),
    proposalsChanged: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
    membership,
  });

  // The one walk that finds notebooks, manuscripts and maps by file type (ADR-0067 d.5). Its result is kept while the
  // project watcher is active, and dropped by the changes reported below: the watcher's and the document service's.
  const scanner = createProjectScanner({
    projectDir: options.projectDir,
    live: () => files.watch === "active",
  });

  // The one place a change made through the document service is announced: `files.changed` with the new
  // revisions, and the typed event of each path's workspace (ADR-0060, Migration step 2).
  const documents = createDocumentService({
    projectDir: options.projectDir,
    changed: (paths, revisions) => {
      void scanner.changed(paths);
      emit({ event: "files.changed", data: { paths: [...paths], revisions: { ...revisions } } });
      for (const path of paths) {
        const revision = revisions[path] as string;
        const lower = path.toLowerCase();
        if (lower.endsWith(".tex")) emit({ event: "manuscript.changed", data: { path, revision } });
        else if (lower.endsWith(".canvas"))
          emit({ event: "map.changed", data: { path, revision } });
        else if (lower.endsWith(".ipynb"))
          emit({ event: "notebook.changed", data: { path, revision } });
      }
    },
  });

  const viewerSettings = createViewerSettings({ projectDir: options.projectDir, documents });

  // The Tectonic the application fetches with the person's confirmation: per computer, in the application's own folder.
  const tectonic = createTectonicTool({
    home: join(dataDir, "tools", "tectonic"),
    env,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
  });
  // The LTeX+ it fetches the same way, for the grammar and spelling of the manuscript editor (M8a).
  const ltex = createLtexTool({
    home: join(dataDir, "tools", "ltex-plus"),
    env,
    emit: (task) => emit({ event: "task.updated", data: { task } }),
  });
  // Grammar and spelling of the manuscripts (M8b): one LTeX+ process at most, started by the first check and stopped when idle.
  const grammarLanguage = (): string => {
    const { user, project } = settings.effective("project");
    const stored = project.values["manuscript.language"] ?? user.values["manuscript.language"];
    return isLtexLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  };
  const grammar = createLtexChecker({
    projectDir: options.projectDir,
    store: createGrammarStore({ projectDir: options.projectDir }),
    language: grammarLanguage,
    env,
    launch: async () => {
      const launcher = await ltex.launcher();
      return launcher === undefined ? undefined : { command: launcher, args: [] };
    },
  });
  const manuscript = createManuscriptService({
    managed: tectonic,
    documents,
    projectDir: options.projectDir,
    scanner,
    ...(options.proposalsRoot === undefined ? {} : { proposalsRoot: options.proposalsRoot }),
    now,
    env: options.env ?? process.env,
    storedEngine: () => {
      const { user, project } = settings.effective("project");
      const stored = project.values["manuscript.engine"] ?? user.values["manuscript.engine"];
      return stored === "pdflatex" || stored === "xelatex" || stored === "lualatex"
        ? stored
        : undefined;
    },
    citable: () => library.citable(),
    ledgerRoots: () => library.ledgerRoots(),
    changed: (path, revision) => emit({ event: "manuscript.changed", data: { path, revision } }),
  });

  const map = createMapService({
    documents,
    scanner,
    projectDir: options.projectDir,
    sourceExists: (qualifiedRef) => {
      try {
        library.source({ qualifiedRef });
        return true;
      } catch {
        return false;
      }
    },
    changed: (path, revision) => emit({ event: "map.changed", data: { path, revision } }),
  });

  // ADR-0053: the stored limits (project value, else user, else the default), read as each cell starts.
  const notebookLimits = (): { wallSeconds?: number; idleSeconds?: number } => {
    try {
      const { values } = settings.get({ scope: "project" });
      const wall = values["notebook.cellSeconds"]?.value;
      const idle = values["notebook.idleSeconds"]?.value;
      return {
        ...(typeof wall === "number" ? { wallSeconds: wall } : {}),
        ...(typeof idle === "number" ? { idleSeconds: idle } : {}),
      };
    } catch {
      return {};
    }
  };

  // The environments notebooks run in (ADR-0048): created by the person with pixi, in the app's data folder.
  // The pixi the application fetches with the person's confirmation, for who has none of their own.
  const pixi = createPixiTool({
    home: join(dataDir, "tools", "pixi"),
    env,
    emit: (task) => {
      emit({ event: "task.updated", data: { task } });
      if (task.state === "done") emit({ event: "environments.changed", data: {} });
    },
  });
  const environments = createEnvironments({
    dataDir,
    managedPixi: pixi.path,
    projectDir: options.projectDir,
    ...(options.environments ?? {}),
    changed: () => emit({ event: "environments.changed", data: {} }),
  });
  const environmentsStatus = async () => {
    const status = await environments.status();
    return { ...status, pixi: { ...status.pixi, ...pixi.release() } };
  };
  /** A notebook's kernel started, restarted or stopped (by itself, when nobody used it): the views ask again. */
  const kernelChanged = (path: string): void => {
    sessions.noteProcess(path);
    const console = consoleOf(path);
    if (console === undefined) return void emit({ event: "notebook.kernel", data: { path } });
    scripts.noteProcess(console);
    emit({ event: "console.kernel", data: { console } });
  };
  // The host's Python is a stop-gap for tests and development (ADR-0044 amendment): asked for with a fixed
  // interpreter in the options or KINQUIRIA_PYTHON_KERNEL=host. Otherwise the kernel runs in the default environment
  // and, with none, says so and does not fall back to the host.
  const hostPython =
    options.pythonKernel !== undefined &&
    (typeof options.pythonKernel.python === "string" || env.KINQUIRIA_PYTHON_KERNEL === "host");
  const hosted:
    | {
        readonly kernels?: KernelHost;
        readonly reason?: string;
        readonly version?: string;
        readonly gate?: () => KernelGate;
      }
    | undefined =
    options.pythonKernel === undefined || options.kernel !== undefined
      ? undefined
      : hostPython
        ? (() => {
            const availability = pythonKernelAvailability({
              ...(typeof options.pythonKernel.python === "string"
                ? { python: options.pythonKernel.python }
                : {}),
            });
            if (!availability.ok)
              return { reason: availability.reason ?? "the local Python kernel is unavailable" };
            return {
              ...(availability.version === undefined ? {} : { version: availability.version }),
              kernels: createPythonKernelHost({
                ...options.pythonKernel,
                cwd: options.projectDir,
                limits: () => notebookLimits(),
                onProcess: kernelChanged,
              }),
            };
          })()
        : {
            kernels: createPythonKernelHost({
              ...options.pythonKernel,
              python: () => environments.defaultEnvironment()?.python,
              cwd: options.projectDir,
              limits: () => notebookLimits(),
              onProcess: kernelChanged,
            }),
            gate: (): KernelGate => {
              const chosen = environments.defaultEnvironment();
              if (chosen === undefined)
                return {
                  reason: "no environment: create one to run this notebook",
                  needsEnvironment: true,
                };
              return {
                description: {
                  environment: chosen.name,
                  ...(chosen.pythonVersion === undefined ? {} : { python: chosen.pythonVersion }),
                  ...(chosen.lockDigest === undefined ? {} : { lockfile: chosen.lockDigest }),
                  // ADR-0042 amendment: the environment is the boundary and no OS sandbox is applied.
                  sandboxed: false,
                },
              };
            },
          };

  // The kernels of the notebooks and of the consoles of scripts (ADR-0073 decision 5).
  const sessions = createKernelSessions({
    ...(options.kernel === undefined ? {} : { kernel: options.kernel }),
    ...(hosted?.kernels === undefined ? {} : { kernels: hosted.kernels }),
    ...(hosted?.reason === undefined ? {} : { kernelUnavailableReason: hosted.reason }),
    ...(hosted?.gate === undefined ? {} : { kernelGate: hosted.gate }),
    ...(hosted?.kernels === undefined || hosted.gate !== undefined
      ? {}
      : {
          // ADR-0044 decision 6: the local kernel uses the host's Python and is not sandboxed.
          kernelDescription: {
            ...(hosted.version === undefined ? {} : { python: hosted.version }),
            environment: "host toolchain only",
            sandboxed: false,
          },
        }),
    ...(hosted?.kernels === undefined ? {} : { idleSeconds: () => notebookLimits().idleSeconds }),
  });

  const notebook = createNotebookService({
    documents,
    scanner,
    projectDir: options.projectDir,
    ...(options.now === undefined ? {} : { now: options.now }),
    sessions,
    changed: (path, revision) => emit({ event: "notebook.changed", data: { path, revision } }),
    output: (runId, cellId, output) =>
      emit({ event: "notebook.output", data: { runId, cellId, output } }),
    clear: (runId, cellId, wait) =>
      emit({ event: "notebook.output.clear", data: { runId, cellId, wait } }),
    inputRequested: (runId, cellId, prompt, password) =>
      emit({ event: "notebook.input.request", data: { runId, cellId, prompt, password } }),
    done: (runId, status, report) =>
      emit({
        event: "notebook.run.done",
        data: {
          runId,
          status,
          ...(report === undefined
            ? {}
            : {
                ...(report.executionCount === undefined
                  ? {}
                  : { executionCount: report.executionCount }),
                usage: {
                  wallSeconds: report.wallSeconds,
                  cpuSeconds: report.cpuSeconds,
                  peakRssKb: report.peakRssKb,
                },
                ...(report.files === undefined ? {} : { files: report.files }),
              }),
        },
      }),
  });

  const scripts = createScriptsService({
    projectDir: options.projectDir,
    documents,
    scanner,
    sessions,
    ...(options.now === undefined ? {} : { now: options.now }),
    entry: (entry) => emit({ event: "console.entry", data: { entry } }),
    output: (console, id, output) =>
      emit({ event: "console.output", data: { console, id, output } }),
    clear: (console, id, wait) =>
      emit({ event: "console.output.clear", data: { console, id, wait } }),
    cleared: (console) => emit({ event: "console.cleared", data: { console } }),
  });

  const notebookPermissions = createNotebookPermissions({
    configDir,
    projectDir: options.projectDir,
    now,
  });

  const files = createFilesService({
    projectDir: options.projectDir,
    ...(options.watch === undefined ? {} : { watch: options.watch }),
    ...(options.watchFn === undefined ? {} : { watchFn: options.watchFn }),
    changed: (paths) => {
      emit({ event: "files.changed", data: { paths } });
      void scanner.changed(paths);
      void manuscript.noteChanged(paths);
      void map.noteChanged(paths);
      void notebook.noteChanged(paths);
    },
  });

  const reader = createReaderService({
    projectDir: options.projectDir,
    target: (libraryId) => library.importTarget(libraryId),
    title: (qualifiedRef) => {
      try {
        const title = library.source({ qualifiedRef }).metadata.title;
        return title === "" ? undefined : title;
      } catch {
        return undefined;
      }
    },
  });
  const notes = createNotesService({
    projectDir: options.projectDir,
    now,
    documents,
    mapFiles: () => map.filesNamed(),
    sourceName: (qualifiedRef) => {
      try {
        const { authors, year, title } = library.source({ qualifiedRef }).metadata;
        const first = authors[0]?.trim() ?? "";
        const family = first.includes(",") ? first.split(",")[0] : first.split(/\s+/).at(-1);
        return family && year !== undefined ? `${family} ${year}` : title;
      } catch {
        return undefined;
      }
    },
  });
  const noteTags = createNoteTagsService({
    projectDir: options.projectDir,
    selection: () => keywordSelection.list({}),
    themes: () =>
      scopes.all().flatMap((scope) => {
        // A theme includes a keyword by its normal form or a preferred term by its id.
        const terms = new Map(listConcepts(scope.root).map((c) => [c.id, c.preferredLabel]));
        return currentThemes(scope.root)
          .filter((theme) => !theme.reserved)
          .map(({ id, label, includes }) => ({
            id,
            label,
            includes: includes.map((entry) => terms.get(entry) ?? entry),
          }));
      }),
  });
  const ledger = createLedgerService({
    roots: () => library.ledgerRoots(),
    changed: () => emit({ event: "ledger.changed", data: {} }),
    ...(options.watch === undefined ? {} : { watch: options.watch }),
    ...(options.watchFn === undefined ? {} : { watchFn: options.watchFn }),
  });
  const annotations = createAnnotationsService({
    projectDir: options.projectDir,
    now,
    changed: () => emit({ event: "annotations.changed", data: {} }),
    assertUnused: (path) => notes.assertUnused(path),
  });

  const agent = createAgentService({
    sessionRun: discover.sessionRun,
    sources:
      options.groundedSources ??
      createGroundedSources({ projectDir: options.projectDir, scopes: () => library.scopes() }),
    ...(options.keepSessions ? { sessionsDir: layoutPath(options.projectDir, "sessions") } : {}),
    agent:
      options.agent ??
      configuredAgent({
        providers,
        routing,
        credentials,
        subscriptionsPath: join(dirname(credentialsPath), "subscriptions.json"),
        plugins: plugins.paths,
        projectDir: options.projectDir,
        // The agent's own Pi environment is configuration.
        dataDir: configDir,
        notebookPort: createNotebookPort(notebook),
        scriptPort: createScriptPort(scripts, documents, sessions.info),
        notebookPermissions,
      }),
    now,
    emit,
  });
  const references = createReferencesService({
    projectDir: options.projectDir,
    now,
    transcript: async (sessionId) => (await agent.transcript({ sessionId })).items,
    notebook: (params) => notebook.makeNote(params),
    console: (params) => scripts.makeNote(params),
    pdf: async (params) => (await annotations.create(params)).annotation,
  });

  const keywordVariants = createKeywordVariantsService({
    workspace: options.projectDir,
    sources: (params) => library.sources(params),
    scopes,
    ready() {
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
    },
    async start({ text, shown, work }) {
      const created = await agent.create({ kind: "research", work });
      variantTasks.add(created.sessionId);
      agent.prompt({ sessionId: created.sessionId, text, shown });
      return created.sessionId;
    },
  });

  const keywordInference = createKeywordInferenceService({
    workspace: options.projectDir,
    scopes,
    now,
    keywords: (scope) =>
      keywordProvenance.provenance({ libraryId: scope.id }).keywords.map((row) => ({
        label: row.forms[0]?.label ?? row.normalForm,
        sources: row.documentCount,
      })),
    ready() {
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
    },
    async start({ text, shown, work }) {
      const created = await agent.create({ kind: "research", work });
      variantTasks.add(created.sessionId);
      agent.prompt({ sessionId: created.sessionId, text, shown });
      return created.sessionId;
    },
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });

  const themeProposals = createThemeProposalsService({
    workspace: options.projectDir,
    scopes,
    now,
    keywords: (scope) =>
      keywordProvenance.provenance({ libraryId: scope.id }).keywords.map((row) => ({
        label: row.forms[0]?.label ?? row.normalForm,
        sources: row.documentCount,
      })),
    ready() {
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
    },
    async start({ text, shown, work }) {
      const created = await agent.create({ kind: "research", work });
      variantTasks.add(created.sessionId);
      agent.prompt({ sessionId: created.sessionId, text, shown });
      return created.sessionId;
    },
    changed: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
  });

  type Table = {
    [M in Exclude<keyof Methods, keyof typeof PROJECT_METHODS>]: (
      params: Methods[M]["params"],
    ) => unknown;
  };
  const prepare = createProjectPreparation({
    projectDir: resolve(options.projectDir),
    emit,
    revision: () => projectRevision,
    read: async (method, params) =>
      (await (table[method as keyof Table] as Handler)(params as never)) as never,
  });
  const table: Table = {
    "project.prepare": () => prepare(),
    "keywords.project.list": () => keywords.list(),
    "keywords.project.add": (params) => keywords.add(params),
    "keywords.recognise": (params) => keywords.recognise(params),
    "keywords.provenance": (params) => keywordProvenance.provenance(params),
    "keywords.selection.list": (params) => keywordSelection.list(params),
    "keywords.selection.add": (params) => keywordSelection.add(params),
    "keywords.selection.remove": (params) => keywordSelection.remove(params),
    "keywords.documents": (params) => keywordProvenance.documents(params),
    "keywords.manual.check": (params) => keywordProvenance.check(params),
    "keywords.manual.create": (params) => keywordProvenance.create(params),
    "keywords.variants.ask": (params) => keywordVariants.ask(params),
    "keywords.infer.ask": (params) => keywordInference.inferAsk(params),
    "keywords.infer.list": (params) => keywordInference.inferList(params),
    "keywords.infer.decide": (params) => keywordInference.inferDecide(params),
    "keywords.groupings.ask": (params) => keywordInference.groupingsAsk(params),
    "vocabulary.concepts.list": (params) => vocabulary.list(params),
    "vocabulary.concept.bind": (params) => vocabulary.bind(params),
    "vocabulary.concept.unbind": (params) => vocabulary.unbind(params),
    "vocabulary.concept.rename": (params) => vocabulary.rename(params),
    "vocabulary.migration.plan": () => migration.plan(),
    "vocabulary.migration.run": () => migration.run(),
    "vocabulary.migration.cleanup": (params) => migration.cleanup(params),
    "vocabulary.proposals.list": (params) => vocabularyProposals.list(params),
    "vocabulary.proposals.generate": (params) => vocabularyProposals.generate(params),
    "vocabulary.proposal.accept": (params) => vocabularyProposals.accept(params),
    "vocabulary.proposal.reject": (params) => vocabularyProposals.reject(params),
    "vocabulary.proposal.split": (params) => vocabularyProposals.split(params),
    "taxonomy.themes.ask": (params) => themeProposals.ask(params),
    "taxonomy.themes.list": (params) => themeProposals.list(params),
    "taxonomy.themes.reject": (params) => themeProposals.reject(params),
    "taxonomy.get": (params) => taxonomy.get(params),
    "taxonomy.theme.save": (params) => taxonomy.saveTheme(params),
    "taxonomy.theme.move": (params) => taxonomy.moveTheme(params),
    "taxonomy.theme.delete.preview": (params) => taxonomy.previewDelete(params),
    "taxonomy.theme.delete": (params) => taxonomy.deleteTheme(params),
    "taxonomy.assign.run": (params) => taxonomy.run(params),
    "taxonomy.assign.confirm": (params) => taxonomy.confirm(params),
    "taxonomy.assign.add": (params) => taxonomy.add(params),
    "taxonomy.assign.override": (params) => taxonomy.override(params),
    "taxonomy.theme.assignments": (params) => taxonomy.assignments(params),
    "settings.get": (params) => settings.get(params),
    "settings.set": (params) => {
      const done = settings.set(params);
      if (params.key === "manuscript.language") grammar.configurationChanged();
      return done;
    },
    "routing.get": (params) => routing.get(params),
    "routing.set": (params) => routing.set(params),
    "providers.list": () => providers.list(),
    "providers.connect": (params) => providers.connect(params),
    "providers.edit": (params) => providers.edit(params),
    "providers.disconnect": (params) => providers.disconnect(params),
    "plugins.list": () => plugins.list(),
    "plugins.detect": () => plugins.detect(),
    "plugins.search": (params) => plugins.search(params),
    "plugins.install": async (params) => {
      const before = new Set(catalog().map((c) => c.id));
      const result = await plugins.install(params);
      // A plugin whose provider is already signed in on this machine (Claude Code's login, say) was
      // installed to be used: connect it now, and read its models, instead of waiting for another press.
      for (const entry of plugins.entries())
        if (entry.ambient && !before.has(entry.id)) await providers.signIn({ id: entry.id });
      return result;
    },
    "plugins.add": (params) => plugins.add(params),
    "plugins.remove": (params) => plugins.remove(params),
    "providers.signIn": (params) => providers.signIn(params),
    "providers.test": (params) => providers.test(params),
    "providers.refreshModels": (params) => providers.refreshModels(params),
    "sources.credentials.list": () => credentials.list(),
    "sources.credentials.set": (params) => credentials.sourceSet(params),
    "sources.credentials.clear": (params) => credentials.sourceClear(params),
    "settings.tools": () => ({
      status: "not_available",
      reason: "Tool inventory and disk use are not yet available; no toolchain inventory exists.",
    }),
    "settings.index": () => library.indexStatus(),
    "settings.index.rebuild": () => library.indexRebuild(),
    "settings.index.embed": (params) => embeddings.start(params),
    "settings.index.embed.cancel": (params) => embeddings.cancel(params),
    "settings.index.model.download": () => embeddings.download(),
    "app.info": (): AppInfo => ({
      protocol: PROTOCOL_VERSION,
      projectName: basename(options.projectDir),
      serverPid: process.pid,
      ...(files.watch === "unavailable" ? { watch: "unavailable" as const } : {}),
    }),
    "app.ping": () => {
      emit({ event: "app.pinged", data: { at: now().toISOString() } });
      return { pong: true };
    },
    "project.bibliometrics": (params) => library.projectBibliometrics(params),
    "project.bibliometrics.works": (params) => library.projectBibliometricWorks(params),
    "project.network": (params) => library.projectNetwork(params),
    "project.network.vosviewer": (params) => library.projectNetworkVOSviewer(params),
    "library.bibliometrics": (params) => library.bibliometrics(params),
    "library.bibliometrics.works": (params) => library.bibliometricWorks(params),
    "library.network": (params) => library.network(params),
    "library.libraries": () => library.libraries(),
    // Reading the ledgers costs a pass over them: only a request that says it wants the claims pays it.
    "library.sources": async (params) =>
      library.sources(
        params,
        params.includeClaims === true || params.usedInClaim === true || params.sort?.by === "claims"
          ? new Map(
              [...(await ledger.claimsByReference(library.ledgers()))].map(([ref, claims]) => [
                ref,
                claims.length,
              ]),
            )
          : undefined,
      ),
    "library.reference.find": (params) => library.referenceFind(params),
    "library.reference.add": (params) => library.referenceAdd(params),
    "library.source.uses": async ({ qualifiedRef }) => {
      library.source({ qualifiedRef });
      const [claims, maps, manuscripts] = await Promise.all([
        ledger.claimsOn(library.ledgers(), qualifiedRef),
        mapsNaming(options.projectDir, scanner, qualifiedRef),
        manuscriptsCiting(
          options.projectDir,
          scanner,
          library.citable().keys,
          (ref) => ref === qualifiedRef,
        ),
      ]);
      return { claims, maps, manuscripts };
    },
    "library.source.citation": ({ qualifiedRef }) => {
      const { metadata } = library.source({ qualifiedRef });
      const { keys, where } = library.citable();
      const place = where.get(qualifiedRef);
      const key = keys[qualifiedRef]?.key;
      if (place === undefined || key === undefined)
        throw new MethodError("not_found", `${qualifiedRef} is not in a library of this project`);
      return {
        key,
        text: apaText(metadata),
        bibtex: bibtexOf(place.libraryRoot, place.sourceId, key),
      };
    },
    "library.source": (params) => library.source(params),
    "library.source.edit": (params) => library.sourceEdit(params),
    "library.source.history": (params) => library.sourceHistory(params),
    "library.source.exclude": (params) => library.sourceExclude(params),
    "library.source.delete": (params) => library.sourceDelete(params),
    "library.path.save": (params) => library.savePath(params),
    "library.create": (params) => library.create(params),
    "library.register": (params) => library.register(params),
    "library.inspect": (params) => library.inspect(params),
    "library.uses": async ({ libraryId }) => {
      const claims = await ledger.claimsByReference(
        library.ledgers().filter(({ id }) => id === libraryId),
      );
      const citing = await manuscriptsCiting(
        options.projectDir,
        scanner,
        library.citable().keys,
        (ref) => ref.startsWith(`${libraryId}:`),
      );
      return { claims: new Set([...claims.values()].flat()).size, manuscripts: citing.length };
    },
    "library.unregister": (params) => library.unregister(params),
    "library.rename": (params) => library.rename(params),
    "library.copy": (params) => library.copy(params),
    "import.folder.candidates": (params) => folderImport.candidates(params),
    "import.folder.pick": (params) => folderImport.pick(params),
    "import.folder.keepAsNew": (params) => folderImport.keepAsNew(params),
    "import.folder.identify": (params) => folderImport.identify(params),
    "library.retrieve": (params) => library.retrieve(params),
    "library.importFile": (params) => library.importFile(params),
    "imports.list": () => library.importsList(),
    "imports.update": (params) => library.importsUpdate(params),
    "imports.lookupDoi": (params) => library.importsLookupDoi(params),
    "imports.promote": (params) => library.importsPromote(params),
    "imports.discard": (params) => library.importsDiscard(params),
    "library.fullText": (params) => fullText.get(params),
    "discover.parse": (params) => discover.parse(params),
    "discover.providers": () => discover.providers(),
    "discover.search": (params) => discover.search(params),
    "discover.cancel": (params) => discover.cancel(params),
    "discover.runs": () => discover.runs(),
    "discover.run": (params) => discover.run(params),
    "discover.judge": (params) => discover.judge(params),
    "discover.import": (params) => discover.import(params),
    "discover.expand": (params) => discover.expand(params),
    "discover.expansions": () => discover.expansions(),
    "discover.expansion": (params) => discover.expansion(params),
    "discover.accept": (params) => discover.accept(params),
    "discover.citations": (params) => citations.read(params),
    "discover.citations.refresh": (params) => citations.refresh(params),
    "discover.saved.list": () => discover.savedList(),
    "discover.saved.save": (params) => discover.savedSave(params),
    "discover.saved.remove": (params) => discover.savedRemove(params),
    "discover.saved.run": (params) => discover.savedRun(params, discover.search),
    "discover.session": (params) => discover.session(params),
    "discover.concepts": (params) => discover.concepts(params),
    "discover.ask": async (params) => {
      validateYears(params);
      if (params.screenLimit !== undefined && (params.screenLimit < 0 || params.screenLimit > 5000))
        throw new InvalidParams("screenLimit must be from 0 to 5000");
      const constraints = askConstraints(params);
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
      const created = await agent.create({ kind: "literature" });
      // What the person asked, kept for the session so the tools enforce it. The id is a label, not authorization.
      if (constraints !== undefined)
        writeSessionConstraints(resolve(options.projectDir), created.sessionId, constraints);
      agent.prompt({
        sessionId: created.sessionId,
        text: buildAskPrompt(resolve(options.projectDir), params, created.sessionId),
        // The conversation shows the question, not our instructions to the agent.
        shown: params.question,
      });
      return created;
    },
    "discover.reassess": async (params) => {
      validateKeys([params.key]);
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
      const created = await agent.create({ kind: "literature" });
      agent.prompt({
        sessionId: created.sessionId,
        text: buildReassessPrompt(resolve(options.projectDir), params),
        shown: `Assess again with its abstract: ${params.key}`,
      });
      return created;
    },
    "discover.screenExpansion": async (params) => {
      if (!/^E-\d{4,}$/.test(params.expansionId))
        throw new MethodError("invalid_params", "That is not an expansion id.");
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
      const created = await agent.create({ kind: "literature" });
      agent.prompt({
        sessionId: created.sessionId,
        text: buildScreenExpansionPrompt(resolve(options.projectDir), params),
        shown: `Screen the candidates of ${params.expansionId}`,
      });
      return created;
    },
    "import.folder.preview": (params) => imports.preview(params),
    "import.folder.start": (params) => imports.start(params),
    "import.folder.cancel": (params) => imports.cancel(params),
    "files.tree": (params) => files.tree(params),
    "files.find": (params) => files.find(params),
    "files.search": (params) => files.search(params),
    "files.read": (params) => files.read(params),
    "files.read2": (params) => documents.read(params),
    "files.rows": (params) => documents.rows(params),
    "files.copy": (params) => documents.copy(params),
    "files.write": (params) => documents.write(params),
    "files.create": (params) => documents.create(params),
    "files.mkdir": (params) => documents.mkdir(params),
    "files.rename": (params) => documents.rename(params),
    "files.delete": (params) => documents.delete(params),
    "project.viewers.set": (params) => domainAsync(() => viewerSettings.set(params)),
    "reader.open": (params) => reader.open(params),
    "reader.read": (params) => reader.read(params),
    "reader.objects": (params) => reader.objects(params),
    "notes.list": () => domainAsync(() => notes.list()),
    "notes.read": (params) => domainAsync(() => notes.read(params.path)),
    "notes.write": (params) => domainAsync(() => notes.write(params)),
    "notes.create": (params) => domainAsync(() => notes.create(params)),
    "notes.rename": (params) => domainAsync(() => notes.rename(params)),
    "notes.tag": (params) => domainAsync(() => notes.tag(params)),
    "notes.delete": (params) => domainAsync(() => notes.delete(params.path)),
    "notes.tagSuggestions": () => noteTags.suggestions(),
    "ledger.claims": () => domainAsync(() => ledger.claims()),
    "ledger.claim": (params) => domainAsync(() => ledger.claim(params.id)),
    "annotations.list": (params) => annotations.list(params),
    "annotations.update": (params) => annotations.update(params),
    "annotations.delete": (params) => annotations.delete(params),
    "manuscript.list": () => manuscript.list(),
    "manuscript.read": (params) => manuscript.read(params),
    "manuscript.save": (params) => manuscript.save(params),
    "manuscript.proposals": (params) => manuscript.proposals(params),
    "manuscript.decide": (params) => manuscript.decide(params),
    "manuscript.undoDecision": (params) => manuscript.undoDecision(params),
    "manuscript.build": (params) => manuscript.build(params),
    "manuscript.references": (params) => manuscript.references(params),
    "manuscript.definitions": (params) => manuscript.definitions(params),
    "manuscript.structure": (params) => manuscript.structure(params),
    "manuscript.toolchain": (params) => manuscript.toolchain(params),
    "manuscript.tectonic.download": (params) => tectonic.download(params),
    "manuscript.tectonic.cancel": (params) => tectonic.cancel(params),
    "manuscript.tectonic.clearCache": () => tectonic.clearCache(),
    "manuscript.tectonic.remove": async () => {
      await tectonic.remove();
      return {};
    },
    "manuscript.ltex.status": () => ltex.status(),
    "manuscript.ltex.download": (params) => ltex.download(params),
    "manuscript.ltex.cancel": (params) => ltex.cancel(params),
    "manuscript.ltex.remove": async () => {
      await grammar.stop();
      await ltex.remove();
      return {};
    },
    "manuscript.grammar.check": (params) => grammar.check(params),
    "manuscript.grammar.addWord": (params) => grammar.addWord(params.word),
    "manuscript.grammar.ignoreRule": (params) => grammar.ignoreRule(params.rule),
    "map.list": () => map.list(),
    "map.read": (params) => map.read(params),
    "map.save": (params) => map.save(params),
    "map.create": (params) => map.create(params),
    "map.rename": (params) => map.rename(params),
    "map.delete": (params) => map.delete(params.path),
    "notebook.list": () => notebook.list(),
    "notebook.read": (params) => notebook.read(params),
    "notebook.save": (params) => notebook.save(params),
    "notebook.create": () => notebook.create(),
    "notebook.run": (params) => notebook.run(params),
    "notebook.cancel": (params) => notebook.cancel(params),
    "notebook.input": (params) => notebook.input(params),
    "notebook.restart": (params) => notebook.restart(params),
    "notebook.shutdown": (params) => notebook.shutdown(params),
    "notebook.help": (params) => notebook.help(params),
    "notebook.complete": (params) => notebook.complete(params),
    "notebook.variables": (params) => notebook.variables(params),
    "notebook.variable": (params) => notebook.variable(params),
    "notebook.keepOutput": (params) => notebook.keepOutput(params),
    "notebook.artifacts": (params) => notebook.artifacts(params),
    "references.create": (params) => references.create(params),
    "environments.status": () => domainAsync(async () => await environmentsStatus()),
    "environments.check": () =>
      domainAsync(async () => {
        await environments.locatePixi(true);
        return await environmentsStatus();
      }),
    "environments.pixi.download": (params) => pixi.download(params),
    "environments.pixi.cancel": (params) => pixi.cancel(params),
    "environments.pixi.remove": () =>
      domainAsync(async () => {
        if (environments.busy())
          throw new MethodError(
            "rejected",
            "An environment is being made with pixi. Remove it when that has ended.",
          );
        await pixi.remove();
        await environments.locatePixi(true);
        emit({ event: "environments.changed", data: {} });
        return await environmentsStatus();
      }),
    "environments.create": (params) =>
      domainAsync(async () => {
        await environments.create({
          name: params.name,
          packages: params.packages,
          makeDefault: params.makeDefault ?? true,
        });
        return await environmentsStatus();
      }),
    "environments.search": (params) =>
      domainAsync(async () =>
        environments.search({
          query: params.query,
          ...(params.name === undefined ? {} : { name: params.name }),
        }),
      ),
    "environments.add": (params) =>
      domainAsync(async () => {
        await environments.add({ name: params.name, packages: params.packages });
        return await environmentsStatus();
      }),
    "environments.setDefault": (params) =>
      domainAsync(async () => {
        await environments.setDefault(params.name);
        return await environmentsStatus();
      }),
    "environments.cancel": () => ({ cancelled: environments.cancel() }),
    "environments.manifest": (params) =>
      domainAsync(async () => ({ text: await environments.manifest(params.name) })),
    "environments.packages": (params) =>
      domainAsync(async () => ({ packages: await environments.packages(params.name) })),
    "scripts.list": () => scripts.list(),
    "scripts.create": () => scripts.create(),
    "scripts.asNotebook": ({ path }) => scripts.asNotebook(path),
    "scripts.read": ({ path }) => scripts.read(path),
    "scripts.configure": (params) => scripts.configure(params),
    "scripts.run": (params) => scripts.run(params),
    "scripts.runs": ({ path }) => scripts.runs(path),
    "console.create": () => scripts.console.create(),
    "console.read": (params) => scripts.console.read(params.console),
    "console.run": (params) => scripts.console.run(params.console, params.source),
    "console.clear": (params) => scripts.console.clear(params.console),
    "console.cancel": (params) => notebook.cancel(params),
    "console.input": (params) => notebook.input(params),
    "console.restart": (params) => scripts.console.restart(params.console),
    "console.shutdown": (params) => scripts.console.shutdown(params.console),
    "console.complete": (params) =>
      scripts.console.complete(params.console, params.source, params.cursor),
    "console.help": (params) => scripts.console.help(params.console, params.source, params.cursor),
    "console.variables": (params) => scripts.console.variables(params.console),
    "console.variable": (params) => scripts.console.variable(params.console, params.name),
    "console.keepOutput": (params) => scripts.console.keepOutput(params),
    "notebook.permissions.list": () => ({ permissions: notebookPermissions.list() }),
    "notebook.permissions.forget": (params) => notebookPermissions.forget(params),
    "notebook.permissions.grant": () => ({
      granted: notebookPermissions.grant("restart", "everywhere", ""),
    }),
    "tasks.list": () => ({
      tasks: [
        ...imports.list().tasks,
        ...fullText.list(),
        ...enrichment.list(),
        ...embeddings.list(),
        ...tectonic.list(),
        ...ltex.list(),
        ...pixi.list(),
      ],
    }),
    "library.attachFile": (params) => fullText.attachFile(params),
    "library.fullTexts.preview": (params) => fullText.preview(params),
    "library.fullTexts.start": (params) => fullText.start(params),
    "library.fullTexts.cancel": (params) => fullText.cancel(params),
    "library.fullTexts.skipSite": (params) => fullText.skipSite(params),
    "library.enrich": (params) => enrichment.get(params),
    "library.enrichments.preview": (params) => enrichment.preview(params),
    "library.enrichments.start": (params) => enrichment.start(params),
    "library.enrichments.cancel": (params) => enrichment.cancel(params),
    "agent.status": () => agent.status(),
    "agent.sessions": () => agent.sessions(),
    "agent.session.create": (params) => agent.create(params),
    "agent.session.setScope": (params) => agent.setScope(params),
    "agent.prompt": (params) => agent.prompt(params),
    "agent.abort": (params) => agent.abort(params),
    "agent.dialog.answer": (params) => agent.answer(params),
    "agent.transcript": (params) => agent.transcript(params),
  };
  const handlers: Record<string, Handler> = table as unknown as Record<string, Handler>;
  // At start, catch up on libraries whose vectors are behind (nothing happens without the model).
  embeddings.scheduleAll();

  return {
    async handle(raw) {
      const parsed = parseRequest(raw);
      if (!parsed.ok) return fail(parsed.id, "invalid_request", parsed.message);
      const { id, method, params } = parsed.request;
      if (closed) return fail(id, "closed", "server is closed");
      const handler = Object.hasOwn(handlers, method) ? handlers[method] : undefined;
      if (!handler) return fail(id, "unknown_method", `unknown method: ${method}`);
      try {
        const problems = validateParams(method, params);
        if (problems.length > 0) throw new InvalidParams(problems.join("; "));
        return { id, ok: true, result: await handler(params as never) };
      } catch (error) {
        if (error instanceof InvalidParams) return fail(id, "invalid_params", error.message);
        if (error instanceof MethodError) return fail(id, error.code, error.message, error.data);
        // Never echo the thrown message or stack: it can carry paths and secrets.
        return fail(id, "internal", "internal error");
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async close() {
      closed = true;
      // Runs are aborted first, then the kernels they ran on are stopped.
      notebook.close();
      ledger.close();
      await files.close();
      await reader.close();
      await imports.close();
      await fullText.close();
      await enrichment.close();
      await embeddings.close();
      await tectonic.close();
      await pixi.close();
      await grammar.close();
      await ltex.close();
      await agent.close();
      listeners.clear();
    },
  };
}

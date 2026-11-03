import type { watch } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { HttpClient } from "@kinquiria/discovery";
import type { CatalogEntry } from "@kinquiria/driver/catalog";
import type { BrowserSession } from "@kinquiria/harness";
import { appHome, LIBRARY_REGISTRY_ENV } from "@kinquiria/harness";
import { type AgentOptions, configuredAgent, createAgentService } from "./agent.js";
import { createCredentialsStore } from "./credentials.js";
import { createDiscoverService, refusingHttp } from "./discover.js";
import { buildAskPrompt } from "./discover-ask.js";
import { validateYears } from "./discover-state.js";
import {
  createEmbeddingTasks,
  type EmbeddingSupport,
  transformersSupport,
} from "./embedding-tasks.js";
import { type ErrorData, InvalidParams, MethodError } from "./errors.js";
import { createFilesService } from "./files.js";
import { createFullTextService } from "./fulltext.js";
import { createImportTasks } from "./import-tasks.js";
import { createKeywordsService } from "./keywords.js";
import {
  createPythonKernelHost,
  type PythonKernelRequest,
  pythonKernelAvailability,
} from "./kernel.js";
import { createLibraryService } from "./library-service.js";
import { createManuscriptService } from "./manuscript.js";
import { createMapService } from "./map.js";
import type { PROJECT_METHODS } from "./methods/project.js";
import { ENDPOINT_PROVIDERS } from "./methods.js";
import { createNotebookService, type Kernel, type KernelHost } from "./notebook.js";
import { createNotebookPort } from "./notebook-port.js";
import { driverPackagePort } from "./package-port.js";
import { createPluginsService, type PackagePort } from "./plugins.js";
import { createDescriptorKeeper } from "./project-descriptor.js";
import { createProjectPreparation } from "./project-preparation.js";
import {
  type AppInfo,
import { createNotebookPermissions } from "./notebook-permissions.js";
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
import { createRoutingService } from "./routing.js";
import { createSettingsStore } from "./settings.js";
import { createVocabularyService } from "./vocabulary.js";
import { createVocabularyMigrationService } from "./vocabulary-migration.js";
import { createVocabularyProposalsService } from "./vocabulary-proposals.js";
import { createVocabularyTaxonomyService } from "./vocabulary-taxonomy.js";

export interface WorkbenchServerOptions {
  projectDir: string;
  now?: () => Date;
  /** The library registry file; the Electron main passes `<userData>/libraries.json`. */
  registry?: string;
  /** User-level app data directory. Default: directory containing --registry. */
  dataDir?: string;
  /** Keep agent conversations under `<project>/.workbench/sessions` so they survive a restart. The app sets it. */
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
  /** Runs notebook cells. Absent in this build: a run then answers `kernel_unavailable` (ADR-0013 decisions 10, 12). */
  kernel?: Kernel;
  /**
   * Hosts a local Python kernel for notebook cells (ADR-0044). Opt-in: absent means a run answers
   * `kernel_unavailable`. The kernel is not sandboxed; when the interpreter is missing the reason says so.
   */
  pythonKernel?: PythonKernelRequest;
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
  const now = options.now ?? (() => new Date());
  const listeners = new Set<(event: WorkbenchEvent) => void>();
  let closed = false;
  let projectRevision = 0;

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
  };

  const env = options.env ?? process.env;
  const dataDir = options.dataDir ?? (options.registry ? dirname(options.registry) : appHome(env));
  const registryPath = options.registry ?? join(options.projectDir, ".workbench", "libraries.json");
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
    defaultLibraryRoot: options.defaultLibraryRoot ?? join(options.projectDir, "library"),
    libraryHome: join(dataDir, "libraries"),
    now,
    changed,
    embedding: embeddingSupport,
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
  });

  const credentialsPath =
    options.credentialsPath ??
    env.KINQUIRIA_CREDENTIALS ??
    join(dataDir, "secrets", "credentials.json");
  const baseCatalog = options.catalog ?? defaultCatalog;
  const plugins = createPluginsService({
    port: options.packages ?? driverPackagePort(dataDir),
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
  const settings = createSettingsStore({ dataDir, projectDir: options.projectDir });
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
    path: join(dataDir, "providers.json"),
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
  });

  const keywords = createKeywordsService({
    workspace: options.projectDir,
    now,
    concepts: () => discover.concepts({}),
    changed: () => emit({ event: "keywords.changed", data: {} }),
  });

  const vocabulary = createVocabularyService({
    workspace: options.projectDir,
    now,
    changed: () => emit({ event: "vocabulary.changed", data: {} }),
  });

  const vocabularyProposals = createVocabularyProposalsService({
    workspace: options.projectDir,
    now,
    sources: (params) => library.sources(params),
    proposalsChanged: () => emit({ event: "vocabulary.proposals.changed", data: {} }),
    vocabularyChanged: () => emit({ event: "vocabulary.changed", data: {} }),
  });

  const migration = createVocabularyMigrationService({
    workspace: options.projectDir,
    now,
    libraries: library.searchTargets,
    changed: () => emit({ event: "vocabulary.changed", data: {} }),
  });
  const taxonomy = createVocabularyTaxonomyService({
    workspace: options.projectDir,
    now,
    sources: (params) => library.sources(params),
    changed: () => emit({ event: "taxonomy.changed", data: {} }),
  });

  const manuscript = createManuscriptService({
    projectDir: options.projectDir,
    ...(options.proposalsRoot === undefined ? {} : { proposalsRoot: options.proposalsRoot }),
    now,
    changed: (path, revision) => emit({ event: "manuscript.changed", data: { path, revision } }),
  });

  const map = createMapService({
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

  const hosted: { readonly kernels?: KernelHost; readonly reason?: string } | undefined =
    options.pythonKernel === undefined || options.kernel !== undefined
      ? undefined
      : (() => {
          const availability = pythonKernelAvailability(options.pythonKernel);
          if (!availability.ok)
            return { reason: availability.reason ?? "the local Python kernel is unavailable" };
          return {
            kernels: createPythonKernelHost({
              ...options.pythonKernel,
              cwd: options.projectDir,
              limits: () => notebookLimits(),
            }),
          };
        })();

  const notebook = createNotebookService({
    projectDir: options.projectDir,
    ...(options.kernel === undefined ? {} : { kernel: options.kernel }),
    ...(hosted?.kernels === undefined ? {} : { kernels: hosted.kernels }),
    ...(hosted?.reason === undefined ? {} : { kernelUnavailableReason: hosted.reason }),
    changed: (path, revision) => emit({ event: "notebook.changed", data: { path, revision } }),
    output: (runId, cellId, output) =>
      emit({ event: "notebook.output", data: { runId, cellId, output } }),
    done: (runId, status) => emit({ event: "notebook.run.done", data: { runId, status } }),
  });

  const files = createFilesService({
    projectDir: options.projectDir,
    ...(options.watch === undefined ? {} : { watch: options.watch }),
    ...(options.watchFn === undefined ? {} : { watchFn: options.watchFn }),
    changed: (paths) => {
      emit({ event: "files.changed", data: { paths } });
      void manuscript.noteChanged(paths);
      void map.noteChanged(paths);
      void notebook.noteChanged(paths);
    },
  });

  const agent = createAgentService({
    sessionRun: discover.sessionRun,
    ...(options.keepSessions
      ? { sessionsDir: join(options.projectDir, ".workbench", "sessions") }
      : {}),
    agent:
      options.agent ??
      configuredAgent({
        providers,
        routing,
        credentials,
        subscriptionsPath: join(dirname(credentialsPath), "subscriptions.json"),
        plugins: plugins.paths,
        projectDir: options.projectDir,
        dataDir,
        notebookPort: createNotebookPort(notebook),
      }),
    now,
    emit,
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
    "vocabulary.concepts.list": () => vocabulary.list(),
    "vocabulary.concept.bind": (params) => vocabulary.bind(params),
    "vocabulary.concept.unbind": (params) => vocabulary.unbind(params),
    "vocabulary.concept.rename": (params) => vocabulary.rename(params),
    "vocabulary.migration.plan": () => migration.plan(),
    "vocabulary.migration.run": () => migration.run(),
    "vocabulary.proposals.list": (params) => vocabularyProposals.list(params),
    "vocabulary.proposals.generate": () => vocabularyProposals.generate(),
    "vocabulary.proposal.accept": (params) => vocabularyProposals.accept(params),
    "vocabulary.proposal.reject": (params) => vocabularyProposals.reject(params),
    "vocabulary.proposal.split": (params) => vocabularyProposals.split(params),
    "taxonomy.get": (params) => taxonomy.get(params),
    "taxonomy.theme.save": (params) => taxonomy.saveTheme(params),
    "taxonomy.assign.run": () => taxonomy.run(),
    "taxonomy.assign.confirm": (params) => taxonomy.confirm(params),
    "taxonomy.assign.override": (params) => taxonomy.override(params),
    "taxonomy.theme.assignments": (params) => taxonomy.assignments(params),
    "settings.get": (params) => settings.get(params),
    "settings.set": (params) => settings.set(params),
    "routing.get": (params) => routing.get(params),
    "routing.set": (params) => routing.set(params),
    "providers.list": () => providers.list(),
    "providers.connect": (params) => providers.connect(params),
    "providers.edit": (params) => providers.edit(params),
    "providers.disconnect": (params) => providers.disconnect(params),
    "plugins.list": () => plugins.list(),
    "plugins.detect": () => plugins.detect(),
    "plugins.search": (params) => plugins.search(params),
  const notebookPermissions = createNotebookPermissions({
    configDir: dataDir,
    projectDir: options.projectDir,
    now,
  });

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
    "library.bibliometrics": (params) => library.bibliometrics(params),
    "library.bibliometrics.works": (params) => library.bibliometricWorks(params),
    "library.network": (params) => library.network(params),
    "library.libraries": () => library.libraries(),
    "library.sources": (params) => library.sources(params),
    "library.source": (params) => library.source(params),
    "library.sameWork": () => library.sameWork(),
    "library.path.save": (params) => library.savePath(params),
        notebookPermissions,
    "library.create": (params) => library.create(params),
    "library.register": (params) => library.register(params),
    "library.unregister": (params) => library.unregister(params),
    "library.rename": (params) => library.rename(params),
    "library.retrieve": (params) => library.retrieve(params),
    "library.importFile": (params) => library.importFile(params),
    "library.fullText": (params) => fullText.get(params),
    "discover.parse": (params) => discover.parse(params),
    "discover.providers": () => discover.providers(),
    "discover.search": (params) => discover.search(params),
    "discover.runs": () => discover.runs(),
    "discover.run": (params) => discover.run(params),
    "discover.judge": (params) => discover.judge(params),
    "discover.import": (params) => discover.import(params),
    "discover.expand": (params) => discover.expand(params),
    "discover.expansions": () => discover.expansions(),
    "discover.expansion": (params) => discover.expansion(params),
    "discover.accept": (params) => discover.accept(params),
    "discover.saved.list": () => discover.savedList(),
    "discover.saved.save": (params) => discover.savedSave(params),
    "discover.saved.remove": (params) => discover.savedRemove(params),
    "discover.saved.run": (params) => discover.savedRun(params, discover.search),
    "discover.concepts": (params) => discover.concepts(params),
    "discover.ask": async (params) => {
      validateYears(params);
      if (params.screenLimit !== undefined && (params.screenLimit < 0 || params.screenLimit > 5000))
        throw new InvalidParams("screenLimit must be from 0 to 5000");
      const status = agent.status();
      if (!status.available)
        throw new MethodError("agent_unavailable", status.reason ?? "No agent is connected.");
      const created = await agent.create({ kind: "literature" });
      agent.prompt({
        sessionId: created.sessionId,
        text: buildAskPrompt(resolve(options.projectDir), params, created.sessionId),
        // The conversation shows the question, not our instructions to the agent.
        shown: params.question,
      });
      return created;
    },
    "import.folder.preview": (params) => imports.preview(params),
    "import.folder.start": (params) => imports.start(params),
    "import.folder.cancel": (params) => imports.cancel(params),
    "files.tree": (params) => files.tree(params),
    "files.read": (params) => files.read(params),
    "manuscript.list": () => manuscript.list(),
    "manuscript.read": (params) => manuscript.read(params),
    "manuscript.save": (params) => manuscript.save(params),
    "manuscript.proposals": (params) => manuscript.proposals(params),
    "manuscript.decide": (params) => manuscript.decide(params),
    "manuscript.build": (params) => manuscript.build(params),
    "map.list": () => map.list(),
    "map.read": (params) => map.read(params),
    "map.save": (params) => map.save(params),
    "map.create": (params) => map.create(params),
    "notebook.list": () => notebook.list(),
    "notebook.read": (params) => notebook.read(params),
    "notebook.save": (params) => notebook.save(params),
    "notebook.run": (params) => notebook.run(params),
    "notebook.cancel": (params) => notebook.cancel(params),
    "notebook.restart": (params) => notebook.restart(params),
    "tasks.list": () => ({
      tasks: [...imports.list().tasks, ...fullText.list(), ...embeddings.list()],
    }),
    "library.attachFile": (params) => fullText.attachFile(params),
    "library.fullTexts.preview": (params) => fullText.preview(params),
    "library.fullTexts.start": (params) => fullText.start(params),
    "library.fullTexts.cancel": (params) => fullText.cancel(params),
    "library.fullTexts.skipSite": (params) => fullText.skipSite(params),
    "agent.status": () => agent.status(),
    "agent.sessions": () => agent.sessions(),
    "agent.session.create": (params) => agent.create(params),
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
      await files.close();
      await imports.close();
      await fullText.close();
      await embeddings.close();
      await agent.close();
      listeners.clear();
    },
  };
}
    "notebook.permissions.list": () => ({ permissions: notebookPermissions.list() }),
    "notebook.permissions.forget": (params) => notebookPermissions.forget(params),
    "notebook.create": () => notebook.create(),

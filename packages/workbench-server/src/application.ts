/**
 * What belongs to the person's computer and not to a project: the settings of all their projects, the model providers and
 * their plugins, the keys of the sources, the environments, and the programs the application downloads and keeps. One set of
 * services and one table of methods, used by the server of a project (`server.ts`) and, when no project is open, on its
 * own (`createApplicationServer`): Welcome and Settings work before the first project exists.
 */

import { dirname, join } from "node:path";
import type { CatalogEntry } from "@kinquiria/driver/catalog";
import { appConfigHome, appDataHome, credentialsFile, listPrice } from "@kinquiria/harness";
import { createDailyLook, lookForVersion } from "./app-version.js";
import { createConnectors } from "./connectors.js";
import { createCredentialsStore } from "./credentials.js";
import { createDisk } from "./disk.js";
import { createDispatcher, createListeners, type WorkbenchServer } from "./dispatch.js";
import {
  createEmbeddingTasks,
  type EmbeddingSupport,
  type EmbeddingTasksOptions,
  transformersSupport,
} from "./embedding-tasks.js";
import { createEngram } from "./engram-tool.js";
import { createEnvironments, type EnvironmentsOptions } from "./environments.js";
import { domainAsync, refusal } from "./errors.js";
import { createToolchainReport } from "./latex-environment.js";
import { createLeanTool } from "./lean-tool.js";
import { createLtexTool } from "./ltex-tool.js";
import { systemToolchain } from "./manuscript-build.js";
import { ENDPOINT_PROVIDERS, METHODS, type Methods, type Task } from "./methods.js";
import { driverPackagePort } from "./package-port.js";
import { createPandocTool } from "./pandoc-tool.js";
import { createPixiTool } from "./pixi-tool.js";
import { createPluginsService, type PackagePort } from "./plugins.js";
import type { WorkbenchEvent } from "./protocol.js";
import { defaultCatalog } from "./provider-catalog.js";
import {
  createProvidersService,
  type ProviderNetwork,
  type SubscriptionPort,
} from "./providers.js";
import { readReadiness } from "./readiness.js";
import { createRoutingService } from "./routing.js";
import { createSettingsStore, prefersManagedLatex } from "./settings.js";
import { thisSystem } from "./system-install.js";
import { createTectonicTool } from "./tectonic-tool.js";
import { createUsage } from "./usage.js";

type P<M extends keyof Methods> = Methods[M]["params"];

export interface ApplicationOptions {
  /** The person's data: libraries, environments, the search model, the programs kept. Default: the OS data folder. */
  readonly dataDir?: string;
  /** Settings, keys, providers and the app's Pi. Default: beside `dataDir` when given, else the OS configuration folder. */
  readonly configDir?: string;
  /** Environment the provider keys are read from. Default `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The provider credentials file. Default `KINQUIRIA_CREDENTIALS` or the user config dir. */
  readonly credentialsPath?: string;
  /** Explicitly granted provider actions; absent means offline without a request. */
  readonly providerNetwork?: ProviderNetwork;
  readonly catalog?: readonly CatalogEntry[];
  /** The app's own plugin packages. Default: the driver's Pi package manager over `<data>/pi`. */
  readonly packages?: PackagePort;
  /** Sign-in with a subscription account. Default: the driver's Pi sign-in, used only on an explicit press. */
  readonly subscriptions?: SubscriptionPort;
  /** The embedding model and runtime. Default: `@huggingface/transformers` and the model under the data folder. */
  readonly embedding?: { support: EmbeddingSupport; autoDelayMs?: number; batchSize?: number };
  /** Who is asked for a newer version of the application. Default: GitHub. */
  readonly releases?: string;
  /** Whether it is an installed application, which looks for a newer version by itself. Default: no. */
  readonly installed?: boolean;
  /** The clock of what the models use. Default: the computer's. */
  readonly now?: () => Date;
  /** How environments are found and made; a test passes a fake `exec` and its own folders. */
  readonly environments?: Pick<
    EnvironmentsOptions,
    "exec" | "env" | "home" | "platform" | "arch" | "now" | "fetchJson" | "fetchPixi"
  >;
}

/** The open project, for what has a level of its own there; the libraries are asked for only once the server is made. */
export interface ApplicationProject extends Pick<EmbeddingTasksOptions, "target" | "libraries"> {
  readonly projectDir: string;
}

/** The two folders: what is configuration, and what is the person's data. */
export function applicationFolders(options: ApplicationOptions) {
  const env = options.env ?? process.env;
  const dataDir = options.dataDir ?? appDataHome(env);
  const configDir = options.configDir ?? (options.dataDir ? dataDir : appConfigHome(env));
  return { dataDir, configDir };
}

export function createApplicationServices(
  options: ApplicationOptions & {
    readonly emit: (event: WorkbenchEvent) => void;
    readonly project?: ApplicationProject;
    /** Put before the ids of the tasks: the application's own server lists its tasks beside a project's. */
    readonly taskPrefix?: string;
  },
) {
  const { emit, project } = options;
  const env = options.env ?? process.env;
  const { dataDir, configDir } = applicationFolders(options);
  const updated = (task: Task) => emit({ event: "task.updated", data: { task } });
  const ids = (prefix: string) => ({ idPrefix: `${options.taskPrefix ?? ""}${prefix}` });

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
  const subscriptionsPath = join(dirname(credentialsPath), "subscriptions.json");
  const settings = createSettingsStore({
    dataDir: configDir,
    ...(project === undefined ? {} : { projectDir: project.projectDir }),
  });
  const routing = createRoutingService(
    settings,
    ({ provider, id }) =>
      listPrice(
        catalog().flatMap((entry) =>
          entry.models.map((one) => ({ provider: entry.id, id: one.id, cost: one.price })),
        ),
        provider,
        id,
      ),
    ({ provider }) => providers.configured(provider) !== undefined,
  );
  const providers = createProvidersService({
    path: join(configDir, "providers.json"),
    credentials,
    catalog,
    plugins: plugins.paths,
    isPluginProvider: (id) => plugins.entries().some((e) => e.id === id),
    pluginsState: () => (plugins.loading() ? "loading" : plugins.failed() ? "failed" : undefined),
    changed: () => emit({ event: "providers.changed", data: {} }),
    subscriptionsPath,
    ...(options.subscriptions ? { subscriptions: options.subscriptions } : {}),
    ...(options.providerNetwork ? { network: options.providerNetwork } : {}),
  });
  // Plugins load after the window opens; once they have, sign in the ones already usable here.
  const connected = plugins.ready.then(() => providers.connectAmbient()).catch(() => undefined);

  const embeddingSupport = options.embedding?.support ?? transformersSupport(env, dataDir);
  const embeddings = createEmbeddingTasks({
    ...(project === undefined ? {} : { projectDir: project.projectDir }),
    ...ids("E"),
    support: embeddingSupport,
    emit: updated,
    target:
      project?.target ??
      (() => {
        throw refusal("no_project", "Open or create a project first");
      }),
    libraries: project?.libraries ?? (() => []),
    ...(options.embedding?.autoDelayMs === undefined
      ? {}
      : { autoDelayMs: options.embedding.autoDelayMs }),
    ...(options.embedding?.batchSize === undefined
      ? {}
      : { batchSize: options.embedding.batchSize }),
  });

  // The Tectonic the application fetches with the person's confirmation: per computer, in the application's own folder.
  const tectonic = createTectonicTool({
    home: join(dataDir, "tools", "tectonic"),
    env,
    ...ids("T"),
    emit: updated,
  });
  // The LTeX+ it fetches the same way, for the grammar and spelling of the manuscript editor (M8a).
  const ltex = createLtexTool({
    home: join(dataDir, "tools", "ltex-plus"),
    env,
    ...ids("L"),
    emit: updated,
  });
  // The Pandoc that writes a manuscript as a Word document.
  const pandoc = createPandocTool({
    home: join(dataDir, "tools", "pandoc"),
    env,
    ...ids("PD"),
    emit: updated,
  });
  // The Lean, with Mathlib, that checks a derivation (ADR-0085).
  const lean = createLeanTool({
    home: join(dataDir, "tools", "lean"),
    env,
    ...ids("LN"),
    emit: updated,
  });
  // The Engram that keeps what the agent remembers (ADR-0024).
  const connectors = createConnectors({
    configDir,
    secretsPath: join(dirname(credentialsPath), "connector-keys.json"),
    online: () => options.providerNetwork?.online() ?? false,
    emit,
  });
  const engram = createEngram({
    home: join(dataDir, "tools", "engram"),
    data: join(dataDir, "memory"),
    env,
    ...ids("EG"),
    emit: (task) => {
      updated(task);
      if (task.state === "done") emit({ event: "agent.memory.changed", data: {} });
    },
  });
  const toolchain = createToolchainReport({
    toolchain: systemToolchain(env),
    managed: tectonic,
    prefersManaged: () => prefersManagedLatex(settings),
  });

  // The environments notebooks run in (ADR-0048): created by the person with pixi, in the app's data folder.
  // The pixi the application fetches with the person's confirmation, for who has none of their own.
  const pixi = createPixiTool({
    home: join(dataDir, "tools", "pixi"),
    env,
    ...ids("PX"),
    emit: (task) => {
      updated(task);
      if (task.state === "done") emit({ event: "environments.changed", data: {} });
    },
  });
  const dailyLook = createDailyLook({
    dataDir,
    releases: options.releases,
    now: () => (options.now?.() ?? new Date()).getTime(),
  });
  const packageCache = join(dataDir, "downloads", "packages");
  const environments = createEnvironments({
    dataDir,
    managedPixi: pixi.path,
    packageCache,
    mirror: () => {
      const { value } = settings.get({ scope: "user" }).values["packages.mirror"] ?? {};
      return typeof value === "string" && value !== "" ? value : undefined;
    },
    ...(project === undefined ? {} : { projectDir: project.projectDir }),
    changed: () => emit({ event: "environments.changed", data: {} }),
    fetchPixi: async (signal) => {
      const { taskId } = pixi.download({ consent: true });
      const stop = () => void pixi.cancel({ taskId });
      signal.addEventListener("abort", stop, { once: true });
      const task = await pixi.wait(taskId);
      signal.removeEventListener("abort", stop);
      if (task.state === "failed") throw new Error(task.error ?? "pixi was not downloaded");
    },
    ...(options.environments ?? {}),
  });
  const environmentsStatus = async () => {
    const status = await environments.status();
    return { ...status, pixi: { ...status.pixi, ...pixi.release() } };
  };

  const usage = createUsage({
    dir: join(dataDir, "usage"),
    now: options.now ?? (() => new Date()),
  });
  const disk = createDisk({
    environmentsDir: environments.home,
    toolDirs: [join(dataDir, "tools"), embeddingSupport.directory],
    downloads: { packages: packageCache, latex: tectonic.cacheDir },
    busy: environments.busy,
    ownPixi: async () => {
      const found = await environments.locatePixi();
      return found.found && found.managed !== true;
    },
  });

  const table = {
    "startup.readiness": () =>
      readReadiness({
        connected,
        providers,
        environments,
        pixi,
        toolchain,
        ltex,
        pandoc,
        lean,
        engram,
        embedding: embeddingSupport,
        system: thisSystem(env),
      }),
    "settings.get": (params: P<"settings.get">) => settings.get(params),
    "settings.set": (params: P<"settings.set">) => settings.set(params),
    "app.versions.look": ({ have }: P<"app.versions.look">) =>
      lookForVersion(have, options.releases),
    "app.versions.newest": async ({ have }: P<"app.versions.newest">) =>
      options.installed === true &&
      settings.get({ scope: "user" }).values["updates.look"]?.value === true
        ? dailyLook(have)
        : {},
    "usage.month": () => usage.month(),
    "disk.status": () => domainAsync(disk.status),
    "disk.clean": (params: P<"disk.clean">) => domainAsync(() => disk.clean(params)),
    "routing.get": (params: P<"routing.get">) => routing.get(params),
    "routing.set": (params: P<"routing.set">) => routing.set(params),
    "providers.list": () => providers.list(),
    "providers.connect": (params: P<"providers.connect">) => providers.connect(params),
    "providers.edit": (params: P<"providers.edit">) => providers.edit(params),
    "providers.disconnect": (params: P<"providers.disconnect">) => providers.disconnect(params),
    "providers.signIn": (params: P<"providers.signIn">) => providers.signIn(params),
    "providers.test": (params: P<"providers.test">) => providers.test(params),
    "providers.refreshModels": (params: P<"providers.refreshModels">) =>
      providers.refreshModels(params),
    "plugins.list": () => plugins.list(),
    "plugins.detect": () => plugins.detect(),
    "plugins.search": (params: P<"plugins.search">) => plugins.search(params),
    "plugins.install": async (params: P<"plugins.install">) => {
      const before = new Set(catalog().map((c) => c.id));
      const result = await plugins.install(params);
      // A plugin whose provider is already signed in on this machine (Claude Code's login, say) was
      // installed to be used: connect it now, and read its models, instead of waiting for another press.
      for (const entry of plugins.entries())
        if (entry.ambient && !before.has(entry.id)) await providers.signIn({ id: entry.id });
      return result;
    },
    "plugins.add": (params: P<"plugins.add">) => plugins.add(params),
    "plugins.retry": () => plugins.retry(),
    "plugins.remove": (params: P<"plugins.remove">) => plugins.remove(params),
    "sources.credentials.list": () => credentials.list(),
    "sources.credentials.set": (params: P<"sources.credentials.set">) =>
      credentials.sourceSet(params),
    "sources.credentials.clear": (params: P<"sources.credentials.clear">) =>
      credentials.sourceClear(params),
    "settings.index.embed.cancel": (params: P<"settings.index.embed.cancel">) =>
      embeddings.cancel(params),
    "settings.index.model.download": (params: Methods["settings.index.model.download"]["params"]) =>
      embeddings.download(params),
    "settings.index.model.remove": () => embeddings.remove(),
    "manuscript.toolchain": (params: P<"manuscript.toolchain">) => toolchain(params),
    "manuscript.tectonic.download": (params: P<"manuscript.tectonic.download">) =>
      tectonic.download(params),
    "manuscript.tectonic.cancel": (params: P<"manuscript.tectonic.cancel">) =>
      tectonic.cancel(params),
    "manuscript.tectonic.clearCache": () => tectonic.clearCache(),
    "manuscript.tectonic.remove": async () => {
      await tectonic.remove();
      return {};
    },
    "manuscript.pandoc.download": (params: P<"manuscript.pandoc.download">) =>
      pandoc.download(params),
    "manuscript.pandoc.cancel": (params: P<"manuscript.pandoc.cancel">) => pandoc.cancel(params),
    "manuscript.pandoc.remove": async () => {
      await pandoc.remove();
      return {};
    },
    "manuscript.ltex.status": () => ltex.status(),
    "manuscript.ltex.download": (params: P<"manuscript.ltex.download">) => ltex.download(params),
    "manuscript.ltex.cancel": (params: P<"manuscript.ltex.cancel">) => ltex.cancel(params),
    "manuscript.ltex.remove": async () => {
      await ltex.remove();
      return {};
    },
    "proofs.lean.download": (params: P<"proofs.lean.download">) => lean.download(params),
    "proofs.lean.cancel": (params: P<"proofs.lean.cancel">) => lean.cancel(params),
    "proofs.lean.remove": async () => {
      await lean.remove();
      return {};
    },
    ...connectors.handlers,
    "memory.engram.download": (params: P<"memory.engram.download">) => engram.download(params),
    "memory.engram.cancel": (params: P<"memory.engram.cancel">) => engram.cancel(params),
    "memory.engram.remove": async () => {
      await engram.remove();
      emit({ event: "agent.memory.changed", data: {} });
      return {};
    },
    "environments.status": () => domainAsync(environmentsStatus),
    "environments.check": () =>
      domainAsync(async () => {
        await environments.locatePixi(true);
        return await environmentsStatus();
      }),
    "environments.pixi.download": (params: P<"environments.pixi.download">) =>
      pixi.download(params),
    "environments.pixi.cancel": (params: P<"environments.pixi.cancel">) => pixi.cancel(params),
    "environments.pixi.remove": () =>
      domainAsync(async () => {
        if (environments.busy())
          throw refusal(
            "rejected",
            "An environment is being made with pixi. Remove it when that has ended.",
          );
        await pixi.remove();
        await environments.locatePixi(true);
        emit({ event: "environments.changed", data: {} });
        return await environmentsStatus();
      }),
    "environments.create": (params: P<"environments.create">) =>
      domainAsync(async () => {
        await environments.create({
          name: params.name,
          packages: params.packages,
          makeDefault: params.makeDefault ?? true,
          ...(params.language === undefined ? {} : { language: params.language }),
          ...(params.fetchPixi === undefined ? {} : { fetchPixi: true }),
        });
        return await environmentsStatus();
      }),
    "environments.search": (params: P<"environments.search">) =>
      domainAsync(async () =>
        environments.search({
          query: params.query,
          ...(params.name === undefined ? {} : { name: params.name }),
        }),
      ),
    "environments.add": (params: P<"environments.add">) =>
      domainAsync(async () => {
        await environments.add({ name: params.name, packages: params.packages });
        return await environmentsStatus();
      }),
    "environments.restore": ({ fetchPixi }: P<"environments.restore">) =>
      domainAsync(async () => {
        await environments.restore(fetchPixi);
        return await environmentsStatus();
      }),
    "environments.setDefault": (params: P<"environments.setDefault">) =>
      domainAsync(async () => {
        await environments.setDefault(params.name);
        return await environmentsStatus();
      }),
    "environments.mirror.test": (params: P<"environments.mirror.test">) =>
      domainAsync(() => environments.testMirror(params.address)),
    "environments.cancel": () => ({ cancelled: environments.cancel() }),
    "environments.manifest": (params: P<"environments.manifest">) =>
      domainAsync(async () => ({ text: await environments.manifest(params.name) })),
    "environments.packages": (params: P<"environments.packages">) =>
      domainAsync(async () => ({ packages: await environments.packages(params.name) })),
  };

  return {
    table,
    /** The downloads and the embedding runs, for `tasks.list`. */
    tasks: (): Task[] => [
      ...embeddings.list(),
      ...tectonic.list(),
      ...ltex.list(),
      ...pandoc.list(),
      ...lean.list(),
      ...engram.list(),
      ...pixi.list(),
    ],
    settings,
    routing,
    credentials,
    credentialsPath,
    subscriptionsPath,
    plugins,
    providers,
    /** The plugins are loaded and the accounts found on this computer are connected. */
    connected,
    embeddings,
    embeddingSupport,
    tectonic,
    ltex,
    pandoc,
    lean,
    engram,
    connectors,
    environments,
    usage,
    async close(): Promise<void> {
      await embeddings.close();
      await tectonic.close();
      await pixi.close();
      await ltex.close();
      await pandoc.close();
      await lean.close();
      await engram.close();
      await connectors.close();
    },
  };
}

/** The application with no project open: every method of a project says so, the rest works. */
export function createApplicationServer(options: ApplicationOptions): WorkbenchServer {
  const { emit, subscribe, clear } = createListeners();
  const services = createApplicationServices({ ...options, emit, taskPrefix: "A" });
  let closed = false;
  return {
    handle: createDispatcher({
      table: { ...services.table, "tasks.list": () => ({ tasks: services.tasks() }) },
      closed: () => closed,
      missing: (method) =>
        Object.hasOwn(METHODS, method)
          ? { code: "no_project", message: "Open or create a project first" }
          : undefined,
    }),
    subscribe,
    async close() {
      closed = true;
      await services.close();
      clear();
    },
  };
}

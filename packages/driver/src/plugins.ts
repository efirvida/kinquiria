import {
  DefaultResourceLoader,
  ModelRuntime,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { CatalogEntry } from "./catalog.js";
import { fileAuthCompat, inMemoryAuthCompat } from "./compat.js";

export interface PluginCatalog {
  /** Providers the plugins registered, in Pi's own terms. */
  entries: CatalogEntry[];
  /** One bounded message per plugin that failed to load; never a stack or a path outside the plugin. */
  errors: { path: string; message: string }[];
}

/** A Pi runtime with the given plugin packages loaded and their providers registered, like a session start does. */
export async function pluginRuntime(options: {
  paths: readonly string[];
  agentDir: string;
  cwd: string;
  authPath?: string;
}) {
  if (options.paths.some((path) => /^(npm:|git:|https?:)/.test(path)))
    throw new Error("Plugins must be installed local paths");
  const settingsManager = SettingsManager.inMemory({});
  const modelRuntime = await ModelRuntime.create({
    credentials: options.authPath
      ? await fileAuthCompat(options.authPath)
      : await inMemoryAuthCompat({}),
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  const loader = new DefaultResourceLoader({
    cwd: options.cwd,
    agentDir: options.agentDir,
    settingsManager,
    additionalExtensionPaths: [...options.paths],
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
  });
  await loader.reload();
  const loaded = loader.getExtensions();
  for (const { provider } of loaded.runtime.pendingNativeProviderRegistrations)
    modelRuntime.registerNativeProvider(provider);
  for (const { name, config } of loaded.runtime.pendingProviderRegistrations)
    modelRuntime.registerProvider(name, config);
  return { modelRuntime, errors: loaded.errors };
}

/** Which providers do these plugin packages add? Loading runs the plugins' code; call only for paths the person chose. */
export async function loadPluginCatalog(options: {
  paths: readonly string[];
  agentDir: string;
  cwd: string;
}): Promise<PluginCatalog> {
  const { modelRuntime, errors } = await pluginRuntime(options);
  const ids = new Set(modelRuntime.getRegisteredProviderIds());
  const entries: CatalogEntry[] = [];
  for (const p of modelRuntime.getProviders().filter((p) => ids.has(p.id))) {
    // Usable with no key and no app sign-in: only a plugin's own check can say so, and a bare
    // environment variable does not count (the app's keys are its own).
    const check = await modelRuntime.checkAuth(p.id).catch(() => undefined);
    const ambient =
      check?.source && !/^[A-Z][A-Z0-9_]+$/.test(check.source) && check.source !== "stored credential"
        ? check.source
        : undefined;
    entries.push({
      id: p.id,
      name: p.name,
      apiKey: p.auth.apiKey !== undefined,
      signIn: p.auth.oauth
        ? {
            subscription: p.auth.oauth.isSubscription === true,
            label: p.auth.oauth.loginLabel ?? p.auth.oauth.name,
          }
        : undefined,
      baseUrl: p.baseUrl,
      ...(ambient ? { ambient } : {}),
      models: modelRuntime
        .getModels(p.id)
        .map((m) => ({ id: m.id, name: m.name, contextWindow: m.contextWindow })),
    });
  }
  return {
    entries,
    errors: errors.map((e) => ({ path: e.path, message: "The plugin could not be loaded." })),
  };
}

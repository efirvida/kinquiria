import { dirname } from "node:path";
import type { CatalogEntry } from "@kinquiria/driver/catalog";
import type { CredentialsStore } from "./credentials.js";
import { InvalidParams, refusal, toSay } from "./errors.js";
import { ENDPOINT_PROVIDERS, type Methods, providerModelSchema } from "./methods.js";
import { validate } from "./schema.js";
import { safeEndpoint } from "./settings.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Row = Methods["providers.list"]["result"]["providers"][number];
export type ProviderModel = Row["models"][number];
type Id = string;
type Config = { id: Id; authMethod: Row["authMethod"]; baseUrl?: string };
type Saved = Config & { connected: boolean; models: readonly ProviderModel[] };
/** The host explicitly supplies a granted network transport. Never probed at startup or in list. */
export interface ProviderNetwork {
  online(): boolean;
  test(config: Config, credential: string | undefined): Promise<void>;
  models(config: Config, credential: string | undefined): Promise<readonly ProviderModel[]>;
  /** Whether this endpoint has a live model list. Others show the library's own catalog. */
  lists?(config: Config): boolean;
}
/** What the person's models can do now, for `agent.status`. */
export type ModelState =
  | { readonly state: "none" }
  /** `local`: a model runs on this computer, so it answers with no network. */
  | { readonly state: "ready"; readonly local: boolean }
  | { readonly state: "loading" | "checking" | "failed"; readonly reason: string };
const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];
export const onThisComputer = (baseUrl: string): boolean =>
  LOOPBACK.includes(new URL(baseUrl).hostname);

/** Sign-in with a subscription account. Real implementation: the driver's Pi OAuth, tokens in an owner-only file. */
export interface SubscriptionPort {
  signIn(
    provider: string,
    authPath: string,
    onUrl: (url: string) => void,
    signal: AbortSignal,
    plugins: readonly string[],
  ): Promise<void>;
  signedIn(provider: string, authPath: string, plugins: readonly string[]): Promise<boolean>;
  signOut(provider: string, authPath: string, plugins: readonly string[]): Promise<void>;
}
const spec = (authPath: string, paths: readonly string[]) => ({
  paths,
  agentDir: dirname(authPath),
  cwd: dirname(authPath),
});
export const driverSubscriptions: SubscriptionPort = {
  async signIn(provider, authPath, onUrl, signal, plugins) {
    const { subscriptionSignIn } = await import("@kinquiria/driver");
    await subscriptionSignIn({
      authPath,
      provider,
      onUrl,
      signal,
      plugins: spec(authPath, plugins),
    });
  },
  async signedIn(provider, authPath, plugins) {
    const { subscriptionSignedIn } = await import("@kinquiria/driver");
    return subscriptionSignedIn(authPath, provider, spec(authPath, plugins));
  },
  async signOut(provider, authPath, plugins) {
    const { subscriptionSignOut } = await import("@kinquiria/driver");
    await subscriptionSignOut(authPath, provider, spec(authPath, plugins));
  },
};

const LISTING_PROVIDERS = ["anthropic", "openai", "google", "openrouter", "ollama"];
/** Only app entry points opt into this transport; constructing/listing never sends a request. */
export function fetchProviderNetwork(fetcher: typeof fetch = fetch): ProviderNetwork {
  const request = async (
    config: Config,
    credential: string | undefined,
  ): Promise<readonly ProviderModel[]> => {
    const base =
      config.baseUrl ??
      (
        {
          anthropic: "https://api.anthropic.com/v1",
          openai: "https://api.openai.com/v1",
          google: "https://generativelanguage.googleapis.com/v1beta",
          openrouter: "https://openrouter.ai/api/v1",
        } as Partial<Record<Id, string>>
      )[config.id];
    if (!base) throw new ProviderRequestError(false, "Provider endpoint is not configured.");
    const url = `${base.replace(/\/$/, "")}/${config.id === "ollama" ? "api/tags" : "models"}`;
    const headers: Record<string, string> = { accept: "application/json" };
    if (credential) {
      if (config.id === "anthropic") headers["x-api-key"] = credential;
      else if (config.id === "google") headers["x-goog-api-key"] = credential;
      else headers.authorization = `Bearer ${credential}`;
    }
    if (config.id === "anthropic") headers["anthropic-version"] = "2023-06-01";
    let response: Response;
    try {
      // Explicit user actions only, never startup/background probes. No credential-bearing redirects.
      response = await fetcher(url, {
        headers,
        signal: AbortSignal.timeout(20_000),
        redirect: "error",
      });
    } catch {
      throw new ProviderRequestError(
        true,
        "offline: endpoint unreachable; check the network and endpoint.",
      );
    }
    if (!response.ok)
      throw new ProviderRequestError(
        false,
        response.status === 401 || response.status === 403
          ? `Provider refused the key (${response.status}).`
          : `Provider request failed (HTTP ${response.status}).`,
      );
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ProviderRequestError(false, "Provider returned an unreadable model list.");
    }
    const data = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const entries = config.id === "ollama" || config.id === "google" ? data.models : data.data;
    if (!Array.isArray(entries))
      throw new ProviderRequestError(false, "Provider returned an unreadable model list.");
    const models: ProviderModel[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const m = entry as Record<string, unknown>;
      const id =
        config.id === "ollama"
          ? m.name
          : config.id === "google" && typeof m.name === "string"
            ? m.name.replace(/^models\//, "")
            : m.id;
      if (typeof id !== "string" || !id) continue;
      const name =
        typeof m.display_name === "string"
          ? m.display_name
          : typeof m.displayName === "string"
            ? m.displayName
            : typeof m.name === "string"
              ? m.name
              : id;
      const family = modelFamily(id);
      const contextWindow = m.context_length ?? m.inputTokenLimit ?? m.context_window;
      if (!models.some((existing) => existing.id === id))
        models.push({
          id,
          name,
          family,
          ...(typeof contextWindow === "number" &&
          Number.isSafeInteger(contextWindow) &&
          contextWindow > 0
            ? { contextWindow }
            : {}),
        });
    }
    return models;
  };
  return {
    online: () => true,
    lists: (config) => Boolean(config.baseUrl) || LISTING_PROVIDERS.includes(config.id),
    test: async (config, credential) => {
      await request(config, credential);
    },
    models: request,
  };
}
class ProviderRequestError extends Error {
  constructor(
    readonly offline: boolean,
    message: string,
  ) {
    super(message);
  }
}

/** Endpoints the person runs or names are app-owned; they have no Pi catalog entry. */
const ENDPOINTS: Record<string, { name: string; method: "local" | "compatible" }> = {
  ollama: { name: "Ollama", method: "local" },
  lmstudio: { name: "LM Studio", method: "local" },
  compatible: { name: toSay("Another server (OpenAI-compatible)"), method: "compatible" },
};
const modelFamily = (id: string) =>
  /claude|gpt|gemini|qwen|llama|mistral|deepseek|o[134](?=\b|-)/i.exec(id)?.[0]?.toLowerCase() ??
  id.split(/[/:.-]/)[0] ??
  id;
const SUBSCRIPTION = "This provider has no subscription sign-in.";
/** Of a provider that was connected in a way its plugin no longer offers: the login of another program is gone, say. */
const NO_LOGIN = "The way this provider was signed in is not offered any more. Connect it again.";
const defaults = (id: Id, method: Config["authMethod"]): Saved => ({
  id,
  authMethod: method,
  connected: false,
  models: [],
});

export function createProvidersService(options: {
  path: string;
  credentials: CredentialsStore;
  network?: ProviderNetwork;
  /** What the model library (Pi) offers; the app never names a provider itself. */
  catalog: () => readonly CatalogEntry[];
  /** Plugin package paths whose providers sign-in must know. */
  plugins: () => readonly string[];
  /** Whether a plugin, not the model library, supplies this provider. Only then are plugins loaded for it. */
  isPluginProvider?: (id: string) => boolean;
  /** How the plugins stand: they still load, or one of them did not. */
  pluginsState?: () => "loading" | "failed" | undefined;
  subscriptionsPath: string;
  subscriptions?: SubscriptionPort;
  /** Called after what a provider can do may have changed: connected, tested, signed out. */
  changed?: () => void;
}) {
  const told = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } finally {
      options.changed?.();
    }
  };
  const subscriptions = options.subscriptions ?? driverSubscriptions;
  const pending = new Map<Id, AbortController>();
  // Loading a plugin runs its code and can claim process-wide slots (the Claude bridge takes the one primary slot),
  // so sign-in loads plugins only for a provider that a plugin supplies.
  const pluginsFor = (id: Id): readonly string[] =>
    options.isPluginProvider?.(id) ? options.plugins() : [];
  const entry = (id: Id) => options.catalog().find((c) => c.id === id);
  const ids = (): Id[] => [...options.catalog().map((c) => c.id), ...ENDPOINT_PROVIDERS];
  const methodsOf = (id: Id): Config["authMethod"][] => {
    const endpoint = ENDPOINTS[id];
    if (endpoint) return [endpoint.method];
    const found = entry(id);
    if (!found) throw new InvalidParams("Unknown provider.");
    // A plugin provider already signed in on this machine is connected with one press, no key.
    if (found.ambient) return ["subscription"];
    return [
      ...(found.apiKey ? (["api_key"] as const) : []),
      ...(found.signIn ? (["subscription"] as const) : []),
    ];
  };
  const transient = new Map<Id, { status: Row["status"]; reason?: string }>();
  const generations = new Map<Id, number>();
  const bump = (id: Id) => {
    const next = (generations.get(id) ?? 0) + 1;
    generations.set(id, next);
    return next;
  };
  const read = (): Partial<Record<Id, Saved>> => {
    const data = readConfiguration(options.path);
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw refusal("rejected", "Invalid provider configuration.");
    for (const [id, entry] of Object.entries(data)) {
      // A provider whose plugin was removed stays in the file, inert, until the plugin returns.
      if (!ids().includes(id)) continue;
      if (
        !entry ||
        typeof entry !== "object" ||
        Object.keys(entry).some(
          (key) => !["id", "authMethod", "baseUrl", "connected", "models"].includes(key),
        )
      )
        throw refusal(
          "rejected",
          "Invalid provider configuration; credentials belong only in the credentials store.",
        );
      const v = entry as Saved;
      if (
        v.id !== id ||
        typeof v.connected !== "boolean" ||
        !Array.isArray(v.models) ||
        v.models.some((m) => validate(providerModelSchema, m).length)
      )
        throw refusal("rejected", "Invalid provider configuration.");
      // Whether the provider still offers the way it was signed in is not asked here: a plugin can stop offering it (the login
      // of another program is gone), and that is one provider that cannot be used, not a file that cannot be read (`usable`).
      checkEndpoint(v);
    }
    return data as Partial<Record<Id, Saved>>;
  };
  const key = (id: Id) => `provider:${id}`;
  /** Whether the provider offers, now, the way this configuration signs in. */
  const usable = (config: Config): boolean => methodsOf(config.id).includes(config.authMethod);
  const check = (config: Config): void => {
    if (!usable(config))
      throw new InvalidParams("This authentication method is not supported by this provider.");
    checkEndpoint(config);
  };
  const checkEndpoint = (config: Config): void => {
    if (["local", "compatible"].includes(config.authMethod) && !config.baseUrl)
      throw new InvalidParams("An endpoint base URL is required.");
    if (config.baseUrl && !safeEndpoint(config.baseUrl))
      throw new InvalidParams(
        "Endpoint must be an HTTP URL without credentials, query or fragment.",
      );
    if (config.authMethod === "local" && config.baseUrl) {
      if (!onThisComputer(config.baseUrl))
        throw new InvalidParams("Local endpoints must use a loopback address.");
    }
  };
  const row = (id: Id): Row => {
    const saved = read()[id] ?? defaults(id, methodsOf(id)[0] ?? "api_key");
    const credential = options.credentials.status(key(id));
    const missing = saved.authMethod === "api_key" && !credential.set;
    const gone = saved.connected && !usable(saved);
    const state = gone ? undefined : transient.get(id);
    const prices = new Map(entry(id)?.models.map((one) => [one.id, one.price]));
    return {
      id,
      name: ENDPOINTS[id]?.name ?? entry(id)?.name ?? id,
      methods: methodsOf(id),
      authMethod: saved.authMethod,
      status:
        state?.status ?? (saved.connected && !missing && !gone ? "Connected" : "Not connected"),
      models: saved.models.map((one) => {
        const price = prices.get(one.id);
        return price === undefined ? one : { ...one, price };
      }),
      modelCount: saved.models.length,
      credential,
      ...(saved.baseUrl ? { baseUrl: saved.baseUrl } : {}),
      ...(state?.reason
        ? { reason: state.reason }
        : gone
          ? { reason: NO_LOGIN }
          : missing && saved.connected
            ? { reason: "The configured environment variable has no usable key." }
            : {}),
    };
  };
  const result = (
    id: Id,
    status: Methods["providers.connect"]["result"]["status"],
    reason?: string,
  ): Methods["providers.connect"]["result"] => ({
    status,
    provider: row(id),
    ...(reason ? { reason } : {}),
  });
  const write = (params: Methods["providers.connect"]["params"]) => {
    check(params);
    if (params.authMethod === "subscription")
      return result(
        params.id,
        "not_available",
        methodsOf(params.id).includes("subscription")
          ? 'Use "Sign in" to connect with a subscription account.'
          : SUBSCRIPTION,
      );
    if (params.authMethod === "local" && params.credential)
      throw new InvalidParams("Local endpoints have no credential.");
    const data = read();
    if (
      params.authMethod === "api_key" &&
      !params.credential &&
      !options.credentials.get(key(params.id))
    )
      throw new InvalidParams("Provide an API key or a named environment variable.");
    if (params.credential) options.credentials.set(key(params.id), params.credential);
    data[params.id] = {
      id: params.id,
      authMethod: params.authMethod,
      ...(params.baseUrl ? { baseUrl: params.baseUrl } : {}),
      connected: true,
      models: [],
    };
    writeConfiguration(options.path, data);
    bump(params.id);
    transient.delete(params.id);
    return result(params.id, "ok");
  };
  /** Registering a provider reads its models at once, as the person would press Refresh models next. */
  const connectAndRefresh = async (params: Methods["providers.connect"]["params"]) => {
    const saved = write(params);
    if (saved.status !== "ok") return saved;
    const read = await action(params.id, true);
    // Saved is saved: with no network the models simply wait for Refresh models.
    return read.status === "offline" ? { ...saved, reason: read.reason } : read;
  };
  const action = async (id: Id, refresh: boolean) => {
    const config = read()[id];
    if (!config?.connected) return result(id, "not_available", "Connect this provider first.");
    if (!usable(config)) return result(id, "not_available", NO_LOGIN);
    // Only an endpoint with a live model list needs the network; the rest read the library's catalog.
    const live = config.authMethod !== "subscription" && (options.network?.lists?.(config) ?? true);
    if (live && !options.network?.online())
      return result(id, "offline", "offline: no network connection or grant; nothing was sent.");
    const network = () => {
      if (options.network === undefined) throw new Error("network unavailable");
      return options.network;
    };
    const generation = bump(id);
    const stale = () => generations.get(id) !== generation;
    const changed = () =>
      result(id, "not_available", "The provider connection changed while the request was running.");
    transient.set(id, { status: "Checking" });
    try {
      const credential = options.credentials.get(key(id));
      if (config.authMethod === "api_key" && !credential) throw new Error("missing");
      if (config.authMethod === "subscription" && !entry(id)?.ambient) {
        if (!(await subscriptions.signedIn(id, options.subscriptionsPath, pluginsFor(id))))
          throw new ProviderRequestError(false, "Not signed in; sign in again.");
      }
      if (refresh) {
        const models = !live
          ? (entry(id)?.models ?? []).map((m) => ({ ...m, family: modelFamily(m.id) }))
          : await network().models(config, credential);
        if (stale()) return changed();
        if (models.some((m) => validate(providerModelSchema, m).length)) throw new Error("invalid");
        const serialized = JSON.stringify(models);
        if (
          options.credentials.secrets().some((secret) => serialized.includes(secret)) ||
          /gentle-pi|posture|\b(scout|worker|verifier|critic|judge|writer)\b/i.test(serialized)
        )
          throw new Error("unsafe");
        const data = read();
        data[id] = { ...config, models };
        writeConfiguration(options.path, data);
      } else if (live) await network().test(config, credential);
      if (stale()) return changed();
      transient.set(id, { status: "Connected" });
      return result(id, "ok");
    } catch (error) {
      if (stale()) return changed();
      // Transport errors can carry headers or response bodies: expose only our bounded messages.
      const reason =
        error instanceof ProviderRequestError
          ? error.message
          : "Provider request failed; check the key and endpoint.";
      transient.set(id, { status: "Error", reason });
      return result(
        id,
        error instanceof ProviderRequestError && error.offline ? "offline" : "error",
        reason,
      );
    }
  };
  const disconnect = async ({ id }: Methods["providers.disconnect"]["params"]) => {
    const data = read();
    pending.get(id)?.abort();
    if (data[id]?.authMethod === "subscription")
      await subscriptions
        .signOut(id, options.subscriptionsPath, pluginsFor(id))
        .catch(() => undefined);
    options.credentials.clear(key(id));
    data[id] = {
      ...(data[id] ?? defaults(id, methodsOf(id)[0] ?? "api_key")),
      connected: false,
      models: [],
    };
    writeConfiguration(options.path, data);
    bump(id);
    transient.delete(id);
    return result(id, "ok");
  };
  const signIn = async ({ id }: Methods["providers.signIn"]["params"]) => {
    if (!methodsOf(id).includes("subscription"))
      return { ...result(id, "not_available", SUBSCRIPTION) };
    const ambient = entry(id)?.ambient;
    if (ambient) {
      const data = read();
      data[id] = { id, authMethod: "subscription", connected: true, models: [] };
      writeConfiguration(options.path, data);
      bump(id);
      transient.delete(id);
      const refreshed = await action(id, true);
      return refreshed.status === "ok"
        ? result(id, "ok", `Using ${ambient} on this machine.`)
        : refreshed;
    }
    if (!options.network?.online())
      return result(id, "offline", "offline: no network connection or grant; nothing was sent.");
    pending.get(id)?.abort();
    const controller = new AbortController();
    pending.set(id, controller);
    const generation = bump(id);
    transient.set(id, {
      status: "Checking",
      reason: "Waiting for you to sign in in the browser.",
    });
    const url = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The sign-in page did not start.")), 15_000);
      const flow = subscriptions.signIn(
        id,
        options.subscriptionsPath,
        (address) => {
          clearTimeout(timer);
          resolve(address);
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(10 * 60_000)]),
        pluginsFor(id),
      );
      flow
        .then(() => {
          if (controller.signal.aborted || generations.get(id) !== generation) return;
          const data = read();
          data[id] = { id, authMethod: "subscription", connected: true, models: [] };
          writeConfiguration(options.path, data);
          transient.delete(id);
          void told(action(id, true));
        })
        .catch(() => {
          clearTimeout(timer);
          if (controller.signal.aborted || generations.get(id) !== generation) return;
          transient.set(id, {
            status: "Error",
            reason: "Sign-in did not finish. Check that port 1455 is free and try again.",
          });
          reject(new Error("failed"));
        })
        .finally(() => {
          if (pending.get(id) === controller) pending.delete(id);
        });
    });
    try {
      const authUrl = await url;
      return { ...result(id, "ok"), authUrl };
    } catch {
      transient.set(id, { status: "Error", reason: "Sign-in could not start; try again." });
      return result(id, "error", "Sign-in could not start; try again.");
    }
  };
  /** The providers the person set up, whether or not they can be used now. */
  const setUp = () => Object.entries(read()).filter(([, saved]) => saved?.connected === true);
  return {
    /**
     * What the person's models can do now. `none`: none was ever set up. The rest is a set up that cannot be used now, with the
     * reason; one provider that works is enough for `ready`.
     */
    state: (): ModelState => {
      const known = new Set(ids());
      const plugins = options.pluginsState?.();
      const standing = setUp().flatMap(([id]): ModelState[] => {
        if (known.has(id)) {
          const { status, reason, baseUrl } = row(id);
          if (status === "Connected")
            return [{ state: "ready", local: baseUrl !== undefined && onThisComputer(baseUrl) }];
          return status === "Checking"
            ? [{ state: "checking", reason: "The provider is being asked whether it works." }]
            : [{ state: "failed", reason: reason ?? "The provider does not answer." }];
        }
        // A provider whose plugin was taken away is no provider; one whose plugin loads, or failed to, is.
        return plugins === undefined
          ? []
          : [
              plugins === "loading"
                ? { state: "loading", reason: "The plugin that brings the model is loading." }
                : {
                    state: "failed",
                    reason: "The plugin that brings the model could not be loaded.",
                  },
            ];
      });
      const ready = standing.filter((one) => one.state === "ready");
      return (
        ready.find((one) => one.local) ??
        ready[0] ??
        standing.find((one) => one.state !== "failed") ??
        standing[0] ?? { state: "none" }
      );
    },
    list: (): Methods["providers.list"]["result"] => {
      const providers = ids().map(row);
      const agentAvailable = providers.some((provider) => provider.status === "Connected");
      return {
        providers,
        agentAvailable,
        ...(agentAvailable ? {} : { reason: "Connect a provider to use the agent" }),
        subscription: { status: "available" as const },
      };
    },
    connect: (params: Methods["providers.connect"]["params"]) => told(connectAndRefresh(params)),
    edit: (params: Methods["providers.edit"]["params"]) => told(connectAndRefresh(params)),
    disconnect: (params: Methods["providers.disconnect"]["params"]) => told(disconnect(params)),
    signIn: (params: Methods["providers.signIn"]["params"]) => told(signIn(params)),
    test: ({ id }: Methods["providers.test"]["params"]) => told(action(id, false)),
    refreshModels: ({ id }: Methods["providers.refreshModels"]["params"]) => told(action(id, true)),
    /** Providers already signed in on this machine that the person never connected or disconnected are connected once. */
    async connectAmbient(): Promise<void> {
      const saved = read();
      for (const e of options.catalog())
        if (e.ambient && saved[e.id] === undefined) await this.signIn({ id: e.id });
    },
    /** How to reach a provider that is connected; nothing when it is not, or when its plugin was taken out. */
    configured(id: Id): Config | undefined {
      if (!ids().includes(id)) return undefined;
      const r = row(id);
      return r.status === "Connected" ? read()[id] : undefined;
    },
  };
}

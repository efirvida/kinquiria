import type { CredentialsStore } from "./credentials.js";
import { InvalidParams, MethodError } from "./errors.js";
import { type Methods, MODEL_PROVIDERS, providerModelSchema } from "./methods.js";
import { validate } from "./schema.js";
import { safeEndpoint } from "./settings.js";
import { readConfiguration, writeConfiguration } from "./settings-store.js";

type Row = Methods["providers.list"]["result"]["providers"][number];
export type ProviderModel = Row["models"][number];
type Id = Row["id"];
type Config = { id: Id; authMethod: Row["authMethod"]; baseUrl?: string };
type Saved = Config & { connected: boolean; models: readonly ProviderModel[] };
/** The host explicitly supplies a granted network transport. Never probed at startup or in list. */
export interface ProviderNetwork {
  online(): boolean;
  test(config: Config, credential: string | undefined): Promise<void>;
  models(config: Config, credential: string | undefined): Promise<readonly ProviderModel[]>;
}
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
      const family =
        /claude|gpt|gemini|qwen|llama|mistral|deepseek|o[134](?=\b|-)/i
          .exec(id)?.[0]
          ?.toLowerCase() ??
        id.split(/[/:.-]/)[0] ??
        id;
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

const NAMES = [
  "Anthropic",
  "OpenAI",
  "Google",
  "OpenRouter",
  "Ollama",
  "LM Studio",
  "OpenAI-compatible endpoint",
];
const SUBSCRIPTION =
  "Subscription sign-in is not yet verified in this app; use an API key instead.";
const defaults = (id: Id): Saved => ({
  id,
  authMethod: ["ollama", "lmstudio"].includes(id)
    ? "local"
    : id === "compatible"
      ? "compatible"
      : "api_key",
  connected: false,
  models: [],
});

export function createProvidersService(options: {
  path: string;
  credentials: CredentialsStore;
  network?: ProviderNetwork;
}) {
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
      throw new MethodError("rejected", "Invalid provider configuration.");
    for (const [id, entry] of Object.entries(data)) {
      if (
        !MODEL_PROVIDERS.includes(id as Id) ||
        !entry ||
        typeof entry !== "object" ||
        Object.keys(entry).some(
          (key) => !["id", "authMethod", "baseUrl", "connected", "models"].includes(key),
        )
      )
        throw new MethodError(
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
        throw new MethodError("rejected", "Invalid provider configuration.");
      check(v);
    }
    return data as Partial<Record<Id, Saved>>;
  };
  const key = (id: Id) => `provider:${id}`;
  const check = (config: Config): void => {
    const supported =
      config.id === "ollama" || config.id === "lmstudio"
        ? ["local"]
        : config.id === "compatible"
          ? ["compatible"]
          : ["api_key", ...(["openai", "anthropic"].includes(config.id) ? ["subscription"] : [])];
    if (!supported.includes(config.authMethod))
      throw new InvalidParams("This authentication method is not supported by this provider.");
    if (["local", "compatible"].includes(config.authMethod) && !config.baseUrl)
      throw new InvalidParams("An endpoint base URL is required.");
    if (config.baseUrl && !safeEndpoint(config.baseUrl))
      throw new InvalidParams(
        "Endpoint must be an HTTP URL without credentials, query or fragment.",
      );
    if (config.authMethod === "local" && config.baseUrl) {
      const url = new URL(config.baseUrl);
      if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
        throw new InvalidParams("Local endpoints must use a loopback address.");
    }
  };
  const row = (id: Id): Row => {
    const saved = read()[id] ?? defaults(id);
    const credential = options.credentials.status(key(id));
    const missing = saved.authMethod === "api_key" && !credential.set;
    const state = transient.get(id);
    return {
      id,
      name: NAMES[MODEL_PROVIDERS.indexOf(id)] ?? id,
      authMethod: saved.authMethod,
      status: state?.status ?? (saved.connected && !missing ? "Connected" : "Not connected"),
      models: saved.models,
      modelCount: saved.models.length,
      credential,
      ...(saved.baseUrl ? { baseUrl: saved.baseUrl } : {}),
      ...(state?.reason
        ? { reason: state.reason }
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
      return result(params.id, "not_available", SUBSCRIPTION);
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
  const action = async (id: Id, refresh: boolean) => {
    const config = read()[id];
    if (!config?.connected) return result(id, "not_available", "Connect this provider first.");
    if (!options.network?.online())
      return result(id, "offline", "offline: no network connection or grant; nothing was sent.");
    const generation = bump(id);
    const stale = () => generations.get(id) !== generation;
    const changed = () =>
      result(id, "not_available", "The provider connection changed while the request was running.");
    transient.set(id, { status: "Checking" });
    try {
      const credential = options.credentials.get(key(id));
      if (config.authMethod === "api_key" && !credential) throw new Error("missing");
      if (refresh) {
        const models = await options.network.models(config, credential);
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
      } else await options.network.test(config, credential);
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
  return {
    list: (): Methods["providers.list"]["result"] => {
      const providers = MODEL_PROVIDERS.map(row);
      const agentAvailable = providers.some((provider) => provider.status === "Connected");
      return {
        providers,
        agentAvailable,
        ...(agentAvailable ? {} : { reason: "Connect a provider to use the agent" }),
        subscription: { status: "not_available", reason: SUBSCRIPTION },
      };
    },
    connect: write,
    edit: write,
    disconnect({ id }: Methods["providers.disconnect"]["params"]) {
      const data = read();
      options.credentials.clear(key(id));
      data[id] = { ...(data[id] ?? defaults(id)), connected: false, models: [] };
      writeConfiguration(options.path, data);
      bump(id);
      transient.delete(id);
      return result(id, "ok");
    },
    test: ({ id }: Methods["providers.test"]["params"]) => action(id, false),
    refreshModels: ({ id }: Methods["providers.refreshModels"]["params"]) => action(id, true),
    configured(id: Id): Config | undefined {
      const r = row(id);
      return r.status === "Connected" ? read()[id] : undefined;
    },
  };
}

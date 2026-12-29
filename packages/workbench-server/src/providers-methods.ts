/** Model providers, their credentials and the plugins: the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import { array, bool, int, lit, nonEmpty, num, object, oneOf, str, tagged } from "./schema.js";

/** Endpoints the person runs or names; every other provider comes from the model library (Pi) catalog. */
export const ENDPOINT_PROVIDERS = ["ollama", "lmstudio", "compatible"] as const;

export const model = object({ provider: nonEmpty(), id: nonEmpty(), family: nonEmpty() });

/** Write-only credential input; results carry presence/source, never value or a key suffix. */
export const credentialInput = tagged("kind", {
  value: object({ kind: lit("value"), value: nonEmpty() }),
  environment: object({ kind: lit("environment"), name: nonEmpty() }),
});

const credentialStatus = object(
  { set: bool(), source: oneOf(["none", "stored", "environment"]) },
  { environment: str() },
);

const authMethod = oneOf(["api_key", "subscription", "local", "compatible"]);

export const providerModelSchema = object(
  { id: nonEmpty(), name: nonEmpty(), family: nonEmpty() },
  {
    contextWindow: int(),
    /** Dollars for a million tokens, by the list prices that the model library knows. */
    price: object({ input: num(), output: num() }),
  },
);

const providerRow = object(
  {
    id: nonEmpty(),
    name: str(),
    status: oneOf(["Connected", "Not connected", "Checking", "Error"]),
    authMethod,
    methods: array(authMethod),
    modelCount: int(),
    models: array(providerModelSchema),
    credential: credentialStatus,
  },
  { baseUrl: str(), reason: str() },
);

const providerWrite = object(
  { id: nonEmpty(), authMethod },
  { baseUrl: nonEmpty(), credential: credentialInput },
);

const providerResult = object(
  { status: oneOf(["ok", "offline", "error", "not_available"]), provider: providerRow },
  { reason: str() },
);

const subscriptionAvailability = object(
  { status: oneOf(["available", "not_available"]) },
  { reason: nonEmpty() },
);

const pluginRow = object(
  { id: nonEmpty(), name: nonEmpty(), providers: array(str()) },
  { error: str() },
);

const pluginsResult = object({ plugins: array(pluginRow) });

const detectedPlugin = object({ id: nonEmpty(), name: nonEmpty(), package: nonEmpty() });

const registryPackage = object({
  name: nonEmpty(),
  version: nonEmpty(),
  description: str(),
  installed: bool(),
});

export const PROVIDERS_METHODS = {
  /** Plugins this machine could use: found without running anything (the program they drive is on PATH). */
  "plugins.detect": { params: empty, result: object({ detected: array(detectedPlugin) }) },
  /** The app's own plugins (Pi packages kept in its own environment), global to the user. Loading one runs its code. */
  "plugins.list": { params: empty, result: pluginsResult },
  /** One explicit request to the plugin registry (npm packages tagged for Pi). */
  "plugins.search": {
    params: object({ query: str() }),
    /** `left`: how many were found that add no models, which are not in `results`. */
    result: object({ results: array(registryPackage), left: int() }),
  },
  /** Downloads a package into the app's own environment (install scripts never run), loads it, and keeps it only if it adds a provider. */
  "plugins.install": { params: object({ name: nonEmpty() }), result: pluginsResult },
  /** Loads the plugins again, for one that did not load. */
  "plugins.retry": { params: empty, result: pluginsResult },
  /** A local folder or file the person names by its full path. */
  "plugins.add": { params: object({ path: nonEmpty() }), result: pluginsResult },
  "plugins.remove": { params: object({ id: nonEmpty() }), result: pluginsResult },
  "providers.list": {
    params: empty,
    result: object(
      {
        providers: array(providerRow),
        subscription: subscriptionAvailability,
        agentAvailable: bool(),
      },
      { reason: str() },
    ),
  },
  "providers.connect": { params: providerWrite, result: providerResult },
  "providers.edit": { params: providerWrite, result: providerResult },
  "providers.disconnect": {
    params: object({ id: nonEmpty() }),
    result: providerResult,
  },
  /** Starts the provider's own browser login; the person opens `authUrl`, then `providers.list` reports the outcome. */
  "providers.signIn": {
    params: object({ id: nonEmpty() }),
    result: object(
      { status: oneOf(["ok", "offline", "error", "not_available"]), provider: providerRow },
      { reason: str(), authUrl: nonEmpty() },
    ),
  },
  /** Explicit network actions only. Offline returns before invoking the transport. */
  "providers.test": { params: object({ id: nonEmpty() }), result: providerResult },
  "providers.refreshModels": {
    params: object({ id: nonEmpty() }),
    result: providerResult,
  },
} as const;

export const PROVIDERS_EVENTS = {
  /** The providers on offer changed on their own (plugins finished loading); read `providers.list` again. */
  "providers.changed": object({}),
} as const;

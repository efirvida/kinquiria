import { homedir } from "node:os";
import { join } from "node:path";
import { CREDENTIAL_ACTIONS, DISCOVERY_PROVIDERS, SEARCH_RESULT_LIMIT, credentialAction, searchProviders } from "../dist/index.js";

const string = { type: "string", minLength: 1 };

/** Where provider keys live when they are not in the environment. Owner-only file; never inside a workspace. */
function credentialsPath(env) {
  if (env.GENTLE_SCIENCE_CREDENTIALS) return env.GENTLE_SCIENCE_CREDENTIALS;
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "gentle-science", "credentials.json");
}

function result(details) {
  return { content: [{ type: "text", text: JSON.stringify(details) }], details };
}

/** Provider credentials and bounded multi-provider search. Keys are typed by a person, never by the model. */
export default function discovery(pi) {
  pi.registerTool({
    name: "discovery_credentials",
    label: "Provider credentials",
    description:
      "Show which provider API keys are set (never their values), or ask the person to set or clear one. Setting opens a dialog where the person types the key; the key is not an argument, is not shown to the model, and goes to an owner-only file. Without an interactive session, set the environment variable named in the error instead.",
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    parameters: {
      type: "object",
      properties: { action: { type: "string", enum: [...CREDENTIAL_ACTIONS] }, name: { ...string, description: "Credential name, for set and clear" } },
      required: ["action"],
      additionalProperties: false,
    },
    async execute(_id, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const ui = { hasUI: Boolean(ctx?.hasUI), input: (title, placeholder) => ctx.ui.input(title, placeholder, { signal }) };
      return result(await credentialAction(params, { credentialsPath: credentialsPath(process.env), env: process.env, ui }));
    },
  });
  pi.registerTool({
    name: "discovery_search",
    label: "Search literature providers",
    description: `Search scientific databases (${DISCOVERY_PROVIDERS.join(", ")}) with one boolean query, e.g. "finite element" AND (mesh OR grid) NOT linear; title:/abstract:/author: prefixes are accepted where a provider can express them. Uses the network and the keys that are set; a provider without its key is reported unavailable. A provider that cannot express the query says so instead of approximating. requestBudget (1 to 50) caps the HTTP requests of the whole search. Returns at most ${SEARCH_RESULT_LIMIT} summaries and a per-provider coverage record; results are not exhaustive and empty results are not evidence of absence. Nothing is admitted to a library. With workspace and savePath the raw run is kept in the workspace for later ingestion.`,
    executionMode: "sequential",
    defaultActive: false, // exposed on demand by capability_describe (extensions/capabilities.js)
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    parameters: {
      type: "object",
      properties: {
        query: string,
        providers: { type: "array", items: { type: "string", enum: DISCOVERY_PROVIDERS }, uniqueItems: true },
        limit: { type: "integer", minimum: 1, maximum: 100 },
        yearFrom: { type: "integer", minimum: 1500, maximum: 2200 },
        yearTo: { type: "integer", minimum: 1500, maximum: 2200 },
        requestBudget: { type: "integer", minimum: 1, maximum: 50 },
        workspace: string,
        savePath: string,
      },
      required: ["query", "requestBudget"],
      additionalProperties: false,
    },
    async execute(_id, params, signal) {
      signal?.throwIfAborted();
      return result(await searchProviders(params, { credentialsPath: credentialsPath(process.env), env: process.env }));
    },
  });
}

import type { CapabilityEntry } from "./manifests.js";
import { CapabilityRegistry } from "./registry.js";
import { toolResult } from "./tool-result.js";

/** The part of Pi's `ExtensionAPI` this module uses. */
export interface PiLike {
  registerTool(tool: ToolSpec): void;
  getAllTools(): {
    name: string;
    description: string;
    parameters: unknown;
    annotations?: { readOnlyHint?: boolean };
  }[];
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
}

export interface ToolSpec {
  name: string;
  label: string;
  description: string;
  promptSnippet?: string;
  parameters: unknown;
  execute(
    id: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: unknown,
    ctx?: ToolContext,
  ): Promise<unknown>;
}

/** The part of Pi's `ExtensionToolContext` `capability_call` uses: nested tool calls (Pi 1.11). */
export interface ToolContext {
  /** The folder of the session: the project. */
  readonly cwd?: string;
  executeTool?(
    name: string,
    args: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<{ result: { content?: { type: string; text?: string }[] }; isError: boolean }>;
}

const string = { type: "string", minLength: 1 };

/**
 * Lazy exposure: the model is told the namespaces and gets three tools.
 * A capability's own tool is registered but inactive until `capability_describe` activates it,
 * so the declared tool payload grows with capabilities used, not with capabilities installed.
 *
 * A provider bridge that fixes the tool list when a prompt starts (`pi-claude`) never sees a tool
 * activated during that same answer, so `capability_call` runs a capability's tool through Pi's
 * nested tool call (`ctx.executeTool`: the tool's own schema validation, hooks and session context).
 * The gates of a tool that changes something (the question to the person, what the project allows)
 * are in the tool and in those hooks, so they hold here as well. Such a tool must be described first:
 * the model has then read its limits and its parameters.
 */
export function capabilityExtension(entries: readonly CapabilityEntry[]): (pi: PiLike) => void {
  const registry = new CapabilityRegistry();
  const tools = new Map<string, string>();
  for (const entry of entries) {
    registry.register(entry.manifest, [entry.tool]);
    tools.set(entry.manifest.capability, entry.tool);
  }
  const namespaces = registry.namespaces();
  const toolNames = new Set(tools.values());

  return (pi) => {
    pi.registerTool({
      name: "capability_search",
      label: "Search capabilities",
      description: `Discover research capabilities. Namespaces: ${namespaces.join(", ")}. With no arguments, lists the namespaces; with namespace and/or query, searches by text or tool name and lists matching capabilities (id, kind, description, tool). Use capability_describe on one to use it.`,
      promptSnippet: `capability_search: find capabilities by namespace (${namespaces.join(", ")}) or text`,
      parameters: {
        type: "object",
        properties: { query: string, namespace: { type: "string", enum: namespaces } },
        additionalProperties: false,
      },
      async execute(_id, params) {
        const { query, namespace } = params as { query?: string; namespace?: string };
        if (query === undefined && namespace === undefined) return toolResult({ namespaces });
        return toolResult({
          capabilities: registry.search({
            ...(query !== undefined && { query }),
            ...(namespace !== undefined && { namespace }),
          }),
        });
      },
    });
    pi.registerTool({
      name: "capability_describe",
      label: "Describe a capability",
      description:
        "Return the manifests (including limitations) and parameter schemas of one or more capabilities, and enable their tools at once: call them in your next step of this same answer. Never stop to tell the person a tool will be available later. A tool that is not in your tool list is run with capability_call.",
      promptSnippet:
        "capability_describe: enable capabilities' tools, then call them right away in the same answer",
      parameters: {
        type: "object",
        properties: {
          capability: string,
          capabilities: {
            type: "array",
            items: string,
            minItems: 1,
            maxItems: 8,
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
      async execute(_id, params) {
        const { capability, capabilities } = params as {
          capability?: string;
          capabilities?: string[];
        };
        const ids = [...new Set([...(capability ? [capability] : []), ...(capabilities ?? [])])];
        if (ids.length === 0) throw new Error("name a capability or capabilities");
        const described = ids.map((id) => {
          const manifest = registry.describe(id);
          const tool = tools.get(id);
          if (manifest === undefined || tool === undefined)
            throw new Error(`unknown capability: ${id}`);
          const registered = pi.getAllTools().find((t) => t.name === tool);
          if (registered === undefined) throw new Error(`capability tool not registered: ${tool}`);
          return { manifest, parameters: registered.parameters, tool };
        });
        const active = pi.getActiveTools();
        const added = described.map((d) => d.tool).filter((t) => !active.includes(t));
        if (added.length > 0) pi.setActiveTools([...active, ...added]);
        const names = described.map((d) => d.tool).join(", ");
        // Reachable at once through capability_call, whatever the provider forwards.
        const next = `Enabled now: call ${names} in your next step; do not wait for the person. If a tool is not in your tool list, run it with capability_call({tool: "<name>", arguments: {...}}) using the parameters above.`;
        // One capability keeps the earlier shape, so existing callers read it as before.
        return toolResult(
          described.length === 1 ? { ...described[0], next } : { capabilities: described, next },
        );
      },
    });
    pi.registerTool({
      name: "capability_call",
      label: "Call a capability",
      description:
        "Run a capability's tool by name when it is not in your tool list (for example right after capability_describe): capability_call({tool, arguments}) or capability_call({capability, arguments}). Same parameters, result and questions to the person as the tool itself. A tool that changes something must be described first.",
      promptSnippet: "capability_call: run a capability's tool that is not in your tool list",
      parameters: {
        type: "object",
        properties: {
          tool: string,
          capability: string,
          arguments: { type: "object", additionalProperties: true },
        },
        additionalProperties: false,
      },
      async execute(_id, params, signal, _onUpdate, ctx) {
        const {
          tool,
          capability,
          arguments: args,
        } = params as {
          tool?: string;
          capability?: string;
          arguments?: Record<string, unknown>;
        };
        if (tool === undefined && capability === undefined)
          throw new Error("name a tool or a capability");
        if (tool !== undefined && capability !== undefined)
          throw new Error("name only one of tool and capability");
        let name = tool;
        if (capability !== undefined) {
          name = tools.get(capability);
          if (name === undefined) throw new Error(`unknown capability: ${capability}`);
        }
        // Only this extension's capability tools: the model cannot name any other tool through here.
        if (name === undefined || !toolNames.has(name))
          throw new Error(`unknown capability tool: ${name}`);
        const registered = pi.getAllTools().find((t) => t.name === name);
        if (registered === undefined) throw new Error(`capability tool not registered: ${name}`);
        if (registered.annotations?.readOnlyHint !== true && !pi.getActiveTools().includes(name))
          throw new Error(
            `${name} is not read-only: read its limits with capability_describe first, then call it`,
          );
        if (ctx?.executeTool === undefined)
          throw new Error("this host cannot run nested tool calls; use capability_describe");
        // Where the project is, is known: a call that leaves it out is not one more step.
        const asks = (registered.parameters as { properties?: object } | undefined)?.properties;
        const given =
          asks !== undefined && "workspace" in asks && ctx.cwd !== undefined
            ? { workspace: ctx.cwd, ...args }
            : (args ?? {});
        const outcome = await ctx.executeTool(name, given, { ...(signal && { signal }) });
        if (outcome.isError) {
          const text = (outcome.result.content ?? []).map((c) => c.text ?? "").join("\n");
          throw new Error(text === "" ? `${name} failed` : text);
        }
        return outcome.result;
      },
    });
  };
}

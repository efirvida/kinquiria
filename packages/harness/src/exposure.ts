import type { CapabilityEntry } from "./manifests.js";
import { CapabilityRegistry } from "./registry.js";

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
  executeTool?(
    name: string,
    args: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<{ result: { content?: { type: string; text?: string }[] }; isError: boolean }>;
}

const string = { type: "string", minLength: 1 };

function result(details: Record<string, unknown>) {
  return { content: [{ type: "text", text: JSON.stringify(details) }], details };
}

/**
 * Lazy exposure (ARCHITECTURE.md §10.4): the model is told the namespaces and gets three tools.
 * A capability's own tool is registered but inactive until `capability_describe` activates it,
 * so the declared tool payload grows with capabilities used, not with capabilities installed.
 *
 * A provider bridge that fixes the tool list when a prompt starts (`pi-claude`) never sees a tool
 * activated during that same answer, so `capability_call` runs a read-only capability's tool
 * through Pi's nested tool call (`ctx.executeTool`: the tool's own schema validation, hooks and
 * session context). Only a tool that declares `readOnlyHint: true` is reachable: a write has its
 * own gates (a person's confirmation, attribution) and is only ever called as itself.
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
        if (query === undefined && namespace === undefined) return result({ namespaces });
        return result({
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
        "Return the manifests (including limitations) and parameter schemas of one or more capabilities, and enable their tools at once: call them in your next step of this same answer. Never stop to tell the person a tool will be available later. A read-only tool that is not in your tool list is run with capability_call.",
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
        const readOnly = (tool: string) =>
          pi.getAllTools().find((t) => t.name === tool)?.annotations?.readOnlyHint === true;
        const unreadable = described.filter((d) => !readOnly(d.tool)).map((d) => d.tool);
        const names = described.map((d) => d.tool).join(", ");
        // Read-only tools are reachable at once through capability_call, whatever the provider forwards.
        // The others are only ever called as themselves, and a provider that fixes its tool list per
        // prompt shows them from the person's next message: say so instead of promising more.
        const next = [
          `Enabled now: call ${names} in your next step; do not wait for the person.`,
          described.length > unreadable.length &&
            `If a read-only tool is not in your tool list, run it with capability_call({tool: "<name>", arguments: {...}}) using the parameters above.`,
          unreadable.length > 0 &&
            `${unreadable.join(", ")} can only be called as itself: if it is not in your tool list yet, it is there from the person's next message; say that plainly.`,
        ]
          .filter(Boolean)
          .join(" ");
        // One capability keeps the earlier shape, so existing callers read it as before.
        return result(
          described.length === 1 ? { ...described[0], next } : { capabilities: described, next },
        );
      },
    });
    pi.registerTool({
      name: "capability_call",
      label: "Call a read-only capability",
      description:
        "Run a read-only capability's tool by name when it is not in your tool list (for example right after capability_describe): capability_call({tool, arguments}) or capability_call({capability, arguments}). Same parameters and result as the tool itself. Refuses anything that is not read-only.",
      promptSnippet:
        "capability_call: run a read-only capability's tool that is not in your tool list",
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
        if (registered.annotations?.readOnlyHint !== true)
          throw new Error(
            `${name} is not read-only: capability_describe it and call it as itself; it has its own gates`,
          );
        if (ctx?.executeTool === undefined)
          throw new Error("this host cannot run nested tool calls; use capability_describe");
        const outcome = await ctx.executeTool(name, args ?? {}, { ...(signal && { signal }) });
        if (outcome.isError) {
          const text = (outcome.result.content ?? []).map((c) => c.text ?? "").join("\n");
          throw new Error(text === "" ? `${name} failed` : text);
        }
        return outcome.result;
      },
    });
  };
}

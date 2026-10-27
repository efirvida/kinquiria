import type { CapabilityEntry } from "./manifests.js";
import { CapabilityRegistry } from "./registry.js";

/** The part of Pi's `ExtensionAPI` this module uses. */
export interface PiLike {
  registerTool(tool: ToolSpec): void;
  getAllTools(): { name: string; description: string; parameters: unknown }[];
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
}

export interface ToolSpec {
  name: string;
  label: string;
  description: string;
  promptSnippet?: string;
  parameters: unknown;
  execute(id: string, params: Record<string, unknown>): Promise<unknown>;
}

const string = { type: "string", minLength: 1 };

function result(details: Record<string, unknown>) {
  return { content: [{ type: "text", text: JSON.stringify(details) }], details };
}

/**
 * Lazy exposure (ARCHITECTURE.md §10.4): the model is told the namespaces and gets two tools.
 * A capability's own tool is registered but inactive until `capability_describe` activates it,
 * so the declared tool payload grows with capabilities used, not with capabilities installed.
 */
export function capabilityExtension(entries: readonly CapabilityEntry[]): (pi: PiLike) => void {
  const registry = new CapabilityRegistry();
  const tools = new Map<string, string>();
  for (const entry of entries) {
    registry.register(entry.manifest, [entry.tool]);
    tools.set(entry.manifest.capability, entry.tool);
  }
  const namespaces = registry.namespaces();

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
        "Return the manifests (including limitations) and parameter schemas of one or more capabilities, and enable their tools at once: call them in your next step of this same answer. Never stop to tell the person a tool will be available later.",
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
        const next = `Enabled now: call ${described.map((d) => d.tool).join(", ")} in your next step; do not wait for the person.`;
        // One capability keeps the earlier shape, so existing callers read it as before.
        return result(
          described.length === 1 ? { ...described[0], next } : { capabilities: described, next },
        );
      },
    });
  };
}

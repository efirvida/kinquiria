import { MEMORY_LIMITS, MEMORY_TYPES, memoryLine, openMemory } from "../dist/index.js";
import { result, tellOnce } from "./_shared.js";

const string = { type: "string", minLength: 1 };
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/**
 * The project's agent memory (ADR-0024): what was said, decided and found in conversations with
 * the person, shared by every non-blind agent and never across projects. The project is the
 * session's working directory, set by the workbench, so a model cannot name another project.
 * Blind postures (reviewer, judge) do not list these tools.
 */
export function memoryTools(pi, workspaceOf) {
  const tool = (name, label, description, properties, required, run, annotations = readOnly) =>
    pi.registerTool({
      name, label, description, executionMode: "sequential", annotations,
      parameters: { type: "object", properties, required, additionalProperties: false },
      async execute(_id, params, signal, _onUpdate, ctx) {
        signal?.throwIfAborted();
        const memory = openMemory(workspaceOf(ctx));
        return result("status" in memory ? memory : await run(memory, params));
      },
    });
  tool("memory_search", "Search memory",
    "Search this project's memory of earlier conversations: the person's preferences, decisions, dead ends and where things are. One short entry per hit. A memory is a reminder, not evidence.",
    { query: string, limit: { type: "integer", minimum: 1, maximum: MEMORY_LIMITS.maxHits } }, ["query"],
    (memory, p) => memory.search(p.query, p.limit));
  tool("memory_get", "Read a memory", "Read one memory of this project in full.",
    { id: { type: "integer", minimum: 1 } }, ["id"], (memory, p) => memory.get(p.id));
  tool("memory_save", "Save a memory",
    "Save a short memory for later conversations in this project: a preference or decision of the person, a dead end, where something is. Give a topic to update an earlier memory on the same subject instead of adding another. Never research content or secrets.",
    {
      title: { ...string, maxLength: MEMORY_LIMITS.titleChars },
      content: { ...string, maxLength: MEMORY_LIMITS.contentChars },
      type: { type: "string", enum: MEMORY_TYPES },
      topic: { ...string, description: "A stable key such as preference/citation-style" },
    }, ["title", "content", "type"],
    (memory, p) => memory.save(p),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
}

export default function memory(pi) {
  memoryTools(pi, (ctx) => ctx?.cwd ?? process.cwd());
  pi.on("before_agent_start", async (_event, ctx) => {
    const opened = openMemory(ctx?.cwd ?? process.cwd(), { timeoutMs: 500 });
    const state = "status" in opened ? opened : await opened.available();
    // Its program can be running in one turn and not in the next: that is told, not written into the instructions.
    return tellOnce(ctx, "memory", memoryLine(state));
  });
}

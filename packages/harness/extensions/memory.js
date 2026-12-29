import { MEMORY_LIMITS, MEMORY_TYPES, memoryLine, openMemory } from "../dist/index.js";
import { result } from "./_shared.js";

const string = { type: "string", minLength: 1 };
const list = (description) => ({ type: "array", maxItems: 8, items: { ...string, maxLength: 200 }, description });
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** The conversation a memory comes from. @param {any} ctx */
const ofConversation = (ctx) => {
  const conversation = ctx?.sessionManager?.getSessionId?.();
  return conversation === undefined ? {} : { conversation };
};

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
        const memory = openMemory(workspaceOf(ctx), ofConversation(ctx));
        return result("status" in memory ? memory : await run(memory, params));
      },
    });
  tool("memory_search", "Search memory",
    "Search this project's memory of earlier conversations: the person's preferences, decisions, dead ends and where things are. One short entry per hit. Search in English, with the words that matter. replacedBy: a later memory took its place, so it does not hold. A memory is a reminder, not evidence.",
    { query: string, limit: { type: "integer", minimum: 1, maximum: MEMORY_LIMITS.maxHits } }, ["query"],
    (memory, p) => memory.search(p.query, p.limit));
  tool("memory_get", "Read a memory", "Read one memory of this project in full.",
    { id: { type: "integer", minimum: 1 } }, ["id"], (memory, p) => memory.get(p.id));
  tool("memory_save", "Save a memory",
    "Save a short memory for later conversations in this project: a preference or decision of the person, a dead end, where something is. Write it in English, with names, quotations and terms as the person wrote them. Give a topic to update an earlier memory on the same subject instead of adding another. When it changes something remembered, give that memory's id in replaces. The answer names memories that are close: when one of them does not hold any more, save again with the same title and replaces. Never research content or secrets.",
    {
      title: { ...string, maxLength: MEMORY_LIMITS.titleChars },
      content: { ...string, maxLength: MEMORY_LIMITS.contentChars },
      type: { type: "string", enum: MEMORY_TYPES },
      topic: { ...string, description: "A stable key such as preference/citation-style" },
      replaces: { type: "integer", minimum: 1, description: "The id of the memory that does not hold any more because of this one" },
    }, ["title", "content", "type"],
    (memory, p) => memory.save(p),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  tool("memory_conclude", "Remember this conversation",
    "Keep what this conversation came to, for the next ones: when a piece of work ends, or before the person leaves. In English, short, from what happened here only. Called again in the same conversation, it takes the place of the earlier one.",
    {
      goal: { ...string, maxLength: 200, description: "What the person wanted" },
      done: list("What was made or decided, with the names of files, notes and claims"),
      found: list("What was found out, dead ends included"),
      next: list("What is left to do"),
    }, ["goal", "done"],
    (memory, p) => memory.conclude([
      p.goal.trim(),
      ...[["Done", p.done], ["Found", p.found], ["Next", p.next]].flatMap(([head, lines]) => lines?.length ? [`${head}: ${lines.map((line) => line.trim()).join("; ")}`] : []),
    ].join("\n")),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
}

export default function memory(pi) {
  memoryTools(pi, (ctx) => ctx?.cwd ?? process.cwd());
  pi.on("before_agent_start", async (_event, ctx) => {
    // A session that has not these tools, because it answers only from the person's sources, is told nothing of what they hold.
    const active = pi.getActiveTools?.();
    const has = (/** @type {string} */ name) => active === undefined || active.includes(name);
    if (!has("memory_search")) return undefined;
    const told = (ctx?.sessionManager?.getBranch?.() ?? []).findLast((entry) => entry.type === "custom_message" && entry.customType === "memory");
    const opened = openMemory(ctx?.cwd ?? process.cwd(), { ...ofConversation(ctx), timeoutMs: 500 });
    const line = memoryLine("status" in opened ? opened : await opened.available(), has);
    // Its program can be running in one turn and not in the next: that is told, not written into the instructions.
    // What is remembered is told once, in the first turn in which it can be read.
    const start = told?.details?.started === true || "status" in opened ? undefined : await opened.start();
    const started = told?.details?.started === true || typeof start === "string";
    if (told?.content?.startsWith(line) && (typeof start !== "string" || start === "")) return undefined;
    const content = typeof start !== "string" || start === "" ? line : `${line}\n\n${start}`;
    return { message: { customType: "memory", content, display: false, details: { started } } };
  });
}

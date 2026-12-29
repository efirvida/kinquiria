/**
 * Agent memory, one per project — ADR-0024. Conversation memory shared by every non-blind agent,
 * kept in Engram and reached over its local HTTP API. The project is taken from the project's
 * own `project.yaml`, never from a model argument; every call carries it and every answer is
 * checked against it, because Engram returns an observation by id whatever its project. When
 * Engram cannot be reached the result says so: memory is never silently empty.
 */

import { randomUUID } from "node:crypto";
import { envSetting } from "./env.js";
import { readProject } from "./project.js";

export const MEMORY_TYPES = [
  "preference",
  "decision",
  "discovery",
  "location",
  "dead_end",
  "note",
] as const;
export type MemoryType = (typeof MEMORY_TYPES)[number];

/** The type of a memory the person wrote over: no agent saves with it, so whose words they are is never lost. */
export const PERSON_MEMORY = "person";
/** What a conversation came to, written by the agent that had it; one for each conversation. */
export const CONVERSATION_MEMORY = "conversation";

export const MEMORY_LIMITS = Object.freeze({
  defaultHits: 5,
  maxHits: 20,
  hitChars: 500,
  titleChars: 120,
  contentChars: 2000,
  maxListed: 1000,
  /** What a conversation begins with. */
  startChars: 3000,
  /** The most of it that the person's own words take, and the conversations with them. */
  startOwnChars: 2000,
  startWithConversationsChars: 2600,
  startEntryChars: 300,
  startConversations: 3,
  startOthers: 12,
  timeoutMs: 2000,
});

export interface MemoryHit {
  readonly id: number;
  readonly type: string;
  readonly title: string;
  readonly content: string;
  readonly topic?: string;
  readonly updated: string;
  readonly truncated?: true;
  /** The id of the later memory that took its place. */
  readonly replacedBy?: number;
}

/** A memory as it was, until it was changed. */
export type MemoryVersion = Pick<MemoryHit, "title" | "content"> & { readonly at: string };

/** A memory about the same as the one that was just saved: whoever saved says whether both hold. */
export type CloseMemory = Pick<MemoryHit, "id" | "title" | "content">;
export type SavedMemory = {
  readonly id: number;
  readonly close?: readonly CloseMemory[];
  /** Why the memory it was to replace still holds. */
  readonly notReplaced?: string;
};

const wordsOf = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .match(/[\p{L}\p{N}]{4,}/gu) ?? [],
  );
/** Whether half of the words of a title, two at least, are in the other memory. */
function isClose(title: string, other: Pick<MemoryHit, "title" | "content">): boolean {
  const words = [...wordsOf(title)];
  const theirs = wordsOf(`${other.title} ${other.content}`);
  const shared = words.filter((word) => theirs.has(word)).length;
  return shared >= 2 && shared * 2 >= words.length;
}

export type Unavailable = {
  readonly status: "unavailable";
  readonly reason: string;
  /** Its program is not on this computer. */
  readonly missing?: true;
};
/** Where Engram answers, with the key of this run; or why it does not. */
export type MemoryAddress = { readonly baseUrl: string; readonly token?: string } | Unavailable;
export type MemoryResult<T> = ({ readonly status: "ok" } & T) | Unavailable;

export interface MemoryOptions {
  /**
   * Engram's HTTP API. Without it, `address` says where it is; and without that, the application that runs this process, or
   * KINQUIRIA_ENGRAM_URL. An Engram that nobody named is not looked for: it would be the person's own.
   */
  readonly baseUrl?: string;
  readonly address?: () => Promise<MemoryAddress>;
  readonly token?: string;
  readonly timeoutMs?: number;
  readonly fetch?: typeof fetch;
  /** The conversation that remembers. Without it, the memory is of the project's agents in general. */
  readonly conversation?: string;
}

/** The Engram project of a research project, or why there is none. */
export function memoryProject(workspace: string): { project: string } | Unavailable {
  let descriptor: ReturnType<typeof readProject>;
  try {
    descriptor = readProject(workspace);
  } catch (error) {
    return {
      status: "unavailable",
      reason: `project.yaml could not be read: ${(error as Error).message}`,
    };
  }
  const id = descriptor?.project.id;
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(id))
    return {
      status: "unavailable",
      reason: "the project has no project.yaml with a project id, so it has no memory",
    };
  return { project: `gs-${id}` };
}

/** Where the application keeps the memory; it is put there by the process that runs the agent. */
const PORT = Symbol.for("kinquiria.memory");
async function whereItIs(): Promise<MemoryAddress> {
  const port = (globalThis as Record<symbol, unknown>)[PORT] as MemoryOptions["address"];
  if (port !== undefined) return port();
  const baseUrl = envSetting("ENGRAM_URL");
  const token = process.env.ENGRAM_HTTP_TOKEN;
  return baseUrl === undefined
    ? { status: "unavailable", reason: "nobody said where Engram is", missing: true }
    : { baseUrl, ...(token ? { token } : {}) };
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class EngramMemory {
  readonly #address: () => Promise<MemoryAddress>;
  readonly #timeout: number;
  readonly #fetch: typeof fetch;
  readonly #session: string;

  constructor(
    readonly project: string,
    private readonly directory: string,
    options: MemoryOptions = {},
  ) {
    const { baseUrl, token } = options;
    this.#address =
      baseUrl === undefined
        ? (options.address ?? whereItIs)
        : async () => ({ baseUrl, ...(token ? { token } : {}) });
    this.#timeout = options.timeoutMs ?? MEMORY_LIMITS.timeoutMs;
    this.#fetch = options.fetch ?? fetch;
    this.#session = `${project}-${options.conversation ?? "agents"}`;
  }

  async #call(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ ok: true; value: unknown } | Unavailable> {
    const address = await this.#within(this.#address());
    if ("status" in address) return address;
    const { token } = address;
    const base = address.baseUrl.replace(/\/+$/, "");
    try {
      const response = await this.#fetch(`${base}${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(this.#timeout),
      });
      const value: unknown = await response.json().catch(() => undefined);
      if (response.ok) return { ok: true, value };
      // A project with nothing saved yet is empty, not broken.
      if (object(value) && value.code === "unknown_project") return { ok: true, value: [] };
      const reason =
        object(value) && typeof value.error === "string" ? value.error : `HTTP ${response.status}`;
      return { status: "unavailable", reason: `Engram refused the request: ${reason}` };
    } catch (error) {
      return {
        status: "unavailable",
        reason: `Engram is not reachable at ${base} (${(error as Error).message})`,
      };
    }
  }

  /** A program that is slow to start delays a turn no more than one that is slow to answer. */
  async #within(asked: Promise<MemoryAddress>): Promise<MemoryAddress> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<MemoryAddress>((resolve) => {
      timer = setTimeout(
        () => resolve({ status: "unavailable", reason: "its program, Engram, is still starting" }),
        this.#timeout,
      );
    });
    return Promise.race([asked, late]).finally(() => clearTimeout(timer));
  }

  /**
   * The memories that a later one replaced, by the name that Engram gives to each (`sync_id`), with the id of the one that
   * took its place. One written again after that holds again. When this cannot be asked nothing is said to be old, and the
   * memories are read all the same. `all`: the memories of the project, when they were read already.
   */
  async #replaced(all?: readonly Record<string, unknown>[]): Promise<ReadonlyMap<string, number>> {
    const replaced = new Map<string, number>();
    const params = new URLSearchParams({
      project: this.project,
      status: "judged",
      limit: String(MEMORY_LIMITS.maxListed),
    });
    const answer = await this.#call("GET", `/conflicts?${params}`);
    const relations = "ok" in answer && object(answer.value) ? answer.value.relations : undefined;
    const later = (Array.isArray(relations) ? relations : []).filter(
      (one) => object(one) && one.relation === "supersedes",
    );
    if (later.length === 0) return replaced;
    const read = all === undefined ? await this.#all() : { raw: all };
    const named = new Map(("raw" in read ? read.raw : []).map((raw) => [String(raw.sync_id), raw]));
    // To the second, which is how Engram dates a relation.
    const second = (date: unknown) => String(date ?? "").slice(0, 19);
    for (const { source_id, target_id, created_at } of later) {
      const source = named.get(String(source_id));
      const target = named.get(String(target_id));
      if (source === undefined || target === undefined) continue;
      if (created_at !== undefined && second(target.updated_at) > second(created_at)) continue;
      replaced.set(String(target_id), Number(source.id));
    }
    return replaced;
  }

  /** All of the project, as Engram has it, the newest first. */
  async #all(): Promise<{ raw: Record<string, unknown>[] } | Unavailable> {
    const params = new URLSearchParams({
      project: this.project,
      limit: String(MEMORY_LIMITS.maxListed),
    });
    const answer = await this.#call("GET", `/observations?${params}`);
    if (!("ok" in answer)) return answer;
    if (!Array.isArray(answer.value))
      return { status: "unavailable", reason: "Engram returned an unexpected list" };
    return { raw: answer.value.filter((one) => object(one) && one.project === this.project) };
  }

  #hit(raw: Record<string, unknown>, replaced?: ReadonlyMap<string, number>): MemoryHit {
    const content = String(raw.content ?? "");
    const by = replaced?.get(String(raw.sync_id));
    const cut = content.length > MEMORY_LIMITS.hitChars;
    return {
      id: Number(raw.id),
      type: String(raw.type ?? ""),
      title: String(raw.title ?? ""),
      content: cut ? `${content.slice(0, MEMORY_LIMITS.hitChars)}…` : content,
      ...(typeof raw.topic_key === "string" && raw.topic_key ? { topic: raw.topic_key } : {}),
      updated: String(raw.updated_at ?? raw.created_at ?? ""),
      ...(cut ? { truncated: true as const } : {}),
      ...(by === undefined ? {} : { replacedBy: by }),
    };
  }

  /**
   * Whether Engram answers, for the per-turn line. It is asked twice: while a session opens this process can be busy for
   * longer than the time that is given to Engram, and then it is this process that is late.
   */
  async available(): Promise<true | Unavailable> {
    const first = await this.#call("GET", "/health");
    if ("ok" in first || first.missing === true) return "ok" in first ? true : first;
    const answer = await this.#call("GET", "/health");
    return "ok" in answer ? true : answer;
  }

  async search(
    query: string,
    limit: number = MEMORY_LIMITS.defaultHits,
  ): Promise<MemoryResult<{ hits: MemoryHit[] }>> {
    const capped = Math.min(Math.max(1, Math.trunc(limit)), MEMORY_LIMITS.maxHits);
    // Any of the words, the ones that have them all first: a question is not written with the words of the memory.
    const params = new URLSearchParams({
      q: query,
      project: this.project,
      limit: String(capped),
      match_mode: "any",
    });
    const answer = await this.#call("GET", `/search?${params}`);
    if (!("ok" in answer)) return answer;
    if (!Array.isArray(answer.value))
      return { status: "unavailable", reason: "Engram returned an unexpected search answer" };
    // Defence in depth: whatever the server returns, nothing of another project passes.
    const hits = answer.value
      .filter((raw) => object(raw) && raw.project === this.project)
      .slice(0, capped);
    const replaced = hits.length === 0 ? undefined : await this.#replaced();
    return {
      status: "ok",
      hits: hits.map((raw) => this.#hit(raw as Record<string, unknown>, replaced)),
    };
  }

  /** All that is remembered of the project, the newest first, for the person to look over. */
  async list(): Promise<MemoryResult<{ memories: MemoryHit[] }>> {
    const all = await this.#all();
    if ("status" in all) return all;
    const replaced = await this.#replaced(all.raw);
    return {
      status: "ok",
      memories: all.raw.map((raw) => ({
        ...this.#hit(raw, replaced),
        content: String(raw.content ?? ""),
      })),
    };
  }

  /**
   * What a conversation begins with, short: what the person wrote, what the last conversations came to, and the titles of
   * the rest, the newest first. Nothing that was replaced. Empty when there is nothing to say; what does not fit is said to be
   * there, because the person was told that what they write is read.
   */
  async start(): Promise<string | Unavailable> {
    const listed = await this.list();
    if (listed.status !== "ok") return listed;
    const own = `${CONVERSATION_MEMORY}/${this.#session}`;
    const memories = listed.memories.filter(
      ({ replacedBy, topic }) => replacedBy === undefined && topic !== own,
    );
    const short = ({ content }: MemoryHit) => {
      const line = content.replace(/\s+/g, " ").trim();
      const most = MEMORY_LIMITS.startEntryChars;
      return line.length > most ? `${line.slice(0, most)}… (memory_get has the rest)` : line;
    };
    const parts: [string, string[], number][] = [
      [
        "Written by the person:",
        memories
          .filter(({ type }) => type === PERSON_MEMORY)
          .map((one) => `- [${one.id}] ${one.title}: ${short(one)}`),
        MEMORY_LIMITS.startOwnChars,
      ],
      [
        "What the last conversations came to:",
        memories
          .filter(({ type }) => type === CONVERSATION_MEMORY)
          .slice(0, MEMORY_LIMITS.startConversations)
          .map((one) => `- [${one.id}] ${one.updated.slice(0, 10)}: ${short(one)}`),
        MEMORY_LIMITS.startWithConversationsChars,
      ],
      [
        "Others, the newest first (memory_get reads one):",
        memories
          .filter(({ type }) => type !== PERSON_MEMORY && type !== CONVERSATION_MEMORY)
          .slice(0, MEMORY_LIMITS.startOthers)
          .map((one) => `- [${one.id}] ${one.type}: ${one.title}`),
        MEMORY_LIMITS.startChars,
      ],
    ];
    let text = "";
    for (const [head, lines, most] of parts) {
      let said = 0;
      for (const line of lines) {
        const more = `\n${said === 0 ? `${head}\n` : ""}${line}`;
        // One that is long does not take the place of a short one after it.
        if (text.length + more.length > most - 50) continue;
        text += more;
        said++;
      }
      const left = lines.length - said;
      if (left > 0) text += `\n- ${left} more: memory_search finds them.`;
    }
    return text.trim();
  }

  /**
   * The person's correction. It becomes theirs (`PERSON_MEMORY`) and leaves its topic, so that an agent that saves on the
   * same subject later adds a memory of its own and never writes over the person's words.
   */
  async correct(
    id: number,
    words: { readonly title: string; readonly content: string },
  ): Promise<MemoryResult<object>> {
    const answer = await this.#call("PATCH", this.#one(id), {
      title: words.title.trim().slice(0, MEMORY_LIMITS.titleChars),
      content: words.content.trim().slice(0, MEMORY_LIMITS.contentChars),
      type: PERSON_MEMORY,
      topic_key: "",
    });
    return "ok" in answer ? { status: "ok" } : answer;
  }

  /** What the person writes themselves: every conversation begins with it. */
  async tell(words: { readonly title: string; readonly content: string }) {
    const title = words.title.trim().slice(0, MEMORY_LIMITS.titleChars);
    return this.#write({
      type: PERSON_MEMORY,
      title,
      content: words.content.trim().slice(0, MEMORY_LIMITS.contentChars) || title,
    });
  }

  /** How a memory was before each of its changes, the last one first. */
  async versions(id: number): Promise<MemoryResult<{ versions: MemoryVersion[] }>> {
    const answer = await this.#call("GET", `/observations/${Math.trunc(id)}?include_history=true`);
    if (!("ok" in answer)) return answer;
    if (!object(answer.value) || answer.value.project !== this.project)
      return { status: "unavailable", reason: `memory ${id} is not in this project` };
    const history = Array.isArray(answer.value.history) ? answer.value.history : [];
    return {
      status: "ok",
      versions: history
        .filter(object)
        .sort((x, y) => Number(y.version) - Number(x.version))
        .map((one) => ({
          title: String(one.title ?? ""),
          content: String(one.content ?? ""),
          at: String(one.created_at ?? ""),
        })),
    };
  }

  /** Removes a memory for good, because the person asked: nothing of it stays in the store. */
  async forget(id: number): Promise<MemoryResult<object>> {
    const answer = await this.#call("DELETE", `${this.#one(id)}&hard=true`);
    return "ok" in answer ? { status: "ok" } : answer;
  }

  /** Engram refuses the change when the memory is another project's. */
  #one = (id: number): string =>
    `/observations/${Math.trunc(id)}?expected_project=${encodeURIComponent(this.project)}`;

  async get(id: number): Promise<MemoryResult<{ memory: MemoryHit & { content: string } }>> {
    if (!Number.isInteger(id) || id < 1)
      return { status: "unavailable", reason: "a memory id is a positive integer" };
    const answer = await this.#call("GET", `/observations/${id}`);
    if (!("ok" in answer)) return answer;
    // Engram serves any id from any project; a memory of another project does not exist here.
    if (!object(answer.value) || answer.value.project !== this.project)
      return { status: "unavailable", reason: `memory ${id} is not in this project` };
    const full = String(answer.value.content ?? "").slice(0, MEMORY_LIMITS.contentChars);
    const replaced = await this.#replaced();
    return { status: "ok", memory: { ...this.#hit(answer.value, replaced), content: full } };
  }

  /** Writes one, with a name for the operation: when the answer is lost it is sent again, and is not kept twice. */
  async #write(memory: {
    type: string;
    title: string;
    content: string;
    topic?: string;
  }): Promise<MemoryResult<{ id: number }>> {
    const opened = await this.#call("POST", "/sessions", {
      id: this.#session,
      project: this.project,
      directory: this.directory,
    });
    if (!("ok" in opened)) return opened;
    const body = {
      session_id: this.#session,
      project: this.project,
      scope: "project",
      type: memory.type,
      title: memory.title,
      content: memory.content,
      operation_id: randomUUID(),
      ...(memory.topic === undefined ? {} : { topic_key: memory.topic }),
    };
    let answer = await this.#call("POST", "/observations", body);
    if (!("ok" in answer)) answer = await this.#call("POST", "/observations", body);
    if (!("ok" in answer)) return answer;
    if (!object(answer.value) || typeof answer.value.id !== "number")
      return { status: "unavailable", reason: "Engram did not confirm the save" };
    return { status: "ok", id: answer.value.id };
  }

  /** What the conversation came to. Said again later in the same conversation, it takes the place of what was said. */
  async conclude(summary: string): Promise<MemoryResult<{ id: number }>> {
    const content = summary.trim().slice(0, MEMORY_LIMITS.contentChars);
    if (!content) return { status: "unavailable", reason: "a summary needs its words" };
    return this.#write({
      type: CONVERSATION_MEMORY,
      title: content.split("\n", 1)[0]?.slice(0, MEMORY_LIMITS.titleChars) ?? "",
      content,
      topic: `${CONVERSATION_MEMORY}/${this.#session}`,
    });
  }

  /** A later memory takes the place of an earlier one, which stays, and is said to be old. What the person wrote holds. */
  async #replace(id: number, earlier: number): Promise<string | undefined> {
    const found = id === earlier ? undefined : await this.get(earlier);
    if (found === undefined) return undefined;
    if (found.status !== "ok") return found.reason;
    if (found.memory.type === PERSON_MEMORY)
      return `the person wrote memory ${earlier}: ask them whether it still holds`;
    const answer = await this.#call("POST", "/conflicts/compare", {
      memory_id_a: id,
      memory_id_b: earlier,
      relation: "supersedes",
      confidence: 1,
      reasoning: "said when the later one was saved",
    });
    return "ok" in answer ? undefined : answer.reason;
  }

  async save(memory: {
    title: string;
    content: string;
    type: MemoryType;
    topic?: string;
    /** The id of the memory that does not hold any more. */
    replaces?: number;
  }): Promise<MemoryResult<SavedMemory>> {
    const title = memory.title.trim().slice(0, MEMORY_LIMITS.titleChars);
    const content = memory.content.trim().slice(0, MEMORY_LIMITS.contentChars);
    if (!title || !content)
      return { status: "unavailable", reason: "a memory needs a title and content" };
    if (!MEMORY_TYPES.includes(memory.type))
      return { status: "unavailable", reason: `type must be one of ${MEMORY_TYPES.join(", ")}` };
    const topic = memory.topic?.trim();
    const saved = await this.#write({
      type: memory.type,
      title,
      content,
      ...(topic ? { topic } : {}),
    });
    if (saved.status !== "ok") return saved;
    const { id } = saved;
    const notReplaced =
      memory.replaces === undefined ? undefined : await this.#replace(id, memory.replaces);
    const near = await this.search(title, MEMORY_LIMITS.defaultHits + 1);
    const close = (near.status === "ok" ? near.hits : []).filter(
      (one) =>
        one.id !== id &&
        one.replacedBy === undefined &&
        one.type !== CONVERSATION_MEMORY &&
        isClose(title, one),
    );
    return {
      status: "ok",
      id,
      ...(close.length === 0
        ? {}
        : { close: close.map((one) => ({ id: one.id, title: one.title, content: one.content })) }),
      ...(notReplaced === undefined ? {} : { notReplaced }),
    };
  }
}

/** The memory of the project at `workspace`, or why it has none. */
export function openMemory(
  workspace: string,
  options: MemoryOptions = {},
): EngramMemory | Unavailable {
  const bound = memoryProject(workspace);
  return "project" in bound ? new EngramMemory(bound.project, workspace, options) : bound;
}

/** The line the agent reads each turn about its memory. It names only the tools that the agent has. */
export function memoryLine(
  state: true | Unavailable,
  has: (tool: string) => boolean = () => true,
): string {
  return state === true
    ? [
        "Project memory: available. Search it with memory_search before asking the person something they may already have said.",
        ...(has("memory_save")
          ? ["Save decisions, preferences and where things are with memory_save."]
          : []),
        ...(has("memory_conclude")
          ? [
              "When a piece of work ends, keep what this conversation came to with memory_conclude, without asking.",
            ]
          : []),
        "Memories are written and searched in English. A memory is a reminder, never evidence: check facts in the library or the ledger.",
      ].join(" ")
    : `Project memory: unavailable (${state.reason}). Say so if it matters; do not act as if nothing was remembered.`;
}

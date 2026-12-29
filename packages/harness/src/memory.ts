/**
 * Agent memory, one per project — ADR-0024. Conversation memory shared by every non-blind agent,
 * kept in Engram and reached over its local HTTP API. The project is taken from the project's
 * own `project.yaml`, never from a model argument; every call carries it and every answer is
 * checked against it, because Engram returns an observation by id whatever its project. When
 * Engram cannot be reached the result says so: memory is never silently empty.
 */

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

export const MEMORY_LIMITS = Object.freeze({
  defaultHits: 5,
  maxHits: 20,
  hitChars: 500,
  titleChars: 120,
  contentChars: 2000,
  maxListed: 1000,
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

  #hit(raw: Record<string, unknown>): MemoryHit {
    const content = String(raw.content ?? "");
    const cut = content.length > MEMORY_LIMITS.hitChars;
    return {
      id: Number(raw.id),
      type: String(raw.type ?? ""),
      title: String(raw.title ?? ""),
      content: cut ? `${content.slice(0, MEMORY_LIMITS.hitChars)}…` : content,
      ...(typeof raw.topic_key === "string" && raw.topic_key ? { topic: raw.topic_key } : {}),
      updated: String(raw.updated_at ?? raw.created_at ?? ""),
      ...(cut ? { truncated: true as const } : {}),
    };
  }

  /** Whether Engram answers, for the per-turn line. */
  async available(): Promise<true | Unavailable> {
    const answer = await this.#call("GET", "/health");
    return "ok" in answer ? true : answer;
  }

  async search(
    query: string,
    limit = MEMORY_LIMITS.defaultHits,
  ): Promise<MemoryResult<{ hits: MemoryHit[] }>> {
    const capped = Math.min(Math.max(1, Math.trunc(limit)), MEMORY_LIMITS.maxHits);
    const params = new URLSearchParams({ q: query, project: this.project, limit: String(capped) });
    const answer = await this.#call("GET", `/search?${params}`);
    if (!("ok" in answer)) return answer;
    if (!Array.isArray(answer.value))
      return { status: "unavailable", reason: "Engram returned an unexpected search answer" };
    // Defence in depth: whatever the server returns, nothing of another project passes.
    const hits = answer.value
      .filter((raw) => object(raw) && raw.project === this.project)
      .slice(0, capped);
    return { status: "ok", hits: hits.map((raw) => this.#hit(raw as Record<string, unknown>)) };
  }

  /** All that is remembered of the project, the newest first, for the person to look over. */
  async list(): Promise<MemoryResult<{ memories: MemoryHit[] }>> {
    const params = new URLSearchParams({
      project: this.project,
      limit: String(MEMORY_LIMITS.maxListed),
    });
    const answer = await this.#call("GET", `/observations?${params}`);
    if (!("ok" in answer)) return answer;
    if (!Array.isArray(answer.value))
      return { status: "unavailable", reason: "Engram returned an unexpected list" };
    const mine = answer.value.filter((raw) => object(raw) && raw.project === this.project);
    return {
      status: "ok",
      memories: mine.map((raw) => ({
        ...this.#hit(raw as Record<string, unknown>),
        content: String((raw as Record<string, unknown>).content ?? ""),
      })),
    };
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
    return { status: "ok", memory: { ...this.#hit(answer.value), content: full } };
  }

  async save(memory: {
    title: string;
    content: string;
    type: MemoryType;
    topic?: string;
  }): Promise<MemoryResult<{ id: number }>> {
    const title = memory.title.trim().slice(0, MEMORY_LIMITS.titleChars);
    const content = memory.content.trim().slice(0, MEMORY_LIMITS.contentChars);
    if (!title || !content)
      return { status: "unavailable", reason: "a memory needs a title and content" };
    if (!MEMORY_TYPES.includes(memory.type))
      return { status: "unavailable", reason: `type must be one of ${MEMORY_TYPES.join(", ")}` };
    const session = `${this.project}-agents`;
    const opened = await this.#call("POST", "/sessions", {
      id: session,
      project: this.project,
      directory: this.directory,
    });
    if (!("ok" in opened)) return opened;
    const answer = await this.#call("POST", "/observations", {
      session_id: session,
      project: this.project,
      scope: "project",
      type: memory.type,
      title,
      content,
      ...(memory.topic?.trim() ? { topic_key: memory.topic.trim() } : {}),
    });
    if (!("ok" in answer)) return answer;
    if (!object(answer.value) || typeof answer.value.id !== "number")
      return { status: "unavailable", reason: "Engram did not confirm the save" };
    return { status: "ok", id: answer.value.id };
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

/** The line the agent reads each turn about its memory. */
export function memoryLine(state: true | Unavailable): string {
  return state === true
    ? "Project memory: available. Search it with memory_search before asking the person something they may already have said; save decisions, preferences and where things are with memory_save. A memory is a reminder, never evidence: check facts in the library or the ledger."
    : `Project memory: unavailable (${state.reason}). Say so if it matters; do not act as if nothing was remembered.`;
}

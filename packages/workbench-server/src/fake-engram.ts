/** A stand-in for Engram's HTTP API in this process: no test ever reaches the memory of the person who runs it. */
import type { MemoryOptions } from "@kinquiria/harness";

export interface FakeMemory {
  readonly title: string;
  readonly content?: string;
  readonly updated?: string;
  readonly type?: string;
  /** What it said before it was changed. */
  readonly before?: { readonly content: string; readonly at: string };
}

export interface FakeEngram extends MemoryOptions {
  /** Whether it answers at all; a test stops it and starts it again. */
  running: boolean;
  /** Whether its program is on the computer. */
  missing: boolean;
  /** What it holds, as Engram stores it. */
  readonly observations: Record<string, unknown>[];
  /** Which one took the place of which, by their `sync_id`. */
  readonly relations: Record<string, unknown>[];
}

/** `project`: whose memories these are; every project asked about when absent. */
export function fakeEngram(memories: readonly FakeMemory[] = [], project?: string): FakeEngram {
  const observations: Record<string, unknown>[] = memories.map((memory, at) => ({
    id: at + 1,
    sync_id: `obs-${at + 1}`,
    project,
    type: memory.type ?? "preference",
    title: memory.title,
    content: memory.content ?? memory.title,
    updated_at: memory.updated ?? "2026-10-25 09:00:00",
    ...(memory.before === undefined
      ? {}
      : {
          history: [
            {
              version: 1,
              title: memory.title,
              content: memory.before.content,
              created_at: memory.before.at,
            },
          ],
        }),
  }));
  const relations: Record<string, unknown>[] = [];
  const json = (status: number, value: unknown) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fake: FakeEngram = {
    address: async () =>
      fake.missing
        ? { status: "unavailable", reason: "its program is not on this computer", missing: true }
        : { baseUrl: "http://engram.test" },
    running: true,
    missing: false,
    observations,
    relations,
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      if (!fake.running) throw new Error("connection refused");
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const asked = url.searchParams.get("project") ?? url.searchParams.get("expected_project");
      if (asked !== null) for (const one of observations) one.project ??= asked;
      if (url.pathname === "/conflicts") return json(200, { relations });
      if (url.pathname === "/observations" && method === "POST") {
        const id = Math.max(0, ...observations.map((o) => Number(o.id))) + 1;
        const at = new Date().toISOString().slice(0, 19).replace("T", " ");
        const body = JSON.parse(String(init?.body));
        observations.unshift({ ...body, id, sync_id: `obs-${id}`, updated_at: at });
        return json(201, { id, status: "saved" });
      }
      const one = /^\/observations\/(\d+)$/.exec(url.pathname)?.[1];
      if (one === undefined)
        return url.pathname === "/observations"
          ? json(
              200,
              observations.filter((o) => o.project === asked),
            )
          : json(200, { status: "ok" });
      const at = observations.findIndex((o) => o.id === Number(one));
      const found = observations[at];
      if (found === undefined) return json(404, { error: "observation not found" });
      if (method === "GET") return json(200, found);
      if (found.project !== asked)
        return json(409, { error: "expected_project does not match observation owner" });
      if (method === "PATCH") Object.assign(found, JSON.parse(String(init?.body)));
      if (method === "DELETE") observations.splice(at, 1);
      return json(200, found);
    }) as typeof fetch,
  };
  return fake;
}

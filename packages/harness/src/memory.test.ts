import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { layoutPath } from "@kinquiria/core";
import {
  type EngramMemory,
  memoryLine,
  memoryProject,
  openMemory,
  PROJECT_SCHEMA,
  syncProject,
} from "./index.js";

/** A stand-in for Engram's HTTP API that, like Engram, serves any id from any project. */
function fakeEngram() {
  const observations: Record<string, unknown>[] = [];
  const relations: Record<string, unknown>[] = [];
  const calls: { method: string; url: string; body?: Record<string, unknown> }[] = [];
  const json = (status: number, value: unknown) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", url: url.pathname + url.search, body });
    if (url.pathname === "/health") return json(200, { status: "ok" });
    if (url.pathname === "/sessions") return json(200, { id: body.id, status: "created" });
    if (url.pathname === "/observations" && init?.method === "POST") {
      const again = observations.find((o) => o.operation_id === body.operation_id);
      if (again) return json(200, { id: again.id, status: "saved" });
      const existing = observations.find(
        (o) => body.topic_key && o.topic_key === body.topic_key && o.project === body.project,
      );
      if (existing) Object.assign(existing, body);
      else {
        const id = observations.length + 1;
        observations.push({ ...body, id, sync_id: `obs-${id}`, updated_at: "2026-10-26" });
      }
      return json(200, { id: existing?.id ?? observations.length, status: "saved" });
    }
    if (url.pathname === "/conflicts/compare") {
      relations.push({
        relation: body.relation,
        source_id: `obs-${body.memory_id_a}`,
        target_id: `obs-${body.memory_id_b}`,
        created_at: "2026-10-26 10:00:00",
      });
      return json(200, { sync_id: "rel-1" });
    }
    if (url.pathname === "/conflicts") return json(200, { relations });
    const one = url.pathname.match(/^\/observations\/(\d+)$/);
    if (one) {
      const found = observations.find((o) => o.id === Number(one[1]));
      if (init?.method !== undefined && init.method !== "GET") {
        if (found?.project !== url.searchParams.get("expected_project"))
          return json(409, { error: "expected_project does not match observation owner" });
        if (init.method === "PATCH") Object.assign(found ?? {}, body);
        else observations.splice(observations.indexOf(found as Record<string, unknown>), 1);
        return json(200, found);
      }
      return found ? json(200, found) : json(404, { error: "not found" });
    }
    if (url.pathname === "/observations")
      return json(
        200,
        observations.filter((o) => o.project === url.searchParams.get("project")),
      );
    if (url.pathname === "/search") {
      const project = url.searchParams.get("project");
      if (!project) return json(400, { code: "ambiguous_project", error: "ambiguous" });
      if (!observations.some((o) => o.project === project))
        return json(404, { code: "unknown_project", error: "not found" });
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return json(
        200,
        observations.filter(
          (o) =>
            o.project === project &&
            q.split(" ").some((word) => JSON.stringify(o).toLowerCase().includes(word)),
        ),
      );
    }
    return json(404, { error: "no route" });
  }) as typeof globalThis.fetch;
  return { fetch, calls, observations };
}

let a: string;
let b: string;
beforeEach(() => {
  a = mkdtempSync(join(tmpdir(), "mem-a-"));
  b = mkdtempSync(join(tmpdir(), "mem-b-"));
  syncProject({ workspace: a, title: "Thesis" });
  syncProject({ workspace: b, title: "Thesis" }); // same title, different project
});
afterEach(() => {
  rmSync(a, { recursive: true, force: true });
  rmSync(b, { recursive: true, force: true });
});

describe("agent memory (ADR-0024)", () => {
  it("binds each project to its own Engram project, even with the same title", () => {
    const pa = memoryProject(a);
    const pb = memoryProject(b);
    assert.ok("project" in pa && "project" in pb);
    assert.notEqual(pa.project, pb.project);
    assert.match(pa.project, /^gs-thesis-[0-9a-f]{8}$/);
  });

  it("has no memory without a project id, and says why", () => {
    const bare = mkdtempSync(join(tmpdir(), "mem-bare-"));
    try {
      assert.deepEqual(Object.keys(openMemory(bare)), ["status", "reason"]);
      mkdirSync(layoutPath(bare, "applicationFolder"));
      writeFileSync(
        layoutPath(bare, "projectFile"),
        `schema: ${PROJECT_SCHEMA}\nproject:\n  title: x\n`,
      );
      assert.match(String((openMemory(bare) as { reason: string }).reason), /project id/);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });

  it("saves and finds in one project, and never shows it to another", async () => {
    const engram = fakeEngram();
    const ma = openMemory(a, {
      fetch: engram.fetch,
      baseUrl: "http://engram.test",
    }) as EngramMemory;
    const mb = openMemory(b, {
      fetch: engram.fetch,
      baseUrl: "http://engram.test",
    }) as EngramMemory;
    const saved = await ma.save({
      title: "Citation style",
      content: "The person wants APA 7",
      type: "preference",
      topic: "preference/citation",
    });
    assert.equal(saved.status, "ok");
    const found = await ma.search("apa");
    assert.equal(found.status === "ok" && found.hits[0]?.title, "Citation style");
    const other = await mb.search("apa");
    assert.deepEqual(other, { status: "ok", hits: [] }); // an empty project is empty, not broken
    const id = saved.status === "ok" ? saved.id : 0;
    assert.equal((await ma.get(id)).status, "ok");
    assert.deepEqual(await mb.get(id), {
      status: "unavailable",
      reason: `memory ${id} is not in this project`,
    });
    for (const call of engram.calls.filter((c) => c.url.startsWith("/search")))
      assert.match(call.url, /project=gs-/); // every search names its project
  });

  it("drops hits of another project even if the server returned them", async () => {
    const leaky = (async () =>
      new Response(JSON.stringify([{ id: 9, project: "gs-elsewhere", title: "x", content: "y" }]), {
        status: 200,
      })) as unknown as typeof fetch;
    const m = openMemory(a, { fetch: leaky, baseUrl: "http://engram.test" }) as EngramMemory;
    assert.deepEqual(await m.search("x"), { status: "ok", hits: [] });
  });

  it("a topic updates the earlier memory instead of adding another", async () => {
    const engram = fakeEngram();
    const m = openMemory(a, { fetch: engram.fetch, baseUrl: "http://engram.test" }) as EngramMemory;
    await m.save({
      title: "Library",
      content: "libs/thesis",
      type: "location",
      topic: "location/library",
    });
    await m.save({
      title: "Library",
      content: "libs/t2",
      type: "location",
      topic: "location/library",
    });
    assert.equal(engram.observations.length, 1);
    assert.equal(engram.observations[0]?.content, "libs/t2");
  });

  it("caps what a hit carries and refuses an empty or untyped save", async () => {
    const engram = fakeEngram();
    const m = openMemory(a, { fetch: engram.fetch, baseUrl: "http://engram.test" }) as EngramMemory;
    await m.save({ title: "Long", content: "z".repeat(1800), type: "note" });
    const found = await m.search("long");
    assert.ok(
      found.status === "ok" && found.hits[0]?.truncated && found.hits[0].content.length <= 501,
    );
    assert.equal((await m.save({ title: " ", content: "x", type: "note" })).status, "unavailable");
    assert.equal(
      (await m.save({ title: "t", content: "x", type: "secret" as "note" })).status,
      "unavailable",
    );
  });

  it("a later memory takes the place of an earlier one, which is found and said to be old", async () => {
    const engram = fakeEngram();
    const m = openMemory(a, { fetch: engram.fetch, baseUrl: "http://engram.test" }) as EngramMemory;
    const type = "decision";
    const title = "Turbulence model for the blade runs";
    await m.save({ title, content: "k-omega SST", type });
    await m.save({ title: "Units", content: "MPa", type: "preference" });
    const second = await m.save({ title: `${title} changed`, content: "Spalart-Allmaras", type });
    // Whoever saves is told which is close, and says whether it still holds.
    assert.deepEqual(second.status === "ok" && second.close?.map(({ id }) => id), [1]);
    const third = await m.save({
      title: `${title} changed`,
      content: "k-epsilon",
      type,
      replaces: 1,
    });
    assert.deepEqual(third.status === "ok" && third.close?.map(({ id }) => id), [3]);
    const found = await m.search("turbulence");
    assert.deepEqual(
      found.status === "ok" && found.hits.map(({ id, replacedBy }) => [id, replacedBy]),
      [
        [1, 4],
        [3, undefined],
        [4, undefined],
      ],
    );
    const one = await m.get(1);
    assert.equal(one.status === "ok" && one.memory.replacedBy, 4);
    // Written again afterwards, it holds again.
    Object.assign(engram.observations[0] ?? {}, { updated_at: "2026-10-27 10:00:00.123" });
    const again = await m.get(1);
    assert.equal(again.status === "ok" && again.memory.replacedBy, undefined);
    // What the person wrote is not replaced by an agent.
    await m.correct(2, { title: "Units", content: "ksi" });
    const kept = await m.save({ title: "Units", content: "MPa", type: "preference", replaces: 2 });
    assert.match(String(kept.status === "ok" && kept.notReplaced), /the person wrote memory 2/);
  });

  it("a conversation begins with what matters, short, and leaves what it came to", async () => {
    const engram = fakeEngram();
    const base = { fetch: engram.fetch, baseUrl: "http://engram.test" };
    const first = openMemory(a, { ...base, conversation: "c1" }) as EngramMemory;
    assert.equal(await first.start(), "");
    await first.save({ title: "Mesh", content: "Coarse", type: "decision" });
    await first.save({ title: "Mesh again", content: "Fine", type: "decision", replaces: 1 });
    await first.save({ title: "Units", content: "MPa", type: "preference" });
    await first.correct(3, { title: "Units", content: "Always ksi" });
    await first.conclude("Choose a mesh\nDone: the fine one");
    await first.conclude("Choose a mesh\nDone: the fine one; Next: run it");
    // Its own conversation is not told what it said itself.
    assert.doesNotMatch(String(await first.start()), /Choose a mesh/);
    const start = await (openMemory(a, { ...base, conversation: "c2" }) as EngramMemory).start();
    assert.equal(
      start,
      [
        "Written by the person:",
        "- [3] Units: Always ksi",
        "What the last conversations came to:",
        "- [4] 2026-10-26: Choose a mesh Done: the fine one; Next: run it",
        "Others, the newest first (memory_get reads one):",
        "- [2] decision: Mesh again",
      ].join("\n"),
    );
    for (let at = 0; at < 60; at++) {
      await first.save({ title: `Rule ${at}`, content: "z".repeat(900), type: "note" });
      await first.correct(at + 5, { title: `Rule ${at}`, content: "z".repeat(900) });
    }
    const full = String(await first.start());
    assert.ok(full.length <= 3000);
    // What does not fit is said to be there, and the last conversations are told all the same.
    assert.match(full, /\d+ more: memory_search finds them/);
    const other = openMemory(a, { ...base, conversation: "c3" }) as EngramMemory;
    assert.match(String(await other.start()), /Choose a mesh/);
  });

  it("is there when only this process was late the first time", async () => {
    const engram = fakeEngram();
    const busy = (async (input: string, init?: RequestInit) => {
      if (engram.calls.length === 0) {
        await engram.fetch(input, init);
        const until = Date.now() + 60;
        while (Date.now() < until);
        await new Promise((resolve) => setTimeout(resolve, 5));
        init?.signal?.throwIfAborted();
      }
      return engram.fetch(input, init);
    }) as typeof fetch;
    const options = { fetch: busy, baseUrl: "http://engram.test", timeoutMs: 20 };
    assert.equal(await (openMemory(a, options) as EngramMemory).available(), true);
  });

  it("a save whose answer was lost is sent again and kept once", async () => {
    const engram = fakeEngram();
    let lost = 0;
    const lossy = (async (input: string, init?: RequestInit) => {
      const answer = await engram.fetch(input, init);
      if (input.endsWith("/observations") && lost++ === 0) throw new Error("connection reset");
      return answer;
    }) as typeof fetch;
    const m = openMemory(a, { fetch: lossy, baseUrl: "http://engram.test" }) as EngramMemory;
    assert.equal((await m.save({ title: "Units", content: "MPa", type: "note" })).status, "ok");
    assert.equal(engram.observations.length, 1);
  });

  it("Engram down is said, with where it was looked for", async () => {
    const down = (async () => {
      throw new Error("connect ECONNREFUSED");
    }) as unknown as typeof fetch;
    const m = openMemory(a, { fetch: down, baseUrl: "http://127.0.0.1:1" }) as EngramMemory;
    const result = await m.search("x");
    assert.equal(result.status, "unavailable");
    assert.match((result as { reason: string }).reason, /not reachable at http:\/\/127\.0\.0\.1:1/);
    const state = await m.available();
    assert.notEqual(state, true);
    assert.match(memoryLine(state), /^Project memory: unavailable/);
    assert.match(memoryLine(true), /never evidence/);
  });

  it("lets the person correct and forget, in their project only, and keeps an agent off their words", async () => {
    const engram = fakeEngram();
    const options = { fetch: engram.fetch, baseUrl: "http://engram.test" };
    const ma = openMemory(a, options) as EngramMemory;
    const mb = openMemory(b, options) as EngramMemory;
    const topic = "preference/units";
    await ma.save({ title: "Units", content: "MPa", type: "preference", topic });
    assert.equal((await mb.correct(1, { title: "x", content: "y" })).status, "unavailable");
    assert.equal((await mb.forget(1)).status, "unavailable");
    assert.equal((await ma.correct(1, { title: "Units", content: "ksi" })).status, "ok");
    // The same subject again is a memory of its own now.
    await ma.save({ title: "Units", content: "MPa", type: "preference", topic });
    const listed = await ma.list();
    assert.deepEqual(
      listed.status === "ok" && listed.memories.map(({ type, content }) => [type, content]),
      [
        ["person", "ksi"],
        ["preference", "MPa"],
      ],
    );
    assert.equal((await ma.forget(1)).status, "ok");
    const left = await ma.list();
    assert.equal(left.status === "ok" && left.memories.length, 1);
  });
});

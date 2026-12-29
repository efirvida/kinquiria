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
      const existing = observations.find(
        (o) => body.topic_key && o.topic_key === body.topic_key && o.project === body.project,
      );
      if (existing) Object.assign(existing, body);
      else observations.push({ ...body, id: observations.length + 1, updated_at: "2026-10-26" });
      return json(200, { id: existing?.id ?? observations.length, status: "saved" });
    }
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
          (o) => o.project === project && JSON.stringify(o).toLowerCase().includes(q),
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

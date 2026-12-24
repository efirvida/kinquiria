import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { createProjectCache } from "../src/renderer/bridge/project-cache.ts";

const snapshot = (projectPath: string, total: number) => ({
  projectPath,
  stages: [
    { stage: "libraries", status: "loaded" },
    { stage: "saved-search-results", status: "loaded" },
    {
      stage: "comments",
      status: "unavailable",
      reason: "Comments and annotations have no server read API.",
    },
    { stage: "keywords", status: "loaded" },
  ],
  records: [{ method: "library.sources", params: { limit: 100 }, result: { total, rows: [] } }],
});
function fixture() {
  const calls: string[] = [];
  let path = "A";
  let total = 1;
  const listeners = new Set<(e: unknown) => void>();
  const raw: FakeRaw = {
    request: async (method: string) => {
      calls.push(method);
      return method === "project.prepare"
        ? snapshot(path, total)
        : method === "library.sources"
          ? { total, rows: [] }
          : { pong: true };
    },
    subscribe: (fn: (e: unknown) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const cache = createProjectCache(asBridge(raw));
  return {
    cache,
    raw,
    calls,
    change(project: string, count: number) {
      path = project;
      total = count;
      for (const fn of listeners)
        fn({
          event: "project.changed",
          data: {
            active: { path, name: path },
            recent: [],
            last: null,
            error: null,
            prepared: snapshot(path, total),
          },
        });
    },
    mutate(count: number) {
      total = count;
      for (const fn of listeners) fn({ event: "library.changed", data: { libraryId: "test" } });
    },
  };
}

interface FakeRaw {
  request(method: string, params?: unknown): Promise<unknown>;
  subscribe(listener: (event: unknown) => void): () => void;
}
/** The fake implements only the two members the cache calls. */
const asBridge = (fake: FakeRaw) => fake as unknown as WorkbenchBridge;

test("prepared public reads reuse snapshots and revisits, canonical params, mutation invalidation and A/B/A isolation", async () => {
  const f = fixture();
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 1);
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 1);
  assert.deepEqual(f.calls, ["project.prepare"]);
  f.mutate(2);
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 2);
  f.change("B", 3);
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 3);
  f.change("A", 4);
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 4);
  // Prepared when it opened; the change of its data read again only what was asked for.
  assert.deepEqual(f.calls, ["project.prepare", "library.sources"]);
  f.cache.invalidate("library.sources", { limit: 100 });
  await f.cache.bridge.request("library.sources", { limit: 100 });
  assert.equal(f.calls.at(-1), "library.sources");
  await f.cache.bridge.request("app.ping", {});
  await f.cache.bridge.request("app.ping", {});
  assert.deepEqual(f.calls.slice(-2), ["app.ping", "app.ping"]);
  f.cache.dispose();
});

test("concurrent first reads deduplicate preparation; late old reads cannot replace a committed project's records", async () => {
  const f = fixture();
  await Promise.all([
    f.cache.bridge.request("library.sources", { limit: 100 }),
    f.cache.bridge.request("library.sources", { limit: 100 }),
  ]);
  assert.deepEqual(f.calls, ["project.prepare"]);
  let release!: (value: unknown) => void;
  f.raw.request = async () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const late = f.cache.bridge.request("library.sources", { limit: 10 });
  await new Promise((resolve) => setImmediate(resolve));
  f.change("B", 7);
  release({ total: 99, rows: [] });
  await assert.rejects(late, { code: "project_changed" });
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 7);
  f.cache.dispose();
});

test("failed preparations are not adopted and a subsequent request can retry", async () => {
  const f = fixture();
  const request = f.raw.request;
  f.raw.request = async () => {
    throw new Error("preparation failed");
  };
  await assert.rejects(f.cache.bridge.request("library.sources", {}), /preparation failed/);
  f.raw.request = request;
  assert.equal((await f.cache.bridge.request("library.sources", { limit: 100 })).total, 1);
  f.cache.dispose();
});

test("heavy reads stay loaded between tab visits, are peeked at once, and are dropped only when the data changes", async () => {
  const calls: string[] = [];
  const listeners = new Set<(e: unknown) => void>();
  const raw: FakeRaw = {
    request: async (method: string, params: unknown) => {
      calls.push(`${method}:${JSON.stringify(params)}`);
      return { method, n: calls.length };
    },
    subscribe: (fn: (e: unknown) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const emit = (event: string) => {
    for (const fn of listeners) fn({ event, data: {} });
  };
  const cache = createProjectCache(asBridge(raw));
  assert.equal(cache.peek("project.bibliometrics", {}), undefined);
  const first = await cache.bridge.request("project.bibliometrics", {});
  // The second visit is the same answer, and it is known without asking: no loading moment.
  assert.deepEqual(cache.peek("project.bibliometrics", {})?.result, first);
  assert.deepEqual(await cache.bridge.request("project.bibliometrics", {}), first);
  assert.equal(calls.filter((c) => c.startsWith("project.bibliometrics")).length, 1);
  // Another selection is another question; the first stays kept.
  await cache.bridge.request("project.bibliometrics", { yearFrom: 2020 });
  assert.ok(cache.peek("project.bibliometrics", {}));
  // Agent traffic does not drop it; a change of the data does.
  emit("agent.item");
  assert.ok(cache.peek("project.bibliometrics", {}));
  emit("library.changed");
  assert.equal(cache.peek("project.bibliometrics", {}), undefined);
  assert.notDeepEqual(await cache.bridge.request("project.bibliometrics", {}), first);
  // A reload asks again, and a failure is never kept.
  cache.invalidate("project.bibliometrics", {});
  assert.equal(cache.peek("project.bibliometrics", {}), undefined);
  // Reads that are not kept have no peek.
  assert.equal(cache.peek("app.info", {}), undefined);
});

test("a read that races change events of the same project reconciles to an answer instead of failing", async () => {
  const f = fixture();
  await f.cache.bridge.request("library.sources", { limit: 100 });
  const answers: Array<(value: unknown) => void> = [];
  const prepare = f.raw.request;
  f.raw.request = async (method: string, params?: unknown) =>
    method === "project.prepare"
      ? prepare(method, params)
      : new Promise((resolve) => answers.push(resolve));
  let outcome: { total: number } | { error: unknown } | undefined;
  f.cache.bridge.request("library.sources", { limit: 10 }).then(
    (value) => (outcome = { total: value.total }),
    (error) => (outcome = { error }),
  );
  // An import writes without pause: a change event arrives before every answer, for far longer than any retry.
  for (let round = 1; round <= 20 && !outcome; round++) {
    await new Promise((resolve) => setImmediate(resolve));
    f.mutate(round);
    answers.shift()?.({ total: round, rows: [] });
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(outcome && "total" in outcome, `settled without an error: ${JSON.stringify(outcome)}`);
  assert.ok(f.calls.length < 20, "the read gives up starting over");
  f.cache.dispose();
});

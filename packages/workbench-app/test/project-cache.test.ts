import assert from "node:assert/strict";
import { test } from "node:test";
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
  const listeners = new Set<(e: any) => void>();
  const raw: any = {
    request: async (method: string) => {
      calls.push(method);
      return method === "project.prepare"
        ? snapshot(path, total)
        : method === "library.sources"
          ? { total, rows: [] }
          : { pong: true };
    },
    subscribe: (fn: (e: any) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const cache = createProjectCache(raw);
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
  assert.deepEqual(f.calls, ["project.prepare", "project.prepare"]);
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

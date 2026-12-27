import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createFixtureProject,
  createWorkbenchServer,
  type WorkbenchBridge,
} from "@kinquiria/workbench-server";
import { createProjectCache } from "../src/renderer/bridge/project-cache.ts";

test("real public RPC preparation serves screen reads/revisits and refreshes after keyword, saved-search and library-path mutations", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "gs-cache-rpc-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = await createFixtureProject(root, { now: () => new Date("2026-10-25T00:00:00Z") });
  const server = createWorkbenchServer({
    projectDir: fixture.projectDir,
    registry: fixture.registry,
    dataDir: join(root, "user"),
    credentialsPath: join(root, "user", "credentials.json"),
    env: {},
    watch: false,
    packages: {
      any: () => false,
      list: async () => [],
      load: async () => ({ entries: [], errors: [] }),
      addLocal: async () => {},
      install: async () => {},
      remove: async () => {},
      search: async () => [],
    },
  });
  const calls: string[] = [];
  let id = 0;
  const bridge: WorkbenchBridge = {
    subscribe: (listener) => server.subscribe(listener),
    async request(method, params) {
      calls.push(method);
      const response = await server.handle({ id: String(++id), method, params });
      if (!response.ok) throw Object.assign(new Error(response.error.message), response.error);
      return response.result as never;
    },
  };
  const cache = createProjectCache(bridge);
  try {
    const request = cache.bridge.request;
    const first = await request("library.sources", { limit: 100 });
    assert.equal(first.total, 18);
    assert.equal(
      (await request("library.sources", { libraryId: "thesis", offset: 0, limit: 100 })).total,
      12,
    );
    assert.ok(
      (await request("library.source", { qualifiedRef: defined(first.rows[0]).qualifiedRef }))
        .metadata.title,
    );
    await request("discover.saved.list", {});
    await request("discover.runs", {});
    await request("discover.concepts", {});
    await request("library.sources", { limit: 100 });
    assert.deepEqual(
      calls,
      ["project.prepare"],
      "all screen reads came from actual prepared public records",
    );
    await request("keywords.project.add", { labels: [{ label: "Fatigue" }] });
    assert.equal(
      defined((await request("keywords.project.list", {})).keywords[0]).label,
      "Fatigue",
    );
    await request("discover.saved.save", {
      name: "Saved",
      query: "fatigue",
      providers: ["openalex"],
    });
    assert.equal(defined((await request("discover.saved.list", {})).saved[0]).name, "Saved");
    await request("library.path.save", { resolution: ["thesis"] });
    assert.equal((await request("library.sources", { limit: 100 })).total, 12);
    assert.equal(
      calls.filter((m) => m === "project.prepare").length,
      1,
      "a change makes a view read again what it shows, not the project whole",
    );
    const rejected = await server.handle({
      id: "host",
      method: "project.open",
      params: { path: root },
    });
    assert.deepEqual(rejected, {
      id: "host",
      ok: false,
      error: { code: "unknown_method", message: "unknown method: project.open" },
    });
  } finally {
    cache.dispose();
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}

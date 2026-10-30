import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createProjectLifecycle } from "../src/main/project-lifecycle.ts";

const snapshot = (path: string) => ({
  projectPath: path,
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
  records: [],
});

test("candidate progress is subscribed before prepare; only a validated snapshot commits, cancelled/failed candidates retain old state", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "gs-prepare-lifecycle-"));
  const a = join(root, "A");
  const b = join(root, "B");
  mkdirSync(a);
  mkdirSync(b);
  const history = join(root, "user", "projects.json");
  const callbacks = new Map<string, (event: any) => void>();
  const requested: string[] = [];
  const closed: string[] = [];
  let mode = "ready";
  let entered!: () => void;
  let release!: (value: unknown) => void;
  const service = createProjectLifecycle({
    history,
    registry: join(root, "user", "libraries.json"),
    start: async (path) => ({
      subscribe(listener) {
        callbacks.set(path, listener);
        return () => {};
      },
      async request(method) {
        requested.push(method);
        if (method === "project.prepare") {
          assert.ok(callbacks.has(path), "subscribe before preparation begins");
          callbacks.get(path)!({
            event: "project.preparing",
            data: { projectPath: path, stage: { stage: "libraries", status: "loading" } },
          });
          if (mode === "failed") throw new Error("failed preparation");
          if (mode === "slow") {
            entered();
            return new Promise((resolve) => {
              release = resolve;
            });
          }
          return snapshot(path);
        }
        if (mode === "changed" && method === "app.info")
          callbacks.get(path)!({ event: "library.changed", data: { libraryId: "test" } });
        return method === "app.info" ? { protocol: 1, projectName: path, serverPid: 1 } : { path };
      },
      close() {
        closed.push(path);
      },
    }),
  });
  t.after(async () => {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  });
  let id = 0;
  const call = (method: string, params = {}) =>
    service.handle({ id: String(++id), method, params });
  const events: any[] = [];
  service.subscribe((event) => events.push(event));
  assert.equal((await call("project.open", { path: a })).ok, true);
  assert.deepEqual(requested, ["project.prepare", "app.info"]);
  assert.equal(events[0].event, "project.preparing");
  assert.deepEqual(events.at(-1).data.prepared, snapshot(a));
  const before = await call("project.session");
  const disk = readFileSync(history, "utf8");
  mode = "failed";
  assert.equal((await call("project.open", { path: b })).ok, false);
  assert.deepEqual(((await call("project.session")) as any).result, (before as any).result);
  assert.equal(readFileSync(history, "utf8"), disk);
  const failedCount = events.length;
  callbacks.get(b)!({
    event: "project.preparing",
    data: { projectPath: b, stage: { stage: "keywords", status: "loaded" } },
  });
  assert.equal(events.length, failedCount, "late failed-candidate events are suppressed");
  mode = "changed";
  const changed = await call("project.open", { path: b });
  assert.deepEqual(changed.ok ? changed : changed.error, {
    code: "project_changed",
    message: "Project changed during preparation; prepare again",
  });
  assert.equal(readFileSync(history, "utf8"), disk);
  mode = "slow";
  const waiting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const opening = call("project.open", { path: b });
  await waiting;
  await call("project.cancel");
  assert.equal((await opening).ok, false);
  const count = events.length;
  callbacks.get(b)!({
    event: "project.preparing",
    data: { projectPath: b, stage: { stage: "keywords", status: "loaded" } },
  });
  release(snapshot(b));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.length, count);
  assert.equal(readFileSync(history, "utf8"), disk);
  assert.deepEqual(((await call("files.tree")) as any).result, { path: a });
  assert.ok(!closed.includes(a));
});

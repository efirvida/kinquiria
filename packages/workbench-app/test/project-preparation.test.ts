import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { WorkbenchEvent } from "@kinquiria/workbench-server/protocol";
import { createProjectLifecycle } from "../src/main/project-lifecycle.ts";
import { makeProject } from "./project-folder.ts";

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
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-prepare-lifecycle-")));
  const a = join(root, "A");
  const b = join(root, "B");
  makeProject(a);
  makeProject(b);
  const history = join(root, "user", "projects.json");
  const callbacks = new Map<string, (event: WorkbenchEvent) => void>();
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
          defined(callbacks.get(path))({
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
          defined(callbacks.get(path))({ event: "library.changed", data: { libraryId: "test" } });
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
  const events: Seen[] = [];
  service.subscribe((event) => events.push(event as Seen));
  assert.equal((await call("project.open", { path: a })).ok, true);
  assert.deepEqual(requested, ["project.prepare", "app.info"]);
  assert.equal(defined(events[0]).event, "project.preparing");
  assert.deepEqual(defined(events.at(-1)).data.prepared, snapshot(a));
  const before = await call("project.session");
  const disk = readFileSync(history, "utf8");
  mode = "failed";
  assert.equal((await call("project.open", { path: b })).ok, false);
  assert.deepEqual(resultOf(await call("project.session")), resultOf(before));
  assert.equal(readFileSync(history, "utf8"), disk);
  const failedCount = events.length;
  defined(callbacks.get(b))({
    event: "project.preparing",
    data: { projectPath: b, stage: { stage: "keywords", status: "loaded" } },
  });
  assert.equal(events.length, failedCount, "late failed-candidate events are suppressed");
  mode = "changed";
  const changed = await call("project.open", { path: b });
  assert.deepEqual(changed.ok ? changed : changed.error, {
    code: "project_changed",
    message: "Project changed during preparation; prepare again",
    said: { text: "Project changed during preparation; prepare again" },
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
  defined(callbacks.get(b))({
    event: "project.preparing",
    data: { projectPath: b, stage: { stage: "keywords", status: "loaded" } },
  });
  release(snapshot(b));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.length, count);
  assert.equal(readFileSync(history, "utf8"), disk);
  assert.deepEqual(resultOf(await call("files.tree")), { path: a });
  assert.ok(!closed.includes(a));
});

interface Seen {
  event: string;
  data: { prepared?: unknown };
}
const resultOf = (response: unknown) => (response as { result: unknown }).result;

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}

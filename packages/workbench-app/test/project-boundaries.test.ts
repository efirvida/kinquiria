import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createProjectLifecycle } from "../src/main/project-lifecycle.ts";
import { makeProject } from "./project-folder.ts";

function setup(t: import("node:test").TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-project-boundary-")));
  const history = join(root, "user", "projects.json");
  const registry = join(root, "user", "libraries.json");
  const a = join(root, "A");
  const b = join(root, "B");
  makeProject(a);
  makeProject(b);
  let respond: (path: string, method: string) => Promise<unknown> = async (path, method) =>
    method === "project.prepare"
      ? { projectPath: path, stages: [], records: [] }
      : method === "app.info"
        ? { protocol: 1, projectName: path, serverPid: 1 }
        : { path };
  const closed: string[] = [];
  const callbacks = new Map<string, (event: { event: string; data: unknown }) => void>();
  const service = createProjectLifecycle({
    history,
    registry,
    start: async (path) => ({
      request: (method) => respond(path, method),
      subscribe: (fn) => {
        callbacks.set(path, fn);
        return () => {};
      },
      close: () => {
        closed.push(path);
      },
    }),
  });
  t.after(async () => {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  });
  let id = 0;
  const raw = (method: string, params: unknown = {}) =>
    service.handle({ id: String(++id), method, params });
  const call = async <T = unknown>(method: string, params: unknown = {}): Promise<T> => {
    const response = await raw(method, params);
    assert.equal(response.ok, true, JSON.stringify(response));
    return (response as { result: unknown }).result as T;
  };
  return {
    root,
    a,
    b,
    history,
    registry,
    service,
    raw,
    call,
    closed,
    callbacks,
    respond: (fn: typeof respond) => {
      respond = fn;
    },
  };
}

test("committed switch promptly rejects an unfinished old reply and suppresses late old events", async (t) => {
  const f = setup(t);
  await f.call("project.open", { path: f.a });
  const events: unknown[] = [];
  f.service.subscribe((event) => events.push(event));
  let reply!: (value: unknown) => void;
  f.respond(async (path, method) =>
    method === "project.prepare"
      ? { projectPath: path, stages: [], records: [] }
      : method === "app.info"
        ? { protocol: 1, projectName: path, serverPid: 1 }
        : new Promise((resolve) => {
            reply = resolve;
          }),
  );
  const old = f.raw("files.tree");
  await f.call("project.open", { path: f.b });
  const response = await old;
  assert.equal(response.ok, false);
  if (!response.ok)
    assert.deepEqual(response.error, {
      code: "project_changed",
      message: "The active project changed",
      said: { text: "The active project changed" },
    });
  reply({ path: f.a });
  const before = events.length;
  f.callbacks.get(f.a)?.({ event: "files.changed", data: { paths: ["stale"] } });
  assert.equal(events.length, before);
  assert.equal((await f.call<{ active: { path: string } }>("project.session")).active.path, f.b);
});

test("invalid candidate readiness disposes candidate without changing last/recent or the old server", async (t) => {
  const f = setup(t);
  await f.call("project.open", { path: f.a });
  const before = await f.call("project.session");
  const disk = readFileSync(f.history, "utf8");
  f.respond(async (path) => (path === f.b ? {} : { path }));
  const response = await f.raw("project.open", { path: f.b });
  assert.equal(response.ok, false);
  if (!response.ok)
    assert.deepEqual(response.error, {
      code: "project_failed",
      message: "Project preparation: result.projectPath: required",
    });
  assert.deepEqual(f.closed, [f.b]);
  assert.deepEqual(await f.call("project.session"), before);
  assert.equal(readFileSync(f.history, "utf8"), disk);
  assert.deepEqual(await f.call("files.tree"), { path: f.a });
});

test("missing last project reports restoration failure without substituting cwd or discarding history", async (t) => {
  const f = setup(t);
  mkdirSync(join(f.root, "user"));
  const missing = { path: join(f.root, "missing"), name: "Missing" };
  const saved = JSON.stringify({ version: 1, last: missing, recent: [missing] });
  writeFileSync(f.history, saved);
  const service = createProjectLifecycle({
    history: f.history,
    registry: f.registry,
    start: async () => {
      throw new Error("must not start");
    },
  });
  t.after(() => service.close());
  await service.restore();
  const response = await service.handle({ id: "s", method: "project.session", params: {} });
  assert.equal(response.ok, true);
  if (response.ok)
    assert.deepEqual(response.result, {
      active: null,
      recent: [missing],
      last: missing,
      home: homedir(),
      error: "Project folder does not exist or is not a directory",
    });
  assert.equal(readFileSync(f.history, "utf8"), saved);
});

test("cancel during old-server flush cannot cancel the already committed new project", async (t) => {
  const f = setup(t);
  let flushing!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    flushing = resolve;
  });
  const service = createProjectLifecycle({
    history: f.history,
    registry: f.registry,
    start: async (path, signal) => ({
      request: async (method) => {
        if (signal.aborted) throw new Error("active server was aborted");
        return method === "project.prepare"
          ? { projectPath: path, stages: [], records: [] }
          : method === "app.info"
            ? { protocol: 1, projectName: path, serverPid: 1 }
            : { path };
      },
      subscribe: () => () => {},
      close: async () => {
        if (path === f.a) {
          flushing();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
      },
    }),
  });
  t.after(() => service.close());
  await service.restore(f.a);
  const open = service.handle({ id: "open", method: "project.open", params: { path: f.b } });
  await entered;
  const cancel = await service.handle({ id: "cancel", method: "project.cancel", params: {} });
  assert.equal(cancel.ok, true);
  release();
  assert.equal((await open).ok, true);
  const workspace = await service.handle({ id: "tree", method: "files.tree", params: {} });
  assert.equal(workspace.ok, true, JSON.stringify(workspace));
  if (workspace.ok) assert.deepEqual(workspace.result, { path: f.b });
});

test("a shutdown flush failure is visible after a successful switch", async (t) => {
  const f = setup(t);
  let opens = 0;
  const service = createProjectLifecycle({
    history: f.history,
    registry: f.registry,
    start: async (path) => {
      const first = opens++ === 0;
      return {
        request: async (method) =>
          method === "project.prepare"
            ? { projectPath: path, stages: [], records: [] }
            : { protocol: 1, projectName: path, serverPid: 1 },
        subscribe: () => () => {},
        close: async () => {
          if (first) throw new Error("flush failed");
        },
      };
    },
  });
  t.after(() => service.close());
  await service.restore(f.a);
  const response = await service.handle({
    id: "open",
    method: "project.open",
    params: { path: f.b },
  });
  assert.equal(response.ok, true);
  if (response.ok) {
    assert.equal((response.result as { active: { path: string } }).active.path, f.b);
    assert.equal(
      (response.result as { error: string }).error,
      "Previous project shutdown failed: flush failed",
    );
  }
});

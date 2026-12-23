import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { WorkbenchEvent } from "@kinquiria/workbench-server/protocol";
import { createProjectLifecycle } from "../src/main/project-lifecycle.ts";

type Listener = (event: WorkbenchEvent) => void;

/** A lifecycle whose two kinds of server are stand-ins that write down what they were asked. */
function fixture(t: import("node:test").TestContext) {
  const root = mkdtempSync(join(tmpdir(), "kq-application-"));
  const asked: string[] = [];
  let emit: Listener = () => undefined;
  let starts = 0;
  let closed = 0;
  const service = createProjectLifecycle({
    history: join(root, "projects.json"),
    registry: join(root, "libraries.json"),
    application: async () => {
      starts++;
      return {
        request: async (method) => {
          asked.push(`application ${method}`);
          return method === "tasks.list" ? { tasks: [] } : { from: "application" };
        },
        subscribe: (listener) => {
          emit = listener;
          return () => undefined;
        },
        close: () => {
          closed++;
        },
      };
    },
    start: async (path) => ({
      request: async (method) => {
        asked.push(`project ${method}`);
        if (method === "project.prepare") return { projectPath: path, stages: [], records: [] };
        if (method === "app.info") return { protocol: 1, projectName: "P", serverPid: 1 };
        if (method === "tasks.list") return { tasks: [] };
        return { from: "project" };
      },
      subscribe: () => () => undefined,
      close: () => undefined,
    }),
  });
  t.after(async () => {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  });
  let id = 0;
  const ok = async (method: string, params: unknown = {}) => {
    const answer = await service.handle({ id: String(++id), method, params });
    assert.equal(answer.ok, true, JSON.stringify(answer));
    return (answer as { result: unknown }).result;
  };
  const project = join(root, "P");
  mkdirSync(join(project, ".kinquiria"), { recursive: true });
  writeFileSync(
    join(project, ".kinquiria", "project.yaml"),
    "schema: kinquiria.project/1\nproject:\n  id: p-0001\n  title: P\n",
  );
  return {
    ok,
    asked,
    project,
    service,
    starts: () => starts,
    closed: () => closed,
    task: (state: string) =>
      emit({
        event: "task.updated",
        data: {
          task: { id: "APX-0001", kind: "managed_tool", owner: "app", state, tool: "pixi" },
        },
      }),
  };
}

test("with no project the application's own server answers, started once and only when it is asked", async (t) => {
  const f = fixture(t);
  await f.ok("project.session");
  assert.equal(f.starts(), 0);
  assert.deepEqual(await f.ok("startup.readiness"), { from: "application" });
  await f.ok("settings.get", { scope: "user" });
  assert.equal(f.starts(), 1);
});

test("a project that opens takes its place and the server ends", async (t) => {
  const f = fixture(t);
  await f.ok("startup.readiness");
  await f.ok("project.open", { path: f.project });
  assert.equal(f.closed(), 1);
  assert.deepEqual(await f.ok("startup.readiness"), { from: "project" });
  assert.equal(f.starts(), 1);
});

test("a download goes on after a project opens: listed, cancelled where it runs, not started twice, then the server ends", async (t) => {
  const f = fixture(t);
  const heard: string[] = [];
  f.service.subscribe((event) => heard.push(event.event));
  await f.ok("environments.pixi.download", { consent: true });
  f.task("running");
  await f.ok("project.open", { path: f.project });
  assert.equal(f.closed(), 0);
  const listed = (await f.ok("tasks.list")) as { tasks: { id: string }[] };
  assert.deepEqual(
    listed.tasks.map((task) => task.id),
    ["APX-0001"],
  );
  f.asked.length = 0;
  await f.ok("environments.pixi.download", { consent: true });
  await f.ok("environments.pixi.cancel", { taskId: "APX-0001" });
  await f.ok("manuscript.tectonic.download", { consent: true });
  assert.deepEqual(f.asked, [
    "application environments.pixi.download",
    "application environments.pixi.cancel",
    "project manuscript.tectonic.download",
  ]);
  heard.length = 0;
  f.task("done");
  assert.deepEqual(heard, ["task.updated"]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.closed(), 1);
  // It stays in the list as a thing that ended; what is asked now goes to the project.
  assert.equal(((await f.ok("tasks.list")) as { tasks: unknown[] }).tasks.length, 1);
  assert.deepEqual(await f.ok("environments.pixi.download", { consent: true }), {
    from: "project",
  });
});

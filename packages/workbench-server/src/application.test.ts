import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApplicationServer } from "./application.js";
import type { WorkbenchServer } from "./dispatch.js";
import type { EmbeddingSupport } from "./embedding-tasks.js";
import type { Task, WorkbenchEvent } from "./protocol.js";

/** A search model that is a file, fetched by nobody: the test decides how its download ends. */
function fakeModel(root: string, download: EmbeddingSupport["download"]): EmbeddingSupport {
  const directory = join(root, "data", "models");
  return {
    model: "acme/model",
    models: [{ id: "acme/model", bytes: 10, licence: "MIT", found: 50, pace: 9 }],
    directory,
    provider: () => {
      throw new Error("nothing is embedded with no project open");
    },
    installed: () => existsSync(join(directory, "acme/model", "config.json")),
    runtime: async () => ({ available: true }),
    download,
  };
}

async function application(
  run: (c: {
    root: string;
    server: WorkbenchServer;
    ok(method: string, params?: unknown): Promise<unknown>;
    code(method: string, params?: unknown): Promise<string | undefined>;
    ended(taskId: string): Promise<Task>;
  }) => Promise<void>,
  download: (root: string) => EmbeddingSupport["download"] = () => async () => undefined,
) {
  const root = await mkdtemp(join(tmpdir(), "kq-app-"));
  const env = { PATH: join(root, "bin"), HOME: root };
  const server = createApplicationServer({
    env,
    dataDir: join(root, "data"),
    configDir: join(root, "config"),
    environments: { env, home: root },
    embedding: { support: fakeModel(root, download(root)) },
  });
  const events: WorkbenchEvent[] = [];
  const waiting = new Set<() => void>();
  server.subscribe((event) => {
    events.push(event);
    for (const wake of waiting) wake();
  });
  let id = 0;
  const ask = (method: string, params: unknown = {}) =>
    server.handle({ id: String(++id), method, params });
  try {
    await run({
      root,
      server,
      async ok(method, params) {
        const answer = await ask(method, params);
        assert.equal(answer.ok, true, JSON.stringify(answer));
        return (answer as { result: unknown }).result;
      },
      async code(method, params) {
        const answer = await ask(method, params);
        return answer.ok ? undefined : answer.error.code;
      },
      ended: (taskId) =>
        new Promise((resolve) => {
          const look = () => {
            const task = events
              .filter((event) => event.event === "task.updated")
              .map((event) => (event.data as { task: Task }).task)
              .find((t) => t.id === taskId && ["done", "failed", "cancelled"].includes(t.state));
            if (task === undefined) return;
            waiting.delete(look);
            resolve(task);
          };
          waiting.add(look);
          look();
        }),
    });
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("with no project the settings of all projects are read and written, and a project's level is refused", async () => {
  await application(async ({ ok, code }) => {
    await ok("settings.set", { scope: "user", key: "appearance.theme", value: "dark" });
    const read = (await ok("settings.get", { scope: "user" })) as {
      values: Record<string, { value: unknown }>;
    };
    assert.equal(read.values["appearance.theme"]?.value, "dark");
    assert.equal(
      await code("settings.set", { scope: "project", key: "manuscript.engine", value: "xelatex" }),
      "no_project",
    );
    // What a view reads without naming a level is the person's own.
    await ok("settings.get", {});
    await ok("providers.list");
    await ok("environments.status");
    await ok("manuscript.toolchain");
    await ok("manuscript.ltex.status");
  });
});

test("a method of a project says that none is open; an unknown one is unknown", async () => {
  await application(async ({ code }) => {
    assert.equal(await code("library.libraries"), "no_project");
    assert.equal(await code("environments.setDefault", { name: "a" }), "no_project");
    assert.equal(await code("no.such.method"), "unknown_method");
  });
});

test("the search model is downloaded and removed with no project, as a task of the application", async () => {
  await application(
    async ({ ok, ended }) => {
      const { taskId } = (await ok("settings.index.model.download", { consent: true })) as {
        taskId: string;
      };
      assert.match(taskId, /^AE-/);
      assert.equal((await ended(taskId)).state, "done");
      const listed = (await ok("tasks.list")) as { tasks: Task[] };
      assert.deepEqual(
        listed.tasks.map((t) => t.id),
        [taskId],
      );
      const model = async () =>
        ((await ok("startup.readiness")) as { model: { installed: boolean } }).model.installed;
      assert.equal(await model(), true);
      await ok("settings.index.model.remove");
      assert.equal(await model(), false);
    },
    (root) => async () => {
      const directory = join(root, "data", "models", "acme/model");
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "config.json"), "{}");
    },
  );
});

test("a model that cannot be reached is told apart from one that failed; it is not removed while it downloads", async () => {
  let release: (error: Error) => void = () => undefined;
  await application(
    async ({ ok, code, ended }) => {
      const first = (await ok("settings.index.model.download", { consent: true })) as {
        taskId: string;
      };
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(await code("settings.index.model.remove"), "conflict");
      release(
        Object.assign(new TypeError("fetch failed"), {
          cause: Object.assign(new Error("no name"), { code: "ENOTFOUND" }),
        }),
      );
      const offline = await ended(first.taskId);
      assert.equal(offline.state, "failed");
      assert.equal((offline as { offline?: boolean }).offline, true);
      const second = (await ok("settings.index.model.download", { consent: true })) as {
        taskId: string;
      };
      await new Promise((resolve) => setTimeout(resolve, 20));
      release(new Error("the transfer broke"));
      const failed = await ended(second.taskId);
      assert.equal((failed as { offline?: boolean }).offline, undefined);
    },
    () => () =>
      new Promise((_, reject) => {
        release = reject;
      }),
  );
});

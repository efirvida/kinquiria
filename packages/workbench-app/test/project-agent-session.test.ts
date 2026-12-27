import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createWorkbenchServer, layoutPath } from "@kinquiria/workbench-server";
import { createProjectLifecycle } from "../src/main/project-lifecycle.ts";
import { makeProject } from "./project-folder.ts";

interface SessionList {
  sessions: { title: string; kind: string; state: string }[];
}
interface Transcript {
  items: { text: string }[];
}

test("A/B/A switches flush and recover separate public agent sessions and restored prompt context", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "gs-project-agent-")));
  const a = join(root, "A");
  const b = join(root, "B");
  makeProject(a);
  makeProject(b);
  const registry = join(root, "user", "libraries.json");
  const prompts: { project: string; text: string; dir: string | undefined }[] = [];
  const closes: Promise<void>[] = [];
  const lifecycle = createProjectLifecycle({
    history: join(root, "user", "projects.json"),
    registry,
    start: async (projectDir) => {
      const server = createWorkbenchServer({
        projectDir,
        registry,
        dataDir: join(root, "user"),
        env: {},
        watch: false,
        keepSessions: true,
        catalog: [],
        agent: {
          createDriver: (_dialog, session) => ({
            subscribe: () => () => {},
            prompt: async (text) => {
              prompts.push({ project: projectDir, text, dir: session?.dir });
            },
            steer: async () => {},
            abort: async () => {},
            dispose: async () => {},
          }),
        },
      });
      let id = 0;
      return {
        request: async (method, params) => {
          const response = await server.handle({ id: `server${++id}`, method, params });
          if (!response.ok) throw response.error;
          return response.result;
        },
        subscribe: server.subscribe,
        close: () => {
          const close = server.close();
          closes.push(close);
          return close;
        },
      };
    },
  });
  t.after(async () => {
    await lifecycle.close();
    await Promise.all(closes);
    rmSync(root, { recursive: true, force: true });
  });
  let id = 0;
  const call = async <T = unknown>(method: string, params: unknown = {}): Promise<T> => {
    const response = await lifecycle.handle({ id: String(++id), method, params });
    assert.equal(response.ok, true, JSON.stringify(response));
    return (response as { result: unknown }).result as T;
  };
  await call("project.open", { path: a });
  const sessionA = (await call<{ sessionId: string }>("agent.session.create", { kind: "research" }))
    .sessionId;
  await call("agent.prompt", { sessionId: sessionA, text: "Only A knows alpha" });
  await new Promise((resolve) => setImmediate(resolve));
  // Switch before the service's 400ms debounce: only graceful close can have flushed this.
  await call("project.open", { path: b });
  assert.deepEqual(await call("agent.sessions"), { sessions: [] });
  const sessionB = (await call<{ sessionId: string }>("agent.session.create", { kind: "research" }))
    .sessionId;
  assert.equal(sessionB, sessionA, "local IDs may coincide, but context must not");
  await call("agent.prompt", { sessionId: sessionB, text: "Only B knows beta" });
  await new Promise((resolve) => setImmediate(resolve));
  await call("project.open", { path: a });
  const restoredA = await call<SessionList>("agent.sessions");
  assert.equal(restoredA.sessions.length, 1);
  assert.equal(defined(restoredA.sessions[0]).title, "Only A knows alpha");
  assert.equal(defined(restoredA.sessions[0]).kind, "research");
  assert.equal(defined(restoredA.sessions[0]).state, "idle");
  assert.deepEqual(
    (await call<Transcript>("agent.transcript", { sessionId: sessionA })).items.map((x) => x.text),
    ["Only A knows alpha"],
  );
  await call("agent.prompt", { sessionId: sessionA, text: "Continue A" });
  await new Promise((resolve) => setImmediate(resolve));
  const resumed = defined(prompts.at(-1));
  assert.equal(resumed.project, a);
  assert.equal(resumed.dir, layoutPath(a, "sessions", "pi"));
  assert.match(resumed.text, /Only A knows alpha/);
  assert.doesNotMatch(resumed.text, /beta/);
  await call("project.open", { path: b });
  assert.equal(
    defined((await call<SessionList>("agent.sessions")).sessions[0]).title,
    "Only B knows beta",
  );
  assert.deepEqual(
    (await call<Transcript>("agent.transcript", { sessionId: sessionB })).items.map((x) => x.text),
    ["Only B knows beta"],
  );
});

function defined<T>(value: T | null | undefined): NonNullable<T> {
  assert.ok(value !== undefined && value !== null);
  return value;
}

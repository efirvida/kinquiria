import assert from "node:assert/strict";
import { test } from "node:test";
import { createStartup } from "../src/renderer/views/startup/controller.ts";

type Bridge = Parameters<typeof createStartup>[0];
type Session = ReturnType<typeof session>;
type BridgeEvent = { event: string; data: unknown };

type Project = { name: string; path: string };
const session = (name: string | null) => ({
  active: name ? { name, path: `/${name}` } : (null as Project | null),
  last: name ? { name, path: `/${name}` } : (null as Project | null),
  recent: [] as Project[],
  error: null as string | null,
});
function fixture(initial = session(null)) {
  const calls: string[] = [];
  const listeners = new Set<(e: BridgeEvent) => void>();
  let resolve!: (s: Session) => void;
  let reject!: (e: unknown) => void;
  const bridge = {
    subscribe(fn: (e: BridgeEvent) => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async request(method: string) {
      calls.push(method);
      if (method === "project.session" || method === "project.cancel") return initial;
      return new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      });
    },
  } as unknown as Bridge;
  const controller = createStartup(bridge);
  return {
    controller,
    calls,
    finish: (s: Session) => resolve(s),
    fail: (e: unknown) => reject(e),
    event(event: string, data: unknown) {
      for (const fn of listeners) fn({ event, data });
    },
  };
}

test("first launch has no implicit workspace; unsupported host methods preserve the HTTP workspace", async () => {
  const f = fixture();
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().session?.active, null);
  assert.equal(f.controller.getSnapshot().view, "closed");
  assert.deepEqual(f.calls, ["project.session"]);
  const http = createStartup({
    subscribe: () => () => {},
    request: async () => {
      throw Object.assign(new Error("unknown method"), { code: "unknown_method" });
    },
  } as unknown as Bridge);
  await http.start();
  assert.equal(http.getSnapshot().desktop, false);
  assert.equal(http.getSnapshot().view, "closed");
});

test("candidate progress never adopts; failed switch can retry, cancellation drops late answers", async () => {
  const f = fixture(session("A"));
  await f.controller.start();
  const pending = f.controller.open({ name: "B", path: "/B" });
  f.event("project.preparing", {
    projectPath: "/A",
    stage: { stage: "libraries", status: "loaded" },
  });
  assert.deepEqual(f.controller.getSnapshot().stages, []);
  f.event("project.preparing", {
    projectPath: "/B",
    stage: { stage: "libraries", status: "loaded" },
  });
  assert.equal(f.controller.getSnapshot().stages[0]?.status, "loaded");
  assert.equal(f.controller.getSnapshot().session?.active?.name, "A");
  f.fail(new Error("broken library"));
  await pending;
  assert.equal(f.controller.getSnapshot().error, "broken library");
  assert.equal(f.controller.getSnapshot().session?.active?.name, "A");
  const retry = f.controller.retry();
  assert.equal(f.calls.at(-1), "project.open");
  await f.controller.cancel();
  f.finish(session("B"));
  await retry;
  assert.equal(f.controller.getSnapshot().session?.active?.name, "A");
  assert.equal(f.controller.getSnapshot().view, "closed");
});

test("successful open and project.changed reset workspace generation, but clearing recents does not", async () => {
  const f = fixture(session("A"));
  await f.controller.start();
  const before = f.controller.getSnapshot().generation;
  const pending = f.controller.open({ name: "B", path: "/B" });
  f.event("project.changed", session("B"));
  f.finish(session("B"));
  await pending;
  assert.equal(f.controller.getSnapshot().generation, before + 1);
  assert.equal(f.controller.getSnapshot().view, "closed");
  f.event("project.changed", { ...session("B"), recent: [] });
  assert.equal(f.controller.getSnapshot().generation, before + 1);
  f.event("project.changed", session("A"));
  assert.equal(f.controller.getSnapshot().generation, before + 2);
});

// A regression that reopens `last` waits on a project.open this fixture never answers: fail fast, do not hang.
test("launch never reopens the last project: Welcome shows, with the recent projects as the host keeps them", {
  timeout: 5_000,
}, async () => {
  const recent = [
    { path: "/B", name: "B" },
    { path: "/A", name: "A" },
  ];
  const f = fixture({ ...session(null), last: recent[0] ?? null, recent });
  await f.controller.start();
  const state = f.controller.getSnapshot();
  assert.equal(state.view, "closed");
  assert.equal(state.session?.active, null);
  assert.deepEqual(
    state.session?.recent.map((p) => p.name),
    ["B", "A"],
  );
  assert.deepEqual(f.calls, ["project.session"]);
});

test("a history failure at launch still opens the selector so the error is visible", async () => {
  const f = fixture({ ...session(null), error: "history unreadable" });
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().view, "selector");
  assert.equal(f.controller.getSnapshot().error, "history unreadable");
  assert.deepEqual(f.calls, ["project.session"]);
});

test("a project main opens on its own shows its progress, then the workspace, never a blank window", async () => {
  const f = fixture();
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().view, "closed");
  f.event("project.preparing", {
    projectPath: "/demo/project",
    stage: { stage: "libraries", status: "loading" },
  });
  assert.equal(f.controller.getSnapshot().view, "loading");
  assert.equal(f.controller.getSnapshot().target?.name, "project");
  f.event("project.preparing", {
    projectPath: "/demo/project",
    stage: { stage: "libraries", status: "loaded" },
  });
  assert.equal(f.controller.getSnapshot().stages[0]?.status, "loaded");
  f.event("project.changed", session("project"));
  assert.equal(f.controller.getSnapshot().view, "closed");
  assert.equal(f.controller.getSnapshot().session?.active?.name, "project");
});

test("what a project begun in a folder brings is brought after a second try too, and the next project opens as itself", async () => {
  const f = fixture();
  await f.controller.start();
  const look = {
    path: "/work",
    name: "work",
    manuscript: "thesis.tex",
    bibliographies: [],
    pdfs: 0,
  };
  const step = () => new Promise((done) => setTimeout(done));
  const opening = f.controller.open({ path: "/work", name: "work" });
  f.fail(Object.assign(new Error("no"), { code: "not_project" }));
  await step();
  f.finish(look as never);
  await opening;
  assert.equal(f.controller.getSnapshot().view, "begin");

  let brought = 0;
  const begun = f.controller.begin(() => {
    brought++;
  });
  f.fail(new Error("the disk is full"));
  await begun;
  assert.equal(brought, 0);
  const again = f.controller.retry();
  f.finish(session("work"));
  await again;
  assert.equal(brought, 1);
  assert.equal(f.controller.getSnapshot().first, "thesis.tex");

  const other = f.controller.create("/", "other");
  f.finish(session("other"));
  await other;
  assert.equal(f.controller.getSnapshot().first, undefined);
  assert.equal(brought, 1);
});

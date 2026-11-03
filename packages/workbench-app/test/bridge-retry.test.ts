import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// The hook is exercised against a minimal hook runtime: node cannot load .tsx, and the app has no DOM.
async function load() {
  const dir = mkdtempSync(join(tmpdir(), "gs-bridge-retry-"));
  const source = readFileSync(
    new URL("../src/renderer/bridge/bridge.tsx", import.meta.url),
    "utf8",
  );
  const js = stripTypeScriptTypes(source)
    .replace(/from "react"/, `from "${pathToFileURL(join(dir, "react.mjs"))}"`)
    .replace(/from "\.\/project-cache"/, `from "${pathToFileURL(join(dir, "cache.mjs"))}"`)
    .replace(/from "\.\/refusal"/g, `from "${pathToFileURL(join(dir, "refusal.mjs"))}"`);
  // The refusal helpers are their own pure module: bridge.tsx imports and re-exports them.
  writeFileSync(
    join(dir, "refusal.mjs"),
    stripTypeScriptTypes(
      readFileSync(new URL("../src/renderer/bridge/refusal.ts", import.meta.url), "utf8"),
    ),
  );
  writeFileSync(
    join(dir, "react.mjs"),
    `
let hooks, index, bridge, queue = [];
export const createContext = () => ({ Provider: null });
export const useContext = () => bridge;
export const useRef = (v) => (hooks[index] ??= { current: v }, hooks[index++]);
export const useState = (v) => {
  const at = index++;
  hooks[at] ??= { value: typeof v === "function" ? v() : v };
  const slot = hooks[at];
  return [slot.value, (next) => { slot.value = typeof next === "function" ? next(slot.value) : next; globalThis.__rerender(); }];
};
export const useCallback = (fn) => (index++, fn);
export const useEffect = (fn, deps) => {
  const slot = hooks[index] ??= {};
  index++;
  if (slot.deps && deps && deps.every((d, i) => Object.is(d, slot.deps[i]))) return;
  slot.deps = deps;
  queue.push(() => { slot.cleanup?.(); slot.cleanup = fn(); });
};
export function mount(use, provided) {
  hooks = []; bridge = provided;
  let result, scheduled = false;
  const render = () => { index = 0; queue = []; result = use(); for (const run of queue) run(); };
  globalThis.__rerender = () => { if (!scheduled) { scheduled = true; queueMicrotask(() => { scheduled = false; hooks && render(); }); } };
  render();
  return { get result() { return result; }, rerender: render };
}
`,
  );
  writeFileSync(
    join(dir, "cache.mjs"),
    "export const projectCache = (bridge) => ({ bridge, invalidate() {}, peek() { return undefined; } });\n",
  );
  writeFileSync(join(dir, "bridge.mjs"), js);
  const react = await import(pathToFileURL(join(dir, "react.mjs")).href);
  const bridgeModule = await import(pathToFileURL(join(dir, "bridge.mjs")).href);
  return { dir, react, bridgeModule };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("useRequest retries a project_changed at most 3 times and starts over after exhaustion, a new key or project.changed", async (t) => {
  const { dir, react, bridgeModule } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls: unknown[] = [];
  const listeners = new Set<(event: { event: string; data: unknown }) => void>();
  const stale = Object.assign(new Error("project_changed: The active project changed"), {
    code: "project_changed",
  });
  const bridge = {
    request: async (_method: string, params: unknown) => {
      calls.push(params);
      throw stale;
    },
    subscribe: (fn: (event: { event: string; data: unknown }) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  let params: unknown = { limit: 1 };
  const view = react.mount(() => bridgeModule.useRequest("library.sources", params), bridge);
  await settle();
  assert.equal(calls.length, 4, "one ask and three bounded retries");
  assert.match(view.result.error, /The active project changed/);

  // A later legitimate project change gets its own allowance.
  for (const fn of listeners) fn({ event: "project.changed", data: {} });
  await settle();
  assert.equal(calls.length, 8);

  // So does a different question.
  params = { limit: 2 };
  view.rerender();
  await settle();
  assert.equal(calls.length, 12);
});

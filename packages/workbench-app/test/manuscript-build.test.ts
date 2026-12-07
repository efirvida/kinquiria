import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// build.ts is exercised against a minimal hook runtime: node cannot load .tsx, and the app has no DOM.
// The panel, the PDF pane and the status bar draw what `panelOf`, `paneOf` and `statusOf` say, so those are what is checked.
async function load() {
  const dir = mkdtempSync(join(tmpdir(), "gs-manuscript-build-"));
  const read = (file: string) =>
    stripTypeScriptTypes(readFileSync(new URL(`../src/renderer/${file}`, import.meta.url), "utf8"));
  writeFileSync(join(dir, "refusal.mjs"), read("bridge/refusal.ts"));
  writeFileSync(
    join(dir, "react.mjs"),
    `
let hooks, index, queue = [];
export const useState = (v) => {
  const at = index++;
  hooks[at] ??= { value: typeof v === "function" ? v() : v };
  const slot = hooks[at];
  return [slot.value, (next) => { slot.value = typeof next === "function" ? next(slot.value) : next; globalThis.__rerender(); }];
};
export const useCallback = (fn) => (index++, fn);
export function mount(use) {
  hooks = [];
  let result;
  const render = () => { index = 0; queue = []; result = use(); };
  globalThis.__rerender = () => render();
  render();
  return { get result() { return result; } };
}
`,
  );
  writeFileSync(
    join(dir, "build.mjs"),
    read("viewers/manuscript/build.ts")
      .replace(/from "react"/, `from "${pathToFileURL(join(dir, "react.mjs"))}"`)
      .replace(
        /from "\.\.\/\.\.\/bridge\/refusal"/,
        `from "${pathToFileURL(join(dir, "refusal.mjs"))}"`,
      ),
  );
  const react = await import(pathToFileURL(join(dir, "react.mjs")).href);
  const build = await import(pathToFileURL(join(dir, "build.mjs")).href);
  return { dir, react, build };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

const built = {
  status: "built",
  pdf: "manuscript/main.pdf",
  tool: "latexmk",
  durationMs: 2100,
  log: "Output written",
  logTruncated: false,
} as const;
const failed = {
  status: "failed",
  cause: "exit",
  reason: "latexmk stopped with exit status 12",
  exit: 12,
  errors: ["! Undefined control sequence."],
  log: "! Undefined control sequence.\nl.4 \\oops",
  logTruncated: false,
  tool: "latexmk",
  durationMs: 900,
} as const;
const unavailable = {
  status: "toolchain_unavailable",
  reason: "No latexmk or Tectonic on PATH.",
} as const;

test("useBuild runs the build, and each answer of the server becomes one state", async (t) => {
  const { dir, react, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const answers = [built, failed, unavailable];
  const asked: unknown[] = [];
  const host = {
    request: async (method: string, params: unknown) => {
      asked.push([method, params]);
      return answers.shift();
    },
  };
  const hook = react.mount(() => build.useBuild(host, "manuscript/main.tex"));
  assert.deepEqual(hook.result.build, { state: "idle" });

  hook.result.run();
  assert.deepEqual(hook.result.build, { state: "building" });
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "built",
    pdf: "manuscript/main.pdf",
    tool: "latexmk",
    durationMs: 2100,
    log: "Output written",
    logTruncated: false,
  });

  hook.result.run();
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "failed",
    message: "latexmk stopped with exit status 12",
    errors: ["! Undefined control sequence."],
    log: "! Undefined control sequence.\nl.4 \\oops",
    logTruncated: false,
  });

  hook.result.run();
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "unavailable",
    reason: "No latexmk or Tectonic on PATH.",
  });
  assert.deepEqual(asked[0], ["manuscript.build", { path: "manuscript/main.tex" }]);
});

test("a refused request (a second build while one runs) is a failure in the server's words", async (t) => {
  const { dir, react, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const host = {
    request: async () => {
      throw Object.assign(new Error("conflict: this manuscript is already being built"), {
        code: "conflict",
      });
    },
  };
  const hook = react.mount(() => build.useBuild(host, "manuscript/main.tex"));
  hook.result.run();
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "failed",
    message: "this manuscript is already being built",
    errors: [],
  });
});

test("the Build panel says what the mockup draws for a build that worked, with the real tool, time and pages", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = build.fromResult(built);
  assert.deepEqual(build.panelOf(state, "main.tex", 9), {
    chip: { className: "chip chip-supported", text: "Succeeded", icon: "check-circle" },
    line: { icon: "check-circle", ok: true, text: "Last build: latexmk, ", figure: "2.1 s" },
    file: "main.pdf",
    pages: "9 pages",
  });
  // The page count is the PDF's, known once it is open; until then the line has none.
  assert.equal(build.panelOf(state, "main.tex", undefined).pages, undefined);
  assert.equal(build.panelOf(state, "main.tex", 1).pages, "1 page");
  assert.equal(
    build.panelOf(
      build.fromResult({ ...built, tool: "tectonic", durationMs: 12_345 }),
      "main.tex",
      2,
    ).line.text,
    "Last build: tectonic, ",
  );
  assert.equal(
    build.panelOf(
      build.fromResult({ ...built, tool: "tectonic", durationMs: 12_345 }),
      "main.tex",
      2,
    ).line.figure,
    "12.3 s",
  );
  // The PDF is named as the server wrote it, beside the .tex.
  assert.equal(
    build.panelOf(build.fromResult({ ...built, pdf: "a/b/thesis.pdf" }), "x.tex", 1).file,
    "thesis.pdf",
  );
});

test("the Build panel keeps today's words for the states the mockups do not draw", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.panelOf({ state: "idle" }, "main.tex", undefined), {
    chip: { className: "chip chip-notrun", text: "Not run" },
    line: { text: "No build yet" },
    file: "main.pdf",
  });
  assert.deepEqual(build.panelOf({ state: "building" }, "main.tex", undefined).chip, {
    className: "chip chip-selected",
    text: "Building",
  });
  assert.deepEqual(build.panelOf(build.fromResult(unavailable), "main.tex", undefined), {
    chip: { className: "chip chip-inconclusive", text: "Unavailable" },
    line: { icon: "alert", text: "TeX toolchain not available in this build" },
    file: "main.pdf",
  });
  assert.deepEqual(build.panelOf(build.fromResult(failed), "main.tex", undefined), {
    chip: { className: "chip chip-refuted", text: "Failed" },
    line: { icon: "alert", text: "latexmk stopped with exit status 12" },
    file: "main.pdf",
  });
});

test("the status bar item is the mockup's for a build that worked, and says why for the others", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.statusOf(build.fromResult(built)), {
    icon: "check-circle",
    iconClass: "is-on",
    text: "build ✓ 2.1 s",
    title: "Last build: latexmk, 2.1 s",
  });
  assert.equal(build.statusOf({ state: "idle" }).text, "no build yet");
  assert.equal(build.statusOf({ state: "building" }).text, "building…");
  assert.deepEqual(build.statusOf(build.fromResult(failed)), {
    icon: "alert",
    text: "build failed",
    title: "latexmk stopped with exit status 12",
  });
  assert.deepEqual(build.statusOf(build.fromResult(unavailable)), {
    icon: "alert",
    text: "build unavailable",
    title: "No latexmk or Tectonic on PATH.",
  });
});

test("the PDF pane opens the built PDF by its project path, and says the other states in words", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.paneOf(build.fromResult(built), "main.tex"), {
    kind: "pdf",
    target: { path: "manuscript/main.pdf" },
    name: "main.pdf",
  });
  assert.deepEqual(build.paneOf({ state: "idle" }, "main.tex"), {
    kind: "empty",
    text: "No PDF yet. Build asks the server to compile main.tex.",
  });
  assert.deepEqual(build.paneOf({ state: "building" }, "main.tex"), {
    kind: "empty",
    text: "Building…",
  });
  assert.deepEqual(build.paneOf(build.fromResult(unavailable), "main.tex"), {
    kind: "unavailable",
    title: "TeX toolchain not available in this build",
    reason: "No latexmk or Tectonic on PATH.",
  });
  assert.deepEqual(build.paneOf(build.fromResult(failed), "main.tex"), {
    kind: "failed",
    message: "latexmk stopped with exit status 12",
  });
});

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
export const useRef = (v) => { const at = index++; hooks[at] ??= { value: { current: v } }; return hooks[at].value; };
let cleanups = [];
export const useEffect = (effect) => { const at = index++; if (hooks[at] === undefined) { hooks[at] = { ran: true }; queue.push(effect); } };
export function mount(use) {
  hooks = [];
  cleanups = [];
  let result;
  const render = () => { index = 0; queue = []; result = use(); for (const effect of queue) { const done = effect(); if (typeof done === "function") cleanups.push(done); } };
  globalThis.__rerender = () => render();
  render();
  return { get result() { return result; }, unmount() { for (const done of cleanups) done(); cleanups = []; } };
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

const timedOut = {
  ...failed,
  cause: "timeout",
  reason: "latexmk was stopped after the time limit",
  exit: null,
  errors: [],
  log: "Run number 3 of rule 'pdflatex'",
  durationMs: 60_000,
} as const;
const notStarted = {
  status: "failed",
  cause: "not_started",
  reason: "latexmk could not be started: spawn ENOENT",
  exit: null,
  errors: [],
  log: "",
  logTruncated: false,
} as const;
const CUT = "The start of the log was cut. This shows the last 256 KiB.";

test("useBuild runs the build, and each answer of the server becomes one state with what the server said", async (t) => {
  const { dir, react, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const answers = [built, failed, unavailable, timedOut, notStarted];
  const asked: unknown[] = [];
  const host = {
    request: async (method: string, params: unknown) => {
      asked.push([method, params]);
      return answers.shift();
    },
  };
  const hook = react.mount(() => build.useBuild(host, "manuscript/main.tex"));
  assert.deepEqual(hook.result.build, { state: "idle" });
  assert.equal(hook.result.serial, 0);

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
  assert.equal(hook.result.serial, 1);

  // The next build is asked with the tool the last one used, so the panel can say what is building.
  hook.result.run();
  assert.deepEqual(hook.result.build, { state: "building", tool: "latexmk" });
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "failed",
    cause: "exit",
    message: "latexmk stopped with exit status 12",
    exit: 12,
    errors: ["! Undefined control sequence."],
    log: "! Undefined control sequence.\nl.4 \\oops",
    logTruncated: false,
    tool: "latexmk",
    durationMs: 900,
  });

  hook.result.run();
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "unavailable",
    reason: "No latexmk or Tectonic on PATH.",
  });

  hook.result.run();
  await settle();
  assert.equal(hook.result.build.cause, "timeout");
  assert.equal(hook.result.build.durationMs, 60_000);

  hook.result.run();
  await settle();
  // No tool ran: there is no tool and no duration, and the log is empty.
  assert.deepEqual(hook.result.build, {
    state: "failed",
    cause: "not_started",
    message: "latexmk could not be started: spawn ENOENT",
    exit: null,
    errors: [],
    log: "",
    logTruncated: false,
  });
  assert.deepEqual(asked[0], ["manuscript.build", { path: "manuscript/main.tex" }]);
});

test("a request the server refuses for another reason is a failure that ran no tool, in the server's words", async (t) => {
  const { dir, react, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const host = {
    request: async () => {
      throw Object.assign(new Error("invalid_params: params.path: not a .tex file"), {
        code: "invalid_params",
      });
    },
  };
  const hook = react.mount(() => build.useBuild(host, "manuscript/main.tex"));
  hook.result.run();
  await settle();
  assert.deepEqual(hook.result.build, {
    state: "failed",
    cause: "not_started",
    message: "params.path: not a .tex file",
    exit: null,
    errors: [],
    log: "",
    logTruncated: false,
  });
});

test("a second build refused while one runs shows the building state, and asks again until the first ends", async (t) => {
  const { dir, react, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const refusals = [1, 2];
  let asks = 0;
  const host = {
    request: async () => {
      asks++;
      if (refusals.shift() !== undefined)
        throw Object.assign(new Error("conflict: this manuscript is already being built"), {
          code: "conflict",
        });
      return built;
    },
  };
  const hook = react.mount(() => build.useBuild(host, "manuscript/main.tex", 5));
  hook.result.run();
  await settle();
  // Refused twice: it is still the building state, not a failure.
  assert.deepEqual(hook.result.build, { state: "building" });
  assert.ok(asks >= 2);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(hook.result.build.state, "built");
  assert.equal(asks, 3);
});

test("a refused build is not asked again once the viewer is gone", async (t) => {
  const { dir, react, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let asks = 0;
  const host = {
    request: async () => {
      asks++;
      throw Object.assign(new Error("conflict: busy"), { code: "conflict" });
    },
  };
  const hook = react.mount(() => build.useBuild(host, "manuscript/main.tex", 5));
  hook.result.run();
  await settle();
  hook.unmount();
  const seen = asks;
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(asks, seen);
});

test("the Build panel of a build that worked is the mockup's, with the real tool, time and pages", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const state = build.fromResult(built);
  assert.deepEqual(build.panelOf(state, "main.tex", 9), {
    kind: "summary",
    chip: { className: "chip chip-supported", text: "Succeeded", icon: "check-circle" },
    line: { icon: "check-circle", ok: true, text: "Last build: latexmk, ", figure: "2.1\u00a0s" },
    file: "main.pdf",
    pages: "9 pages",
  });
  assert.equal(build.panelOf(state, "main.tex", undefined).pages, undefined);
  assert.equal(build.panelOf(state, "main.tex", 1).pages, "1 page");
  const tectonic = build.fromResult({ ...built, tool: "tectonic", durationMs: 12_345 });
  assert.equal(build.panelOf(tectonic, "main.tex", 2).line.text, "Last build: tectonic, ");
  assert.equal(build.panelOf(tectonic, "main.tex", 2).line.figure, "12.3\u00a0s");
  assert.equal(
    build.panelOf(build.fromResult({ ...built, pdf: "a/b/thesis.pdf" }), "x.tex", 1).file,
    "thesis.pdf",
  );
});

test("the Build panel before any build keeps today's words (the mockups draw no such state)", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.panelOf({ state: "idle" }, "main.tex", undefined), {
    kind: "summary",
    chip: { className: "chip chip-notrun", text: "Not run" },
    line: { text: "No build yet" },
    file: "main.pdf",
  });
});

test("the Build panel of a failed build (#failed): the notice, the tool line, the errors as the server gave them, the log", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = build.fromResult({
    ...failed,
    errors: [
      "./main.tex:42: Undefined control sequence.",
      "! Missing $ inserted. l.8 $x",
      "error: halted on potentially-recoverable error",
    ],
  });
  assert.deepEqual(build.panelOf(result, "main.tex", undefined), {
    kind: "failed",
    chip: { className: "chip chip-refuted", text: "Failed", icon: "x-circle" },
    title: "The build failed",
    sentence:
      "latexmk stopped with exit status 12. No new PDF was made. Fix the errors below, then build again.",
    meta: { tool: "latexmk", figure: "0.9 s" },
    errors: [
      { code: "./main.tex:42", text: "Undefined control sequence." },
      { code: "! Missing $ inserted. l.8 $x", text: "" },
      { code: "error: halted on potentially-recoverable error", text: "" },
    ],
    noErrors: false,
    log: { text: "! Undefined control sequence.\nl.4 \\oops", label: "Build log. Scrollable." },
    button: "Build PDF again",
  });
});

test("a log whose start was cut says so, labelled with the limit; a whole log does not", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cut = build.panelOf(
    build.fromResult({ ...failed, log: "tail of the log", logTruncated: true }),
    "main.tex",
    undefined,
  );
  assert.deepEqual(cut.log, {
    cut: CUT,
    text: "[...] (start of the log cut)\ntail of the log",
    label: "Build log, last 256 KiB. Scrollable.",
  });
  assert.equal(build.panelOf(build.fromResult(failed), "main.tex", undefined).log.cut, undefined);
});

test("a timeout (#timeout) says the server's own reason, the real duration and that no error lines were found", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.panelOf(build.fromResult(timedOut), "main.tex", undefined), {
    kind: "failed",
    chip: { className: "chip chip-refuted", text: "Timed out", icon: "x-circle" },
    title: "The build took too long",
    sentence:
      "latexmk was stopped after the time limit and made no PDF. Look at the end of the log for a step that repeats, then build again.",
    meta: { tool: "latexmk", figure: "60.0 s" },
    errors: [],
    noErrors: true,
    log: { text: "Run number 3 of rule 'pdflatex'", label: "Build log. Scrollable." },
    button: "Build PDF again",
  });
});

test("the other causes use the failed layout with the server's reason as the sentence", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const of = (extra: object) =>
    build.panelOf(build.fromResult({ ...failed, errors: [], ...extra }), "main.tex", undefined);
  const cancelled = of({ cause: "cancelled", reason: "the build was cancelled", exit: null });
  assert.equal(cancelled.title, "The build failed");
  assert.equal(cancelled.sentence, "The build was cancelled.");
  assert.equal(cancelled.chip.text, "Failed");
  assert.equal(
    of({ cause: "no_output", reason: "latexmk finished but made no PDF", exit: 0 }).sentence,
    "latexmk finished but made no PDF.",
  );
  assert.equal(
    of({
      cause: "copy_failed",
      reason: "the PDF was built but could not be written beside manuscript/main.tex",
      exit: 0,
    }).sentence,
    "The PDF was built but could not be written beside manuscript/main.tex.",
  );
  // No tool ran: no tool line, no "no error lines" line (there is no log), no log.
  const none = build.panelOf(build.fromResult(notStarted), "main.tex", undefined);
  assert.equal(none.sentence, "latexmk could not be started: spawn ENOENT.");
  assert.equal(none.meta, undefined);
  assert.equal(none.noErrors, false);
  assert.equal(none.log, undefined);
});

test("the Build panel without a LaTeX environment (#unavailable) says so and links to Set up LaTeX", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.panelOf(build.fromResult(unavailable), "main.tex", undefined), {
    kind: "unavailable",
    chip: { className: "chip chip-inconclusive", text: "Unavailable", icon: "alert" },
    title: "No LaTeX environment is set up",
    body: [
      "Building needs a LaTeX environment, and none was found on this computer. Set one up in Settings: you choose which, and nothing is downloaded until you confirm.",
    ],
    link: "Set up LaTeX",
  });
});

test("the Build panel while building (#building) names the tool when it is known, and its button cannot be pressed", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.panelOf({ state: "building", tool: "latexmk" }, "main.tex", undefined), {
    kind: "building",
    chip: { className: "chip chip-selected", text: "Building", icon: "refresh", iconClass: "spin" },
    line: "Building with latexmk…",
    notes: ["The PDF is replaced only when the build ends well."],
    busy: "main.tex is already being built. Build PDF is available again when this build ends.",
    button: { label: "Build PDF", title: "main.tex is already being built" },
  });
  // The tool is chosen by the server; before one has answered it is not known, and the line does not guess.
  assert.equal(build.panelOf({ state: "building" }, "main.tex", undefined).line, "Building…");
});

test("the status bar item of each state (title and words as the mockup has them)", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(build.statusOf(build.fromResult(built), "main.tex"), {
    icon: "check-circle",
    iconClass: "is-on",
    text: "build ✓ 2.1 s",
    title: "Last build: latexmk, 2.1 s",
  });
  assert.equal(build.statusOf({ state: "idle" }, "main.tex").text, "no build yet");
  assert.deepEqual(build.statusOf(build.fromResult(failed), "main.tex"), {
    icon: "x-circle",
    iconClass: "is-err",
    text: "build ✗ failed",
    title:
      "Last build failed: latexmk stopped with exit status 12. Open the Build panel for the log.",
  });
  assert.deepEqual(build.statusOf(build.fromResult(timedOut), "main.tex"), {
    icon: "x-circle",
    iconClass: "is-err",
    text: "build ✗ timed out",
    title:
      "Last build timed out: latexmk was stopped after the time limit. Open the Build panel for the log.",
  });
  assert.deepEqual(build.statusOf(build.fromResult(unavailable), "main.tex"), {
    icon: "alert",
    iconClass: "is-warn",
    text: "build unavailable",
    title: "Cannot build: no LaTeX environment is set up. Open Settings to set one up.",
  });
  assert.deepEqual(build.statusOf({ state: "building", tool: "latexmk" }, "main.tex"), {
    icon: "refresh",
    iconClass: "spin",
    text: "building…",
    title: "Building main.pdf with latexmk",
  });
  assert.equal(build.statusOf({ state: "building" }, "main.tex").title, "Building main.pdf");
});

test("the toolbar's Build button: its title per state, and not pressable while building", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const of = (state: object) => build.toolbarOf(state, "main.tex");
  assert.deepEqual(of(build.fromResult(built)), { title: "Build PDF (latexmk)", disabled: false });
  assert.deepEqual(of(build.fromResult(failed)), { title: "Build PDF (latexmk)", disabled: false });
  assert.deepEqual(of(build.fromResult({ ...built, tool: "tectonic" })), {
    title: "Build PDF (tectonic)",
    disabled: false,
  });
  assert.deepEqual(of({ state: "idle" }), { title: "Build PDF", disabled: false });
  assert.deepEqual(of(build.fromResult(unavailable)), {
    title: "Build PDF (needs a LaTeX environment: set one up in Settings)",
    disabled: false,
  });
  assert.deepEqual(of({ state: "building" }), {
    title: "main.tex is already being built",
    disabled: true,
  });
});

const NO_PDF = {
  kind: "none",
  icon: "x-circle",
  title: "No PDF yet",
  text: "The build was stopped before it made a PDF. The build panel says why.",
} as const;

test("the PDF pane of each state: the built PDF, the previous PDF marked out of date, or none", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tex = "manuscript/main.tex";
  assert.deepEqual(build.paneOf(build.fromResult(built), tex), {
    kind: "pdf",
    target: { path: "manuscript/main.pdf" },
    name: "main.pdf",
  });
  // A failed build and a running one keep the PDF beside the .tex, if there is one; the pane learns that by opening it.
  assert.deepEqual(build.paneOf(build.fromResult(failed), tex), {
    kind: "previous",
    target: { path: "manuscript/main.pdf" },
    name: "main.pdf",
    note: "The last build failed. This is the PDF from the last successful build, so it does not show your latest changes.",
    none: NO_PDF,
  });
  assert.deepEqual(build.paneOf({ state: "building" }, tex), {
    kind: "previous",
    target: { path: "manuscript/main.pdf" },
    name: "main.pdf",
    note: "A new PDF is being built. Until it is ready, this is the PDF from the last successful build.",
    none: { kind: "empty", text: "Building…" },
  });
  // The mockup draws the timeout and the missing toolchain with no PDF.
  assert.deepEqual(build.paneOf(build.fromResult(timedOut), tex), NO_PDF);
  assert.deepEqual(build.paneOf(build.fromResult(unavailable), tex), {
    kind: "none",
    icon: "alert",
    title: "No PDF yet",
    text: "A PDF needs a LaTeX environment, and none is set up. The build panel has the action.",
  });
  // No build in this session: the PDF beside the .tex, if an earlier build left one, drawn as the built pane (no note, no
  // "out of date" claim, no build time); the pane learns whether there is one by opening it, and says the sentence if not.
  assert.deepEqual(build.paneOf({ state: "idle" }, tex), {
    kind: "beside",
    target: { path: "manuscript/main.pdf" },
    name: "main.pdf",
    none: { kind: "empty", text: "No PDF yet. Build asks the server to compile main.tex." },
  });
  // A file at the root of the project has its PDF at the root.
  assert.equal(build.paneOf({ state: "building" }, "main.tex").target.path, "main.pdf");
});

test("a toolchain with no route makes an unbuilt file unavailable, and never overrides a build that ran", async (t) => {
  const { dir, build } = await load();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const none = { engines: [], drivers: [], bibliography: [] };
  const route = { tool: "pdflatex", path: "/usr/bin/pdflatex" };
  assert.deepEqual(build.withToolchain({ state: "idle" }, none), {
    state: "unavailable",
    reason: "no LaTeX environment was found on this computer",
  });
  assert.deepEqual(build.withToolchain({ state: "idle" }, { ...none, route }), { state: "idle" });
  // Still looking, or the question failed: nothing is claimed.
  assert.deepEqual(build.withToolchain({ state: "idle" }, undefined), { state: "idle" });
  const worked = build.fromResult(built);
  assert.equal(build.withToolchain(worked, none), worked);
  const building = { state: "building" } as const;
  assert.equal(build.withToolchain(building, none), building);
});

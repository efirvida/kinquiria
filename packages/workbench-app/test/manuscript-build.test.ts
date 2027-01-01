import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type Answer,
  type Build,
  fromResult,
  logOf,
  problemsOf,
  remedyOf,
  stateOf,
} from "../src/renderer/viewers/manuscript/build.ts";
import { BuildSession, RETRY_MS } from "../src/renderer/viewers/manuscript/session.ts";
import type { OpenDocuments } from "../src/renderer/viewers/types.ts";

const ROOT = "paper/main.tex";
const built = {
  status: "built",
  pdf: "paper/main.pdf",
  tool: "latexmk",
  durationMs: 2100,
  log: "This is pdfTeX\n",
  logTruncated: false,
} as Answer;
const failed = {
  status: "failed",
  cause: "exit",
  reason: "latexmk ended with exit code 12",
  exit: 12,
  errors: [
    "./main.tex:24: Undefined control sequence.",
    "./sections/methods.tex:17: LaTeX Error: File `coupon-setup.pdf' not found.",
    "./sections/results.tex:8: Missing $ inserted.",
  ],
  log: "./main.tex:24: Undefined control sequence.\nl.24 the mean life was \\meanlife\n   {} cycles.\n",
  logTruncated: false,
  tool: "latexmk",
  durationMs: 1300,
} as unknown as Answer;

const AT = new Date(2026, 0, 1, 14, 5);
const state = (answer: Answer | undefined, more: Partial<Build> = {}): Build => ({
  result: answer === undefined ? { state: "idle" } : fromResult(answer),
  phase: "still",
  stale: false,
  auto: true,
  translates: true,
  pieces: true,
  quietSeconds: 3,
  available: true,
  fetches: false,
  made: 0,
  ...more,
});
const later = (minutes: number) => new Date(AT.getTime() + minutes * 60_000);

describe("the state of the build in the header", () => {
  it("says how long ago the PDF was made, with what, and its pages", () => {
    const build = state(built, { madeAt: AT });
    assert.equal(stateOf(build).text, "PDF up to date");
    assert.equal(stateOf(build, { now: AT }).said, "Built just now with latexmk in 2.1 s.");
    assert.equal(
      stateOf(build, { now: later(2), pages: 9 }).said,
      "Built 2 minutes ago with latexmk in 2.1 s. 9 pages.",
    );
    assert.equal(
      stateOf(build, { now: later(1), pages: 1 }).said,
      "Built 1 minute ago with latexmk in 2.1 s. 1 page.",
    );
    assert.equal(stateOf(build, { now: later(90) }).said, "Built at 14:05 with latexmk in 2.1 s.");
  });

  it("puts what the person has to know first: a build that runs, no LaTeX, a choice to make, changes", () => {
    assert.equal(stateOf(state(failed, { phase: "building" })).text, "Building…");
    const first = stateOf(state(undefined, { phase: "building", fetches: true }));
    assert.match(first.none?.text ?? "", /^The first time, Tectonic downloads/);
    assert.equal(stateOf(state(undefined, { available: false })).none?.setUp, true);
    const paused = stateOf(state(built, { phase: "waiting" }), { conflict: "paper/main.tex" });
    assert.equal(paused.text, "Build paused");
    assert.match(paused.said, /^main\.tex changed outside/);
    const stopped = stateOf(state(built, { phase: "stopped", blockedBy: "paper/results.tex" }));
    assert.match(stopped.said, /^results\.tex changed outside/);
    assert.equal(stateOf(state(failed, { phase: "waiting" })).text, "Builds when you pause");
    assert.match(stateOf(state(built, { phase: "waiting", quietSeconds: 5 })).said, / 5 s /);
  });

  it("says that the PDF is old only while nothing builds by itself", () => {
    const old = stateOf(state(built, { auto: false, stale: true, madeAt: AT }));
    assert.equal(old.text, "PDF out of date");
    assert.equal(old.said, "Automatic builds are off. The PDF shows the text of 14:05.");
    assert.equal(stateOf(state(built, { auto: false })).text, "PDF up to date");
  });

  it("counts the problems of a failed build, and says why a build stopped", () => {
    assert.equal(stateOf(state(failed)).text, "Build failed, 3 problems");
    assert.equal(stateOf(state(failed)).said, "latexmk stopped after 1.3 s. No new PDF was made.");
    // The citations with no number are what a stopped build leaves, not more problems.
    const cited = {
      ...failed,
      unresolvedCitations: [{ key: "ruiz2020", file: "main.tex", line: 3 }],
    } as Answer;
    assert.equal(stateOf(state(cited)).text, "Build failed, 3 problems");
    const cut = { ...failed, cause: "timeout", errors: [], durationMs: 300_000 } as Answer;
    assert.equal(stateOf(state(cut)).text, "Build stopped");
    assert.match(stateOf(state(cut)).said, /^It was stopped after 300 s/);
    const none = {
      ...failed,
      cause: "no_output",
      errors: [],
      reason: "the tool made no PDF",
    } as Answer;
    assert.equal(stateOf(state(none)).text, "Build failed");
    assert.equal(stateOf(state(none)).said, "The tool made no PDF.");
  });
});

describe("the problems of a build", () => {
  const rows = (answer: Answer, root = ROOT) =>
    problemsOf(fromResult(answer), root).map(({ icon, where, place, parts }) => ({
      icon,
      where,
      path: place?.path,
      text: parts.map((part) => (typeof part === "string" ? part : part.code)).join(""),
    }));

  it("are in the words of the application, at the file they are in", () => {
    assert.deepEqual(rows(failed), [
      {
        icon: "x-circle",
        where: "main.tex:24",
        path: "paper/main.tex",
        text: "Unknown command \\meanlife",
      },
      {
        icon: "x-circle",
        where: "sections/methods.tex:17",
        path: "paper/sections/methods.tex",
        text: "File coupon-setup.pdf not found",
      },
      {
        icon: "x-circle",
        where: "sections/results.tex:8",
        path: "paper/sections/results.tex",
        text: "A $ is missing",
      },
    ]);
  });

  it("keep LaTeX's own words when they are not known, and claim no file for a line that names none", () => {
    const [row] = rows({ ...failed, errors: ["! Emergency stop. l.12 \\end"] } as Answer);
    assert.equal(row?.text, "Emergency stop. l.12 \\end");
    assert.equal(row?.path, undefined);
  });

  it("list what was not found with the reason, then the notes", () => {
    const found = rows({
      ...built,
      unresolvedCitations: [{ key: "haverkamp2019", file: "paper/main.tex", line: 18 }],
      unresolvedReferences: [
        {
          id: "R-8b04d6e1",
          macro: "kqfigure",
          reason: "changed since kept",
          file: "paper/main.tex",
          line: 19,
        },
        {
          id: "C-009/mean",
          macro: "kqvalue",
          reason: "not admitted: no admitted entity C-009",
        },
      ],
      bibliographyNotes: ["A refs.bib that the application did not generate is there."],
    } as Answer);
    assert.deepEqual(
      found.map(({ icon, where, text }) => [icon, where, text.slice(0, 48)]),
      [
        ["alert", "main.tex:18", "Citation haverkamp2019 is not in the library"],
        ["alert", "main.tex:19", "Figure R-8b04d6e1 changed since it was kept"],
        ["alert", "", "Value C-009/mean: there is no accepted claim C-0"],
        ["info", "refs.bib", "This file was not made by the application, so it"],
      ],
    );
  });
});

it("the log is shown by its end, and says when its start was not kept", () => {
  const log = `${Array.from({ length: 100 }, (_, at) => `line ${at}`).join("\n")}\n`;
  const shown = logOf(fromResult({ ...built, log, logTruncated: true } as Answer));
  assert.equal(shown?.tail.split("\n").length, 40);
  assert.equal(shown?.tail.split("\n").at(-1), "line 99");
  assert.equal(shown?.cut, true);
  assert.equal(logOf({ state: "idle" }), undefined);
});

/** A session with a clock that is turned by hand, and a server whose builds end when the test says. */
function session(options: { settings?: Record<string, unknown>; route?: string | null } = {}) {
  let now = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  let next = 0;
  const running: { resolve(answer: Answer): void; reject(error: unknown): void }[] = [];
  const asked: string[] = [];
  let blocked: { path: string; conflict: boolean; reason: string } | undefined;
  const server = {
    saveAll: async (paths: readonly string[]) => {
      asked.push(`save ${paths.join(" ")}`);
      return blocked;
    },
    request: async (method: string, params: { key?: string; value?: unknown }) => {
      if (method === "manuscript.toolchain")
        return options.route === null ? {} : { route: options.route ?? "latexmk" };
      if (method === "settings.get") return { values: options.settings ?? {} };
      if (method === "settings.set") {
        asked.push(`set ${params.key} ${params.value}`);
        return {};
      }
      asked.push("build");
      return new Promise((resolve, reject) => running.push({ resolve, reject }));
    },
  } as unknown as OpenDocuments;
  const made = new BuildSession(
    ROOT,
    server,
    {
      set: (run, ms) => {
        timers.set(++next, { at: now + ms, run });
        return next;
      },
      clear: (timer) => timers.delete(timer as number),
    },
    () => AT,
  );
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    made,
    asked,
    builds: () => asked.filter((one) => one === "build").length,
    block: (by: typeof blocked) => {
      blocked = by;
    },
    async pass(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers])
        if (timer.at <= now) {
          timers.delete(id);
          timer.run();
        }
      await settle();
    },
    async end(answer: Answer = built) {
      running.shift()?.resolve(answer);
      await settle();
    },
    async refuse(code: string) {
      running.shift()?.reject(Object.assign(new Error(`${code}: no`), { code }));
      await settle();
    },
    settle,
  };
}

describe("the builds of a manuscript", () => {
  it("start once, a pause after the last change, when every file of it is saved", async () => {
    const s = session();
    s.made.brings(["paper/results.tex"]);
    s.made.text(ROOT, "a");
    await s.pass(10_000);
    assert.equal(s.builds(), 0, "opening a file is not a change");
    s.made.text(ROOT, "ab");
    assert.equal(s.made.snapshot().phase, "waiting");
    await s.pass(2000);
    s.made.text(ROOT, "abc");
    await s.pass(2000);
    assert.equal(s.builds(), 0);
    await s.pass(1000);
    assert.deepEqual(s.asked, [`save ${ROOT} paper/results.tex`, "build"]);
    assert.equal(s.made.snapshot().phase, "building");
    await s.end();
    const now = s.made.snapshot();
    assert.deepEqual([now.phase, now.stale, now.made, now.madeAt], ["still", false, 1, AT]);
    await s.pass(60_000);
    assert.equal(s.builds(), 1);
  });

  it("start again when what the project keeps is another thing, once for each state of it", async () => {
    const s = session();
    s.made.build();
    await s.settle();
    await s.end();
    assert.equal(s.made.snapshot().stale, false);
    // A claim has a new version: the text is the same, and the PDF is not of now.
    s.made.records("sha256:one");
    assert.deepEqual([s.made.snapshot().stale, s.made.snapshot().phase], [true, "waiting"]);
    await s.pass(3000);
    assert.equal(s.builds(), 2);
    await s.end();
    // The same state said again (a generated file could not be written): nothing is built in a loop.
    s.made.records("sha256:one");
    await s.pass(60_000);
    assert.equal(s.builds(), 2);
    assert.equal(s.made.snapshot().stale, false);
    s.made.records("sha256:two");
    await s.pass(3000);
    assert.equal(s.builds(), 3);
  });

  it("say that the PDF is out of date when the records changed and builds are by hand", async () => {
    const s = session({ settings: { "manuscript.autoBuild": { value: false } } });
    await s.made.learn();
    s.made.build();
    await s.settle();
    await s.end();
    s.made.records("sha256:one");
    await s.pass(60_000);
    assert.equal(s.builds(), 1);
    const now = s.made.snapshot();
    assert.deepEqual([now.stale, now.phase, now.auto], [true, "still", false]);
  });

  it("run one at a time: what changes during one starts exactly one more", async () => {
    const s = session();
    s.made.build();
    await s.settle();
    s.made.build();
    s.made.text(ROOT, "a");
    s.made.text(ROOT, "ab");
    await s.pass(3000);
    s.made.text(ROOT, "abc");
    await s.pass(3000);
    assert.equal(s.builds(), 1);
    await s.end();
    assert.equal(s.builds(), 2);
    await s.end();
    await s.pass(60_000);
    assert.equal(s.builds(), 2);
    assert.equal(s.made.snapshot().stale, false);
  });

  it("that fail are not repeated until the text changes", async () => {
    const s = session();
    s.made.build();
    await s.settle();
    await s.end(failed);
    await s.pass(60_000);
    assert.equal(s.builds(), 1);
    assert.equal(s.made.snapshot().result.state, "failed");
  });

  it("wait for the person when a file changed outside, and say when one could not be saved", async () => {
    const s = session();
    s.block({ path: ROOT, conflict: true, reason: "" });
    s.made.build();
    await s.settle();
    assert.equal(s.builds(), 0);
    assert.deepEqual([s.made.snapshot().phase, s.made.snapshot().blockedBy], ["stopped", ROOT]);
    s.block({ path: ROOT, conflict: false, reason: "The disk is full." });
    s.made.build();
    await s.settle();
    const { result } = s.made.snapshot();
    assert.equal(result.state === "failed" && result.message, "The disk is full.");
    s.block(undefined);
    s.made.edited();
    await s.pass(3000);
    assert.equal(s.builds(), 1);
  });

  it("follow the settings of the project, and turning them off or on is kept there", async () => {
    const s = session({
      settings: {
        "manuscript.autoBuild": { value: false },
        "manuscript.quietSeconds": { value: 10 },
      },
    });
    await s.made.learn();
    s.made.text(ROOT, "a");
    s.made.text(ROOT, "ab");
    await s.pass(60_000);
    assert.equal(s.builds(), 0);
    s.made.setAuto(true);
    await s.pass(9000);
    assert.equal(s.builds(), 0);
    await s.pass(1000);
    assert.equal(s.builds(), 1);
    assert.ok(s.asked.includes("set manuscript.autoBuild true"));
    await s.end();
    s.made.text(ROOT, "abc");
    s.made.setAuto(false);
    assert.equal(s.made.snapshot().phase, "still");
    await s.pass(60_000);
    assert.equal(s.builds(), 1);
  });

  it("do not start by themselves with no LaTeX on the computer", async () => {
    const s = session({ route: null });
    await s.made.learn();
    s.made.text(ROOT, "a");
    s.made.text(ROOT, "ab");
    await s.pass(60_000);
    assert.equal(s.builds(), 0);
    assert.equal(s.made.snapshot().available, false);
  });

  it("ask again while another window builds the same manuscript; another refusal is a failure", async () => {
    const s = session();
    s.made.build();
    await s.settle();
    await s.refuse("conflict");
    assert.equal(s.made.snapshot().phase, "building");
    await s.pass(RETRY_MS);
    assert.equal(s.builds(), 2);
    await s.refuse("not_found");
    const { result } = s.made.snapshot();
    assert.equal(result.state === "failed" && result.cause, "not_started");
  });
});

describe("what the LaTeX of this computer lacks", () => {
  const lacking = (lacks: object) =>
    fromResult({
      status: "failed",
      cause: "exit",
      reason: "pdflatex stopped with exit status 1",
      exit: 1,
      errors: ["! LaTeX Error: File `biblatex.sty' not found.", "./main.tex:4: Emergency stop."],
      log: "",
      logTruncated: false,
      tool: "pdflatex",
      durationMs: 400,
      lacks,
    } as Answer);

  it("is the one problem, with the command that installs it", () => {
    const command = "sudo dnf install 'tex(biblatex.sty)'";
    const result = lacking({ files: ["biblatex.sty"], command });
    const [problem, ...others] = problemsOf(result, "paper/main.tex");
    assert.deepEqual(others, []);
    assert.equal(problem?.where, "main.tex");
    assert.deepEqual(problem?.parts.at(-1), { code: "biblatex.sty" });
    assert.equal(remedyOf(result)?.line, command);
  });

  it("is answered for Tectonic with what it can build, not with a program that would not help", () => {
    const result = lacking({ files: [], program: "biber", tectonic: true });
    assert.equal(problemsOf(result, "paper/main.tex").length, 1);
    assert.equal(remedyOf(result)?.line, "\\usepackage[backend=bibtex]{biblatex}");
  });
});

/**
 * The grammar checker's process and protocol (M8b), against a fake LTeX+ (`test-fixtures/fake-ltex.mjs`) that speaks the
 * same stdio framing. Nothing here needs Java. The real LTeX+ is `ltex-checker-real.test.ts`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createGrammarStore } from "./grammar-store.js";
import {
  type CheckResult,
  checkerEnvironment,
  createLtexChecker,
  findingsOf,
  LTEX_MAX_CHARS,
  type LtexCheckerOptions,
} from "./ltex-checker.js";
import { lineStarts } from "./text-places.js";

const FAKE = fileURLToPath(new URL("../test-fixtures/fake-ltex.mjs", import.meta.url));
let root: string;
before(() => {
  root = mkdtempSync(join(tmpdir(), "kq-ltex-checker-"));
});
after(() => rmSync(root, { recursive: true, force: true }));

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what: string, test: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) assert.fail(`never happened: ${what}`);
    await sleep(15);
  }
}

interface Rig {
  readonly project: string;
  readonly pidFile: string;
  readonly logFile: string;
  readonly starts: () => number;
  readonly pid: () => number;
  readonly lines: () => { method?: string; config?: Record<string, unknown>; settings?: unknown }[];
  language: string;
  checker: ReturnType<typeof createLtexChecker>;
}
let counter = 0;
function rig(
  extra: readonly string[] = [],
  options: Partial<LtexCheckerOptions> & {
    argsFor?: (start: number) => readonly string[];
    installed?: boolean;
    dir?: string;
  } = {},
): Rig {
  const project = options.dir ?? join(root, `p${++counter}`);
  const pidFile = join(project, "pid");
  const logFile = join(project, "log");
  mkdirSyncRecursive(project);
  let started = 0;
  const state: Rig = {
    project,
    pidFile,
    logFile,
    starts: () => started,
    pid: () => Number(readFileSync(pidFile, "utf8")),
    lines: () =>
      existsSync(logFile)
        ? readFileSync(logFile, "utf8")
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line))
        : [],
    language: "en-US",
    checker: undefined as never,
  };
  state.checker = createLtexChecker({
    projectDir: project,
    store: createGrammarStore({ projectDir: project }),
    language: () => state.language,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, SECRET_TOKEN: "do-not-pass" },
    launch: async () => {
      if (options.installed === false) return undefined;
      started++;
      return {
        command: process.execPath,
        args: [
          FAKE,
          "--pid-file",
          pidFile,
          "--log",
          logFile,
          ...extra,
          ...(options.argsFor?.(started) ?? []),
        ],
      };
    },
    ...options,
  });
  return state;
}

import { mkdirSync } from "node:fs";

const mkdirSyncRecursive = (path: string) => mkdirSync(path, { recursive: true });

const TEXT = "We ran a tset of the code~\\cite{tset}. The results shows it.\n\\kqfigure{tset}\n";
const checked = (result: CheckResult) => {
  assert.equal(result.state, "checked", JSON.stringify(result));
  return result as Extract<CheckResult, { state: "checked" }>;
};

describe("starting and stopping the process", () => {
  it("starts nothing until a manuscript asks, and then one process", async () => {
    const r = rig();
    try {
      assert.equal(r.starts(), 0);
      assert.equal(r.checker.status().running, false);
      assert.equal(existsSync(r.pidFile), false);
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      assert.equal(r.starts(), 1);
      assert.equal(r.checker.status().running, true);
      checked(await r.checker.check({ path: "main.tex", text: `${TEXT}more`, revision: "r2" }));
      assert.equal(r.starts(), 1, "the second check uses the process that is running");
      assert.equal(r.lines().filter((l) => l.method === "initialize").length, 1);
    } finally {
      await r.checker.close();
    }
  });

  it("starts nothing when LTeX+ is not installed", async () => {
    const r = rig([], { installed: false });
    try {
      const result = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
      assert.deepEqual(result, { state: "not_installed", revision: "r1" });
      assert.equal(r.checker.status().running, false);
      assert.equal(existsSync(r.pidFile), false);
    } finally {
      await r.checker.close();
    }
  });

  it("stops when no manuscript has asked for the idle time, and starts again for the next", async () => {
    const r = rig([], { idleMs: 200 });
    try {
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      const first = r.pid();
      assert.ok(alive(first));
      await until("the idle stop", () => !r.checker.status().running);
      await until("the process is gone", () => !alive(first));
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r2" }));
      assert.equal(r.starts(), 2);
      assert.notEqual(r.pid(), first);
    } finally {
      await r.checker.close();
    }
  });

  it("a check keeps the process from being stopped for idleness", async () => {
    const r = rig([], { idleMs: 300 });
    try {
      for (let n = 0; n < 4; n++) {
        checked(
          await r.checker.check({ path: "main.tex", text: `${TEXT}${n}`, revision: `r${n}` }),
        );
        await sleep(120);
      }
      assert.equal(r.starts(), 1, "four checks 120 ms apart never let 300 ms of idleness pass");
    } finally {
      await r.checker.close();
    }
  });

  it("leaves no process behind when the project closes, even in the middle of a check", async () => {
    const r = rig(["--check-ms", "5000"]);
    const pending = r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
    await until(
      "the process runs",
      () => existsSync(r.pidFile) && r.lines().some((l) => l.method === "workspace/executeCommand"),
    );
    const pid = r.pid();
    assert.ok(alive(pid));
    await r.checker.close();
    assert.equal(alive(pid), false, "the process is gone when close() returns");
    assert.equal((await pending).state, "unavailable");
    const after = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r2" });
    assert.equal(after.state, "unavailable", "a closed checker starts nothing");
  });

  it("leaves no process behind when closed while it is still starting", async () => {
    const r = rig(["--never-start"], { startTimeoutMs: 60_000 });
    const pending = r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
    await until("the process exists", () => existsSync(r.pidFile));
    const pid = r.pid();
    await r.checker.close();
    assert.equal(alive(pid), false);
    assert.equal((await pending).state, "unavailable");
  });

  it("stop() ends the process and the next check starts it again", async () => {
    const r = rig();
    try {
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      const pid = r.pid();
      await r.checker.stop();
      assert.equal(alive(pid), false);
      assert.equal(r.checker.status().running, false);
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r2" }));
      assert.equal(r.starts(), 2);
    } finally {
      await r.checker.close();
    }
  });

  it("starts the program with no shell and an environment of its own", async () => {
    const env = checkerEnvironment(
      {
        PATH: "/bin",
        HOME: "/h",
        SECRET_TOKEN: "x",
        HTTPS_PROXY: "http://p",
        ANTHROPIC_API_KEY: "k",
      },
      "linux",
    );
    assert.deepEqual(Object.keys(env).sort(), ["HOME", "JAVA_OPTS", "LANG", "PATH"]);
    assert.match(env.JAVA_OPTS ?? "", /useSystemProxies=false/);
    // A file name that a shell would take for several commands is one argument.
    const odd = join(root, "odd; echo injected & name");
    mkdirSyncRecursive(odd);
    const r = rig([], { dir: odd });
    try {
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      assert.ok(existsSync(join(odd, "log")), "the log named with a ; and a & is one file");
      assert.equal(existsSync(join(root, " name")), false);
    } finally {
      await r.checker.close();
    }
  });
});

describe("what a check answers", () => {
  it("maps the findings: offsets, kind, rule, replacements, the word", async () => {
    const r = rig();
    try {
      const got = checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r9" }));
      assert.equal(got.revision, "r9");
      assert.equal(got.language, "en-US");
      assert.equal(got.findings.length, 2, JSON.stringify(got.findings));
      const [spelling, grammar] = got.findings;
      assert.ok(spelling && grammar);
      assert.equal(TEXT.slice(spelling.from, spelling.to), "tset");
      assert.equal(spelling.kind, "spelling");
      assert.equal(spelling.rule, "MORFOLOGIK_RULE_EN_US");
      assert.equal(spelling.word, "tset");
      assert.deepEqual(spelling.replacements, ["test", "set"]);
      assert.equal(TEXT.slice(grammar.from, grammar.to), "results shows");
      assert.equal(grammar.kind, "grammar");
      assert.equal(grammar.rule, "SUBJECT_VERB_AGREEMENT");
      assert.equal(grammar.word, undefined);
      assert.deepEqual(grammar.replacements, ["results show"]);
    } finally {
      await r.checker.close();
    }
  });

  it("does not send a text longer than the limit, and starts nothing for it", async () => {
    const r = rig();
    try {
      const result = await r.checker.check({
        path: "big.tex",
        text: "a".repeat(LTEX_MAX_CHARS + 1),
        revision: "r1",
      });
      assert.equal(result.state, "unavailable");
      assert.match((result as { reason: string }).reason, /longer than 400,000 characters/);
      assert.equal(r.starts(), 0);
    } finally {
      await r.checker.close();
    }
  });

  it("checks the text it is given, not a file: nothing is read from the project", async () => {
    const r = rig();
    try {
      const got = checked(
        await r.checker.check({ path: "does/not/exist.tex", text: "A tset.", revision: "r1" }),
      );
      assert.equal(got.findings.length, 1);
      assert.equal(existsSync(join(r.project, "does")), false);
    } finally {
      await r.checker.close();
    }
  });

  it("a newer check of the same file supersedes the older one, which is answered at once", async () => {
    const r = rig(["--check-ms", "400"]);
    try {
      const first = r.checker.check({ path: "main.tex", text: "A tset.", revision: "r1" });
      await until("the first check began", () =>
        r.lines().some((l) => l.method === "workspace/executeCommand"),
      );
      const started = Date.now();
      const second = r.checker.check({
        path: "main.tex",
        text: "The results shows.",
        revision: "r2",
      });
      assert.deepEqual(await first, { state: "superseded", revision: "r1" });
      assert.ok(Date.now() - started < 200, "answered before the server finished the old work");
      const got = checked(await second);
      assert.equal(got.revision, "r2");
      assert.deepEqual(
        got.findings.map((f) => f.rule),
        ["SUBJECT_VERB_AGREEMENT"],
      );
    } finally {
      await r.checker.close();
    }
  });

  it("a check that waited behind another and was replaced never reaches the server", async () => {
    const r = rig(["--check-ms", "300"]);
    try {
      const running = r.checker.check({ path: "a.tex", text: "A tset.", revision: "a1" });
      await until("the first began", () =>
        r.lines().some((l) => l.method === "workspace/executeCommand"),
      );
      const waiting = r.checker.check({ path: "b.tex", text: "B tset.", revision: "b1" });
      const replacing = r.checker.check({ path: "b.tex", text: "B tset two.", revision: "b2" });
      assert.deepEqual(await waiting, { state: "superseded", revision: "b1" });
      checked(await running);
      checked(await replacing);
      const sent = r.lines().filter((l) => l.method === "workspace/executeCommand").length;
      assert.equal(sent, 2, "a1 and b2; b1 was never sent");
    } finally {
      await r.checker.close();
    }
  });

  it("different files do not supersede each other", async () => {
    const r = rig(["--check-ms", "100"]);
    try {
      const [a, b] = await Promise.all([
        r.checker.check({ path: "a.tex", text: "A tset.", revision: "a1" }),
        r.checker.check({ path: "b.tex", text: "B tset.", revision: "b1" }),
      ]);
      checked(a);
      checked(b);
    } finally {
      await r.checker.close();
    }
  });

  it("the offsets are UTF-16 offsets, over every line ending and astral characters", () => {
    const text = "a\r\nb 😀 tset\rc tset\n";
    const at = (needle: string, nth = 0) => {
      let index = -1;
      for (let n = 0; n <= nth; n++) index = text.indexOf(needle, index + 1);
      return index;
    };
    const position = (offset: number) => {
      const starts = lineStarts(text);
      const line = starts.filter((s) => s <= offset).length - 1;
      return { line, character: offset - (starts[line] ?? 0) };
    };
    const found = (offset: number) =>
      findingsOf(
        text,
        [
          {
            range: { start: position(offset), end: position(offset + 4) },
            message: "m",
            code: "MORFOLOGIK_RULE_EN_US",
          },
        ],
        [],
      )[0];
    assert.equal(found(at("tset"))?.from, at("tset"));
    assert.equal(text.slice(found(at("tset", 1))?.from, found(at("tset", 1))?.to), "tset");
    assert.equal(found(at("tset"))?.word, "tset");
  });
});

describe("crashes", () => {
  it("a crash in the middle of a check is retried on a fresh process", async () => {
    const r = rig([], { argsFor: (start) => (start === 1 ? ["--crash-at", "1"] : []) });
    try {
      const got = checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      assert.equal(got.findings.length, 2);
      assert.equal(r.starts(), 2, "the second process answered");
      assert.equal(r.checker.status().crashes, 0, "a check that succeeds clears the count");
    } finally {
      await r.checker.close();
    }
  });

  it("restarts a bounded number of times and then says why it does not", async () => {
    const r = rig(["--crash-at", "1"], { maxRestarts: 2 });
    try {
      const result = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
      assert.equal(result.state, "unavailable");
      assert.match((result as { reason: string }).reason, /3 times/);
      assert.equal(r.starts(), 3, "the first start and two restarts");
      const again = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r2" });
      assert.equal(again.state, "unavailable");
      assert.equal(r.starts(), 3, "no further start");
      await r.checker.check({ path: "main.tex", text: TEXT, revision: "r3", restart: true });
      assert.equal(r.starts(), 6, "asked by the person, it is tried again");
    } finally {
      await r.checker.close();
    }
  });

  it("a process that dies before it answers initialize is a crash, reported, not a hang", async () => {
    const r = rig(["--die-at-start"], { maxRestarts: 1 });
    try {
      const result = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
      assert.equal(result.state, "unavailable");
      assert.ok((result as { reason: string }).reason.length > 0);
    } finally {
      await r.checker.close();
    }
  });

  it("a process that never answers initialize is killed after the start time", async () => {
    // Long enough for a loaded computer to start node and write the file the test reads the pid from.
    const r = rig(["--never-start"], { startTimeoutMs: 2500 });
    try {
      const result = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
      assert.equal(result.state, "unavailable");
      assert.match((result as { reason: string }).reason, /did not start in time/);
      assert.equal(alive(r.pid()), false);
    } finally {
      await r.checker.close();
    }
  });

  it("a process that does not answer a check is killed after the check time", async () => {
    const r = rig(["--check-ms", "10000"], { checkTimeoutMs: 1500 });
    try {
      const result = await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" });
      assert.equal(result.state, "unavailable");
      assert.match((result as { reason: string }).reason, /did not answer in time/);
      await until("the process is gone", () => !alive(r.pid()));
    } finally {
      await r.checker.close();
    }
  });
});

describe("what LTeX+ is told", () => {
  it("the project's language, dictionary and ignored rules reach the configuration it pulls", async () => {
    const r = rig();
    try {
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      const pulled = () => r.lines().filter((l) => l.method === "config-pulled");
      const lastConfig = <T>() => (pulled().at(-1)?.config ?? {}) as T;
      assert.equal(lastConfig<{ language: string }>().language, "en-US");

      assert.deepEqual(r.checker.addWord("tset"), { added: true, language: "en-US" });
      assert.deepEqual(r.checker.addWord("tset"), { added: false, language: "en-US" });
      const after = checked(
        await r.checker.check({ path: "main.tex", text: `${TEXT} `, revision: "r2" }),
      );
      assert.deepEqual(
        after.findings.map((f) => f.rule),
        ["SUBJECT_VERB_AGREEMENT"],
        "the dictionary word is no longer reported",
      );
      const config = lastConfig<{ dictionary: Record<string, string[]> }>();
      assert.deepEqual(config.dictionary["en-US"], ["tset"]);

      r.checker.ignoreRule("SUBJECT_VERB_AGREEMENT");
      const none = checked(
        await r.checker.check({ path: "main.tex", text: `${TEXT}  `, revision: "r3" }),
      );
      assert.deepEqual(none.findings, []);

      r.language = "es";
      r.checker.configurationChanged();
      const spanish = checked(
        await r.checker.check({ path: "main.tex", text: `${TEXT}   `, revision: "r4" }),
      );
      assert.equal(spanish.language, "es");
      assert.equal(lastConfig<{ language: string }>().language, "es");
      assert.equal(
        lastConfig<{ dictionary: Record<string, string[]> }>().dictionary.es?.length,
        0,
        "the words were added for English, not for Spanish",
      );
    } finally {
      await r.checker.close();
    }
  });

  it("keeps the dictionary in the project's application folder, and a person's edit of it counts", async () => {
    const r = rig();
    try {
      r.checker.addWord("tset");
      const file = join(r.project, ".kinquiria", "grammar.json");
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
        dictionary: { "en-US": ["tset"] },
        ignoredRules: {},
        ignoredHere: {},
      });
      writeFileSync(
        file,
        JSON.stringify({ dictionary: {}, ignoredRules: { "en-US": ["SUBJECT_VERB_AGREEMENT"] } }),
      );
      const got = checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      assert.deepEqual(
        got.findings.map((f) => f.rule),
        ["MORFOLOGIK_RULE_EN_US"],
      );
    } finally {
      await r.checker.close();
    }
  });

  it("refuses a dictionary entry that is not a word, and a rule id that is not one", () => {
    const r = rig();
    for (const bad of ["", "two words", ":file", "-x", "+y", "x".repeat(101)])
      assert.throws(() => r.checker.addWord(bad), /one word/, bad);
    assert.throws(() => r.checker.ignoreRule("not a rule!"), /not a rule/);
  });

  it("sends the LaTeX commands of the application: citations and references as words, labels and kq macros out of the text", async () => {
    const r = rig();
    try {
      checked(await r.checker.check({ path: "main.tex", text: TEXT, revision: "r1" }));
      const pushed = r.lines().find((l) => l.method === "workspace/didChangeConfiguration");
      const { ltex } = (pushed?.settings ?? { ltex: undefined }) as {
        ltex: {
          latex: { commands: Record<string, string> };
          checkFrequency: string;
          languageToolHttpServerUri: string;
        };
      };
      assert.equal(ltex.latex.commands["\\cite{}"], "dummy");
      assert.equal(ltex.latex.commands["\\ref{}"], "dummy");
      assert.equal(ltex.latex.commands["\\label{}"], "ignore");
      assert.equal(ltex.latex.commands["\\kqfigure[]{}"], "ignore");
      assert.equal(ltex.checkFrequency, "manual");
      assert.equal(
        ltex.languageToolHttpServerUri,
        "",
        "no server to reach: nothing asks for the network",
      );
    } finally {
      await r.checker.close();
    }
  });
});

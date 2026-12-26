/**
 * The checker against the real LTeX+ (M8b). Skipped where it is not installed (`<home>/.kinquiria/tools/ltex-plus/`, the
 * folder the application's own fetch fills). It starts a real Java process, so it takes about 25 seconds; the times of the
 * first (cold) and the later (warm) checks are printed and written to `KINQUIRIA_LTEX_TIMES` when that is set.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createGrammarStore } from "./grammar-store.js";
import { type CheckResult, createLtexChecker } from "./ltex-checker.js";
import { createLtexTool } from "./ltex-tool.js";

const home = join(homedir(), ".kinquiria", "tools", "ltex-plus");
const tool = createLtexTool({ home });
const launcher = await tool.launcher();

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The Java processes of LTeX+ on the computer (a pgrep that finds none exits with 1). */
const running = (): string[] => {
  try {
    return execFileSync("pgrep", ["-f", "org.bsplines.ltexls.LtexLanguageServerLauncher"], {
      encoding: "utf8",
    })
      .trim()
      .split("\n");
  } catch {
    return [];
  }
};

describe("the real LTeX+", {
  skip: launcher === undefined ? "LTeX+ is not installed here" : false,
}, () => {
  const others = running();
  let project: string;
  let language = "en-US";
  let checker: ReturnType<typeof createLtexChecker>;
  const times: Record<string, number> = {};
  const check = async (path: string, text: string, revision: string, label: string) => {
    const started = Date.now();
    const result = await checker.check({ path, text, revision });
    times[label] = Date.now() - started;
    assert.equal(result.state, "checked", JSON.stringify(result));
    return result as Extract<CheckResult, { state: "checked" }>;
  };
  before(() => {
    project = mkdtempSync(join(tmpdir(), "kq-ltex-real-"));
    checker = createLtexChecker({
      projectDir: project,
      store: createGrammarStore({ projectDir: project }),
      language: () => language,
      env: process.env,
      launch: async () => ({ command: launcher as string, args: [] }),
      idleMs: 10 * 60_000,
    });
  });
  after(async () => {
    await checker.close();
    rmSync(project, { recursive: true, force: true });
  });

  const ENGLISH =
    "\\documentclass{article}\n\\begin{document}\n" +
    "We ran a tset of the solver~\\cite{zqxwvortiz2019}. The results shows that it is stable.\n" +
    "This are a small sample. See Figure~\\ref{fig:zqxwv} and \\kqvalue{zqxwv/mean}.\n" +
    "\\kqfigure{R-zqxwvabc}\n\\label{fig:zqxwv}\n\\end{document}\n";

  it("finds a known spelling mistake and a known grammar mistake, and nothing in a citation, a reference or a kq macro", async () => {
    const got = await check("main.tex", ENGLISH, "r1", "cold: start and first check");
    const seen = got.findings.map((f) => ({
      word: ENGLISH.slice(f.from, f.to),
      kind: f.kind,
      rule: f.rule,
    }));
    const spelling = got.findings.find((f) => ENGLISH.slice(f.from, f.to) === "tset");
    assert.ok(spelling, JSON.stringify(seen));
    assert.equal(spelling.kind, "spelling");
    assert.ok(
      spelling.replacements.includes("test") || spelling.replacements.includes("set"),
      JSON.stringify(spelling),
    );
    const agreement = got.findings.find((f) => ENGLISH.slice(f.from, f.to) === "shows");
    assert.ok(agreement, JSON.stringify(seen));
    assert.equal(agreement.kind, "grammar");
    assert.deepEqual(agreement.replacements, ["show"]);
    // The rule behind "This are" offers a replacement, and the editor writes it where the finding is.
    const these = got.findings.find((f) => ENGLISH.slice(f.from, f.to) === "This");
    assert.ok(these, JSON.stringify(seen));
    assert.equal(these.kind, "grammar");
    assert.ok(these.replacements.includes("These"), JSON.stringify(these));
    for (const finding of got.findings) {
      const word = ENGLISH.slice(finding.from, finding.to);
      assert.ok(!/zqxw|ortiz/.test(word), `a key was checked as text: ${word} (${finding.rule})`);
    }
    assert.deepEqual(
      seen.filter((s) => s.kind === "spelling").map((s) => s.word),
      ["tset"],
      `only the real mistake is a spelling finding: ${JSON.stringify(seen)}`,
    );
    assert.equal(
      seen.filter((s) => /COMMA_PARENTHESIS|WHITESPACE/.test(s.rule)).length,
      0,
      `a citation before the full stop is no space error: ${JSON.stringify(seen)}`,
    );
  });

  it("a word added to the project dictionary stops being reported", async () => {
    checker.addWord("tset");
    const got = await check("main.tex", `${ENGLISH}\n`, "r2", "warm: after a dictionary word");
    assert.equal(
      got.findings.some((f) => f.kind === "spelling"),
      false,
      JSON.stringify(got.findings),
    );
    assert.ok(
      got.findings.some((f) => f.kind === "grammar"),
      "the grammar finding is still there",
    );
  });

  it("an ignored rule stops being reported", async () => {
    const before = await check(
      "main.tex",
      `${ENGLISH}\n\n`,
      "r3",
      "warm: same text, a new revision",
    );
    const grammar = before.findings.find((f) => f.rule === "AGREEMENT_SENT_START");
    assert.ok(grammar);
    checker.ignoreRule(grammar.rule);
    const after = await check("main.tex", `${ENGLISH}\n\n\n`, "r4", "warm: after an ignored rule");
    assert.equal(
      after.findings.some((f) => f.rule === grammar.rule),
      false,
    );
  });

  it("Spanish text is checked as Spanish", async () => {
    language = "es";
    checker.configurationChanged();
    const text =
      "\\documentclass{article}\n\\begin{document}\nLos resultados muestran que el modelo es estable. Esto es una prueva de errores.\n\\end{document}\n";
    const got = await check("es.tex", text, "e1", "warm: first check in Spanish");
    assert.equal(got.language, "es");
    const spelling = got.findings.find((f) => text.slice(f.from, f.to) === "prueva");
    assert.ok(
      spelling,
      JSON.stringify(got.findings.map((f) => [text.slice(f.from, f.to), f.rule])),
    );
    assert.match(spelling.rule, /_ES/, "a Spanish rule, not an English one");
    assert.ok(spelling.replacements.includes("prueba"), JSON.stringify(spelling.replacements));
    language = "en-US";
  });

  it("answers a warm check quickly, stops the process on close, and leaves nothing running", async () => {
    const got = await check("main.tex", `${ENGLISH}x\n`, "r5", "warm: a small edit");
    assert.ok(got.findings.length > 0);
    const pid = checker.status().pid;
    assert.ok(pid !== undefined && alive(pid));
    await checker.close();
    assert.equal(alive(pid), false, "the Java process is gone when close() returns");
    // The computer may have an LTeX+ of another program (an editor's extension): those were there before.
    const left = running().filter((one) => !others.includes(one));
    assert.deepEqual(left, [], "no LTeX+ process of this test is left");
    console.log(`ltex real times (ms): ${JSON.stringify(times)}`);
    if (process.env.KINQUIRIA_LTEX_TIMES)
      writeFileSync(process.env.KINQUIRIA_LTEX_TIMES, JSON.stringify(times, null, 2));
  });
});

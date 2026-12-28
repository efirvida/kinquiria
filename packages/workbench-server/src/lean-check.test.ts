import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { checkLean, messagesOf, type Ran, type RunLean, verdicts } from "./lean-check.js";

const USUAL = ["propext", "Classical.choice", "Quot.sound"];
const line = (fields: object) => JSON.stringify(fields);
const theorem = (name: string, axioms: string[], uses: string[] = [], gap = false) =>
  line({ name, axioms, uses, gap });
const END = line({ end: true });

describe("the verdict on each theorem", () => {
  const states = (...lines: string[]) =>
    verdicts(lines).map(({ name, state, through, axioms }) => [name, state, through, axioms]);

  it("tells a gap of its own from one it rests on, and an axiom that is not usual", () => {
    assert.deepEqual(
      states(
        theorem("ok", USUAL),
        theorem("gap", [...USUAL, "sorryAx"], [], true),
        theorem("rests", [...USUAL, "sorryAx"], ["ok", "gap"]),
        theorem("cheat", ["mine"]),
      ),
      [
        ["ok", "proved", [], []],
        ["gap", "gap", [], []],
        ["rests", "rests", ["gap"], []],
        ["cheat", "assumes", [], ["mine"]],
      ],
    );
  });
  it("a gap with no theorem to blame is its own, never proved", () => {
    assert.equal(verdicts([theorem("t", ["sorryAx"], ["ok"])])[0]?.state, "gap");
  });
  it("reads the messages of Lean and nothing else that is printed", () => {
    assert.deepEqual(
      messagesOf(["hello", line({ data: "no", severity: "error", pos: { line: 2, column: 5 } })]),
      [{ severity: "error", line: 2, column: 5, text: "no" }],
    );
  });
});

describe("checking a file", () => {
  const workDir = mkdtempSync(join(tmpdir(), "kq-lean-"));
  after(() => rmSync(workDir, { recursive: true, force: true }));
  const ran = (out: string[] = [], code = 0, err = ""): Ran => ({ code, out, err });
  /** Lean, by what each step answers. */
  const fake = (answers: Partial<Record<"compile" | "kernel" | "axioms" | "statements", Ran>>) => {
    const asked: string[] = [];
    const run: RunLean = async (program, args) => {
      const step = program.endsWith("leanchecker")
        ? "kernel"
        : args.includes("--run")
          ? (args.at(-1) as "axioms" | "statements")
          : "compile";
      asked.push(step);
      return answers[step] ?? ran([END]);
    };
    const check = () =>
      checkLean({ lean: { root: "/lean", libraries: ["/mathlib"] }, text: "", workDir, run });
    return { asked, check };
  };

  it("goes through the four steps in order and leaves nothing behind", async () => {
    const { asked, check } = fake({
      axioms: ran([theorem("ok", USUAL), END]),
      statements: ran([line({ name: "ok", states: "1 = 1", line: 3 }), END]),
    });
    assert.deepEqual(await check(), {
      state: "checked",
      messages: [],
      theorems: [
        { name: "ok", state: "proved", axioms: [], through: [], states: "1 = 1", line: 3 },
      ],
    });
    assert.deepEqual(asked, ["compile", "kernel", "axioms", "statements"]);
    assert.deepEqual(readdirSync(workDir), []);
  });
  it("stops at the first error of the file", async () => {
    const { asked, check } = fake({
      compile: ran([line({ data: "no", severity: "error", pos: { line: 1, column: 0 } })], 1),
    });
    assert.equal((await check()).state, "errors");
    assert.deepEqual(asked, ["compile"]);
  });
  it("what the kernel refuses is refused, and a checker that breaks gives no verdict", async () => {
    const refused = fake({ kernel: ran([], 1, "(kernel) declaration type mismatch") });
    assert.equal((await refused.check()).state, "refused");
    const broken = fake({ kernel: ran([], 1, "no such file or directory") });
    assert.equal((await broken.check()).state, "failed");
  });
  it("a list of axioms cut short is no verdict", async () => {
    const { check } = fake({ axioms: ran([theorem("ok", USUAL)], 0) });
    assert.equal((await check()).state, "failed");
  });
  it("without the statements the verdicts stand", async () => {
    const { check } = fake({ axioms: ran([theorem("ok", USUAL), END]), statements: ran([], 1) });
    const result = await check();
    assert.equal(result.state === "checked" && result.theorems[0]?.state, "proved");
  });
});

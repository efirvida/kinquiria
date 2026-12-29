import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { installFakeLean } from "../test-fixtures/install-fake-lean.mjs";
import { markTheorems, pageOf, theoremsOf } from "./proof-text.js";
import { createProofs } from "./proofs.js";

const A = "theorem a : 1 = 1 := rfl";
const B = "theorem b : 2 = 2 := rfl";

function rig(
  t: TestContext,
  options: { installed?: boolean; readMs?: number; idleMs?: number } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "kq-proofs-"));
  const root = installFakeLean(join(home, "lean"));
  const projectDir = join(home, "project");
  mkdirSync(join(projectDir, ".kinquiria"), { recursive: true });
  writeFileSync(join(projectDir, "f.lean"), `${A}\n${B}\n`);
  const events: string[] = [];
  const make = () =>
    createProofs({
      projectDir,
      configDir: join(home, "config"),
      workDir: join(home, "work"),
      lean: {
        place: async () => (options.installed === false ? undefined : { root, libraries: [] }),
        status: async () => ({ version: "4.37.1" }),
      },
      env: { PATH: process.env.PATH, SECRET: "a key" },
      now: () => new Date("2026-12-28T09:41:00Z"),
      changed: (path, state) => events.push(`${path} ${state}`),
      ...(options.readMs === undefined ? {} : { readMs: options.readMs }),
      ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    });
  const proofs = make();
  t.after(async () => {
    await proofs.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { proofs, make, home, projectDir, events };
}
const windows = process.platform === "win32" ? "the stand-in is a script" : false;
const states = (answer: { state: string; theorems?: readonly { name: string; state: string }[] }) =>
  answer.theorems?.map(({ name, state }) => `${name} ${state}`) ?? answer.state;

describe("the files of proofs", { skip: windows }, () => {
  it("reads nothing until the person says yes, and keeps the yes out of the project", async (t) => {
    const { proofs, projectDir } = rig(t);
    assert.deepEqual(await proofs.read({ path: "f.lean", text: A }), { state: "ask" });
    assert.equal(proofs.status().running, false);
    proofs.allow();
    assert.deepEqual(states(await proofs.read({ path: "f.lean", text: A })), ["a none"]);
    assert.deepEqual(readdirSync(join(projectDir, ".kinquiria")), []);
  });

  it("says that Lean is not installed before it asks anything", async (t) => {
    const { proofs } = rig(t, { installed: false });
    assert.deepEqual(await proofs.read({ path: "f.lean", text: A }), { state: "not_installed" });
    await assert.rejects(proofs.start("f.lean"), /not installed/);
  });

  it("gives the errors, the goals, the names and where they are, with none of the application's keys", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    const text = `${A}\ntheorem b : bad\ntheorem c : x := by\n  sorry`;
    const read = await proofs.read({ path: "f.lean", text });
    assert.deepEqual(states(read), ["a none", "b error", "c gap"]);
    assert.ok(read.state === "read");
    const [error] = read.messages;
    assert.equal(text.slice(error?.from, error?.to), "bad");
    const at = { path: "f.lean", text, line: 4, column: 3 };
    assert.deepEqual(await proofs.goals(at), { state: "read", goals: ["h0 : 0 ≤ x\n⊢ goal of c"] });
    assert.deepEqual(await proofs.goals({ ...at, line: 1 }), { state: "outside" });
    assert.deepEqual(await proofs.hover(at), {
      state: "read",
      text: "```lean\ndiv_pos : 0 < a / b\n```\n***\nOf two positive numbers.",
    });
    assert.deepEqual(await proofs.definition(at), { state: "read", line: 1, column: 9 });
    const names = await proofs.complete({ ...at, text: `${text} div_`, column: 13 });
    assert.deepEqual(
      names.state === "read" && names.items.map(({ label, kind }) => [label, kind]),
      [
        ["div_pos", "function"],
        ["div_nonneg", "function"],
      ],
    );
  });

  it("answers an older text as replaced, and the newer one with its own", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    await proofs.read({ path: "f.lean", text: A });
    const [older, newer] = await Promise.all([
      proofs.read({ path: "f.lean", text: `${A}\nbad` }),
      proofs.read({ path: "f.lean", text: B }),
    ]);
    assert.equal(older.state, "superseded");
    assert.deepEqual(states(newer), ["b none"]);
  });

  it("says why when Lean ends by itself, and does not start it for ever", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    const crashed = await proofs.read({ path: "f.lean", text: "crash" });
    assert.ok(crashed.state === "unavailable" && /memory/.test(crashed.reason));
    // It ended while only the goals were asked for: who reads the file later is told too.
    await proofs.goals({ path: "f.lean", text: "crash 2", line: 1, column: 1 });
    await new Promise((resolve) => setTimeout(resolve, 60));
    const later = await proofs.read({ path: "f.lean", text: "crash 2" });
    assert.equal(later.state, "unavailable");
    const died = await proofs.read({ path: "f.lean", text: "die" });
    assert.ok(died.state === "unavailable" && /times in a row/.test(died.reason));
    assert.deepEqual(states(await proofs.read({ path: "f.lean", text: A, restart: true })), [
      "a none",
    ]);
  });

  it("a text that is the same after Lean stopped is read again, and not taken as read", async (t) => {
    const { proofs } = rig(t);
    proofs.allow();
    await proofs.read({ path: "f.lean", text: `${A}\nbad` });
    await proofs.release();
    const again = await proofs.read({ path: "f.lean", text: `${A}\nbad` });
    assert.equal(again.state === "read" && again.messages.length, 1);
  });

  it("keeps what a check found, also for the next time the project is opened, and each mark while it holds", async (t) => {
    const { proofs, make, events } = rig(t);
    await proofs.start("f.lean");
    while (!events.includes("f.lean ended")) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(events, ["f.lean checking", "f.lean ended"]);
    const next = make();
    t.after(() => next.close());
    const same = await next.read({ path: "f.lean", text: `${A}\n${B}\n` });
    assert.deepEqual(states(same), ["a proved", "b proved"]);
    assert.ok(same.state === "read" && same.check?.current === "yes");
    // The second one changed: the first still holds.
    const changed = await next.read({ path: "f.lean", text: `${A}\n${B} + more\n` });
    assert.deepEqual(states(changed), ["a proved", "b changed"]);
    // Something before both changed: neither holds.
    const before = await next.read({ path: "f.lean", text: `def x := 1\n${A}\n${B}\n` });
    assert.deepEqual(states(before), ["a changed", "b changed"]);
  });
});

describe("the theorems of a text", () => {
  const range = (line: number, from: number, to: number) => ({
    start: { line, character: from },
    end: { line, character: to },
  });
  it("have the names Lean gives them, and definitions and private ones are not there", () => {
    const text = [
      "namespace Foo",
      "def d := 1",
      "@[simp] theorem a : x := y",
      "private theorem p : x := y",
      "theorem _root_.z : x := y",
      "end Foo",
    ].join("\n");
    const one = (name: string, line: number, at: number) => ({
      name,
      kind: 6,
      range: range(line, 0, (text.split("\n")[line] as string).length),
      selectionRange: range(line, at, at + name.length),
    });
    const inner = [one("d", 1, 4), one("a", 2, 16), one("p", 3, 16), one("_root_.z", 4, 8)];
    const section = {
      name: "<section>",
      kind: 3,
      range: range(1, 0, 1),
      selectionRange: range(1, 0, 1),
      children: inner,
    };
    const space = {
      name: "Foo",
      kind: 3,
      range: range(0, 0, 1),
      selectionRange: range(0, 10, 13),
      children: [section],
    };
    assert.deepEqual(
      theoremsOf(text, [space]).map(({ name, line }) => [name, line]),
      [
        ["Foo.a", 3],
        ["z", 5],
      ],
    );
  });
  it("written as a lemma are found in the text, and those in a comment are not", () => {
    const text = [
      "namespace Foo",
      "/- lemma no : x := y /- inside -/",
      "lemma nor : x := y -/",
      "@[simp]",
      "lemma one : x := y",
      '#eval "',
      'lemma none : x := y"',
      "  protected lemma _root_.two : x := y",
      "private lemma hidden : x := y",
      "end Foo",
      "lemma three : x := y",
    ].join("\n");
    const space = {
      name: "Foo",
      kind: 3,
      range: { start: { line: 0, character: 0 }, end: { line: 9, character: 7 } },
      selectionRange: range(0, 10, 13),
    };
    assert.deepEqual(
      theoremsOf(text, [space]).map(({ name, line }) => [name, line]),
      [
        ["Foo.one", 5],
        ["two", 8],
        ["three", 11],
      ],
    );
  });
  it("a theorem ends where it did only when another thing begins after it", () => {
    const kept = {
      text: A,
      result: {
        state: "checked" as const,
        messages: [],
        theorems: [
          {
            name: "a",
            state: "proved" as const,
            axioms: [],
            through: [],
            end: { line: 1, column: A.length },
          },
        ],
      },
    };
    const after = (rest: string) =>
      markTheorems(A + rest, [{ name: "a", from: 0, to: A.length, line: 1 }], [], kept)[0]?.state;
    for (const rest of [
      "",
      "\n\n",
      " -- said\n",
      "\n/-- b -/\ntheorem b : x",
      "\nopen Foo\n",
      "\n#check a",
    ])
      assert.equal(after(rest), "proved", JSON.stringify(rest));
    for (const rest of [
      " + 1",
      "\n  more",
      "\ntermination_by n",
      "\nopen Foo in simp",
      "\nunknown",
      "\n  end",
    ])
      assert.equal(after(rest), "changed", JSON.stringify(rest));
  });
  it("a theorem that went on after what was checked is a changed one", () => {
    const kept = {
      text: `${A}\n  more`,
      result: {
        state: "checked" as const,
        messages: [],
        theorems: [
          {
            name: "a",
            state: "proved" as const,
            axioms: [],
            through: [],
            end: { line: 2, column: 6 },
          },
        ],
      },
    };
    const marks = markTheorems(A, [{ name: "a", from: 0, to: A.length, line: 1 }], [], kept);
    assert.equal(marks[0]?.state, "changed");
  });
});

describe("the page of a name", () => {
  const said = (first: string, module: string) =>
    `\`\`\`lean\n${first}\n\`\`\`\n***\nWhat it is.\n***\n*import ${module}*`;
  const docs = "https://leanprover-community.github.io/mathlib4_docs/";
  it("is of the whole name, in the module that has it", () => {
    assert.equal(
      pageOf(
        said(
          "div_pos.{u_3} {G₀ : Type u_3} (ha : 0 < a) : 0 < a / b",
          "Mathlib.Algebra.Order.Field.Basic",
        ),
      ),
      `${docs}Mathlib/Algebra/Order/Field/Basic.html#div_pos`,
    );
    assert.equal(
      pageOf(said("Real.sin_zero : sin 0 = 0", "Mathlib.Trig")),
      `${docs}Mathlib/Trig.html#Real.sin_zero`,
    );
    assert.equal(
      pageOf(said("Nat.le_antisymm {n m : ℕ} : n = m", "Init.Prelude")),
      `${docs}Init/Prelude.html#Nat.le_antisymm`,
    );
  });
  it("is not made up for a word of Lean, a variable or a module that is not of Mathlib", () => {
    for (const text of [
      "`exact e` closes the goal.",
      "```lean\nx : ℝ\n```",
      said("mine : 1 = 1", "Own.File"),
      "",
    ])
      assert.equal(pageOf(text), undefined);
  });
});

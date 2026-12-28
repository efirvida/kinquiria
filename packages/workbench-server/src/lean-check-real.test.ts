/**
 * The check against the real Lean and Mathlib. Skipped unless `KINQUIRIA_LEAN_ROOT` names a version of Lean and
 * `KINQUIRIA_LEAN_LIBRARIES` its compiled libraries. It takes about 2 GB of memory and a minute.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, describe, it } from "node:test";
import { checkLean } from "./lean-check.js";
import { createProofPort } from "./proof-port.js";
import { createProofs } from "./proofs.js";

const root = process.env.KINQUIRIA_LEAN_ROOT;
const libraries = (process.env.KINQUIRIA_LEAN_LIBRARIES ?? "").split(delimiter).filter(Boolean);

describe("the real Lean", { skip: root === undefined ? "no Lean is named" : false }, () => {
  const workDir = mkdtempSync(join(tmpdir(), "kq-lean-real-"));
  after(() => rmSync(workDir, { recursive: true, force: true }));
  const check = (text: string) =>
    checkLean({ lean: { root: root as string, libraries }, text, workDir });

  it("tells what is proved from what is not", async () => {
    const result = await check(`import Mathlib
theorem gap : (2:ℝ) + 2 = 5 := by sorry
theorem rests : (2:ℝ) + 2 = 5 := gap
theorem ok (x : ℝ) (h : 0 < x) : 0 < x / 2 := by positivity
axiom mine : (1:ℕ) = 2
theorem cheat : (1:ℕ) = 2 := mine
theorem inner : (2:ℝ) + 2 = 5 ∧ True := by
  have h : (2:ℝ) + 2 = 5 := by sorry
  exact ⟨h, trivial⟩
`);
    assert.equal(result.state, "checked", JSON.stringify(result));
    if (result.state !== "checked") return;
    assert.deepEqual(
      result.theorems.map(({ name, state, line }) => [name, state, line]),
      [
        ["gap", "gap", 2],
        ["rests", "rests", 3],
        ["ok", "proved", 4],
        ["cheat", "assumes", 6],
        ["inner", "gap", 7],
      ],
    );
    assert.deepEqual(result.theorems[1]?.through, ["gap"]);
    assert.equal(result.theorems[2]?.states, "∀ (x : ℝ), 0 < x → 0 < x / 2");
  });

  it("says what a statement means of its file, and the same for another proof of it", async () => {
    const read = async (text: string) => {
      const result = await check(text);
      assert.equal(result.state, "checked", JSON.stringify(result));
      return result.state === "checked"
        ? result.theorems.find(({ name }) => name === "t")
        : undefined;
    };
    const file = (half: string, proof: string) => `import Mathlib
/-- Half of it. -/
noncomputable def half (x : ℝ) : ℝ :=
  ${half}
structure Load where
  cycles : ℕ
  stress : ℝ
def unused : ℕ := 7
theorem t (l : Load) (h : 0 < l.stress) : 0 < half l.stress := by
  ${proof}
`;
    const one = await read(file("x / 2", "unfold half; positivity"));
    assert.equal(one?.state, "proved");
    assert.deepEqual(one.terms, [
      "/-- Half of it. -/\nnoncomputable def half (x : ℝ) : ℝ :=\n  x / 2",
      "structure Load where\n  cycles : ℕ\n  stress : ℝ",
    ]);
    const other = await read(file("x / 2", "exact div_pos h two_pos"));
    assert.equal(other?.meaning, one.meaning);
    const changed = await read(file("x / 3", "unfold half; positivity"));
    assert.equal(changed?.states, one.states);
    assert.notEqual(changed?.meaning, one.meaning);
  });

  it("reads what the agent wrote where it reaches nothing of the person", {
    skip: process.platform === "linux" ? false : "only Linux isolates it",
  }, async () => {
    const secret = join(workDir, "secret.txt");
    writeFileSync(secret, "a key");
    const linked = join(workDir, "lean-link");
    symlinkSync(root as string, linked);
    const port = createProofPort({
      projectDir: workDir,
      lean: { root: linked, libraries },
      workDir: join(workDir, "agent"),
      env: { PATH: process.env.PATH ?? "" },
    });
    assert.equal(await port.isolated(), true);
    writeFileSync(join(workDir, "one.lean"), "-- one");
    assert.ok((await port.list()).includes("one.lean"));
    assert.equal(await port.read("one.lean"), "-- one");
    assert.equal(await port.read("../one.lean"), undefined);
    const found = await port.check(
      `import Mathlib
#eval show IO Unit from do IO.println (← IO.FS.readFile ${JSON.stringify(secret)})
#eval show IO Unit from do IO.FS.writeFile ${JSON.stringify(join(workDir, "made.txt"))} "x"
theorem half (x : ℝ) (h : 0 < x) : 0 < x / 2 := by
  trace_state
  exact?
`,
      undefined,
    );
    assert.equal(found.state, "errors", JSON.stringify(found));
    const said = found.messages.map(({ severity, line, text }) => `${line} ${severity} ${text}`);
    assert.doesNotMatch(said.join("\n"), /a key/);
    // A write outside its folder may seem to work in there: it is lost with it.
    assert.ok(found.messages.some(({ severity, line }) => severity === "error" && line === 2));
    assert.equal(existsSync(join(workDir, "made.txt")), false);
    assert.match(said.join("\n"), /⊢ 0 < x \/ 2/);
    assert.match(said.join("\n"), /Try this/);
    const good = await port.check(
      "import Mathlib\ntheorem half (x : ℝ) (h : 0 < x) : 0 < x / 2 := half_pos h\n",
      undefined,
    );
    assert.deepEqual(
      good.theorems.map(({ name, state, states }) => [name, state, states]),
      [["half", "proved", "∀ (x : ℝ), 0 < x → 0 < x / 2"]],
      JSON.stringify(good),
    );
  });

  it("the editor and the check agree on where each theorem is", async () => {
    const projectDir = join(workDir, "project");
    mkdirSync(join(projectDir, ".kinquiria"), { recursive: true });
    const text = `import Mathlib
namespace Fatigue
/-- Half of what is positive. -/
@[simp] theorem half (x : ℝ) (h : 0 < x) :
    0 < x / 2 := by
  have k : (0:ℝ) < 2 := by norm_num
  exact div_pos h k

theorem 𝔸 (x : ℝ) : x = x := by rfl -- a comment
lemma last : (2:ℝ) + 2 = 5 := by sorry
end Fatigue
`;
    writeFileSync(join(projectDir, "f.lean"), text);
    const proofs = createProofs({
      projectDir,
      configDir: join(workDir, "config"),
      workDir: join(workDir, "work"),
      lean: {
        place: async () => ({ root: root as string, libraries }),
        status: async () => ({ version: "4.37.1" }),
      },
      env: process.env,
      now: () => new Date(),
      changed: () => undefined,
    });
    try {
      proofs.allow();
      const states = async (now: string) => {
        const read = await proofs.read({ path: "f.lean", text: now });
        assert.equal(read.state, "read", JSON.stringify(read));
        return read.state === "read" ? read.theorems.map(({ name, state }) => [name, state]) : [];
      };
      assert.deepEqual(await states(text), [
        ["Fatigue.half", "none"],
        ["Fatigue.𝔸", "none"],
        ["Fatigue.last", "gap"],
      ]);
      const goals = await proofs.goals({ path: "f.lean", text, line: 7, column: 3 });
      assert.deepEqual(goals, {
        state: "read",
        goals: ["x : ℝ\nh : 0 < x\nk : 0 < 2\n⊢ 0 < x / 2"],
      });
      const known = await proofs.definition({ path: "f.lean", text, line: 7, column: 19 });
      assert.deepEqual(known, { state: "read", line: 6, column: 8 });
      const ofMathlib = await proofs.definition({ path: "f.lean", text, line: 7, column: 8 });
      assert.match(
        "page" in ofMathlib ? String(ofMathlib.page) : "",
        /mathlib4_docs\/Mathlib\/Algebra\/[\w/]+\.html#div_pos$/,
      );
      await proofs.check("f.lean");
      assert.deepEqual(await states(text), [
        ["Fatigue.half", "proved"],
        ["Fatigue.𝔸", "proved"],
        ["Fatigue.last", "gap"],
      ]);
      assert.deepEqual(await states(text.replace("by rfl", "by simp")), [
        ["Fatigue.half", "proved"],
        ["Fatigue.𝔸", "changed"],
        ["Fatigue.last", "gap"],
      ]);
    } finally {
      await proofs.close();
    }
  });

  it("refuses a theorem put in without the kernel", async () => {
    const result = await check(`import Lean
open Lean Elab Command
elab "smuggle" : command => do
  let info : TheoremVal := { name := \`smuggled, levelParams := [], type := mkConst \`\`False, value := mkConst \`\`True.intro }
  liftCoreM <| withOptions (fun o => o.setBool \`debug.skipKernelTC true) <| addDecl (.thmDecl info)
smuggle
`);
    assert.equal(result.state, "refused", JSON.stringify(result));
  });
});

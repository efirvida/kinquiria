/**
 * The check against the real Lean and Mathlib. Skipped unless `KINQUIRIA_LEAN_ROOT` names a version of Lean and
 * `KINQUIRIA_LEAN_LIBRARIES` its compiled libraries. It takes about 2 GB of memory and a minute.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, describe, it } from "node:test";
import { checkLean } from "./lean-check.js";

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

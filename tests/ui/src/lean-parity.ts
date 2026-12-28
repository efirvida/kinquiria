import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { installFakeLean } from "../../../packages/workbench-server/test-fixtures/install-fake-lean.mjs";
import { openFiles } from "./files-parity.ts";
import type { LibraryApp } from "./library-app.ts";

export const LEAN_PATH = "proofs/fatigue.lean";
const HEAD = `import Mathlib

open Finset

/-- Basquin: cycles to failure at a stress amplitude σ. -/
noncomputable def life (C m σ : ℝ) : ℝ := C / σ ^ m

/-- Miner: the damage of n i cycles at each σ i. -/
noncomputable def damage (s : Finset ℕ) (n σ : ℕ → ℝ) (C m : ℝ) : ℝ :=
  ∑ i ∈ s, n i / life C m (σ i)

/-- The m-th power mean of the stresses. -/
noncomputable def eqStress (s : Finset ℕ) (n σ : ℕ → ℝ) (m : ℝ) : ℝ :=
  ((∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i) ^ (1 / m)

theorem mean_nonneg (s : Finset ℕ) (n σ : ℕ → ℝ) (m : ℝ)
    (hn : ∀ i ∈ s, 0 ≤ n i) (hσ : ∀ i ∈ s, 0 ≤ σ i) (hN : 0 < ∑ i ∈ s, n i) :
    0 ≤ (∑ i ∈ s, n i * σ i ^ m) / ∑ i ∈ s, n i := by
  exact MEAN

/-- All the cycles at the equivalent stress do the damage of the spectrum. -/
theorem damage_eqStress (s : Finset ℕ) (n σ : ℕ → ℝ) (C m : ℝ)
    (hC : 0 < C) (hm : 0 < m) (hn : ∀ i ∈ s, 0 ≤ n i) (hσ : ∀ i ∈ s, 0 ≤ σ i)
    (hN : 0 < ∑ i ∈ s, n i) :
    (∑ i ∈ s, n i) / life C m (eqStress s n σ m) = damage s n σ C m := by
  have h0 := mean_nonneg s n σ m hn hσ hN
`;
const MEAN = "div_nonneg (sum_nonneg fun i hi => mul_nonneg (hn i hi) (Real.rpow_nonneg (hσ i hi) m)) hN.le";
const DONE = "  unfold damage life\n  rw [pow_eqStress h0 hm]\n  simp_rw [div_div_eq_mul_div]\n  rw [← sum_div]\n  field_simp\n";
/** The texts of files-lean.html. */
export const LEAN = {
  done: HEAD.replace("MEAN", MEAN) + DONE,
  open: `${HEAD.replace("MEAN", MEAN)}  unfold damage life\n  rw [pow_eqStress h1 hm]\n`,
  gap: `${HEAD.replace("MEAN", MEAN)}  sorry\n`,
  rests: HEAD.replace("MEAN", "sorry") + DONE,
  assumes: HEAD.replace("MEAN", MEAN) + DONE.replace("field_simp", "exact endurance"),
  empty: "import Mathlib\n\nopen Finset\n",
} as const;

export const dockOf = (page: Page) => page.getByRole("complementary", { name: "Dock" });
export const goalsOf = (page: Page) => page.getByRole("tabpanel", { name: "Goals" });

/** Puts the file and, unless it is `missing`, a stand-in Lean where the application keeps the real one. */
export async function writeLean(app: LibraryApp, text: string, options: { missing?: true; asks?: true } = {}): Promise<void> {
  const file = join(app.fixture.projectDir, LEAN_PATH);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  if (!options.missing) installFakeLean(join(dirname(app.fixture.registry), "tools", "lean"));
  if (!options.asks) await app.call("proofs.allow", {});
}
/** Checks the file of the proofs with the stand-in Lean, and waits until it ends. */
export async function checkedLean(app: LibraryApp, text: string): Promise<void> {
  await writeLean(app, text);
  await app.call("proofs.check", { path: LEAN_PATH });
  await expect
    .poll(async () => {
      const read = (await app.call("proofs.read", { path: LEAN_PATH, text })) as { check?: { current: string } };
      return read.check?.current;
    })
    .toBe("yes");
}
/** Puts the caret at a line of the text, as "Go to line" does. */
export async function goToLine(page: Page, line: number): Promise<void> {
  await page.locator(".ed-monaco .view-lines").click();
  await page.keyboard.press("Control+g");
  await page.locator(".quick-input-widget input").fill(`:${line}`);
  await page.keyboard.press("Enter");
}
export async function check(page: Page): Promise<void> {
  await goalsOf(page).getByRole("button", { name: "Check", exact: true }).click();
  await goalsOf(page).getByText(/^Checked (?!.*before the last change)/).waitFor();
}

interface LeanScreen {
  readonly screen: string;
  readonly mockup: "files-lean.html";
  readonly mockupHash: string;
  prepare(page: Page, app: LibraryApp): Promise<void>;
  open(page: Page, app: LibraryApp): Promise<void>;
}
const state = (hash: string, text: string, act: (page: Page, app: LibraryApp) => Promise<void>, options: Parameters<typeof writeLean>[2] = {}): LeanScreen => ({
  screen: `files lean ${hash}`,
  mockup: "files-lean.html",
  mockupHash: `#${hash}`,
  prepare: (_page, app) => writeLean(app, text, options),
  async open(page, app) {
    await openFiles(page, LEAN_PATH);
    await act(page, app);
  },
});
const read = async (page: Page) => goalsOf(page).getByRole("region", { name: "Theorems of this file" }).waitFor();
const checkedAt = (line: number) => async (page: Page) => {
  await read(page);
  await check(page);
  await goToLine(page, line);
  await goalsOf(page).getByRole("heading", { name: `To prove at line ${line}` }).waitFor();
};
/** Types at the end of a line. */
const typeAt = async (page: Page, line: number, text: string) => {
  await goToLine(page, line);
  await page.keyboard.press("End");
  await page.keyboard.type(text);
};

export const LEAN_SCREENS: readonly LeanScreen[] = [
  state("goals", LEAN.done, async (page) => {
    await checkedAt(28)(page);
    // The last step is written again, with a name that is not there.
    await page.keyboard.press("Shift+Control+End");
    await page.keyboard.insertText("  rw [pow_eqStress h1 hm]");
    await goToLine(page, 28);
    await goalsOf(page).getByRole("region", { name: "What Lean says" }).waitFor();
  }),
  state("proved", LEAN.done, checkedAt(31)),
  state("gap", LEAN.gap, checkedAt(27)),
  state("rests", LEAN.rests, checkedAt(31)),
  state("assumes", LEAN.assumes, checkedAt(31)),
  state("outside", LEAN.done, checkedAt(6)),
  state("changed", LEAN.done, async (page) => {
    await checkedAt(31)(page);
    await typeAt(page, 31, " at *");
    await goToLine(page, 28);
    await goalsOf(page).getByText("Changed since it was checked").waitFor();
  }),
  state("empty", LEAN.empty, async (page) => read(page)),
  state("theorem-menu", LEAN.done, async (page) => {
    await checkedAt(31)(page);
    await goalsOf(page).getByRole("button", { name: "More about damage_eqStress" }).click();
  }),
  state("checking", `${LEAN.done}-- slow\n`, async (page) => {
    await read(page);
    await goToLine(page, 31);
    await goalsOf(page).getByRole("button", { name: "Check", exact: true }).click();
    await goalsOf(page).getByRole("button", { name: "Stop" }).waitFor();
  }),
  state("ask", LEAN.done, async (page) => goalsOf(page).getByRole("button", { name: "Read the files of this project" }).waitFor(), { asks: true }),
  state("stopped", `${LEAN.done}-- crash\n`, async (page) => goalsOf(page).getByRole("button", { name: "Try again" }).waitFor()),
  state("missing", LEAN.done, async (page) => goalsOf(page).getByRole("button", { name: /Download/ }).waitFor(), { missing: true }),
  state("hover", LEAN.open, async (page) => {
    await read(page);
    await goToLine(page, 28);
    await page.locator(".view-line", { hasText: "pow_eqStress h1" }).getByText("h1").last().hover();
    await page.getByRole("tooltip").waitFor();
  }),
];

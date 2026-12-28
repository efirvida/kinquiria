import { expect } from "@playwright/test";
import { openFiles } from "./files-parity.ts";
import { checkedLean, LEAN } from "./lean-parity.ts";
import { openApp, test } from "./library-app.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { caret, seedManuscript, source, words } from "./manuscript-parity.ts";

/** An equation of the manuscript and the theorem that proves it (files-manuscript.html #tie and #equation, ADR-0085). */
const EQUATION_LINE = 21;

test("an equation is tied to its theorem, a change of it is said, and it is compared again", async ({ page, app }) => {
  await seedManuscript(app);
  await fakeLatexmk(app, "built");
  await checkedLean(app, LEAN.done);
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
  const dock = page.getByRole("complementary", { name: "Dock" });
  const menu = async (row: string) => {
    await caret(page, EQUATION_LINE);
    await words(page, "eq:miner").click({ button: "right" });
    await page.getByRole("menuitem", { name: row }).click();
  };

  await menu("Tie it to a theorem…");
  const dialog = page.getByRole("dialog", { name: "Which theorem proves eq:miner?" });
  const both = dialog.getByRole("region", { name: "The equation and the theorem" });
  await expect(both).toContainText("\\frac{n_i}{N_i}");
  await dialog.getByRole("searchbox").fill("eqstress");
  await expect(dialog.getByRole("radio")).toHaveCount(1);
  await expect(both).toContainText("damage s n σ C m");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(dock.getByText("Proved, checked by Lean 4.37.1")).toBeVisible();

  // The text is changed: what was compared is not there any more, before it is saved.
  await caret(page, EQUATION_LINE + 1, 6);
  await page.keyboard.type("2 ");
  await expect(dock.getByText("The equation is not the one that was compared with the theorem")).toBeVisible();
  await dock.getByRole("button", { name: "Compare them again…" }).click();
  await expect(dialog.getByRole("radio", { name: /damage_eqStress/ })).toBeChecked();
  await expect(both).toContainText("D =2 ");
  await dialog.getByRole("button", { name: "They state the same" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(dock.getByText("The equation is not the one that was compared with the theorem")).toHaveCount(0);

  await dock.getByRole("button", { name: "Untie them" }).click();
  await expect(dock.getByText("Proved, checked by Lean 4.37.1")).toHaveCount(0);
  await menu("Tie it to a theorem…");
  await dialog.getByRole("button", { name: "They state the same" }).click();
  await dock.getByRole("button", { name: "Open the theorem" }).click();
  await expect(page.getByRole("tab", { name: "fatigue.lean", selected: true })).toBeVisible();
});

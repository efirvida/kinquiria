import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { startWithSources } from "./library-parity.ts";
import { MAP, seedNotes } from "./notes-parity.ts";
import { openReaderState, READER_STATES } from "./reader-parity.ts";

/** Private and public notes (ADR-0063): sharing one in its library and taking it back, and what other projects shared. */
test("a note on a source is shared in its library and taken back; its map still shows it", async ({ page, app }) => {
  await seedNotes(app);
  await openApp(page, app, "#/notes");
  const row = (title: string) => page.getByRole("grid", { name: "Notes" }).getByRole("row", { name: new RegExp(title) });
  const own = layoutPath(app.fixture.projectDir, "notes", "load-ratio-drifts-between-blocks.md");
  const shared = join(app.fixture.thesisRoot, "notes", "R-00000003.load-ratio-drifts-between-blocks.md");
  const dialog = page.getByRole("dialog", { name: "Share this note" });
  const choose = async (who: RegExp) => {
    await row("Load ratio drifts").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Share…" }).click();
    await dialog.getByRole("radio", { name: who }).check();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toHaveCount(0);
  };
  // A free note belongs to its project, and the menu says why.
  await row("Interface failure").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Share…/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  await choose(/^Everyone who uses the library/);
  expect(existsSync(own)).toBe(false);
  expect(readFileSync(shared, "utf8")).toContain("They do not say by how much.");
  await expect(row("Load ratio drifts")).toBeVisible();

  await page.goto(page.url().replace(/#.*/, `#/map?${new URLSearchParams({ path: `maps/${MAP}.canvas` })}`));
  await expect(page.locator('.react-flow__node[data-id="anch"]')).toContainText("Stiffness loss accelerated");

  await page.goto(page.url().replace(/#.*/, "#/notes"));
  await choose(/^Only this project/);
  expect(existsSync(own)).toBe(true);
  expect(existsSync(shared)).toBe(false);
});

test("the notes other projects shared on a source are read beside it, and copied", async ({ page }) => {
  const app = await startWithSources("answer");
  try {
    await openReaderState(page, app, READER_STATES.reader!);
    const before = readdirSync(layoutPath(app.fixture.projectDir, "notes"));
    const fold = page.locator("#shared-notes");
    await fold.locator("summary").click();
    await expect(fold.getByRole("listitem")).toHaveCount(2);
    const first = fold.getByRole("listitem").first();
    await expect(first).toContainText("Marta Selvaggi · Rotor hub review");
    await first.getByRole("button", { name: "Copy to this project" }).click();
    await expect(first.getByRole("button", { name: "Copied" })).toBeDisabled();
    await expect(page.getByRole("list", { name: "Notes on this source" })).toContainText("Compare this ratio with the ISO 9664 correction.");
    const [made] = readdirSync(layoutPath(app.fixture.projectDir, "notes")).filter((name) => !before.includes(name));
    expect(readFileSync(layoutPath(app.fixture.projectDir, "notes", made!), "utf8")).not.toContain("Marta Selvaggi");
  } finally {
    await app.close();
  }
});

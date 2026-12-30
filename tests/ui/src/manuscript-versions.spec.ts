import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { button, choose, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { caret, dock, saved, seedManuscript, seedVersions, source, statusBar } from "./manuscript-parity.ts";

/** What a person does with the versions of a manuscript (manuscript-history.html; ADR-0086). */
test.beforeEach(({ app }) => seedManuscript(app, { grammar: "missing", proposals: false }));

async function open(page: Page, app: LibraryApp): Promise<void> {
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
  await dock(page).getByRole("tab", { name: "Versions" }).click();
}
const row = (page: Page, title: string) => dock(page).getByRole("listitem").filter({ hasText: title });
const read = (page: Page) => page.getByRole("region", { name: "Text of the manuscript" });
const said = (page: Page, text: string) => expect(statusBar(page).getByText(text)).toBeVisible();
const shot = (page: Page, name: string) =>
  process.env.SHOTS === undefined ? undefined : page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });

test("the first save has the text of before beside it, and one change comes back into the text", async ({ page, app }) => {
  const before = saved(app);
  await open(page, app);
  await expect(dock(page).getByText("Each time you save, the text of that moment is kept here.")).toBeVisible();
  await caret(page, 16);
  await page.keyboard.type("We looked twice. ");
  await page.keyboard.press("Control+s");
  await expect.poll(() => saved(app), { timeout: 15_000 }).toContain("We looked twice.");
  await expect(row(page, "Now")).toContainText("You");
  const first = dock(page).getByRole("listitem").nth(1);
  await first.getByRole("button").first().click();
  await expect(read(page).locator("ins")).toHaveText("We looked twice. ");
  await expect(page.getByRole("status").filter({ hasText: "Change 1 of 1" })).toBeVisible();
  await button(page, "Bring back").click();
  await said(page, "The words of before are back in the text");
  await expect(page.getByText("Nothing changed")).toBeVisible();
  await button(page, "Done").click();
  await page.keyboard.press("Control+s");
  await expect(read(page)).toHaveCount(0);
  await expect(source(page)).toBeAttached();
  await expect.poll(() => saved(app), { timeout: 15_000 }).toBe(before);
});

test("what changed since a version is read in the text, and the whole text goes back and forth", async ({ page, app }) => {
  await seedVersions(app);
  const now = saved(app);
  await open(page, app);
  await expect(dock(page).getByRole("heading", { level: 3 }).first()).toHaveText("Today");
  await expect(row(page, "Before the changes of the agent")).toContainText("Kept by Kinquiria, 00:01");
  await row(page, "Sent to Priya").getByRole("button").first().click();
  await expect(page.getByText("What changed since Sent to Priya")).toBeVisible();
  await expect(read(page).locator("del").first()).toHaveText("In our tests");
  await expect(read(page).getByRole("heading", { name: "Introduction" })).toBeVisible();
  await button(page, "Next change").click();
  await expect(page.getByText(/^Change 2 of \d$/)).toBeVisible();
  await shot(page, "app-versions");

  await button(page, "Go back to this version…").click();
  await shot(page, "app-back");
  await page.getByRole("alertdialog").getByRole("button", { name: "Go back", exact: true }).click();
  await said(page, "The text is what it was then");
  expect(saved(app)).toContain("In our tests");
  await expect(row(page, "Before going back")).toBeVisible();
  await row(page, "Before going back").getByRole("button").first().click();
  await button(page, "Go back to this version…").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go back", exact: true }).click();
  await expect.poll(() => saved(app)).toBe(now);
});

test("a version gets a name with all of its files, another one, and loses it; the old ones are removed", async ({ page, app }) => {
  await seedVersions(app, { old: true });
  await open(page, app);
  await button(page, "Name this version…").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("It keeps the whole manuscript as it is now: 3 text files and 1 figure.");
  await shot(page, "app-name");
  await page.keyboard.type("Sent to the journal");
  await page.keyboard.press("Enter");
  await said(page, "This version has a name now");
  const named = row(page, "Sent to the journal");
  await expect(named).toContainText("the whole text, its figures and its bibliography");

  await named.getByRole("button", { name: "More for Sent to the journal" }).click();
  await choose(page, "Change its name…");
  await dialog.getByRole("textbox", { name: "Name" }).fill("Submitted");
  await button(page, "Save the name").click();
  await expect(row(page, "Submitted")).toBeVisible();
  await dock(page).getByRole("button", { name: "Show all" }).click();
  await page.getByRole("menuitemradio", { name: "With a name" }).click();
  await expect(row(page, "Now")).toHaveCount(0);
  await expect(row(page, "First full draft")).toBeVisible();
  await shot(page, "app-named");
  await row(page, "Submitted").getByRole("button", { name: "More for Submitted" }).click();
  await choose(page, "Remove the name");
  await expect(row(page, "Submitted")).toHaveCount(0);

  await dock(page).getByRole("button", { name: "With a name" }).click();
  await choose(page, "Space they use…");
  await expect(dialog).toContainText(/\d+ versions of 2 files take .+ in this project\./);
  await expect(dialog.getByRole("button", { name: "Remove" })).toBeDisabled();
  await expect(dialog).toContainText(/2 versions, .+ The 3 with a name stay\./);
  await dialog.getByRole("checkbox").check();
  await shot(page, "app-space");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await said(page, "The old versions are gone");
  await expect(dialog).toHaveCount(0);
});

test("what another program changes is a version of its own", async ({ page, app }) => {
  await seedVersions(app);
  await open(page, app);
  const file = join(app.fixture.projectDir, "main.tex");
  writeFileSync(file, readFileSync(file, "utf8").replace("Across 48 coupons", "Across all 48 coupons"));
  await expect(row(page, "Changed outside Kinquiria")).toContainText("1 word added", { timeout: 15_000 });
});

test("a version opens in a tab of its own, to read and to copy from beside the text of now", async ({ page, app }) => {
  await seedVersions(app);
  const now = saved(app);
  await open(page, app);
  await button(page, "More for Sent to Priya").click();
  await choose(page, "Open it in another tab");
  const old = page.getByRole("textbox", { name: "main.tex, read only" });
  await expect(page.locator(".view-lines").filter({ hasText: "In our tests" })).toBeVisible();
  await old.focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("x");
  await expect(page.locator(".view-lines").filter({ hasText: "In our tests" })).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Open files" }).getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toContainText("main.tex, Sent to Priya");
  await button(page, "Open the text of now").click();
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await source(page).waitFor({ state: "attached" });
  expect(saved(app)).toBe(now);
  // Its file is deleted: the text that was kept is still there, and there is no text of now to open.
  await tabs.nth(1).click();
  rmSync(join(app.fixture.projectDir, "main.tex"));
  await expect(page.locator(".hs-bar")).toContainText("The file is not in the project any more", { timeout: 15_000 });
  await expect(button(page, "Open the text of now")).toHaveCount(0);
  await button(page, "Bring the file back with this text").click();
  await expect.poll(() => existsSync(join(app.fixture.projectDir, "main.tex"))).toBe(true);
  expect(saved(app)).toContain("In our tests");
  await tabs.nth(1).click();
  await expect(button(page, "Open the text of now")).toBeVisible({ timeout: 15_000 });
  // It is a look at the past, not a file that was left open.
  await page.waitForTimeout(500);
  await page.reload();
  await source(page).waitFor({ state: "attached" });
  await expect(tabs).toHaveCount(1);
});

test("a version opens beside the text of now, to compare them", async ({ page, app }) => {
  await seedVersions(app);
  await open(page, app);
  await button(page, "More for Sent to Priya").click();
  await choose(page, "Open it beside the text");
  const side = (name: string) => page.getByRole("region", { name });
  await expect(side("Files on the right").getByRole("tab", { name: /main\.tex, Sent to Priya/ })).toHaveAttribute("aria-selected", "true");
  await expect(side("Files on the left").getByRole("tab", { name: "main.tex" })).toHaveAttribute("aria-selected", "true");
});

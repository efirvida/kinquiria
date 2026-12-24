import { expect, type Page } from "@playwright/test";
import { GROUNDED_TITLE, mainScript } from "./agent-grounded.ts";
import { askInDock, dock, openNotebook } from "./analysis-parity.ts";
import { askGroundedInTheDock, startGroundedFromTheDock } from "./grounded-dock-seed.ts";
import { openApp, test } from "./library-app.ts";
import { seedNotebookParity } from "./notebook-parity.ts";

async function askInTheDock(page: Page, app: Parameters<typeof seedNotebookParity>[0]): Promise<void> {
  await seedNotebookParity(app);
  await startGroundedFromTheDock(page);
  await openApp(page, app, "#/notebook");
  await askGroundedInTheDock(page);
}

test.describe("the Agent dock draws a grounded turn", () => {
  test.use({ agent: mainScript });

  test("it shows its name, the plain-words trace, the cited answer, the gap and the cited list, and nothing to make a note", async ({ page, app }) => {
    await askInTheDock(page, app);
    const d = dock(page);

    await expect(d.locator(".msg-user")).toContainText(GROUNDED_TITLE);
    await expect(d.getByRole("heading", { level: 2, name: GROUNDED_TITLE })).toBeVisible();
    const row = d.locator("details.trace");
    await expect(row).toHaveCount(1);
    await expect(row.locator("summary .trunc")).toHaveText("Looked in your sources");
    await expect(row.locator("summary .end")).toHaveText("5 passages");
    await expect(row).not.toContainText("library_retrieve");

    await expect(d.locator(".msg-body[data-message]")).toContainText("Two sources in your libraries give a Basquin exponent");
    await expect(d.locator(".gap")).toHaveCount(1);
    await expect(d.locator(".gap")).toContainText("Not found in the selected sources: the exponent under variable-amplitude loading");

    const cited = d.getByRole("region", { name: "Sources cited in this answer" });
    await expect(cited.getByRole("heading", { level: 3 })).toHaveText("Cited in this answer");
    await expect(cited.locator("ol.source-list > li")).toHaveCount(3);
    await expect(cited.locator("ol.source-list > li").first()).toContainText("Okonkwo et al. 2019");
    await expect(cited.getByRole("link", { name: "Open source 1 at the passage: Okonkwo et al. 2019", exact: true })).toBeVisible();

    // Notes from an answer are made in the session page only: nothing in the dock offers one.
    await expect(d.getByRole("button", { name: /note/i })).toHaveCount(0);
    await expect(d.getByRole("group", { name: "Answer actions" })).toHaveCount(0);
    await expect(d.getByRole("toolbar", { name: "Selected text" })).toHaveCount(0);
  });

  test("selecting text in the answer draws no toolbar; a citation's card has no button", async ({ page, app }) => {
    await askInTheDock(page, app);
    const d = dock(page);
    await d.locator(".msg-body[data-message] p").first().selectText();
    await expect(d.getByRole("toolbar", { name: "Selected text" })).toHaveCount(0);
    const first = d.locator('a.cite-n[data-n="1"]');
    await first.hover();
    const card = d.locator(".cite-card").first();
    await expect(card).toBeVisible();
    await expect(card).toContainText("Okonkwo et al. 2019 · page 7 · §4.1");
    await expect(card).toContainText("Passage found. Support not checked.");
    await expect(card.getByRole("button")).toHaveCount(0);
  });

  test("a citation and the title of a cited row lead to the Reader on that source and page", async ({ page, app }) => {
    await askInTheDock(page, app);
    const d = dock(page);
    await expect(d.locator('a.cite-n[data-n="1"]')).toHaveAttribute("href", /^#\/reader\?ref=.+&page=7(&q=.+)?$/);
    await d.getByRole("link", { name: "Open source 2 at the passage: Reyes & Lindqvist 2021", exact: true }).click();
    await expect(page).toHaveURL(/#\/reader\?ref=.+&page=4(&q=.+)?$/);
  });

  test("what the question is about is in the box and can be taken off; the conversation opens on its own page", async ({ page, app }) => {
    await askInTheDock(page, app);
    const d = dock(page);
    const about = d.locator(".dk-about");
    await expect(about).toContainText(/^About \S/);
    await expect(d.getByRole("textbox", { name: "Ask your sources", exact: true })).toBeVisible();
    await about.getByRole("button", { name: /^Do not send / }).click();
    await expect(about).toHaveCount(0);
    await expect(d.getByRole("textbox", { name: "Ask your sources", exact: true })).toBeFocused();
    await d.getByRole("link", { name: "Open this conversation in Agent", exact: true }).click();
    await expect(page).toHaveURL(/#\/agent$/);
    await expect(page.getByRole("region", { name: "Grounded research session", exact: true })).toBeVisible();
  });

  test("a session that is not grounded keeps its rows as before", async ({ page, app }) => {
    await seedNotebookParity(app);
    await openApp(page, app, "#/notebook");
    await openNotebook(page);
    await askInDock(page, "What is cell 2 doing?");
    await expect(dock(page).locator(".msg-user")).toContainText("What is cell 2 doing?");
    await expect(dock(page).locator(".trace-label")).toHaveCount(0);
    await expect(dock(page).locator("a.cite-n")).toHaveCount(0);
  });
});

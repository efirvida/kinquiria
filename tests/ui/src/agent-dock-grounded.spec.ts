import { expect, type Page } from "@playwright/test";
import { GROUNDED_TITLE, mainScript } from "./agent-grounded.ts";
import { openApp, test } from "./library-app.ts";
import { seedNotebookDockParity } from "./notebook-parity.ts";

/**
 * A grounded turn in the Agent tab of a dock (docs/design/mockups/agent-dock-grounded.html, ADR-0029 amendment 13).
 * No screen of the app starts a grounded session from a dock yet, so the notebook dock's first message is made to
 * start one: the page's own `agent.session.create` request is rewritten to ask for a grounded research session, the
 * way the Agent view asks for one. Everything after that is the app's own.
 */
async function startGroundedFromTheDock(page: Page): Promise<void> {
  await page.route("**/rpc", async (route) => {
    const request = route.request();
    const body = JSON.parse(request.postData() ?? "{}") as { method?: string; params?: Record<string, unknown> };
    if (body.method !== "agent.session.create") return route.continue();
    await route.continue({
      postData: JSON.stringify({ ...body, params: { ...body.params, kind: "research", grounded: {} } }),
    });
  });
}

const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });

async function askInTheDock(page: Page, app: Parameters<typeof seedNotebookDockParity>[0]): Promise<void> {
  await seedNotebookDockParity(app);
  await startGroundedFromTheDock(page);
  await openApp(page, app, "#/notebook");
  await page.getByRole("tree", { name: "Notebooks", exact: true }).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
  await expect(page.getByRole("main", { name: "Notebook fatigue-sn-fit" })).toBeVisible();
  await dock(page).getByRole("tab", { name: /^Agent/ }).click();
  const composer = dock(page).getByRole("textbox", { name: "Message the agent" });
  await composer.fill(GROUNDED_TITLE);
  await composer.press("Enter");
  await expect(dock(page).locator("a.cite-n")).toHaveCount(3);
}

test.describe("the Agent dock draws a grounded turn", () => {
  test.use({ agent: mainScript });

  test("it shows the label, the plain-words trace, the cited answer, the gap and the cited list, and nothing to make a note", async ({ page, app }) => {
    await askInTheDock(page, app);
    const d = dock(page);

    await expect(d.locator(".msg-user")).toContainText(GROUNDED_TITLE);
    const label = d.locator(".trace-label").first();
    await expect(label).toContainText("From your sources");
    await expect(label).toContainText("read-only");
    const row = d.locator("details.trace");
    await expect(row).toHaveCount(1);
    await expect(row.locator("summary .trunc")).toContainText("Searched your libraries for “Basquin exponent, glass/epoxy”");
    await expect(row).not.toContainText("library_retrieve");
    await expect(row.locator("summary .end")).toHaveText(/^\d+\.\d s$/);

    await expect(d.locator(".msg-body[data-message]")).toContainText("Two sources in your libraries give a Basquin exponent");
    await expect(d.locator(".gap")).toHaveCount(1);
    await expect(d.locator(".gap")).toContainText("Not found in the selected sources: the exponent under variable-amplitude loading");

    const cited = d.getByRole("region", { name: "Sources cited in this answer" });
    await expect(cited.locator(".trace-label")).toContainText("Cited in this answer");
    await expect(cited.locator(".trace-label .rest")).toHaveText("3 sources");
    await expect(cited.locator("ol.source-list > li")).toHaveCount(3);
    await expect(cited.locator("ol.source-list > li").first()).toContainText("Okonkwo et al. 2019");
    await expect(cited.getByRole("button", { name: "Open source 1 at the passage", exact: true })).toBeVisible();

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
    await expect(card).toContainText("Okonkwo et al. 2019 · p. 7 · §4.1");
    await expect(card).toContainText("Passage located. Support not checked.");
    await expect(card.getByRole("button")).toHaveCount(0);
  });

  test("a citation and the open button of a cited row lead to the Reader on that source and page", async ({ page, app }) => {
    await askInTheDock(page, app);
    const d = dock(page);
    await expect(d.locator('a.cite-n[data-n="1"]')).toHaveAttribute("href", /^#\/reader\?ref=.+&page=7(&q=.+)?$/);
    await d.getByRole("button", { name: "Open source 2 at the passage", exact: true }).click();
    await expect(page).toHaveURL(/#\/reader\?ref=.+&page=4(&q=.+)?$/);
  });

  test("a session that is not grounded keeps its rows as before", async ({ page, app }) => {
    await seedNotebookDockParity(app);
    await openApp(page, app, "#/notebook");
    await page.getByRole("tree", { name: "Notebooks", exact: true }).getByRole("treeitem", { name: /^fatigue-sn-fit/ }).click();
    await dock(page).getByRole("tab", { name: /^Agent/ }).click();
    const composer = dock(page).getByRole("textbox", { name: "Message the agent" });
    await composer.fill("What is cell 2 doing?");
    await composer.press("Enter");
    await expect(dock(page).locator(".msg-user")).toContainText("What is cell 2 doing?");
    await expect(dock(page).locator(".trace-label")).toHaveCount(0);
    await expect(dock(page).locator("a.cite-n")).toHaveCount(0);
  });
});

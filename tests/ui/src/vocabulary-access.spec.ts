import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { seedKeywordMapParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";

/** The Vocabulary pages and Bibliometrics for a person who uses the keyboard or a screen reader. Runs in both themes. */
const clean = async (page: Page, where: string) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const significant = violations.filter((one) => one.impact === "serious" || one.impact === "critical");
  expect(significant.map((one) => ({ rule: one.id, at: one.nodes.map((node) => node.target) })), where).toEqual([]);
};

/**
 * Walks the page with Tab and returns the controls that the keys never reach. A list, a tree or a group of tabs is one stop of
 * Tab and its arrow keys do the rest: there it is enough that one of its controls is reached.
 */
async function unreached(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.getSelection()?.removeAllRanges();
    document.body.tabIndex = -1;
    document.body.focus();
    const seen = new Set<Element>();
    Object.assign(window, { seenByTab: seen });
  });
  for (let step = 0, repeated = 0; step < 400 && repeated < 3; step++) {
    await page.keyboard.press("Tab");
    repeated = await page.evaluate((count) => {
      const seen = (window as unknown as { seenByTab: Set<Element> }).seenByTab;
      const at = document.activeElement;
      if (at === null || at === document.body || seen.has(at)) return count + 1;
      seen.add(at);
      return 0;
    }, repeated);
  }
  return page.evaluate(() => {
    const seen = (window as unknown as { seenByTab: Set<Element> }).seenByTab;
    const controls = "a[href], button, input, select, textarea, summary, [role=option], [role=row][tabindex], tr[tabindex], [role=treeitem], [role=tab], [role=button]";
    const together = "[role=tablist], [role=listbox], [role=grid], [role=tree], [role=radiogroup], table, svg, [role=group]";
    return [...document.querySelectorAll<HTMLElement>(controls)]
      .filter((node) => node.checkVisibility({ visibilityProperty: true }) && !node.matches(":disabled, [aria-disabled=true]") && node.closest("[inert]") === null)
      .filter((node) => {
        if (seen.has(node)) return false;
        const group = node.tabIndex < 0 ? node.closest(together) : null;
        return group === null || ![...seen].some((other) => group.contains(other));
      })
      .map((node) => `${node.tagName.toLowerCase()}${node.id === "" ? "" : `#${node.id}`} ${(node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 60)}`);
  });
}

const PAGES = [
  { name: "Keywords", route: "#/library/keywords", ready: "#keyword-rows tr", open: "#keyword-rows tr" },
  { name: "Themes", route: "#/library/taxonomy", ready: "main table tbody tr", open: "main table tbody tr" },
  { name: "Vocabulary map", route: "#/library/vocabulary-map", ready: ".gc-node", open: undefined },
] as const;

for (const one of PAGES)
  test(`${one.name}: no serious finding, and the keys reach every control`, async ({ page, app }) => {
    test.setTimeout(180_000);
    await seedKeywordMapParity(app, { select: true });
    await openApp(page, app, one.route);
    await expect(page.locator(one.ready).first()).toBeVisible();
    if (one.open !== undefined) await page.locator(one.open).first().click();
    await clean(page, one.name);
    expect(await unreached(page), one.name).toEqual([]);
  });

test("The page of a theme: no serious finding, and the keys reach every control", async ({ page, app }) => {
  test.setTimeout(180_000);
  await seedKeywordMapParity(app, { select: true });
  await openApp(page, app, "#/library/taxonomy");
  await page.locator("main table tbody tr").first().click();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/library\/theme\//);
  await expect(page.getByRole("main").getByRole("heading").first()).toBeAttached();
  await clean(page, "Theme");
  expect(await unreached(page)).toEqual([]);
});

test("Bibliometrics: no serious finding in its three views, and the keys reach every control", async ({ page, app }) => {
  test.setTimeout(180_000);
  await seedKeywordMapParity(app);
  await openApp(page, app, "#/library/bibliometrics");
  await expect(page.locator("#kpis")).toBeVisible();
  for (const view of ["Charts", "Networks", "What is missing"]) {
    await page.getByRole("toolbar", { name: "Bibliometrics" }).getByRole("button", { name: view, exact: true }).click();
    if (view === "Networks") {
      await page.locator("#network-kind").selectOption("keyword-cooccurrence");
      await expect(page.locator("#net-chart svg [role=button]").first()).toBeVisible();
    }
    await expect(page.getByRole("progressbar", { name: "Loading bibliometrics" })).toHaveCount(0);
    await clean(page, view);
    expect(await unreached(page), view).toEqual([]);
  }
});

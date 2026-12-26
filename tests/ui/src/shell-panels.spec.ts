import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { seedFilesProject } from "./files-parity.ts";
import { openApp, test } from "./library-app.ts";

/** Hiding a panel only hides it: what was written, chosen or scrolled in it is there when it shows again. */
test.use({ agent: { version: 1, steps: [] } });

const dock = (page: Page) => page.locator(".dock");
const hideAndShow = async (page: Page, panel: Locator, keys: string) => {
  await page.keyboard.press(keys);
  await expect(panel).toBeHidden();
  await page.keyboard.press(keys);
  await expect(panel).toBeVisible();
};
const agentTab = (page: Page) => dock(page).getByRole("tab", { name: /^Agent/ });

/** Scrolls the longest list of a panel to the middle; undefined when nothing in it scrolls. */
const scrollMiddle = (panel: Locator) =>
  panel.evaluate((root) => {
    const all = [root, ...root.querySelectorAll<HTMLElement>("*")].filter(
      (node) => node.scrollHeight > node.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(node).overflowY) && node.clientHeight > 0,
    );
    const longest = all.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (longest === undefined) return undefined;
    longest.dataset.scrolled = "yes";
    longest.scrollTop = Math.round((longest.scrollHeight - longest.clientHeight) / 2);
    return longest.scrollTop;
  });
const scrolled = (panel: Locator) => panel.evaluate((root) => (root.matches("[data-scrolled]") ? root : root.querySelector("[data-scrolled]"))?.scrollTop);

const PLACES = [
  { name: "library", route: "#/library" },
  { name: "keywords", route: "#/library/keywords" },
  { name: "files", route: "#/files" },
  { name: "notes", route: "#/notes" },
  { name: "claims", route: "#/ledger" },
  { name: "notebook", route: "#/notebook" },
] as const;

for (const place of PLACES)
  test(`${place.name}: a message half written in the dock is kept, by the key and by the icons of the hidden dock`, async ({ page, app }) => {
    await seedFilesProject(app);
    await openApp(page, app, place.route);
    if (place.name === "files") await page.getByRole("treeitem").filter({ hasText: /\.(md|tex|py|csv)$/ }).first().click();
    await agentTab(page).click();
    const box = dock(page).getByRole("textbox").filter({ visible: true }).first();
    await box.fill("Half a question");
    await hideAndShow(page, dock(page), "Control+j");
    await expect(box).toHaveValue("Half a question");
    // The hidden dock opens on another tab, and the message is still in its own.
    await page.keyboard.press("Control+j");
    await page.getByRole("complementary", { name: "Dock, collapsed" }).getByRole("button", { name: /^Open the (?!Agent)/ }).first().click();
    await expect(agentTab(page)).toHaveAttribute("aria-selected", "false");
    await agentTab(page).click();
    await expect(box).toHaveValue("Half a question");
  });

test("library: the scroll place of the details is kept, and a comment of a claim half written", async ({ page, app }) => {
  await app.call("ledger.claim.save", { text: "The joint holds under a variable load." });
  await page.setViewportSize({ width: 1280, height: 560 });
  await openApp(page, app);
  await page.locator("main [role=grid] tbody tr").first().click();
  await dock(page).getByRole("tab", { name: "Details" }).click();
  await expect(dock(page).getByRole("heading", { level: 2 }).first()).toBeVisible();
  // Every folded section open: more than the dock can show.
  for (const summary of await dock(page).locator("details:not([open]) > summary").all()) if (await summary.isVisible()) await summary.click();
  await expect.poll(() => scrollMiddle(dock(page))).toBeGreaterThan(40);
  const place = await scrolled(dock(page));
  await hideAndShow(page, dock(page), "Control+j");
  expect(await scrolled(dock(page))).toBe(place);

  await page.evaluate(() => { location.hash = "#/ledger"; });
  await page.locator("main").getByText("The joint holds under a variable load.").first().click();
  const comment = dock(page).getByRole("textbox", { name: "Comment on this claim" });
  await dock(page).locator("summary", { hasText: "Comments" }).click();
  await comment.fill("A comment not sent yet");
  await hideAndShow(page, dock(page), "Control+j");
  await expect(comment).toHaveValue("A comment not sent yet");
});

test("the side panel keeps its scroll place and its filter, and takes no room while hidden", async ({ page, app }) => {
  for (let i = 10; i < 70; i++) writeFileSync(join(app.fixture.projectDir, `run-${i} with a long name that the narrow panel would have to break.md`), "");
  await page.setViewportSize({ width: 1280, height: 560 });
  await openApp(page, app, "#/files");
  const side = page.locator(".sidepanel");
  await expect(side.getByRole("treeitem", { name: /run-12/ })).toBeAttached();
  await expect.poll(() => scrollMiddle(side)).toBeGreaterThan(200);
  const place = await scrolled(side);
  await hideAndShow(page, side, "Control+b");
  expect(await scrolled(side)).toBe(place);
  // A hidden panel takes no room and makes nothing scroll sideways.
  await page.keyboard.press("Control+b");
  expect(await page.locator("main").evaluate((node) => node.getBoundingClientRect().left)).toBeLessThan(80);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press("Control+j");
  expect(await page.locator("main").evaluate((node) => innerWidth - node.getBoundingClientRect().right)).toBeLessThan(60);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await openApp(page, app, "#/settings/appearance");
  await page.keyboard.press("Control+b");
  const filter = page.locator(".sidepanel").getByRole("searchbox");
  if (!(await filter.isVisible())) await page.keyboard.press("Control+b");
  await filter.fill("mem");
  await hideAndShow(page, page.locator(".sidepanel"), "Control+b");
  await expect(filter).toHaveValue("mem");
});

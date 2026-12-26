import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { importBibliography } from "./bibliography-seed.ts";
import { seedKeywordMapParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";

// The vocabulary map (vocabulary-map.html): keywords linked by the references they share, with the themes as squares.
// Its controls are in Filters; what is behind a keyword, a theme or a line is in Details.
const ROUTE = "#/library/vocabulary-map";
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const figure = (page: Page) => page.getByRole("figure", { name: /^Vocabulary map:/ });
const nodes = (page: Page) => figure(page).locator(".gc-node:not(.gc-hub)");
const hubs = (page: Page) => figure(page).locator(".gc-hub");
const circle = (page: Page, name: string) => nodes(page).filter({ hasText: name }).locator("circle");
const title = (page: Page, name: string) => dock(page).getByRole("heading", { level: 2, name, exact: true });
const filters = (page: Page) => page.locator("#km-filter-panel");
const openFilters = async (page: Page) => {
  if (!(await filters(page).isVisible())) await page.locator("#km-filter").click();
  await expect(filters(page)).toBeVisible();
};
const scope = async (page: Page, name: RegExp) => {
  await page.locator("#kt-scope-button").click();
  await page.getByRole("menuitemradio", { name }).click();
};
/** The keyboard group is visually hidden: a person reaches a button with the keys, so the journey does too. */
const choose = async (page: Page, button: Locator) => {
  await button.focus();
  await page.keyboard.press("Enter");
};

test("Vocabulary map: scope, the least references shared, themes shown and hidden, zoom and expand", async ({ page, app }) => {
  await seedKeywordMapParity(app, { select: true });
  await openApp(page, app, "#/library/keywords");
  await page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: "Vocabulary map" }).click();
  await expect(page).toHaveURL(new RegExp(`${ROUTE}$`));
  await scope(page, /^All libraries/);
  await expect(hubs(page).first()).toBeVisible();

  await openFilters(page);
  await page.getByRole("switch", { name: "Show themes" }).click();
  await expect(hubs(page)).toHaveCount(0);
  // One node for each preferred term, never one for each of its variants.
  await expect(nodes(page)).toHaveCount(7);
  const labels = await nodes(page).locator("text").allTextContents();
  expect(labels).toContain("cohesive zone model");
  for (const variant of ["CZM", "cohesive zone modelling", "czm"]) expect(labels).not.toContain(variant);

  await page.locator("#minco").fill("6");
  await expect(page.locator("#minco-val")).toHaveText("6");
  await expect(nodes(page).filter({ hasText: "S–N curve" })).toHaveCount(0);
  await page.locator("#minco").fill("3");
  await expect(nodes(page)).toHaveCount(7);
  await filters(page).getByLabel(/^Joints/).uncheck();
  await expect(nodes(page)).toHaveCount(6);
  await filters(page).getByLabel(/^Joints/).check();
  await expect(nodes(page)).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(filters(page)).toBeHidden();

  await scope(page, /^This project/);
  await expect(nodes(page)).toHaveCount(5);

  await page.locator("#km-zoom-in").click();
  await expect(page.locator("#km-zoom-pct")).toHaveText("125%");
  await page.locator("#km-fit").click();
  await expect(page.locator("#km-zoom-pct")).toHaveText("100%");
  await page.locator("#km-max").click();
  await expect(page.locator(".workbench")).toHaveClass(/is-chart-max/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".workbench")).not.toHaveClass(/is-chart-max/);
});

test("Vocabulary map: a keyword, a theme and a line open what is behind them, with the mouse and with the keys", async ({ page, app }) => {
  await seedKeywordMapParity(app);
  await openApp(page, app, ROUTE);
  await circle(page, "S–N curve").click();
  await expect(title(page, "S–N curve")).toBeVisible();
  // A label does what its circle does, and so does a keyword that appears together with this one.
  await dock(page).locator("details", { hasText: "Appears together with" }).getByRole("button", { name: /fatigue life prediction/ }).click();
  await expect(title(page, "fatigue life prediction")).toBeVisible();
  await expect(nodes(page).filter({ hasText: "fatigue life prediction" })).toHaveClass(/is-sel/);
  await nodes(page).filter({ hasText: "cohesive zone model" }).locator("text").click();
  await expect(title(page, "cohesive zone model")).toBeVisible();

  const links = page.locator("#km-links");
  await choose(page, links.getByRole("button", { name: /^Theme: Modelling/ }));
  await expect(title(page, "Modelling")).toBeVisible();
  await expect(dock(page).getByRole("link", { name: "Open theme" })).toHaveAttribute("href", /^#\/library\/theme\//);
  await choose(page, links.getByRole("button", { name: "Connection: adhesive joint is a keyword of the theme Joints" }));
  await expect(dock(page)).toContainText("The theme includes this keyword.");
  await choose(page, links.getByRole("button", { name: "Connection: Cohesive zone models is under the theme Modelling" }));
  await expect(dock(page)).toContainText("One theme is part of the other.");

  // A line between two keywords lists the references that have both; a title opens the reference.
  await choose(page, links.getByRole("button", { name: /^Connection: .+ and .+, \d+ shared references$/ }).first());
  await expect(dock(page)).toContainText(/\d+ references have both/);
  await dock(page).locator(".kt-doc").first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();

  const buttons = links.getByRole("button");
  await buttons.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(buttons.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(buttons.last()).toBeFocused();
  await page.keyboard.press("Escape");
  // The dock returns to what it showed before the line.
  await expect(dock(page).getByRole("region", { name: / and / })).toHaveCount(0);
});

test("Vocabulary map: a keyword goes to its row in Keywords, and the picture is saved as SVG", async ({ page, app }) => {
  await seedKeywordMapParity(app);
  await openApp(page, app, ROUTE);
  await page.locator("#km-more").click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Export as SVG" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.svg$/);
  await circle(page, "cohesive zone model").click();
  await dock(page).getByRole("button", { name: "More about this keyword" }).click();
  await page.getByRole("menuitem", { name: "Show in Keywords" }).click();
  await expect(page).toHaveURL(/#\/library\/keywords$/);
  await expect(title(page, "cohesive zone model")).toBeVisible();
  await expect(page.locator('#keyword-rows tr[aria-selected="true"]')).toContainText("cohesive zone model");
});

test("Vocabulary map: it is saved as a map the person edits, and that map opens", async ({ page, app }) => {
  await seedKeywordMapParity(app);
  await openApp(page, app, ROUTE);
  const drawn = await nodes(page).count();
  await page.locator("#km-more").click();
  await page.getByRole("menuitem", { name: "Save as a map you can edit…" }).click();
  const dialog = page.getByRole("dialog", { name: "Save as a map you can edit" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Our words");
  await dialog.getByRole("button", { name: "Save map" }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator("#vt-say").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Our words" })).toBeVisible();
  await expect.poll(() => page.locator(".react-flow__node").count()).toBeGreaterThanOrEqual(drawn);
  await expect(page.locator(".react-flow__node").filter({ hasText: "cohesive zone model" }).first()).toBeVisible();
});

test("Vocabulary map: a library with more than the map can draw says what is left out, and the details still count it", async ({ page, app }) => {
  test.setTimeout(240_000);
  // 60 works of 9 keywords out of 70: far more pairs than the 600 lines that are drawn.
  const word = (n: number) => `subject ${String(n % 70).padStart(2, "0")}`;
  let last = 7;
  const next = () => (last = (last * 48271) % 2147483647);
  const works = Array.from({ length: 60 }, () => [...new Set(Array.from({ length: 9 }, () => word(next())))]);
  writeFileSync(join(app.fixture.projectDir, "large.bib"), works.map((keywords, i) => `@article{large-${i},\n  title={Large map ${i}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/large.${i}},\n  keywords={${keywords.join(", ")}}\n}`).join("\n\n"));
  await importBibliography(app, "large.bib", "thesis");
  const pairs = new Map<string, number>();
  for (const keywords of works)
    for (const a of keywords) for (const b of keywords) if (a < b) pairs.set(`${a}|${b}`, (pairs.get(`${a}|${b}`) ?? 0) + 1);
  expect(pairs.size).toBeGreaterThan(700);

  await openApp(page, app, ROUTE);
  await scope(page, /^Thesis/);
  const left = page.locator("#km-left");
  await openFilters(page);
  const started = Date.now();
  await page.locator("#minco").fill("1");
  await expect(left).toContainText("Too large to draw whole.");
  // It is drawn in a moment, not after a freeze; the margin is for a busy machine.
  expect(Date.now() - started).toBeLessThan(15_000);
  await expect(left).toContainText("Raise the number in Filters, or hide a theme.");
  const denominator = page.locator("#km-denom");
  await expect(denominator).toContainText("600 links");
  const said = (await left.textContent()) ?? "";
  const links = Number(/([\d,]+) (?:weakest )?links?/.exec(said)?.[1]?.replace(",", ""));
  // Every link is drawn or counted as left out (the library also has the keywords it came with).
  expect(600 + links).toBeGreaterThanOrEqual(pairs.size);
  if (process.env.PARITY_SHOTS !== undefined) await page.screenshot({ path: `${process.env.PARITY_SHOTS}/map-large-app-${test.info().project.name}.png` });

  // The details of a keyword count its links with every other, drawn or not.
  const near = new Map<string, number>();
  for (const pair of pairs.keys()) {
    const [a = "", b = ""] = pair.split("|");
    for (const end of [a, b]) near.set(end, (near.get(end) ?? 0) + 1);
  }
  const name = (await dock(page).getByRole("heading", { level: 2 }).first().textContent()) ?? "";
  await expect(dock(page).getByText(`5 of ${near.get(name)}`, { exact: true })).toBeVisible();

  // Fewer and stronger links fit, and then there is nothing to say.
  await page.locator("#minco").fill("4");
  await expect(left).toHaveCount(0);
});

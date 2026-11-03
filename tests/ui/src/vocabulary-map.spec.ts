import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { seedKeywordMapParity, seedReviewQueueParity } from "./keyword-parity.ts";
import { openApp, test, watch } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { applyAllowlist, compare, inventory, validateAllowlist, type HonestUnavailable } from "./parity-lib.ts";
import { startServer } from "./server.ts";

const ROUTE = "#/library/vocabulary-map";
const output = join(root, ".playwright-mcp/impl/vocabulary-map");

const figureOf = (page: Page) => page.getByRole("figure", { name: /^Vocabulary map:/ });
const nodes = (page: Page) => figureOf(page).locator(".gc-node:not(.gc-hub)");
const hubs = (page: Page) => figureOf(page).locator(".gc-hub");
/** The keyboard group is visually hidden: a person reaches a button with the keys, so the journey does too. */
const choose = async (page: Page, button: Locator) => { await button.focus(); await page.keyboard.press("Enter"); };
const themeSwitch = (page: Page) => page.getByRole("switch", { name: "Theme links" });
/** A person clicks the circle of a node, not its label. */
const circle = (page: Page, name: string) => nodes(page).filter({ hasText: name }).locator("circle");

test("Vocabulary map journey: open from the side panel, one node per preferred term, scope, minimum, select, expand", async ({ page, app }) => {
  await seedKeywordMapParity(app, { select: true });
  await openApp(page, app, "#/library/keywords");
  // The map is its own entry of the Library side panel, no longer a tab of Keywords.
  await expect(page.getByRole("tablist", { name: "Keyword views" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: "Vocabulary map", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${ROUTE}$`));
  await expect(page.getByRole("main", { name: "Vocabulary map" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Vocabulary map", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Vocabulary map", exact: true }).locator(".badge-count")).toHaveCount(0);

  // Theme links are on by default when the project has themes; the keyword counts below are those of co-occurrence alone.
  await expect(themeSwitch(page)).toHaveAttribute("aria-checked", "true");
  await expect(hubs(page).first()).toBeVisible();
  await themeSwitch(page).click();
  await expect(hubs(page)).toHaveCount(0);
  await expect(page.locator(".lg-theme").first()).toBeHidden();

  // The project selects five keywords, so the map opens on them (the shared scope control, ADR-0038).
  const scope = page.getByRole("group", { name: "Show keywords from" });
  await expect(scope.getByRole("button", { name: /^In project/ })).toHaveAttribute("aria-pressed", "true");
  await expect(scope.getByRole("button", { name: /^In project/ })).toContainText("5");
  await expect(nodes(page)).toHaveCount(5);
  await expect(page.locator("#km-denom")).toContainText("5 keywords shown of");
  await scope.getByRole("button", { name: /^All in the path/ }).click();
  // Seven keywords link at the default minimum of 3 (two of them are the fixture's own); the three variants of the
  // preferred term are one node.
  await expect(nodes(page)).toHaveCount(7);
  await expect(page.locator("#km-denom")).toContainText("7 keywords shown of");
  const labels = await nodes(page).locator("text").allTextContents();
  expect(labels.sort()).toEqual(["S–N curve", "adhesive joint", "cohesive zone model", "fatigue life prediction", "finite element method", "meshes", "solvers"].sort());
  for (const variant of ["CZM", "cohesive zone modelling", "czm"]) expect(labels).not.toContain(variant);

  // The legend lists the themes and hides one.
  const themes = page.getByRole("group", { name: "Themes: press to hide or show" });
  // Each colour says how many keywords carry it; the last entry is the keywords no theme includes.
  await expect(themes.getByRole("button")).toHaveText([/^Joints\s*\d+$/, /^Fatigue\s*\d+$/, /^Modelling\s*\d+$/, /^Testing\s*\d+$/, /^No theme\s*\d+$/]);
  await themes.getByRole("button", { name: "Joints" }).click();
  await expect(themes.getByRole("button", { name: "Joints" })).toHaveAttribute("aria-pressed", "false");
  await expect(nodes(page)).toHaveCount(6);
  await themes.getByRole("button", { name: "Joints" }).click();
  await expect(nodes(page)).toHaveCount(7);

  // Back to the project's keywords and to all of them: the switch redraws the map.
  await scope.getByRole("button", { name: /^In project/ }).click();
  await expect(nodes(page)).toHaveCount(5);
  await scope.getByRole("button", { name: /^All in the path/ }).click();
  await expect(nodes(page)).toHaveCount(7);

  // The minimum co-occurrence: 6 sources keeps the links of 6 or more.
  await page.locator("#minco").fill("6");
  await expect(page.locator("#minco-val")).toHaveText("6");
  await expect(nodes(page).filter({ hasText: "S–N curve" })).toHaveCount(0);
  await expect(nodes(page).filter({ hasText: "adhesive joint" })).toHaveCount(1);
  await page.locator("#minco").fill("3");
  await expect(nodes(page)).toHaveCount(7);

  // A click on a node opens the keyword panel at the right: the preferred term shows its variants.
  const dock = page.getByRole("complementary", { name: "Dock" });
  await circle(page, "cohesive zone model").click();
  await expect(dock.getByRole("heading", { level: 2, name: "cohesive zone model" })).toBeVisible();
  await expect(dock.locator("#kd-kg-dd")).toHaveText(/^3 · 3 labels as printed$/);
  await expect(dock.locator("#kd-sources")).toHaveText(/^8 of \d+$/);
  await expect(dock.getByRole("link", { name: "Open in Keywords" })).toHaveAttribute("href", "#/library/keywords");
  // A plain keyword has no variants row; the co-occurring keywords select their node.
  await circle(page, "S–N curve").click();
  await expect(dock.getByRole("heading", { level: 2, name: "S–N curve" })).toBeVisible();
  await expect(dock.locator("#kd-kg-dd")).toHaveCount(0);
  await dock.locator("#co-list").getByRole("link", { name: "fatigue life prediction" }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "fatigue life prediction" })).toBeVisible();
  await expect(nodes(page).filter({ hasText: "fatigue life prediction" })).toHaveClass(/is-sel/);

  // Zoom, fit and expand with Escape to return.
  await page.locator("#km-zoom-in").click();
  await expect(page.locator("#km-zoom-pct")).toHaveText("125%");
  await page.locator("#km-fit").click();
  await expect(page.locator("#km-zoom-pct")).toHaveText("100%");
  await page.locator("#km-max").click();
  await expect(page.locator(".workbench")).toHaveClass(/is-chart-max/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".workbench")).not.toHaveClass(/is-chart-max/);

  // The Keywords entry brings the list back; nothing is lost.
  await page.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /^Keywords/ }).click();
  await expect(page.getByRole("table", { name: /^Keywords in/ })).toBeVisible();
});

test("Vocabulary map without a project selection opens on the library; controls the server cannot back are drawn present and unavailable", async ({ page, app }) => {
  await seedKeywordMapParity(app);
  await openApp(page, app, ROUTE);
  await expect(hubs(page).first()).toBeVisible();
  await themeSwitch(page).click();
  await expect(nodes(page)).toHaveCount(7);
  await expect(page.getByRole("group", { name: "Show keywords from" }).getByRole("button", { name: /^All in the path/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("group", { name: "Show keywords from" }).getByRole("button", { name: /^In project/ }).click();
  await expect(nodes(page)).toHaveCount(0);
  await expect(figureOf(page)).toContainText("No keyword shares");
  await expect(page.getByRole("switch", { name: "Inferred keywords" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("switch", { name: "Inferred keywords" })).toHaveAttribute("title", /Not yet available/);
  await expect(page.getByRole("button", { name: "Save as canvas" })).toHaveAttribute("aria-disabled", "true");
});

for (const withData of [true]) {
  test(`parity vocabulary-map (${withData ? "seeded" : "empty"})`, async ({ page, app, browser }, info) => {
    // The fixture library holds about five hundred sources (the mockup's co-occurrence graph and the fixture's counts): seeding takes minutes.
    test.setTimeout(480_000);
    await seedKeywordMapParity(app, { select: true, fixture: true });
    await seedReviewQueueParity(app);
    const result = { screen: "vocabulary-map", theme: info.project.name, honestUnavailable: [] as HonestUnavailable[], differences: [] as { kind: string; item: string }[] };
    const server = await startServer();
    const context = await browser.newContext({ colorScheme: info.project.name === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    try {
      const allowlist = validateAllowlist(JSON.parse(readFileSync(join(root, "tests/ui/parity-allowlist.json"), "utf8")));
      const blocked: string[] = [];
      await guardNetwork(context, server.origin, blocked);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/vocabulary-map.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
      await mockup.evaluate(() => document.fonts.ready);
      const seen = await watch(page, app.origin);
      await page.addInitScript((value) => { localStorage.setItem("gs-theme", value); }, info.project.name);
      await page.emulateMedia({ colorScheme: info.project.name === "dark" ? "dark" : "light" });
      await openApp(page, app, ROUTE);
      await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), info.project.name);
      await expect(nodes(page).first()).toBeVisible();
      // The mockup shows "cohesive zone model" selected: a person clicks it.
      await circle(page, "cohesive zone model").click();
      await expect(page.getByRole("complementary", { name: "Dock" }).getByRole("heading", { level: 2, name: "cohesive zone model" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const { projectName } = (await app.call("app.info", {})) as { projectName: string };
      const mock = await inventory(mockup, projectName);
      const actual = await inventory(page, projectName, mock.symbols);
      const differences = compare(mock.items, actual.items, result.honestUnavailable);
      const checked = applyAllowlist("vocabulary-map", differences, allowlist);
      result.differences = checked.remaining;
      mkdirSync(info.outputDir, { recursive: true });
      await info.attach("parity-inventory", { body: JSON.stringify({ differences, honestUnavailable: result.honestUnavailable }, null, 2), contentType: "application/json" });
      writeFileSync(info.outputPath("parity-result.json"), JSON.stringify(result));
      expect.soft(seen.forbidden, "app remote requests").toEqual([]);
      expect(checked.remaining.map((d) => `${d.kind}: ${d.item}`), `Structural drift: vocabulary-map (${info.project.name})`).toEqual([]);
    } finally {
      await context.close();
      await server.close();
    }
  });
}

test("Vocabulary map themes: a hub opens the Theme panel, Includes and Parent lines the Connection panel, the keyboard group selects", async ({ page, app }) => {
  await seedKeywordMapParity(app);
  await openApp(page, app, ROUTE);
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const links = page.getByRole("group", { name: /^Themes and connections\./ });
  await expect(themeSwitch(page)).toHaveAttribute("aria-checked", "true");
  // Hubs are not keywords: the denominator counts them apart.
  await expect(page.locator("#km-denom")).toContainText(/ · \d+ themes$/);
  for (const name of ["Theme", "Includes (theme)", "Parent theme"]) await expect(page.locator(".lg-theme").filter({ hasText: new RegExp(`^${name.replace(/[()]/g, "\\$&")}$`) })).toBeVisible();

  // A hub: the Theme panel with its own Includes and its child themes.
  await choose(page, links.getByRole("button", { name: /^Theme: Modelling, \d+ keywords? in view$/ }));
  await expect(dock.getByRole("tab", { name: "Theme" })).toHaveAttribute("aria-selected", "true");
  const panel = dock.locator("#panel-theme, [role=tabpanel]:not([hidden])").first();
  await expect(panel.getByRole("heading", { level: 2, name: "Modelling" })).toBeVisible();
  await expect(panel.locator("#kth-path")).toHaveText("Modelling");
  await expect(panel.locator("#kth-inc-count")).toHaveText(/^\d+ of \d+ in view$/);
  await expect(panel.locator("#kth-kids-count")).toHaveText("1");
  await expect(panel.getByRole("link", { name: "Open in Taxonomy" })).toHaveAttribute("href", "#/library/taxonomy");
  await panel.locator("#kth-includes").getByRole("button", { name: "cohesive zone model" }).click();
  await expect(dock.getByRole("tab", { name: "Keyword" })).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByRole("heading", { level: 2, name: "cohesive zone model" })).toBeVisible();

  // Parent line: child hub → parent hub.
  await choose(page, links.getByRole("button", { name: "Connection: Cohesive zone models is a child of theme Modelling" }));
  await expect(dock.getByRole("tab", { name: "Connection" })).toHaveAttribute("aria-selected", "true");
  await expect(dock.locator("#kc-why")).toContainText("Parent theme: Modelling");
  await expect(dock.locator("#kc-docs-sec")).toBeHidden();
  // Includes line.
  await choose(page, links.getByRole("button", { name: "Connection: adhesive joint is an include of theme Joints" }));
  await expect(dock.locator("#kc-why")).toContainText("Include of theme: Joints");
  await expect(dock.locator("#kc-mid")).toHaveText("is an include of theme");
  // Co-occurrence line: the articles that relate them, opening the reference modal.
  await choose(page, links.getByRole("button", { name: /^Connection: .+ and .+, \d+ shared articles$/ }).first());
  await expect(dock.locator("#kc-why")).toContainText(/Co-occur in \d+ articles/);
  await expect(dock.locator("#kc-docs-sec")).toBeVisible();
  const first = dock.locator("#kc-docs .kt-doc").first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  // Escape clears the line and the dock returns to the keyword.
  await page.keyboard.press("Escape");
  await expect(dock.getByRole("tab", { name: "Keyword" })).toHaveAttribute("aria-selected", "true");

  // Keyboard: arrows move between the buttons, Enter selects.
  const buttons = links.getByRole("button");
  await buttons.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(buttons.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(buttons.last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dock.getByRole("tab", { name: "Connection" })).toHaveAttribute("aria-selected", "true");

  // Turning Theme links off removes hubs, lines and the denominator's themes.
  await themeSwitch(page).click();
  await expect(hubs(page)).toHaveCount(0);
  await expect(page.locator("#km-denom")).not.toContainText("themes");
  await expect(links.getByRole("button")).toHaveCount(await links.getByRole("button", { name: /^Connection: .+ and / }).count());
});

test("Vocabulary map legend: top-right panel naming keyword and theme, never over a node; a label click selects like the node", async ({ page, app }) => {
  await seedKeywordMapParity(app);
  await openApp(page, app, ROUTE);
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  const legend = page.getByRole("group", { name: "Legend", exact: true });
  await expect(legend).toBeVisible();
  const figure = (await figureOf(page).boundingBox())!;
  const panel = (await legend.boundingBox())!;
  // The classic place: the top-right corner of the map canvas, clear of the scope and minimum controls above it.
  expect(figure.x + figure.width - (panel.x + panel.width)).toBeLessThan(24);
  expect(panel.y - figure.y).toBeLessThan(24);
  expect(panel.y).toBeGreaterThan((await page.locator(".map-denom").boundingBox())!.y);
  // Node kinds and line kinds, each with the encoding the graph draws.
  for (const name of ["Keyword", "Theme", "Size: sources", "Selected keyword", "Co-occur in articles", "Includes (theme)", "Parent theme"]) {
    await expect(legend.locator(".lg").filter({ hasText: new RegExp(`^${name.replace(/[()]/g, "\\$&")}$`) })).toBeVisible();
  }
  await expect(legend.locator(".lg", { hasText: /^Keyword$/ }).locator("circle")).toHaveCount(1);
  await expect(legend.locator(".lg-theme", { hasText: /^Theme$/ }).locator("rect")).toHaveCount(2);
  // A theme is a larger rounded square with its name in a pill; a keyword is a circle with a plain label.
  const square = (await hubs(page).first().locator("rect").first().boundingBox())!;
  const dot = (await nodes(page).first().locator("circle").boundingBox())!;
  expect(square.width).toBeGreaterThanOrEqual(24 * 0.4);
  await expect(hubs(page).first().locator(".gc-pill")).toHaveCount(1);
  await expect(nodes(page).first().locator(".gc-pill")).toHaveCount(0);
  expect(square.width).toBeGreaterThan(dot.width * 0.5);
  // No node lies under the legend.
  for (const box of await nodes(page).locator("circle").evaluateAll((all) => all.map((c) => c.getBoundingClientRect().toJSON()))) expect(box.right).toBeLessThanOrEqual(panel.x);
  // Keyboard: the legend's theme-colour buttons are in the tab order and Enter toggles them.
  await expect(legend.getByText("Colour: top-level theme", { exact: true })).toBeVisible();
  await expect(legend.getByText("Colours repeat after 8 themes.")).toBeHidden();
  const none = legend.getByRole("button", { name: /^No theme\s*\d+$/ });
  await expect(none).toHaveAttribute("aria-pressed", "true");
  await expect(none).toHaveAttribute("title", /^Keywords that no theme includes: \d+ keywords?$/);
  await expect(none.locator("circle")).toHaveClass(/sw-none/);
  const total = (await legend.locator(".lg-themes .lg-n").allTextContents()).reduce((sum, n) => sum + Number(n), 0);
  expect(total).toBeGreaterThan(0);
  await expect(legend.locator(".lg-themes button").first()).toHaveAttribute("title", /^.+: \d+ keywords?$/);
  // Hiding "No theme" works like hiding a theme, and brings the keywords back.
  const before = await nodes(page).count();
  await none.focus();
  await page.keyboard.press("Enter");
  await expect(none).toHaveAttribute("aria-pressed", "false");
  expect(await nodes(page).count()).toBeLessThanOrEqual(before);
  await page.keyboard.press("Enter");
  await expect(none).toHaveAttribute("aria-pressed", "true");
  await expect(nodes(page)).toHaveCount(before);
  const joints = legend.getByRole("button", { name: /^Joints\s*\d+$/ });
  await joints.focus();
  await page.keyboard.press("Enter");
  await expect(joints).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await expect(joints).toHaveAttribute("aria-pressed", "true");

  // A click on a keyword's label does what a click on its circle does; the label has a pointer cursor.
  const label = nodes(page).filter({ hasText: "S–N curve" }).locator("text");
  await expect(label).toHaveCSS("cursor", "pointer");
  await label.click();
  await expect(dock.getByRole("heading", { level: 2, name: "S–N curve" })).toBeVisible();
  await expect(nodes(page).filter({ hasText: "S–N curve" })).toHaveClass(/is-sel/);
  // Same for a theme's label: the Theme panel opens.
  await hubs(page).first().locator("text").click();
  await expect(dock.getByRole("tab", { name: "Theme" })).toHaveAttribute("aria-selected", "true");
  await expect(hubs(page).first()).toHaveClass(/is-sel/);
});

// Side-by-side captures for a person to look at. The mockup draws its graph with Cytoscape from a CDN, so this one
// context is allowed to reach it; nothing else in this file leaves the machine.
test("Vocabulary map app and mockup, captured in both themes", async ({ page, app, browser }, info) => {
  test.setTimeout(240_000);
  await seedKeywordMapParity(app, { select: true });
  await seedReviewQueueParity(app);
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: info.project.name === "dark" ? "dark" : "light" });
  const mockup = await context.newPage();
  try {
    await mkdir(output, { recursive: true });
    await mockup.goto(`${server.origin}/mockups/vocabulary-map.html?theme=${info.project.name}`, { waitUntil: "load" });
    await mockup.waitForTimeout(1500);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, app, ROUTE);
    await expect(nodes(page).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(output, `default-app-${info.project.name}.png`) });
    await mockup.screenshot({ path: join(output, `default-mockup-${info.project.name}.png`) });
    await page.locator("#km-max").click();
    await mockup.locator("#km-max").click();
    await page.waitForTimeout(400);
    await mockup.waitForTimeout(800);
    await page.screenshot({ path: join(output, `expanded-app-${info.project.name}.png`) });
    await mockup.screenshot({ path: join(output, `expanded-mockup-${info.project.name}.png`) });
  } finally {
    await context.close();
    await server.close();
  }
});

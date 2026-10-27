import { expect } from "@playwright/test";
import { recordRun } from "../../../packages/harness/dist/index.js";
import { openApp, seedDiscover, test, watch } from "./library-app.ts";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";

test("Discover DOI exclusions remain inspectable but cannot enter import", async ({ page, app, browser }, info) => {
  const run = seedDiscover(app, undefined, true);
  const seen = await watch(page, app.origin);
  await page.addInitScript(theme => localStorage.setItem("gs-theme", theme), info.project.name);
  await openApp(page, app, "#/discover");
  const bar = page.locator(".res-hidden");
  await expect(bar).toContainText("2 hidden, their DOI does not exist");
  const hidden = page.locator("tr.is-invalid");
  await expect(hidden).toHaveCount(2);
  await expect(hidden.first()).toBeHidden();
  const show = page.getByRole("button", { name: "Show", exact: true });
  await expect(show).toHaveAttribute("aria-pressed", "false");
  await show.click();
  await expect(page.getByRole("button", { name: "Hide", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(hidden.first()).toBeVisible();
  await expect(hidden.first()).toHaveClass("is-skipped is-invalid");
  await expect(hidden.first()).toContainText("2021 · J. Adhes. Sci. Technol. · OpenAlex · DOI 10.1000/not-registered");
  await expect(hidden.first()).toContainText("Not assessed");
  await expect(hidden.first()).toContainText("DOI not found");
  await expect(hidden.getByRole("button")).toHaveCount(0);
  const before = await page.locator("#rs-title").textContent();
  await hidden.first().click();
  await expect(page.locator("#rs-title")).toHaveText(before!);

  // Capture app and specification in the same viewport/theme, both expanded and unverified states.
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light", reducedMotion: "reduce" });
  try {
    const blocked: string[] = [];
    await guardNetwork(context, server.origin, blocked);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/discover.html?theme=${info.project.name}`);
    await mockup.locator("#show-hidden").click();
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("doi-hidden-app.png") });
    await mockup.screenshot({ path: info.outputPath("doi-hidden-mockup.png") });
    await page.getByRole("button", { name: "Hide", exact: true }).click();
    await expect(hidden.first()).toBeHidden();
    await expect(page.getByRole("button", { name: "Show", exact: true })).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(2).click();
    await expect(page.locator("#rs-doi-note")).toHaveText("The DOI registry did not answer: its DOI is not verified.");
    await expect(page.locator("#rs-doi-note")).toBeVisible();
    await mockup.locator("#show-hidden").click();
    await mockup.locator('tr[data-id="r2"]').click();
    await page.screenshot({ path: info.outputPath("doi-unverified-app.png") });
    await mockup.screenshot({ path: info.outputPath("doi-unverified-mockup.png") });
    expect(blocked).toEqual([]);
  } finally { await context.close(); await server.close(); }
  recordRun(app.fixture.projectDir, { ts: new Date(Date.now() + 1000).toISOString(), origin: "agent", queries: [], rejected: run.rejected!.slice(0, 1) });
  await page.reload();
  await expect(bar).toContainText("1 hidden, its DOI does not exist");
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
});

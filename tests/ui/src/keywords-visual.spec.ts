import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { seedKeywordParity } from "./keyword-parity.ts";
import { openApp, test } from "./library-app.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

// Capture the app and keywords.html at the same viewport, state by state, in both themes. The captures are
// for a person to look at (side by side); a successful capture is not a visual parity verdict.
const output = join(root, ".playwright-mcp/impl/keywords");

const steps: readonly (readonly [string, (page: Page) => Promise<void>])[] = [
  ["default", async () => {}],
  ["variants", async (page) => { await page.locator("#kt-show-variants").click(); }],
  ["multi-select", async (page) => { await page.locator("#keyword-rows tr[aria-selected]").nth(1).click({ modifiers: ["Control"] }); await expect(page.locator("#kd-multi")).toBeVisible(); }],
  ["make-term-editor", async (page) => { await page.locator("#bind-selection").click(); await expect(page.getByRole("dialog")).toBeVisible(); }],
  ["edit-term-editor", async (page) => { await page.locator("#kd-clear").click(); await page.locator("#edit-term").click(); await expect(page.getByRole("dialog")).toBeVisible(); }],
  ["new-keyword-duplicate", async (page) => {
    // "New keyword…" is an item of the toolbar's single "New" menu (L48), so open the menu first.
    await page.locator("#kt-new").click();
    await page.locator("#new-keyword").click();
    await page.locator("#keyword-name").fill("czm");
    await expect(page.locator("#keyword-check")).toContainText("Already exists");
  }],
  ["reference-modal", async (page) => { await page.locator(".kt-doc").first().click(); await expect(page.locator("#ref-modal-close")).toBeVisible(); }],
];

test("Keywords app and canonical mockup, state by state, in both themes", async ({ page, app, browser }, info) => {
  test.setTimeout(240_000);
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: info.project.name === "dark" ? "dark" : "light" });
  await guardNetwork(context, server.origin, []);
  const mockup = await context.newPage();
  try {
    await mkdir(output, { recursive: true });
    await seedKeywordParity(app);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockup.goto(`${server.origin}/mockups/keywords.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await openApp(page, app, "#/library/keywords");
    await expect(page.getByRole("table", { name: "Keywords in All libraries in the path", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "FEM", exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    for (const [name, step] of steps) {
      for (const [source, current] of [["app", page], ["mockup", mockup]] as const) {
        await step(current);
        await current.waitForTimeout(150);
        await current.screenshot({ path: join(output, `${name}-${source}-${info.project.name}.png`) });
        if (name.endsWith("editor") || name.includes("duplicate") || name.includes("modal")) await current.getByRole("button", { name: "Close", exact: true }).click();
      }
    }
  } finally {
    await context.close();
    await server.close();
  }
});

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, test } from "./library-app.ts";
import { seedLiteratureParity } from "./literature-parity.ts";
import { startServer } from "./server.ts";

// Capture both sources at the same viewport. These artifacts require human visual review;
// a successful capture alone is not a visual parity verdict.
test("Literature dashboard app and canonical mockup visual review artifacts", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, reducedMotion: "reduce" });
  const output = join(root, "tests/ui/test-results/literature-visual");
  try {
    await mkdir(output, { recursive: true });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.addInitScript(theme => localStorage.setItem("gs-theme", theme), info.project.name);
    await openApp(page, app, "#/library/bibliometrics");
    await expect(page.locator("#scope-note")).toContainText("selected works");
    await expect(page.locator("#network-note")).toContainText("works counted");
    await page.evaluate(() => document.fonts.ready);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library-bibliometrics.html?theme=${info.project.name}`);
    await mockup.evaluate(() => document.fonts.ready);
    for (const [source, current] of [["app", page], ["mockup", mockup]] as const) {
      for (const position of ["top", "production", "people", "subjects", "middle", "bottom"] as const) {
        await current.evaluate(position => {
          const scroller = document.querySelector(".dashboard-scroll") ?? document.querySelector(".work-area");
          if (!(scroller instanceof HTMLElement)) throw new Error("Dashboard scroll container unavailable");
          const sections: Record<string, string> = { production: "#production-section, #production-panel", people: "#people-section, .people-grid", subjects: "#subject-section, #keywords-panel" };
          const selector = sections[position];
          if (selector) {
            const heading = document.querySelector(selector);
            if (!(heading instanceof HTMLElement)) throw new Error(`Missing analysis group ${selector}`);
            scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
          } else {
            const maximum = scroller.scrollHeight - scroller.clientHeight;
            scroller.scrollTop = position === "top" ? 0 : position === "middle" ? maximum / 2 : maximum;
          }
        }, position);
        await current.screenshot({ path: join(output, `dashboard-${source}-${info.project.name}-${position}.png`) });
      }
    }
  } finally {
    await context.close();
    await server.close();
  }
});

test("Literature References app and canonical mockup visual review artifacts", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, reducedMotion: "reduce" });
  const output = join(root, "tests/ui/test-results/literature-visual");
  try {
    await mkdir(output, { recursive: true });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.addInitScript(theme => localStorage.setItem("gs-theme", theme), info.project.name);
    await openApp(page, app, "#/library");
    await expect(page.getByRole("grid", { name: "References in All libraries in the path" }).getByRole("row")).toHaveCount(19);
    await page.getByRole("grid", { name: "References in All libraries in the path" }).getByRole("row").nth(1).click();
    await expect(page.getByRole("region", { name: "Selected reference" })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library.html?theme=${info.project.name}`);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(output, `references-app-${info.project.name}.png`) });
    await mockup.screenshot({ path: join(output, `references-mockup-${info.project.name}.png`) });
  } finally {
    await context.close();
    await server.close();
  }
});

test("Library manager, Same work, and Folder import app and mockup visual review artifacts", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const output = join(root, "tests/ui/test-results/literature-visual");
  try {
    await mkdir(output, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(theme => localStorage.setItem("gs-theme", theme), info.project.name);
    await seedLiteratureParity(app);

    await openApp(page, app, "#/library/manage");
    const managerMockup = await context.newPage();
    await managerMockup.goto(`${server.origin}/mockups/library-manager.html?theme=${info.project.name}`);
    await page.screenshot({ path: join(output, `manager-app-${info.project.name}.png`) });
    await managerMockup.screenshot({ path: join(output, `manager-mockup-${info.project.name}.png`) });

    await openApp(page, app, "#/library/same-work");
    await page.getByRole("button", { name: /^Open / }).first().click();
    await expect(page.getByRole("region", { name: "Selected reference" })).toBeVisible();
    const sameWorkMockup = await context.newPage();
    await sameWorkMockup.goto(`${server.origin}/mockups/library-manager.html?theme=${info.project.name}`);
    await sameWorkMockup.getByRole("tab", { name: "Same work", exact: true }).click();
    await expect(sameWorkMockup.locator("#panel-same")).toBeVisible();
    await page.screenshot({ path: join(output, `same-work-app-${info.project.name}.png`) });
    await sameWorkMockup.screenshot({ path: join(output, `same-work-mockup-${info.project.name}.png`) });

  } finally {
    await context.close();
    await server.close();
  }
});

test("Folder import visual review captures active progress and completed review", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const output = join(root, "tests/ui/test-results/literature-visual");
  try {
    await seedLiteratureParity(app, { includeImport: true });
    await mkdir(output, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(theme => localStorage.setItem("gs-theme", theme), info.project.name);
    await openApp(page, app, "#/library/import");
    await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
    const preview = page.getByTestId("precount");
    await expect(preview).toContainText("52 PDFs");
    await expect(preview).toContainText("2 already in the library");
    await expect(preview).toContainText("4 other files are not PDFs");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(output, `folder-import-app-setup-seeded-${info.project.name}.png`) });

    await page.getByRole("button", { name: "Start import", exact: true }).click();
    const progress = page.getByRole("progressbar");
    const readProgress = () => progress.evaluate((element) => {
      const bar = element as HTMLProgressElement;
      const section = bar.closest("section");
      return {
        state: section?.querySelector(".stage-head .st")?.textContent?.trim() ?? "",
        value: bar.value,
        max: bar.max,
        fileCount: section?.querySelector('[data-testid="file-count"]')?.textContent?.trim() ?? "",
      };
    });
    await expect(progress).toBeVisible({ timeout: 60_000 });
    await expect.poll(async () => {
      const state = await readProgress();
      return state.state === "Running in the background" && state.max === 52 &&
        state.value > 0 && state.value < state.max && /^File \d+ of 52$/.test(state.fileCount);
    }, { timeout: 60_000 }).toBe(true);
    const atCapture = await readProgress();
    expect(atCapture.state).toBe("Running in the background");
    expect(atCapture.max).toBe(52);
    expect(atCapture.value).toBeGreaterThan(0);
    expect(atCapture.value).toBeLessThan(atCapture.max);
    expect(atCapture.fileCount).toMatch(/^File \d+ of 52$/);
    await info.attach("folder-import-progress-state.json", {
      body: JSON.stringify(atCapture, null, 2),
      contentType: "application/json",
    });
    await page.screenshot({ path: join(output, `folder-import-app-progress-running-${info.project.name}.png`) });
    const afterCapture = await readProgress();
    expect(afterCapture.state).toBe("Running in the background");
    expect(afterCapture.value).toBeLessThan(afterCapture.max);

    const review = page.getByRole("table", { name: "One row per file" });
    await expect(review).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId("summary")).toContainText("52 files");
    await expect(review.getByRole("row")).toHaveCount(53);
    await expect(page.getByRole("region", { name: "Progress" }).getByText("Done", { exact: true })).toBeVisible();
    await page.getByRole("heading", { name: "Review", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(output, `folder-import-app-review-complete-${info.project.name}.png`) });

    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/folder-import.html?theme=${info.project.name}`);
    await mockup.evaluate(() => document.fonts.ready);
    await mockup.screenshot({ path: join(output, `folder-import-mockup-${info.project.name}.png`) });
  } finally {
    await context.close();
    await server.close();
  }
});

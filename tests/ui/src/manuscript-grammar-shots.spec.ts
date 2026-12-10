import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { type GrammarParityState, openManuscriptParity, seedManuscriptParity } from "./manuscript-parity.ts";
import { guardNetwork } from "./network.ts";
import { openApp, test } from "./library-app.ts";
import { startServer } from "./server.ts";

/**
 * Evidence, not a gate: the app's manuscript beside the mockup's, in both themes (M8b). Runs only when `KQ_LTEX_SHOTS` names a folder
 * (`KQ_LTEX_SHOTS=/tmp/kq-ltex2 playwright test src/manuscript-grammar-shots.spec.ts`); it writes `app-*.png` and `mockup-*.png` there, which a
 * person (or the orchestrator) looks at side by side. The structural gate is `parity.spec.ts`.
 */
const out = process.env.KQ_LTEX_SHOTS;
test.skip(out === undefined, "KQ_LTEX_SHOTS is not set");

/** files-manuscript.html draws "5 changed" (3 modified, 2 new) in the status bar: a git project with that many changes (as parity.spec.ts does). */
function seedFilesChanges(dir: string): void {
  const notes = ["batch-notes.txt", "spectrum-notes.txt", "results-notes.txt"];
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
  for (const name of notes) writeFileSync(join(dir, name), "first\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  for (const name of notes) appendFileSync(join(dir, name), "second\n");
  for (const name of ["sn-curve.txt", "fractograph-notes.txt"]) writeFileSync(join(dir, name), "new\n");
}

async function mockupPage(page: Page, name: string, theme: string) {
  const server = await startServer();
  const context = await page.context().browser()!.newContext({ colorScheme: theme === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
  await guardNetwork(context, server.origin, []);
  const mockup = await context.newPage();
  await mockup.goto(`${server.origin}/mockups/${name}`.replace("#", `?theme=${theme}#`), { waitUntil: "networkidle" });
  await mockup.evaluate(() => document.fonts.ready);
  return { mockup, close: async () => { await context.close(); await server.close(); } };
}

const bar = (page: Page) => page.getByRole("contentinfo", { name: "Status bar" });
const barShot = (page: Page, path: string) => bar(page).screenshot({ path });

test("the manuscript with findings, the grammar menu, the status item, the tooltip: app and mockup", async ({ page, app }, info) => {
  const theme = info.project.name;
  mkdirSync(out!, { recursive: true });
  await seedManuscriptParity(app);
  await fakeLatexmk(app, "built");
  seedFilesChanges(app.fixture.projectDir);
  await openApp(page, app, "#/files");
  await openManuscriptParity(page, "proposals");
  await page.mouse.move(5, 5);
  await page.screenshot({ path: join(out!, `app-found-${theme}.png`) });
  await barShot(page, join(out!, `app-status-found-${theme}.png`));
  // The wave, close up.
  const wave = await page.locator(".monaco-editor .squiggly-warning").first().boundingBox();
  await page.screenshot({ path: join(out!, `app-squiggle-${theme}.png`), clip: { x: (wave?.x ?? 0) - 20, y: (wave?.y ?? 0) - 6, width: (wave?.width ?? 60) + 40, height: 32 } });
  // The tooltip.
  const squiggle = page.locator(".monaco-editor .squiggly-warning").first();
  const box = await squiggle.boundingBox();
  await page.mouse.move((box?.x ?? 0) + 8, (box?.y ?? 0) + 8);
  await page.getByRole("tooltip").waitFor();
  await page.waitForTimeout(400);
  const tip = await page.getByRole("tooltip").boundingBox();
  await page.screenshot({ path: join(out!, `app-tooltip-${theme}.png`), clip: { x: Math.max(0, (tip?.x ?? 0) - 60), y: Math.max(0, (tip?.y ?? 0) - 50), width: 520, height: (tip?.height ?? 80) + 80 } });
  await page.mouse.move(5, 5);
  // The menu.
  await page.mouse.click((box?.x ?? 0) + 8, (box?.y ?? 0) + 8, { button: "right" });
  const menu = page.getByRole("menu", { name: "Editor, grammar finding" });
  await menu.waitFor();
  await page.mouse.move(5, 5);
  await menu.screenshot({ path: join(out!, `app-menu-${theme}.png`) });
  await page.screenshot({ path: join(out!, `app-menu-page-${theme}.png`) });
  await page.keyboard.press("Escape");

  const m = await mockupPage(page, "files-manuscript.html#proposals", theme);
  await m.mockup.screenshot({ path: join(out!, `mockup-found-${theme}.png`) });
  await m.mockup.locator("footer.statusbar").screenshot({ path: join(out!, `mockup-status-found-${theme}.png`) });
  const drawn = await m.mockup.locator(".squiggle").first().boundingBox();
  await m.mockup.screenshot({ path: join(out!, `mockup-squiggle-${theme}.png`), clip: { x: (drawn?.x ?? 0) - 20, y: (drawn?.y ?? 0) - 6, width: (drawn?.width ?? 60) + 40, height: 32 } });
  await m.close();
  // files-manuscript.html draws the squiggle with a native title; the tooltip is drawn by the editor of manuscript.html (CodeMirror's lint tooltip).
  const t = await mockupPage(page, "manuscript.html", theme);
  const range = t.mockup.locator(".cm-lintRange-warning").first();
  await range.waitFor({ timeout: 15_000 });
  await range.hover();
  await t.mockup.locator(".cm-tooltip-lint").waitFor({ timeout: 10_000 });
  const lint = await t.mockup.locator(".cm-tooltip-lint").boundingBox();
  await t.mockup.screenshot({ path: join(out!, `mockup-tooltip-${theme}.png`), clip: { x: Math.max(0, (lint?.x ?? 0) - 60), y: Math.max(0, (lint?.y ?? 0) - 10), width: 520, height: (lint?.height ?? 80) + 90 } });
  await t.close();
  const c = await mockupPage(page, "context-menus.html", theme);
  await c.mockup.locator("article.cm-card", { has: c.mockup.locator("h2", { hasText: "on a grammar finding" }) }).screenshot({ path: join(out!, `mockup-menu-${theme}.png`) });
  await c.mockup.locator("article.cm-card", { has: c.mockup.locator("h2", { hasText: "on a grammar finding" }) }).locator(".cm-menu").screenshot({ path: join(out!, `mockup-menu-only-${theme}.png`) });
  await c.close();
  expect(true).toBe(true);
});

for (const state of ["clean", "checking", "not-installed", "stopped"] as const satisfies readonly GrammarParityState[]) {
  test(`the status item, ${state}: app and draft`, async ({ page, app }, info) => {
    const theme = info.project.name;
    mkdirSync(out!, { recursive: true });
    await seedManuscriptParity(app, state);
    await fakeLatexmk(app, "built");
    seedFilesChanges(app.fixture.projectDir);
    await openApp(page, app, "#/files");
    await openManuscriptParity(page, "proposals", state);
    await page.mouse.move(5, 5);
    await barShot(page, join(out!, `app-status-${state}-${theme}.png`));
    const m = await mockupPage(page, `files-manuscript-grammar.html#${state}`, theme);
    await m.mockup.locator("footer.statusbar").screenshot({ path: join(out!, `mockup-status-${state}-${theme}.png`) });
    await m.close();
  });
}

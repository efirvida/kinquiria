import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { openApp, seedDiscover, test } from "./library-app.ts";
import { startServer } from "./server.ts";

/** T15 screenshots of the Options popover and the destination menu, app and mockup side by side. Set T15_SHOTS to a directory to take them. */
const SHOTS = process.env.T15_SHOTS;
test("T15 shots: Options and the destination menu", async ({ page, app, browser }, info) => {
  test.skip(!SHOTS, "set T15_SHOTS");
  const theme = info.project.name;
  mkdirSync(SHOTS!, { recursive: true });
  seedDiscover(app, undefined, true);
  await openApp(page, app, "#/discover");
  await page.getByRole("button", { name: "Options", exact: true }).click();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(SHOTS!, `t15-options-app-${theme}.png`) });
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: /From sources/ }).click();
  await page.getByRole("button", { name: "change", exact: true }).click();
  await page.screenshot({ path: join(SHOTS!, `t15-destination-app-${theme}.png`) });
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: "reduce" });
  try {
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/discover.html?theme=${theme}#options`);
    await mockup.reload();
    await mockup.evaluate(() => document.fonts.ready);
    await mockup.screenshot({ path: join(SHOTS!, `t15-options-mockup-${theme}.png`) });
    await mockup.goto(`${server.origin}/mockups/discover.html?theme=${theme}#sources`);
    await mockup.reload();
    await mockup.getByRole("button", { name: "change", exact: true }).click();
    await mockup.screenshot({ path: join(SHOTS!, `t15-destination-mockup-${theme}.png`) });
  } finally {
    await context.close();
    await server.close();
  }
});

import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { place } from "./reader-app.ts";

/** Where the person is, as the agent hears of it (ADR-0014 decision 1): "this page" and "this cell" mean something to it. */
const looking = () => (globalThis as unknown as Record<symbol, () => unknown>)[Symbol.for("kinquiria.looking")]?.();

test("the agent hears of the page of the PDF and of the cells that are selected", async ({ page, app }) => {
  await openApp(page, app, place(app, "papers/okonkwo-2019.pdf"));
  await expect.poll(looking).toMatchObject({ part: "page 1 of the PDF" });
  const number = page.getByRole("textbox", { name: "Page number" });
  await number.fill("2");
  await number.press("Enter");
  await expect.poll(looking).toMatchObject({ part: "page 2 of the PDF" });

  await page.evaluate(() => { location.hash = "#/notebook"; });
  await expect.poll(looking).toMatchObject({ openFile: { path: app.fixture.notebook }, part: "the cell with index 0" });
  await page.locator(".cell").nth(1).click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Escape");
  await expect.poll(looking).toMatchObject({ part: "the cell with index 1" });
  await page.keyboard.press("Shift+ArrowUp");
  await expect.poll(looking).toMatchObject({ part: "the cells with index 0 to 1" });

  await page.evaluate(() => { location.hash = "#/library"; });
  await expect.poll(looking).toEqual({ workspace: app.fixture.projectDir, activeView: "library" });
});

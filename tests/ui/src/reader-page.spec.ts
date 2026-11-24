import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/** A link with `&page=N` (a grounded answer's "Open source N at the passage") opens the PDF at page N. */
const TINY = join(import.meta.dirname, "../fixtures/reader/okonkwo-2019.pdf");

test("reader: #/reader?path=…&page=2 opens the PDF at page 2, not page 1", async ({ page, app }) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  copyFileSync(TINY, join(app.fixture.projectDir, "papers", "okonkwo-2019.pdf"));
  await openApp(page, app, `#/reader?path=${encodeURIComponent("papers/okonkwo-2019.pdf")}&page=2`);
  const main = page.getByRole("main");
  await expect(main.getByRole("article", { name: "Page 2 of okonkwo-2019" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Page number" })).toHaveValue("2");
  await expect(page.locator(".rd-slot[data-page='2']")).toBeInViewport();
  await expect(page.locator(".rd-slot[data-page='1']")).not.toBeInViewport({ ratio: 0.5 });
});

test("reader: &page=2&q=… shows the cited passage with the find highlight; a quote not on the page shows none", async ({
  page,
  app,
}) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  copyFileSync(TINY, join(app.fixture.projectDir, "papers", "okonkwo-2019.pdf"));
  const base = `#/reader?path=${encodeURIComponent("papers/okonkwo-2019.pdf")}&page=2`;
  const quote = "Life to failure was defined as a 20 percent\nloss of stiffness";
  await openApp(page, app, `${base}&q=${encodeURIComponent(quote)}`);
  await expect(page.locator(".rd-slot[data-page='2'] .rd-match.is-current").first()).toBeVisible();
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `${base}&q=${encodeURIComponent("a sentence that is nowhere on this page")}`);
  await expect(page.locator(".rd-slot[data-page='2']")).toBeInViewport();
  await expect(page.locator(".rd-match")).toHaveCount(0);
});

test("reader: the cited passage's highlight is there, and gone after 8 seconds", async ({
  page,
  app,
}) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  copyFileSync(TINY, join(app.fixture.projectDir, "papers", "okonkwo-2019.pdf"));
  const base = `#/reader?path=${encodeURIComponent("papers/okonkwo-2019.pdf")}&page=2`;
  const quote = "Life to failure was defined as a 20 percent\nloss of stiffness";
  await page.clock.install();
  await openApp(page, app, `${base}&q=${encodeURIComponent(quote)}`);
  const mark = page.locator(".rd-slot[data-page='2'] .rd-match.is-current");
  await expect(mark.first()).toBeVisible();
  await page.clock.fastForward(7000);
  await expect(mark.first()).toBeVisible();
  await page.clock.fastForward(2000);
  await expect(page.locator(".rd-match")).toHaveCount(0);
});

test("reader: the cited passage's highlight goes at once on a click in the page text", async ({
  page,
  app,
}) => {
  mkdirSync(join(app.fixture.projectDir, "papers"), { recursive: true });
  copyFileSync(TINY, join(app.fixture.projectDir, "papers", "okonkwo-2019.pdf"));
  const base = `#/reader?path=${encodeURIComponent("papers/okonkwo-2019.pdf")}&page=2`;
  const quote = "Life to failure was defined as a 20 percent\nloss of stiffness";
  await openApp(page, app, `${base}&q=${encodeURIComponent(quote)}`);
  await expect(page.locator(".rd-slot[data-page='2'] .rd-match.is-current").first()).toBeVisible();
  await page.locator(".rd-slot[data-page='2'] .rd-canvas").click({ position: { x: 5, y: 5 } });
  await expect(page.locator(".rd-match")).toHaveCount(0);
});

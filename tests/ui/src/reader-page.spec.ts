import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { pdfDrawn, place, wordsAt } from "./reader-app.ts";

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
  await page.locator(".rd-slot[data-page='2'] .rd-text").click({ position: { x: 5, y: 5 } });
  await expect(page.locator(".rd-match")).toHaveCount(0);
});

test("reader: a passage low in a far page is brought in view, on pages of another size than supposed; so is each match of a find", async ({ page, app }) => {
  const low = (text: string) => `${wordsAt(72, 760, `Heading ${text}`)}${wordsAt(72, 90, `There is no universal exponent ${text}`)}`;
  // A4: until a page is read it is supposed to be a letter, which is shorter.
  const bytes = Buffer.from(pdfDrawn(Array.from({ length: 17 }, (_, at) => low(`number ${at + 1}`))).toString("latin1").replaceAll("[0 0 612 792]", "[0 0 595 842]"), "latin1");
  const base = place(app, "papers/tall.pdf", bytes);
  await openApp(page, app, `${base}&page=11&q=${encodeURIComponent("There is no universal exponent number 11")}`);
  const match = page.locator(".rd-match.is-current");
  await expect(match).toBeInViewport({ ratio: 1 });
  // The page of the passage is the one that is named, also where the next takes more of a window: until the person moves.
  const number = page.getByRole("textbox", { name: "Page number" });
  await expect(number).toHaveValue("11");
  await page.setViewportSize({ width: 1440, height: 1100 });
  await expect(number).toHaveValue("11");
  await page.locator(".rd-slot[data-page='11']").hover();
  await page.mouse.wheel(0, 700);
  await expect(number).toHaveValue("12");
  await page.keyboard.press("Control+f");
  await page.keyboard.type("number 3");
  await expect(page.getByText("1 of 2")).toBeVisible();
  for (let turn = 0; turn < 2; turn++) {
    await expect(match).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Enter");
  }
});

test("reader: a wheel turned before the page that was asked for has settled is the person's", async ({ page, app }) => {
  const base = place(app, "papers/long.pdf", pdfDrawn(Array.from({ length: 9 }, (_, at) => wordsAt(72, 700, `Page number ${at + 1}`))));
  await page.clock.install();
  await openApp(page, app, `${base}&page=5`);
  const number = page.getByRole("textbox", { name: "Page number" });
  const five = page.locator(".rd-slot[data-page='5']");
  await expect(five.locator("canvas")).toBeVisible();
  await expect(number).toHaveValue("5");
  // The time stands still, so the page has not settled yet.
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await number.fill("6");
  await number.press("Enter");
  await expect(number).toHaveValue("6");
  await page.locator(".rd-slot[data-page='6']").hover();
  const top = async () => (await page.locator(".rd-slot[data-page='6']").boundingBox())!.y;
  const before = await top();
  await page.mouse.wheel(0, 600);
  await expect.poll(async () => Math.round(before - (await top()))).toBe(600);
  await page.clock.runFor(1000);
  await expect(number).toHaveValue("7");
});

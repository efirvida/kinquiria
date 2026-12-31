import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/** Any function is found by its name or by another word for it, from any place (ADR-0109): no menu has to be found first. */
const box = (page: Page) => page.getByRole("dialog", { name: "Search and commands" });
async function command(page: Page, words: string, name: string | RegExp) {
  await page.keyboard.press("Control+Shift+p");
  await box(page).getByRole("combobox").fill(`>${words}`);
  await box(page).getByRole("option", { name }).first().click();
  await expect(box(page)).toHaveCount(0);
}

test("what a menu of another place does is done from any place, found by other words too", async ({ page, app }) => {
  test.setTimeout(120_000);
  await openApp(page, app, "#/files");
  const steps: [words: string, name: string | RegExp, done: () => Promise<void>][] = [
    ["preregistration", /Study plan/, () => expect(page.getByRole("heading", { name: "Study plan" }).first()).toBeVisible()],
    ["new claim", /New claim/, () => expect(page.getByRole("dialog", { name: "New claim" })).toBeVisible()],
    ["DOI", /Add a reference/, () => expect(page.getByRole("dialog", { name: "Add a reference" })).toBeVisible()],
    ["zotero", /Import from Zotero/, () => expect(page.getByRole("dialog", { name: /Zotero/ })).toBeVisible()],
    ["enlx", /Import from EndNote/, () => expect(page.getByRole("dialog", { name: /EndNote/ })).toBeVisible()],
    ["PRISMA", /Systematic review/, () => expect(page).toHaveURL(/#\/library\/systematic\/new$/)],
    ["new note", /^New note…/, () => expect(page.getByRole("dialog", { name: "New note" })).toBeVisible()],
    ["new folder", /New folder/, () => expect(page.getByRole("textbox", { name: "New folder in the project" })).toBeVisible()],
    ["thesis", /Thesis/, () => expect(page.getByRole("textbox", { name: /^New manuscript in/ })).toBeVisible()],
    ["slurm", /Other computers/, () => expect(page).toHaveURL(/#\/computers$/)],
    ["remote server", /A folder of another computer/, () => expect(page.getByRole("dialog")).toBeVisible()],
    ["docx", /Export: Word document/, () => expect(page.getByRole("dialog")).toContainText("Word")],
    ["submission journal", /Check before submitting/, () => expect(page.getByRole("tab", { name: /^Check/ }).first()).toBeVisible()],
  ];
  for (const [words, name, done] of steps) {
    await command(page, words, name);
    await done();
    // A window closes with its button, and a name that is typed with Escape.
    const close = page.getByRole("dialog").getByRole("button", { name: "Close", exact: true });
    if ((await close.count()) > 0) await close.click();
    else await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  // What needs something open says what.
  await page.keyboard.press("Control+Shift+p");
  await box(page).getByRole("combobox").fill(">digitize");
  await expect(box(page).getByRole("option")).toContainText("Open the picture, or choose the figure in the PDF.");
  await expect(box(page).getByRole("option")).toHaveAttribute("aria-disabled", "true");
});

test("the menus of the place are in the list and in the help; Ctrl+P and Ctrl+Shift+F work as in VS Code", async ({ page, app }) => {
  await openApp(page, app, "#/library");
  await expect(page.getByRole("grid").first()).toBeVisible();
  await page.keyboard.press("Control+Shift+p");
  const here = box(page).getByRole("group", { name: "In this place" });
  await expect(here.getByRole("option", { name: /Complete your libraries/ })).toBeVisible();
  await expect(here.getByRole("option", { name: /^Order by: Year/ })).toBeVisible();
  // Each name is there once.
  await expect(box(page).getByRole("option", { name: /^Add a reference/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("F1");
  const help = page.getByRole("dialog", { name: "Help" });
  await expect(help.getByRole("heading", { name: "What you can do here" })).toBeVisible();
  await expect(help.locator("dt", { hasText: "Import from Zotero…" })).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();
  await page.keyboard.press("Control+Shift+f");
  await expect(page).toHaveURL(/#\/files$/);
  await expect(page.getByRole("searchbox", { name: /Search/ }).first()).toBeFocused();
  await page.keyboard.press("Control+p");
  await expect(box(page).getByRole("combobox")).toHaveValue("");
  await expect(box(page).getByRole("combobox")).toBeFocused();
});

test("F1 on a page of Settings opens the guide of Settings, and on that of the models their own", async ({ page, app }) => {
  // The guides are on the web site: what is asked of it is answered here.
  await page.context().route(/kinquiria\.vercel\.app/, (route) => route.fulfill({ contentType: "text/html", body: "<title>guide</title>" }));
  const guideOf = async (address: string, name: string) => {
    await openApp(page, app, address);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.keyboard.press("F1");
    const help = page.getByRole("dialog", { name: "Help" });
    const [opened] = await Promise.all([
      page.context().waitForEvent("page"),
      help.getByRole("button", { name, exact: true }).click(),
    ]);
    const { pathname } = new URL(opened.url());
    await opened.close();
    await help.getByRole("button", { name: "Close" }).click();
    return pathname;
  };
  expect(await guideOf("#/settings/about", "Where each option of Settings is")).toBe("/help/settings");
  expect(await guideOf("#/settings/latex", "Where each option of Settings is")).toBe("/help/settings");
  expect(await guideOf("#/settings/models", "How to choose the models")).toBe("/help/models-and-permissions");
});

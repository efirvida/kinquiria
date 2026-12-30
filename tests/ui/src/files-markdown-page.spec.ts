/**
 * Writing in the page of a Markdown file (files-text.html #markdown, ADR-0060): what is written on the page is in the file, and the
 * file changes nowhere else.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openFiles } from "./files-parity.ts";
import { openApp, test } from "./library-app.ts";

const FILE = `---
title: Plan
---

Plan
====

First *step* of the [work](notes.md).

* one
* two

| Load | Cycles |
|------|-------:|
| 10   | 1 000  |

$$
S = A N^b
$$

<!-- kept -->
`;

const sheetOf = (page: Page, name = "plan.md") => page.getByRole("textbox", { name: `${name} as a page` });
const bar = (page: Page) => page.getByRole("toolbar", { name: "Format" });

/** Opens `plan.md` with a text, and says what is in the file after saving it. */
async function opened(page: Page, app: Parameters<typeof openApp>[1], text = FILE) {
  const file = join(app.fixture.projectDir, "plan.md");
  writeFileSync(file, text);
  writeFileSync(join(app.fixture.projectDir, "notes.md"), "# Notes\n");
  await openApp(page, app, "#/files");
  await openFiles(page, "plan.md");
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  return {
    sheet,
    async saved() {
      await page.keyboard.press("Control+S");
      await expect(page.locator(".tab .mod-dot")).toHaveCount(0);
      return readFileSync(file, "utf8");
    },
  };
}

test("words written on the page change their line of the file and no other", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app);
  await sheet.getByText("two").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" and a half");
  await page.keyboard.press("Enter");
  await page.keyboard.type("three");
  expect(await saved()).toBe(FILE.replace("* two\n", "* two and a half\n* three\n"));
  // What is undone is as it was written.
  await sheet.focus();
  for (let n = 0; n < 4; n++) await page.keyboard.press("Control+z");
  await expect(sheet.getByText("three")).toHaveCount(0);
  expect(await saved()).toBe(FILE);
});

test("the signs of Markdown become what they mean as they are written", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "");
  await sheet.click();
  await page.keyboard.type("# Results");
  await page.keyboard.press("Enter");
  await page.keyboard.type("It is **much** better: $x^2$ of it, from $5 to $6.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- [ ] measure");
  await page.keyboard.press("Enter");
  await page.keyboard.type("again");
  await expect(sheet.getByRole("heading", { name: "Results" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Formula" })).toBeVisible();
  await sheet.getByRole("checkbox").first().click();
  expect(await saved()).toBe(
    "# Results\n\nIt is **much** better: $x^2$ of it, from \\$5 to \\$6.\n\n- [x] measure\n- [ ] again\n",
  );
});

test("the bar says what is on where the caret is, and changes it", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "One line.\n\nOther line.\n");
  await sheet.getByText("One line.").click();
  // For 200 ms after it is first pressed, the page takes a caret that goes to its start for one that the browser lost.
  await page.waitForTimeout(250);
  await page.keyboard.press("Home");
  for (let n = 0; n < 3; n++) await page.keyboard.press("Shift+ArrowRight");
  const bold = bar(page).getByRole("button", { name: "Bold" });
  await expect(bold).toHaveAttribute("aria-pressed", "false");
  await bold.click();
  await expect(bold).toHaveAttribute("aria-pressed", "true");
  await sheet.getByText("Other line.").click();
  await bar(page).getByRole("button", { name: "Text" }).click();
  await page.getByRole("menuitemradio", { name: /Heading 2/ }).click();
  await expect(bar(page).getByRole("button", { name: "Heading 2" })).toBeVisible();
  expect(await saved()).toBe("**One** line.\n\n## Other line.\n");
  await page.keyboard.press("Control+Alt+0");
  await bar(page).getByRole("button", { name: "Numbered list" }).press("Enter");
  await expect(bar(page).getByRole("button", { name: "Numbered list" })).toHaveAttribute("aria-pressed", "true");
  expect(await saved()).toBe("**One** line.\n\n1. Other line.\n");
});

test("a table is written cell by cell, and its rows and columns are in the right-click menu", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "Before.\n");
  await sheet.click();
  await page.keyboard.press("Control+End");
  await bar(page).getByRole("button", { name: "Table" }).click();
  await page.keyboard.type("A");
  await page.keyboard.press("Tab");
  await page.keyboard.type("B|C");
  await page.keyboard.press("Enter");
  await page.keyboard.type("1");
  await sheet.getByText("1", { exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Column" }).hover();
  await page.getByRole("menuitem", { name: "Remove it" }).click();
  await expect(sheet.getByRole("columnheader")).toHaveCount(2);
  await sheet.getByText("A", { exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Row" }).hover();
  await page.getByRole("menuitem", { name: "Remove it" }).click();
  await expect(sheet.getByRole("columnheader")).toHaveCount(2);
  expect(await saved()).toMatch(/^Before\.\n\n\|.*\|\n\| -+ \| -+ \|\n\|.*\|\n$/);
});

test("a link is put, changed, followed and taken out", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app);
  await sheet.getByRole("link", { name: "work" }).click();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Link" });
  await expect(dialog.getByLabel("Address")).toHaveValue("notes.md");
  await dialog.getByLabel("Address").fill("https://example.test/a");
  await dialog.getByLabel("Address").press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(await saved()).toBe(FILE.replace("(notes.md)", "(https://example.test/a)"));
  await page.keyboard.press("Control+k");
  await dialog.getByRole("button", { name: "Remove link" }).click();
  expect(await saved()).toBe(FILE.replace("[work](notes.md)", "work"));
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await sheet.getByRole("link", { name: "work" }).click({ modifiers: ["Control"] });
  await expect(sheetOf(page, "notes.md")).toBeVisible();
});

test("a formula opens to be written in LaTeX, and what the page does not write is changed as it is written", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app);
  await sheet.getByRole("button", { name: "Formula" }).click();
  const formula = page.getByRole("dialog", { name: "Formula" });
  await expect(formula.getByLabel("Formula in LaTeX")).toHaveValue("S = A N^b");
  await formula.getByLabel("Formula in LaTeX").fill("S = A N^{b+1}");
  await formula.getByRole("button", { name: "Apply" }).click();
  expect(await saved()).toBe(FILE.replace("N^b", "N^{b+1}"));
  await sheet.getByText("title: Plan").click();
  const head = page.getByRole("dialog", { name: "As it is written" });
  await head.getByRole("textbox").fill("---\ntitle: The plan\n---");
  await head.getByRole("button", { name: "Apply" }).click();
  expect(await saved()).toBe(FILE.replace("N^b", "N^{b+1}").replace("title: Plan", "title: The plan"));
  // A click outside leaves it as it was.
  await sheet.getByRole("button", { name: "Formula" }).click();
  await expect(formula).toBeVisible();
  await sheet.getByText("one", { exact: true }).click();
  await expect(formula).toHaveCount(0);
});

test("the page and the source beside it are one text", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app);
  await page.getByRole("group", { name: "Show as" }).getByRole("button", { name: "Both" }).click();
  const source = page.getByRole("textbox", { name: "plan.md", exact: true });
  await source.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nFrom the source.");
  await expect(sheet).toContainText("From the source.");
  await sheet.getByText("From the source.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" And from the page.");
  expect(await saved()).toBe(`${FILE}\nFrom the source. And from the page.`);
});

test("what is pasted is read as Markdown, or as its words alone", async ({ page, app, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { sheet, saved } = await opened(page, app, "");
  await page.evaluate(() => navigator.clipboard.writeText("## Loads\n\n- one\n- *two*"));
  await sheet.click();
  await page.keyboard.press("Control+v");
  await expect(sheet.getByRole("heading", { name: "Loads" })).toBeVisible();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.evaluate(() => navigator.clipboard.writeText("*as it is*"));
  await page.keyboard.press("Control+Shift+v");
  expect(await saved()).toBe("## Loads\n\n- one\n- *two*\n\n\\*as it is\\*\n");
});

test("Ctrl+K is a link in the source too, and the palette everywhere else", async ({ page, app }) => {
  const { saved } = await opened(page, app, "work\n");
  await page.getByRole("group", { name: "Show as" }).getByRole("button", { name: "Source" }).click();
  await page.getByRole("textbox", { name: "plan.md", exact: true }).focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("Control+k");
  expect(await saved()).toBe("[work](https://)\n");
  await page.getByRole("tree").first().getByText("plan.md").click();
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Search the project, or type > for commands")).toBeFocused();
});

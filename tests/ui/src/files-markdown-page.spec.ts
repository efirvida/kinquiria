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

test("Tab begins a row after the last cell, stays in its list, and leaves the page after Escape", async ({ page, app }) => {
  const plan = await opened(page, app, "- [ ] one\n- two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n");
  const sheet = sheetOf(page);
  await sheet.getByRole("cell", { name: "2" }).click();
  await page.waitForTimeout(250);
  await page.keyboard.press("Tab");
  await page.keyboard.type("3");
  await page.keyboard.press("Tab");
  await page.keyboard.type("4");
  await expect(sheet.getByRole("row")).toHaveCount(3);
  await sheet.getByText("one", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Tab");
  await page.keyboard.type("!");
  expect(await plan.saved()).toBe("- [ ] one!\n- two\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n");
  await sheet.getByText("two", { exact: true }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await page.keyboard.type("x");
  await expect(sheet).not.toBeFocused();
  await expect(sheet.getByText("twox")).toHaveCount(0);
});

test("an empty page says how to begin, until something is written", async ({ page, app }) => {
  await opened(page, app, "");
  await expect(sheetOf(page).locator(".is-hint")).toHaveAttribute("data-hint", /^Write here\./);
  await sheetOf(page).click();
  await page.keyboard.type("a");
  await expect(sheetOf(page).locator(".is-hint")).toHaveCount(0);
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

/** Pastes a page as another program puts it in the clipboard. */
const pasteHtml = (sheet: ReturnType<typeof sheetOf>, html: string) =>
  sheet.evaluate((own, given) => {
    const data = new DataTransfer();
    data.setData("text/html", given);
    data.setData("text/plain", "plain");
    own.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, html);

test("the first letter goes to the first words, and one written with a formula selected goes after it", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "---\ntitle: x\n---\n\ntext\n\n$$\nE\n$$\n");
  await sheet.focus();
  await expect.poll(() => page.evaluate(() => getSelection()?.anchorNode?.textContent)).toBe("text");
  await page.keyboard.type("a ");
  await sheet.getByRole("button", { name: "Formula" }).click();
  await expect(page.getByRole("dialog", { name: "Formula" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Formula" })).toHaveCount(0);
  await page.keyboard.type("after");
  expect(await saved()).toBe("---\ntitle: x\n---\n\na text\n\n$$\nE\n$$\n\nafter\n");
});

test("under a page that ends in a formula there is a place to write", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "text\n\n$$\nE\n$$\n");
  const box = (await sheet.boundingBox())!;
  const last = (await sheet.getByRole("button", { name: "Formula" }).boundingBox())!;
  await sheet.click({ position: { x: 80, y: last.y + last.height - box.y + 30 } });
  await page.keyboard.type("under");
  expect(await saved()).toBe("text\n\n$$\nE\n$$\n\nunder\n");
});

test("a page of another program keeps its bold words and its tables", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "");
  await sheet.focus();
  await pasteHtml(
    sheet,
    `<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:400">Plain </span><span style="font-weight:700">bold</span><span style="font-style:italic"> leaning</span></p>
<table><tbody><tr><td><p>Batch</p></td><td><p>Load</p></td></tr><tr><td rowspan="2"><p>B1</p></td><td><p>10</p><p>kN</p></td></tr><tr><td><p>20</p></td></tr></tbody></table>
<ul><li><input type="checkbox" checked> done</li></ul><pre><code class="language-python">x = 1</code></pre></b>`,
  );
  await expect(sheet.getByRole("table")).toHaveCount(1);
  expect(await saved()).toBe(
    "Plain **bold** *leaning*\n\n| Batch | Load |\n| - | - |\n| B1 | 10<br>kN |\n| | 20 |\n\n- [x] done\n\n```python\nx = 1\n```\n",
  );
});

test("what is copied from the page and pasted in it is the same", async ({ page, app }) => {
  const text = '- [x] done\n- [ ] to do\n\n```python title="a"\nx = 1\n```\n\nSee [one](a.md "Title") and [two][ref].\n';
  const { sheet, saved } = await opened(page, app, `${text}\n[ref]: https://example.org\n`);
  await sheet.focus();
  await page.keyboard.press("Control+A");
  // What the page puts in the clipboard, given back to it.
  const html = await sheet.evaluate((own) => {
    const data = new DataTransfer();
    own.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData("text/html");
  });
  expect(html).not.toBe("");
  await pasteHtml(sheet, html);
  await page.keyboard.type("end");
  expect(await saved()).toBe(`${text}\n[ref]: https://example.org\n\nend\n`);
});

test("a formula that is open goes back to its own place when another program changes the file", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "Intro.\n\n$$\na\n$$\n");
  await sheet.getByRole("button", { name: "Formula" }).click();
  const box = page.getByRole("dialog", { name: "Formula" });
  await box.getByRole("textbox").fill("b");
  writeFileSync(join(app.fixture.projectDir, "plan.md"), "Added\n\nIntro.\n\n$$\na\n$$\n");
  await expect(sheet).toContainText("Added");
  await expect(box.getByRole("textbox")).toHaveValue("b");
  await box.getByRole("button", { name: "Apply" }).click();
  await expect(box).toHaveCount(0);
  expect(await saved()).toBe("Added\n\nIntro.\n\n$$\nb\n$$\n");
});

test("words are found in the page, one after another, and the caret stays at the one that is shown", async ({ page, app }) => {
  const { sheet } = await opened(page, app, "# Plan\n\nOne step, *another* st**ep** and $S$ a step.\n\n- STEP\n");
  await sheet.focus();
  await page.keyboard.press("Control+f");
  const bar = page.getByRole("search", { name: "Find in this document" });
  await page.keyboard.type("step");
  await expect(bar.getByRole("status")).toHaveText("1 of 4");
  await expect(sheet.locator(".is-here")).toHaveText("step");
  await page.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toHaveText("2 of 4");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await expect(bar.getByRole("status")).toHaveText("4 of 4");
  await page.keyboard.type("less");
  await expect(bar.getByRole("status")).toHaveText("No match");
  // Ctrl+F again keeps the words, and Escape closes what is open over the page before the bar.
  await page.keyboard.press("Control+f");
  await expect(bar.getByRole("searchbox")).toHaveValue("stepless");
  await sheet.locator(".md-inset").click();
  const formula = page.getByRole("dialog");
  await expect(formula).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(formula).toHaveCount(0);
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(sheet.locator(".is-found")).toHaveCount(0);
  await expect(sheet).toBeFocused();
  await expect(page.locator(".tab .mod-dot"), "looking for words changes nothing").toHaveCount(0);
});

test("a picture that is pasted is kept beside the file and shown where the caret is", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "# Plan\n\nBefore.\n");
  await sheet.getByText("Before.").click();
  await page.keyboard.press("End");
  const paste = (types: Record<string, string> = {}) =>
    sheet.evaluate((target, more) => {
      const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], "shot.png", { type: "image/png" }));
      for (const [type, words] of Object.entries(more)) data.setData(type, words);
      target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, types);
  await paste();
  await expect(sheet.locator(".md-inset img")).toHaveCount(1);
  expect(await saved()).toBe("# Plan\n\nBefore.![](image.png)\n");
  expect(readFileSync(join(app.fixture.projectDir, "image.png")).subarray(1, 4).toString()).toBe("PNG");
  await paste();
  await expect(sheet.locator(".md-inset img")).toHaveCount(2);
  // The cells of a spreadsheet come with a picture of themselves: they are words.
  await paste({ "text/plain": "cells" });
  await expect(sheet.getByText("cells")).toBeVisible();
  expect(await saved()).toBe("# Plan\n\nBefore.![](image.png)![](image-2.png)cells\n");
});

test("a picture pasted in code goes after it, and the code stays whole", async ({ page, app }) => {
  const { sheet, saved } = await opened(page, app, "```python\nabcdef\nx = 1\n```\n\nAfter.\n");
  await sheet.getByText("abcdef").click();
  await sheet.evaluate((target) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "shot.png", { type: "image/png" }));
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(sheet.locator(".md-inset")).toHaveCount(1);
  expect(await saved()).toBe("```python\nabcdef\nx = 1\n```\n\n![](image.png)\n\nAfter.\n");
});

import { expect, type Locator, type Page } from "@playwright/test";
import { answerWith } from "./answer.ts";
import { button, choose } from "./files-parity.ts";
import { type LibraryApp, test } from "./library-app.ts";
import { caret, dock, keepNewerFigure, onReference, openState, source, typed, words } from "./manuscript-parity.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * The menus of a manuscript are those of files-manuscript.html: the page is opened at the menu's address and both menus are read
 * the same way, so nothing of the page is typed again here.
 */
/** The rows of the open menu and of its submenus: `label | keys`, a line for each separator. */
async function readMenu(page: Page): Promise<string[]> {
  const main = page.locator(".fx-menu:not(.is-sub)");
  await main.waitFor();
  const read = (sub: boolean) =>
    page.locator(sub ? ".fx-menu.is-sub:visible" : ".fx-menu:not(.is-sub)").evaluate((menu, nested) => {
      const own = [...menu.querySelectorAll(".menu-item, .menu-sep")].filter((node) => node.closest(".menu") === menu);
      return own.map((node) => {
        if (node.matches(".menu-sep")) return "-";
        const text = (selector: string) => node.querySelector(selector)?.textContent?.trim() ?? "";
        return `${nested ? "  " : ""}${text(".grow")} | ${text(".hint")}`;
      });
    }, sub);
  const rows = await read(false);
  const all: string[] = [];
  for (const row of rows) {
    all.push(row);
    const item = main.locator("> .menu-item, > .fx-host > .menu-item").filter({ hasText: row.split(" | ")[0] as string });
    if (row === "-" || (await item.first().getAttribute("aria-haspopup")) !== "menu") continue;
    await item.first().click();
    await page.locator(".fx-menu.is-sub:visible").waitFor();
    all.push(...(await read(true)));
  }
  return all;
}

for (const name of ["menu-text", "menu-value", "menu-cite", "menu-ref", "menu-grammar", "menu-more", "menu-build"])
  test(`${name}: the menu has the rows of the page, in its order, with its keys`, async ({ page, app, browser }) => {
    const server = await startServer();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    try {
      await guardNetwork(context, server.origin, []);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/files-manuscript.html#${name}`);
      const drawn = await readMenu(mockup);
      const label = await mockup.locator(".fx-menu:not(.is-sub)").getAttribute("aria-label");
      expect(drawn.length).toBeGreaterThan(4);
      await openState(page, app, name);
      expect(await readMenu(page)).toEqual(drawn);
      // The page names the rule of its own sentence; the checker says only whether it is about spelling or grammar.
      await expect(page.locator(".fx-menu:not(.is-sub)")).toHaveAttribute("aria-label", name === "menu-grammar" ? "Grammar: “results shows”" : (label as string));
    } finally {
      await context.close();
      await server.close();
    }
  });

const open = (page: Page, app: LibraryApp) => openState(page, app, "review");
/** Opens the menu of the text at the caret, by the keyboard. */
async function menuAtCaret(page: Page) {
  await source(page).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menu", { name: "Text" }).waitFor();
}

/** An agent with a model, which has nothing to say: what asks it is drawn (ADR-0075, amendment of 2026-12-24). */
test.use({ agent: { version: 1, steps: [] } });

test("Format wraps the selection as one undo, and with nothing selected puts the caret between the marks", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 18);
  await page.keyboard.type("plain words");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  await menuAtCaret(page);
  await choose(page, "Format", "Bold");
  expect(await typed(page)).toContain("plain\\textbf{words}");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  await page.keyboard.press("Control+z");
  expect(await typed(page)).toContain("plainwords");
  expect(await typed(page)).not.toContain("\\textbf");
  // Ctrl+B is the key the row names, and it works.
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  await page.keyboard.press("Control+b");
  expect(await typed(page)).toContain("plain\\textbf{words}");
  await caret(page, 25);
  await menuAtCaret(page);
  await choose(page, "Format", "Formula in the line");
  await page.keyboard.type("x");
  expect(await typed(page)).toContain("$x$");
});

test("the keyboard moves along the menu, Escape gives the focus back to the text, and a press outside closes it", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 18);
  await menuAtCaret(page);
  const menu = page.getByRole("menu", { name: "Text" });
  const items = menu.locator("> .menu-item, > .fx-host > .menu-item");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".fx-menu.is-sub .menu-item").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  await menuAtCaret(page);
  await page.getByRole("banner").first().click({ position: { x: 400, y: 5 } });
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".monaco-menu")).toHaveCount(0);
});

test("a kept figure has a menu of its own: it is looked at, and another one is chosen in its place", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 28);
  await words(page, "R-3f9a1c72").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Figure R-3f9a1c72" });
  await expect(menu.getByRole("menuitem", { name: "Open the notebook that made it" })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Look at the figure" }).click();
  await expect(page.getByRole("tooltip").locator("img")).toBeVisible();
  await words(page, "R-3f9a1c72").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Choose another figure…" }).click();
  await expect(page.getByRole("dialog", { name: "Insert a figure" })).toBeVisible();
  await button(page, "Cancel").click();
});

test("a figure that was kept again says so, and the newer one takes its place when the person chooses it", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 28);
  await words(page, "R-3f9a1c72").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Figure R-3f9a1c72" });
  await expect(menu.getByRole("menuitem", { name: "Choose another figure…" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Use the newer one" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  keepNewerFigure(app);
  await expect(async () => {
    await page.keyboard.press("Escape");
    await words(page, "R-3f9a1c72").click({ button: "right" });
    await expect(menu.getByRole("menuitem", { name: "Use the newer one" })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await menu.getByRole("menuitem", { name: "Use the newer one" }).click();
  await expect.poll(() => typed(page)).toContain("{R-5e71b0d3}");
  expect(await typed(page)).not.toContain("{R-3f9a1c72}");
});

test("F12 goes to where a label is defined, and Shift+F12 looks for where it is used", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 24);
  await words(page, "fig:life").click();
  await page.keyboard.press("F12");
  await expect(page.getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 29, Col 47 /);
  await page.keyboard.press("Shift+F12");
  await expect(page.getByRole("searchbox", { name: "Search in files" })).toHaveValue("fig:life");
});

test("Alt+F12 shows what a label names under the line, Escape puts it away, and Go there goes to it", async ({ page, app }) => {
  await open(page, app);
  await onReference(page);
  await page.keyboard.press("Alt+F12");
  const peek = page.getByRole("group", { name: "What fig:life names" });
  await expect(peek).toContainText("\\caption{Cycles to failure by batch.}");
  await expect(peek).toContainText("main.tex, line 29");
  // It goes on saying what the text says while the person writes.
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("% one\n% two\n");
  await expect(peek).toContainText("main.tex, line 31");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Delete");
  await expect(peek).toContainText("main.tex, line 29");
  await onReference(page);
  await expect(page.getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 24,/);
  await page.keyboard.press("Escape");
  await expect(peek).toHaveCount(0);
  await page.keyboard.press("Alt+F12");
  await peek.getByRole("button", { name: "Go there" }).click();
  await expect(peek).toHaveCount(0);
  await expect(page.getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 29, Col 47 /);
});

test("the Details of a reference name the claims that rest on it, and each one opens", async ({ page, app }) => {
  await answerWith(page, (method) => (method === "library.source.uses" ? { claims: [{ id: "C-004", text: "The mean life is 231 400 cycles.", states: {} }], maps: [], manuscripts: [], passages: [] } : undefined));
  await open(page, app);
  await caret(page, 20);
  await words(page, "okonkwo2019").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Show the reference" }).click();
  const facts = dock(page).locator(".fx-facts").filter({ hasText: "Cited here" });
  await expect(facts).toContainText("Claims that rest on it");
  await facts.getByRole("button", { name: "C-004" }).click();
  await page.getByRole("alertdialog", { name: "Open in Claims?" }).getByRole("button", { name: "Open in Claims" }).click();
  await expect(page).toHaveURL(/#\/ledger/);
});

test("Ask the agent about the text opens the conversation with the words chosen", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 18);
  await page.keyboard.type("plain words");
  await page.keyboard.press("Shift+Home");
  await menuAtCaret(page);
  await choose(page, "Ask the agent", "Something else…");
  await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
});

test("the way to a submenu crosses other rows and does not close it; to rest on one of them does", async ({ page, app }) => {
  await openState(page, app, "menu-text");
  const middle = async (row: Locator) => {
    const box = await row.boundingBox();
    if (box === null) throw new Error("the row is not drawn");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const from = await middle(page.getByRole("menuitem", { name: "Insert", exact: true }));
  await page.mouse.move(from.x, from.y, { steps: 5 });
  const last = page.getByRole("menu", { name: "Insert", exact: true }).getByRole("menuitem").last();
  const to = await middle(last);
  expect(to.y).toBeGreaterThan(from.y + 60);
  await page.mouse.move(to.x, to.y, { steps: 30 });
  await expect(last).toBeVisible();
  const comment = await middle(page.getByRole("menuitem", { name: /^Comment…/ }));
  await page.mouse.move(comment.x, comment.y, { steps: 10 });
  await expect(last).toHaveCount(0);
});

test("the notebook that made a kept figure opens at the cell that made it", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 28);
  await words(page, "R-3f9a1c72").click({ button: "right" });
  await page.getByRole("menu", { name: "Figure R-3f9a1c72" }).getByRole("menuitem", { name: "Open the notebook that made it" }).click();
  await page.getByRole("alertdialog", { name: "Open in Analysis?" }).getByRole("button", { name: "Open in Analysis" }).click();
  // The figure was kept from the third cell of the notebook.
  await expect(page.locator(".an-main .cell").first()).toBeVisible();
  await expect(page.locator(".an-main .cell.is-selected")).toHaveCount(1);
  expect(await page.locator(".an-main .cell").evaluateAll((cells) => cells.findIndex((cell) => cell.classList.contains("is-selected")))).toBe(2);
});

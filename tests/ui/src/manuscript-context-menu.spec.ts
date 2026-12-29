import { expect, type Page } from "@playwright/test";
import { button, choose } from "./files-parity.ts";
import { type LibraryApp, test } from "./library-app.ts";
import { caret, dock, keepNewerFigure, openState, source, typed, words } from "./manuscript-parity.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * The menus of a manuscript are those of files-manuscript.html: the page is opened at the menu's address and both menus are read
 * the same way, so nothing of the page is typed again here. What the application cannot do is not drawn (ADR-0075 decision 1);
 * those rows are the ones named in `NOT_BUILT`, each with its record in parity-allowlist.json.
 */
const NOT_BUILT = [
  "Look at it here", "Claims that rest on it", "Take the newest value", "Ignore it here",
  "Note, cell or link…", "Link to a claim…", "Tidy the LaTeX", "Visual editor",
  "Original page colours",
];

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

/** Takes the rows that are not built out of the page's, with the separators that then stand beside another one. */
function built(rows: readonly string[]): string[] {
  const left = rows.filter((row) => !NOT_BUILT.includes((row.split(" | ")[0] as string).trim()));
  return left.filter((row, at) => row !== "-" || (at > 0 && at < left.length - 1 && left[at - 1] !== "-"));
}

for (const name of ["menu-text", "menu-value", "menu-cite", "menu-ref", "menu-grammar", "menu-more", "menu-build"])
  test(`${name}: the menu has the rows of the page, in its order, with its keys`, async ({ page, app, browser }) => {
    const server = await startServer();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    try {
      await guardNetwork(context, server.origin, []);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/files-manuscript.html#${name}`);
      const drawn = built(await readMenu(mockup));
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

test("Ask the agent about the text opens the conversation with the words chosen", async ({ page, app }) => {
  await open(page, app);
  await caret(page, 18);
  await page.keyboard.type("plain words");
  await page.keyboard.press("Shift+Home");
  await menuAtCaret(page);
  await choose(page, "Ask the agent", "Something else…");
  await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
});

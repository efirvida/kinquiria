import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { seedReferencesParity } from "./manuscript-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { root } from "./fixtures.ts";

/**
 * The manuscript source's context menu is what context-menus.html draws in its three cards "LaTeX editor — on a selection",
 * "— on a grammar finding" and "— on a \gsval value". The mockup's HTML is read from the file and parsed in a page of its own:
 * nothing of it is typed again here. The grammar finding needs LTeX+, which is not built, so its card cannot be reached in the app.
 */
const MOCKUP = readFileSync(join(root, "docs/design/mockups/context-menus.html"), "utf8");

interface Entry {
  kind: "item" | "separator" | "note";
  label: string;
  code: string;
  hint: string;
  popup: boolean;
  agent: boolean;
  arrow: boolean;
  lead: boolean;
}

/** One menu as a list of what it draws, in order; runs in the mockup's page and in the app's alike. */
const READ = `(menu) => {
  const own = (node) => node.closest(".menu") === menu;
  return [...menu.querySelectorAll(".menu-item, .menu-sep, .menu-note")].filter(own).map((node) => {
    if (node.matches(".menu-sep")) return { kind: "separator", label: "", code: "", hint: "", popup: false, agent: false, arrow: false, lead: false };
    const copy = node.cloneNode(true);
    for (const part of copy.querySelectorAll("code, .hint, svg")) part.remove();
    return {
      kind: node.matches(".menu-note") ? "note" : "item",
      label: copy.textContent.replace(/\\s+/g, " ").trim(),
      code: node.querySelector("code")?.textContent ?? "",
      hint: node.querySelector(".hint")?.textContent ?? "",
      popup: node.getAttribute("aria-haspopup") === "menu",
      agent: node.querySelector(".ico-agent") !== null,
      arrow: node.querySelector(".sub-arrow") !== null,
      lead: node.classList.contains("is-lead"),
    };
  });
}`;

const read = (where: Page | Locator, menu: Locator) =>
  menu.evaluate(new Function(`return ${READ}`)() as never) as Promise<Entry[]>;

/** The card of the mockup with this heading: its menu, the submenus it draws open and its caption. */
async function card(mockup: Page, heading: string, label: string) {
  const article = mockup.locator("article.cm-card").filter({ has: mockup.locator("h2", { hasText: heading }) });
  const menu = article.locator(`.cm-menu[aria-label="${label}"]`);
  const submenus: Record<string, Entry[]> = {};
  for (const sub of await menu.locator(".cm-submenu").all())
    submenus[(await sub.getAttribute("aria-label")) ?? ""] = await read(mockup, sub);
  return {
    classes: await menu.getAttribute("class"),
    role: await menu.getAttribute("role"),
    entries: await read(mockup, menu),
    submenus,
    caption: (await article.locator(".cm-caption").allTextContents()).join(" "),
  };
}

const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
const lines = async (page: Page) =>
  (
    await page.locator(".monaco-editor .view-lines .view-line").evaluateAll((nodes) =>
      nodes
        .map((node) => ({ top: Number.parseFloat((node as HTMLElement).style.top), text: node.textContent ?? "" }))
        .sort((a, b) => a.top - b.top)
        .map((line) => line.text),
    )
  ).map((line) => line.replace(/ /g, " "));
const flat = async (page: Page) => (await lines(page)).join("").replace(/\s+/g, "");

async function open(page: Page, app: LibraryApp) {
  await seedReferencesParity(app);
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Fatigue life of bonded joints");
}

async function mockupPage(page: Page) {
  const mockup = await page.context().newPage();
  await mockup.setContent(MOCKUP, { waitUntil: "domcontentloaded" });
  return mockup;
}

/** The app's menu with each submenu opened in turn and read; the menu is left open. */
async function readApp(page: Page, label: string) {
  const menu = page.getByRole("menu", { name: label });
  await menu.waitFor();
  const entries = await read(page, menu);
  const submenus: Record<string, Entry[]> = {};
  for (const entry of entries.filter((item) => item.popup)) {
    await menu.getByRole("menuitem", { name: entry.label, exact: true }).hover();
    const sub = menu.getByRole("menu", { name: entry.label });
    await sub.waitFor();
    submenus[entry.label] = await read(page, sub);
    await expect(menu.getByRole("menuitem", { name: entry.label, exact: true })).toHaveAttribute("aria-expanded", "true");
  }
  return { menu, classes: await menu.getAttribute("class"), role: await menu.getAttribute("role"), entries, submenus };
}

/** The mockup's submenu rows, and what the app must draw for a submenu the mockup only names in a caption. */
const named = (caption: string): string[] => (caption.split("▸")[1] ?? "").split(",").map((word) => word.trim()).filter(Boolean);
const labels = (entries: Entry[]) => entries.map((entry) => entry.label);

function compare(app: Awaited<ReturnType<typeof readApp>>, drawn: Awaited<ReturnType<typeof card>>) {
  expect(app.role).toBe(drawn.role);
  const classes = (drawn.classes ?? "").split(/\s+/).filter(Boolean);
  for (const name of classes) expect(app.classes).toContain(name);
  // The mockup's menu lists what the app draws, row for row; a submenu the mockup draws open is compared too.
  expect(app.entries).toEqual(drawn.entries);
  for (const [name, rows] of Object.entries(drawn.submenus)) expect(app.submenus[name], name).toEqual(rows);
}

test("on a selection: the menu of the 'LaTeX editor — on a selection' card, row for row, with Format and Ask the agent opening their submenus", async ({ page, app }) => {
  await open(page, app);
  const mockup = await mockupPage(page);
  const drawn = await card(mockup, "LaTeX editor — on a selection", "Editor, selection");
  await mockup.close();
  expect(drawn.classes).toContain("has-icons");
  expect(drawn.entries.length).toBeGreaterThan(15);
  await source(page).focus();
  await page.keyboard.press("Shift+F10");
  const shown = await readApp(page, "Editor, selection");
  compare(shown, drawn);
  // Insert is open in another card: its rows are the same here.
  expect(labels(shown.submenus.Insert ?? [])).toEqual([
    "Citation from the library…",
    "Reference to a label…",
    "Value from the ledger…",
    "Figure from an artifact…",
    "Table from a run…",
  ]);
  // The caption under the card names what Ask the agent holds.
  expect(labels(shown.submenus["Ask the agent"] ?? [])).toEqual(named(drawn.caption));
  expect(shown.entries.find((entry) => entry.label === "Ask the agent")).toMatchObject({ agent: true, popup: true, arrow: true });
  // What cannot act yet says so in words, drawn and disabled.
  for (const name of ["Link to claim…", "Find evidence in library", "Show in PDF", "Comment", "Note", "Suggest edit"]) {
    const row = shown.menu.locator(`[data-row="${name}"]`);
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await expect(row).toHaveAttribute("title", /not yet available/);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Editor, selection" })).toHaveCount(0);
});

test("on a \\gsval value: the menu of the 'LaTeX editor — on a \\gsval value' card, with Insert open; no icon column", async ({ page, app }) => {
  await open(page, app);
  const mockup = await mockupPage(page);
  const drawn = await card(mockup, "LaTeX editor — on a", "Editor, ledger value");
  await mockup.close();
  expect(drawn.classes).not.toContain("has-icons");
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\n\\gsval{C-004/mean}");
  for (let at = 0; at < 6; at++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+F10");
  const shown = await readApp(page, "Editor, ledger value");
  compare(shown, drawn);
  await expect(shown.menu).not.toHaveClass(/has-icons/);
  await expect(page.getByRole("menu", { name: "Editor, selection" })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("a grammar finding cannot be reached (LTeX+ is not built): the card is in the mockup, and the app's status says so", async ({ page, app }) => {
  await open(page, app);
  const mockup = await mockupPage(page);
  const drawn = await card(mockup, "LaTeX editor — on a grammar finding", "Editor, grammar finding");
  await mockup.close();
  expect(drawn.entries[0]).toMatchObject({ kind: "note", label: "Subject–verb agreement" });
  await expect(page.getByText("grammar: not yet available")).toBeVisible();
});

test("Format wraps the selection as one undoable edit; with nothing selected it puts the caret between the marks", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nplain words");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menu", { name: "Editor, selection" }).getByRole("menuitem", { name: "Format" }).click();
  await page.getByRole("menu", { name: "Format" }).getByRole("menuitem", { name: /^Bold/ }).click();
  expect(await flat(page)).toContain("plain\\textbf{words}");
  // The menu is closed and the editor has the focus.
  await expect(page.getByRole("menu", { name: "Editor, selection" })).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  await page.keyboard.press("Control+z");
  expect(await flat(page)).toContain("plainwords");
  expect(await flat(page)).not.toContain("\\textbf");
  // Ctrl+B is the hint of the same item, and it works.
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Control+ArrowLeft");
  await page.keyboard.press("Control+b");
  expect(await flat(page)).toContain("plain\\textbf{words}");
  // Nothing selected: the marks, and the caret between them.
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menu", { name: "Editor, selection" }).getByRole("menuitem", { name: "Format" }).hover();
  await page.getByRole("menu", { name: "Format" }).getByRole("menuitem", { name: /^Inline math/ }).click();
  await page.keyboard.type("x");
  expect(await flat(page)).toContain("$x$");
});

test("Insert > Figure opens the picker; the keyboard moves through the menu and Escape closes it, returning to the editor", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Editor, selection" });
  const items = menu.getByRole("menuitem");
  // The first item has the focus, the arrows move it, and they wrap.
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  // A press outside closes it too.
  await page.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await page.getByRole("region", { name: "LaTeX source" }).locator(".path").click();
  await expect(menu).toHaveCount(0);
  // The right mouse button opens it where the click is.
  const last = page.getByRole("region", { name: "LaTeX source" }).locator(".view-line").last();
  const box = await last.boundingBox();
  if (!box) throw new Error("the editor draws no line");
  await last.click({ button: "right", position: { x: box.width - 2, y: box.height / 2 } });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Insert" }).click();
  await page.getByRole("menu", { name: "Insert" }).getByRole("menuitem", { name: "Figure from an artifact…" }).click();
  await expect(page.getByRole("group", { name: "Figure from an artifact" })).toBeVisible();
  await expect(menu).toHaveCount(0);
});

test("Monaco's own context menu is gone from this editor", async ({ page, app }) => {
  await open(page, app);
  await source(page).focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.locator(".monaco-menu")).toHaveCount(0);
  await expect(page.getByRole("menu", { name: "Editor, selection" })).toBeVisible();
});

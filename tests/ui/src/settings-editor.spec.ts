import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** Settings › Manuscript and LaTeX › Editor and Keyboard: how every editor is drawn, and which keys do what. */
const TEXT = "first line\nsecond line\nthird line\n";
const stored = async (app: LibraryApp, key: string) =>
  ((await app.call("settings.get", { scope: "user" })) as { values: Record<string, { value: unknown }> }).values[key]?.value;
const set = (app: LibraryApp, key: string, value: unknown) => app.call("settings.set", { scope: "user", key, value });
const editor = (page: Page) => page.getByRole("textbox", { name: "lines.txt", exact: true });
/** The text on the screen; its spaces are not those of a keyboard. */
const shown = async (page: Page) =>
  (await page.locator(".monaco-editor .view-lines").first().innerText()).replaceAll("\u00a0", " ").trim();
const line = (page: Page) => page.locator(".monaco-editor .view-line").first();

async function openText(page: Page, app: LibraryApp): Promise<void> {
  mkdirSync(join(app.fixture.projectDir, "data"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "data", "lines.txt"), TEXT);
  await openApp(page, app, "#/files");
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^data/ }).click();
  await tree.getByRole("treeitem", { name: /^lines\.txt/ }).click();
  await editor(page).waitFor({ state: "attached" });
  await line(page).click({ position: { x: 1, y: 5 } });
  await page.keyboard.press("Control+Home");
}
async function openSettings(page: Page, app: LibraryApp, fold: "editor" | "keys"): Promise<void> {
  await openApp(page, app, "#/settings/latex");
  await page.getByText("Editor, keyboard, what LaTeX provides").click();
  await page.locator(`#${fold} > summary`).click();
}

test("the font, the height of the line and the spaces of a tab reach the editor", async ({ page, app }) => {
  await openSettings(page, app, "editor");
  await page.getByLabel("Font", { exact: true }).selectOption({ label: "JetBrains Mono" });
  await page.getByLabel("Line height").selectOption("Wide");
  await page.getByLabel("Tab size").fill("6");
  await page.getByLabel("Tab size").press("Enter");
  await page.getByRole("switch", { name: "Show the minimap" }).click();
  await expect.poll(() => stored(app, "appearance.editorMinimap")).toBe(true);
  await expect.poll(() => stored(app, "appearance.editorTabSize")).toBe(6);
  await openText(page, app);
  const style = await line(page).evaluate((node) => {
    const { fontFamily, lineHeight } = getComputedStyle(node);
    return { fontFamily, lineHeight };
  });
  expect(style.fontFamily).toContain("JetBrains Mono");
  expect(style.lineHeight).toBe("25px");
  await expect(page.locator(".monaco-editor .minimap").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect.poll(() => shown(page)).toContain("first line");
  await page.keyboard.press("Control+s");
  await expect.poll(async () => ((await app.call("files.read", { path: "data/lines.txt" })) as { text: string }).text).toBe(`      ${TEXT}`);
});

test("a command answers to the keys the person gave it, and no longer to the first ones", async ({ page, app }) => {
  await openSettings(page, app, "keys");
  const list = page.getByRole("list", { name: "Keyboard shortcuts" });
  await page.getByRole("searchbox", { name: "Search commands" }).fill("side panel");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await list.getByRole("button", { name: "Change the keys of Show or hide the side panel" }).click();
  const dialog = page.getByRole("dialog", { name: "Change the keys" });
  await dialog.getByLabel("Press the new keys").press("Control+k");
  await expect(dialog.getByLabel("Press the new keys")).toHaveValue("Ctrl+K");
  await expect(dialog.getByRole("status")).toContainText("“Search everything” uses them");
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.keyboard.press("Control+Alt+y");
  await expect(dialog.getByRole("status")).toHaveText("No other command of the list uses them.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(list.locator("kbd")).toHaveText("Ctrl+Alt+Y");
  await expect.poll(() => stored(app, "appearance.keys")).toBe('{"Ctrl+B":"Ctrl+Alt+Y"}');

  await openText(page, app);
  const tree = page.getByRole("tree", { name: "Project files" });
  await page.keyboard.press("Control+b");
  await expect(tree).toBeVisible();
  await page.keyboard.press("Control+Alt+y");
  await expect(tree).toBeHidden();
  await page.keyboard.press("Control+Alt+y");
  await expect(tree).toBeVisible();
});

test("the editor has the keys of Vim", async ({ page, app }) => {
  await set(app, "appearance.editorKeys", "vim");
  await openText(page, app);
  const mode = page.locator(".ed-line-of-vim");
  await expect(mode).toContainText("--NORMAL--");
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("dd");
  await expect.poll(() => shown(page)).toBe("second line\nthird line");
  await page.keyboard.press("i");
  await expect(mode).toContainText("--INSERT--");
  await page.keyboard.type("new ");
  await page.keyboard.press("Escape");
  await expect(mode).toContainText("--NORMAL--");
  await page.keyboard.type(":w");
  await page.keyboard.press("Enter");
  await expect.poll(async () => ((await app.call("files.read", { path: "data/lines.txt" })) as { text: string }).text).toBe("new second line\nthird line\n");
  // Ctrl+R is Vim's here.
  await page.keyboard.press("u");
  await page.keyboard.press("u");
  await expect.poll(() => shown(page)).toContain("first line");
  await page.keyboard.press("Control+r");
  await expect.poll(() => shown(page)).not.toContain("first line");
});

test("the editor has the keys of Emacs", async ({ page, app }) => {
  await set(app, "appearance.editorKeys", "emacs");
  await openText(page, app);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+n");
  await page.keyboard.press("Control+e");
  await page.keyboard.press("Control+y");
  await expect.poll(() => shown(page)).toContain("second linefirst line");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+Space");
  await page.keyboard.press("Alt+f");
  await page.keyboard.press("Control+w");
  await expect.poll(() => shown(page)).toMatch(/^\s*linefirst line/);
  await page.keyboard.press("Control+x");
  await page.keyboard.press("Control+s");
  await expect.poll(async () => ((await app.call("files.read", { path: "data/lines.txt" })) as { text: string }).text).toBe("\n linefirst line\nthird line\n");
});

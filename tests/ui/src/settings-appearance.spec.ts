import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { BATCH_NOTES } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** ADR-0065: the interface size, the editor font and the editor colour scheme are personal settings the page changes and the server keeps. */
const stored = async (app: LibraryApp, key: string) =>
  ((await app.call("settings.get", { scope: "user" })) as { values: Record<string, { value: unknown }> }).values[key]?.value;
const pressed = (page: Page) => page.locator("#scale-seg [aria-pressed=true]");
const zoom = (page: Page) => page.evaluate(() => document.documentElement.style.zoom);
const codeSize = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue("--code-size"));

async function openNotes(page: Page, app: LibraryApp): Promise<void> {
  writeFileSync(join(app.fixture.projectDir, "data", "batch-notes.txt"), BATCH_NOTES);
  await openApp(page, app, "#/files");
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^data/ }).click();
  await tree.getByRole("treeitem", { name: /^batch-notes\.txt/ }).click();
  await page.getByRole("textbox", { name: "batch-notes.txt", exact: true }).waitFor({ state: "attached" });
}
const background = (page: Page) => page.locator(".monaco-editor .monaco-editor-background").first().evaluate((node) => getComputedStyle(node).backgroundColor);

test("interface size: a step is applied at once, kept by the server and still there after a reload", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  await expect(pressed(page)).toHaveText("100 %");
  expect(await zoom(page)).toBe("");
  await page.getByRole("group", { name: "Size of the interface" }).getByRole("button", { name: "130 %" }).click();
  await expect(pressed(page)).toHaveText("130 %");
  expect(await zoom(page)).toBe("1.3");
  await expect.poll(() => stored(app, "appearance.interfaceScale")).toBe(130);
  await page.reload();
  await expect(pressed(page)).toHaveText("130 %");
  expect(await zoom(page)).toBe("1.3");
  // Ctrl+0 is one zoom with the setting: back to 100 %.
  await page.keyboard.press("Control+0");
  await expect(pressed(page)).toHaveText("100 %");
  expect(await zoom(page)).toBe("");
  await expect.poll(() => stored(app, "appearance.interfaceScale")).toBe(100);
});

test("letters of the interface: one of the two bundled families or the system's, applied at once and kept", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  const choice = page.getByRole("group", { name: "Letters of the interface" });
  const pressedLetters = choice.locator("[aria-pressed=true]");
  const family = () => page.locator("body").evaluate((node) => getComputedStyle(node).fontFamily);
  await expect(pressedLetters).toHaveText("IBM Plex Sans");
  expect(await family()).toMatch(/^"IBM Plex Sans"/);
  await choice.getByRole("button", { name: "IBM Plex Serif" }).click();
  expect(await family()).toMatch(/^"IBM Plex Serif"/);
  // It is the bundled file that is drawn, not a serif of the computer.
  await expect.poll(() => page.evaluate(() => [...document.fonts].some((font) => font.family.includes("IBM Plex Serif") && font.status === "loaded"))).toBe(true);
  // A button does not take the letters of its page by itself.
  expect(await choice.getByRole("button").first().evaluate((node) => getComputedStyle(node).fontFamily)).toMatch(/^"IBM Plex Serif"/);
  await expect.poll(() => stored(app, "appearance.interfaceLetters")).toBe("serif");
  await page.reload();
  await expect(pressedLetters).toHaveText("IBM Plex Serif");
  if (process.env.PARITY_SHOTS !== undefined) await page.screenshot({ path: `${process.env.PARITY_SHOTS}/appearance-app-${test.info().project.name}.png` });
  expect(await family()).toMatch(/^"IBM Plex Serif"/);
  await choice.getByRole("button", { name: "System" }).click();
  expect(await family()).toMatch(/^system-ui/);
  await choice.getByRole("button", { name: "IBM Plex Sans" }).click();
  expect(await family()).toMatch(/^"IBM Plex Sans"/);
});

test("editor font: Monaco and a notebook cell follow the size, and the size is clamped", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  const input = page.getByRole("textbox", { name: "Editor font size in pixels" });
  await input.fill("20");
  await input.press("Enter");
  await expect.poll(() => stored(app, "appearance.editorFontSize")).toBe(20);
  expect(await codeSize(page)).toBe("20px");
  await expect(page.locator("#fs-note")).toHaveText("From 10 to 32 px.");
  await input.fill("99");
  await input.press("Enter");
  await expect(input).toHaveValue("32");
  await expect(page.getByRole("button", { name: "Larger" })).toHaveAttribute("aria-disabled", "true");
  await input.fill("20");
  await input.press("Enter");
  await page.reload();
  await expect(input).toHaveValue("20");

  await openNotes(page, app);
  await expect(page.locator(".monaco-editor .view-line").first()).toBeVisible();
  expect(await page.locator(".monaco-editor .view-line").first().evaluate((node) => getComputedStyle(node).fontSize)).toBe("20px");
  expect(await page.locator(".monaco-editor .view-line").first().evaluate((node) => getComputedStyle(node).lineHeight)).toBe("30px");

  await openApp(page, app, "#/notebook");
  // A code cell shows its source as text until it is edited; either way it takes the size and the 1.5 line.
  const cell = page.getByRole("region", { name: /^Code cell/ }).first().locator("pre.src, .ed-monaco.is-cell .view-lines").first();
  await expect(cell).toBeVisible();
  expect(await cell.evaluate((node) => getComputedStyle(node).fontSize)).toBe("20px");
  expect(await cell.evaluate((node) => getComputedStyle(node).lineHeight)).toBe("30px");
  await cell.click();
  await page.keyboard.press("Enter");
  const edited = page.locator(".ed-monaco.is-cell .view-lines").first();
  await expect(edited).toBeVisible();
  expect(await edited.evaluate((node) => getComputedStyle(node).fontSize)).toBe("20px");
});

test("black, the owner's scheme: the default of the dark theme, with a pure black editor", async ({ page, app }, info) => {
  await openApp(page, app, "#/settings/appearance");
  const card = page.locator('[data-scheme="black"]');
  await card.getByRole("radio").check();
  await expect(card).toHaveClass(/is-picked/);
  // The card of the mode's default stores `default` again (ADR-0065 decision 4); in the light theme it stores its own id.
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe(info.project.name === "dark" ? "default" : "black");
  await openNotes(page, app);
  await expect.poll(() => background(page)).toBe("rgb(0, 0, 0)");
});

test("high contrast dark: chosen, kept after a reload, and the editor is pure black", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  const card = page.locator('[data-scheme="hc-dark"]');
  await card.getByRole("radio").check();
  await expect(card).toHaveClass(/is-picked/);
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe("hc-dark");
  await page.reload();
  await expect(page.locator('[data-scheme="hc-dark"]')).toHaveClass(/is-picked/);
  await openNotes(page, app);
  await expect.poll(() => background(page)).toBe("rgb(0, 0, 0)");
});

test("a classic scheme is installed (no network), chosen, drawn in the editor and removed", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  for (const id of ["adv", "more-schemes"]) await page.locator(`details#${id} > summary`).click();
  const dracula = page.locator('[data-scheme="dracula"]');
  await expect(dracula.getByRole("radio")).toBeDisabled();
  await dracula.getByRole("button", { name: "Install Dracula" }).click();
  await expect(dracula.getByRole("radio")).toBeEnabled();
  await dracula.getByRole("radio").check();
  await expect.poll(() => stored(app, "appearance.installedSchemes")).toBe("dracula");
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe("dracula");
  await expect(page.locator("#pv-note").filter({ hasText: "Dracula, 14 px." })).toBeVisible();
  await openNotes(page, app);
  await expect.poll(() => background(page)).toBe("rgb(40, 42, 54)");
  await openApp(page, app, "#/settings/appearance");
  await page.locator("details#more-schemes > summary").click();
  await page.locator('[data-scheme="dracula"]').getByRole("button", { name: "Remove Dracula" }).click();
  await expect.poll(() => stored(app, "appearance.installedSchemes")).toBe("");
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe("default");
});

test("Reset puts every value back, and the agent's own settings are untouched", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  await page.getByRole("group", { name: "Size of the interface" }).getByRole("button", { name: "115 %" }).click();
  await page.getByRole("button", { name: "Larger" }).click();
  await page.getByRole("group", { name: "Letters of the interface" }).getByRole("button", { name: "System" }).click();
  await page.getByRole("group", { name: "Colour theme" }).getByRole("button", { name: "Light" }).click();
  await expect.poll(() => stored(app, "appearance.theme")).toBe("light");
  await expect.poll(() => stored(app, "appearance.editorFontSize")).toBe(15);
  for (const id of ["adv", "reset-row"]) await page.locator(`details#${id} > summary`).click();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect.poll(() => stored(app, "appearance.theme")).toBe("system");
  await expect.poll(() => stored(app, "appearance.interfaceScale")).toBe(100);
  await expect.poll(() => stored(app, "appearance.editorFontSize")).toBe(14);
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe("default");
  await expect.poll(() => stored(app, "appearance.interfaceLetters")).toBe("sans");
  await expect(page.locator("#reset-note")).toContainText("Now: System, 100 %, IBM Plex Sans, 14 px, Default.");
  // A project never imposes appearance: its scope is refused.
  const refused = await app.call("settings.set", { scope: "project", key: "appearance.interfaceScale", value: 150 }).then(() => false, () => true);
  expect(refused).toBe(true);
});

test("the title bar's theme menu and this page are one setting", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await expect(page.getByRole("group", { name: "Colour theme" }).getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => stored(app, "appearance.theme")).toBe("light");
  await page.getByRole("group", { name: "Colour theme" }).getByRole("button", { name: "Dark" }).click();
  await expect(page.getByRole("button", { name: "Theme: Dark" })).toBeVisible();
  await expect.poll(() => stored(app, "appearance.theme")).toBe("dark");
});

test("what is chosen while the server is still answering stays chosen", async ({ page, app }) => {
  let release = () => {};
  let first = true;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const real = app.server.handle.bind(app.server);
  app.server.handle = async (request) => {
    const answer = await real(request);
    // Only the first one, which is the interface reading its own look: a browser keeps few connections open.
    if ((request as { method: string }).method === "settings.get" && first) { first = false; await held; }
    return answer;
  };
  await openApp(page, app, "#/settings/appearance");
  await page.getByRole("combobox", { name: "Language of the interface" }).selectOption("es");
  await expect(page.getByRole("heading", { level: 1, name: "Apariencia" })).toBeVisible();
  await expect.poll(async () => { release(); return stored(app, "appearance.language"); }).toBe("es");
  await page.waitForTimeout(300);
  await expect(page.getByRole("heading", { level: 1, name: "Apariencia" })).toBeVisible();
});

test("the colours of the person's VS Code come from its file, are chosen, kept and removed", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  for (const id of ["adv", "more-schemes"]) await page.locator(`details#${id} > summary`).click();
  const schemes = page.locator("details#more-schemes");
  const bring = async (name: string, text: string) => {
    const choosing = page.waitForEvent("filechooser");
    await schemes.getByRole("button", { name: "Add a scheme from a file…" }).press("Enter");
    await (await choosing).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
  };
  await bring("notes.json", "{}");
  await expect(schemes).toContainText("notes.json has no colours for the text.");
  await bring("mine.json", '{ "name": "Mine", "type": "dark", "colors": { "editor.background": "#120024", }, // mine\n "tokenColors": [{ "scope": "comment", "settings": { "foreground": "#80ff80" } }] }');
  await expect(schemes).not.toContainText("has no colours");
  await expect(page.locator('[data-scheme="own-mine"]')).toHaveClass(/is-picked/);
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe("own-mine");
  await openNotes(page, app);
  await expect.poll(() => background(page)).toBe("rgb(18, 0, 36)");
  await openApp(page, app, "#/settings/appearance");
  await page.locator("details#more-schemes > summary").click();
  await page.locator('[data-scheme="own-mine"]').getByRole("button", { name: "Remove Mine" }).click();
  await expect.poll(() => stored(app, "appearance.ownSchemes")).toBe("[]");
  await expect.poll(() => stored(app, "appearance.editorScheme")).toBe("default");
});

test("the colours of the pages of a PDF are chosen here too", async ({ page, app }) => {
  await openApp(page, app, "#/settings/appearance");
  const pages = page.getByRole("group", { name: "Colours of PDF pages" });
  await expect(pages.getByRole("button", { name: "Follow the theme" })).toHaveAttribute("aria-pressed", "true");
  await pages.getByRole("button", { name: "As printed" }).click();
  await expect.poll(() => stored(app, "appearance.pdfPages")).toBe("original");
  await expect(page.locator("html")).toHaveAttribute("data-pages", "original");
});

test("high contrast is for the whole window, in both themes, and is what the computer asks for until the person chooses", async ({ page, app }) => {
  await page.emulateMedia({ contrast: "more" });
  await openApp(page, app, "#/settings/appearance");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-contrast", "high");
  const muted = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ink-muted").trim());
  const usual = { light: "#5b626a", dark: "#9aa1a8" }[(await page.evaluate(() => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"))) as "light" | "dark"];
  expect(await muted()).not.toBe(usual);
  await page.emulateMedia({ contrast: "no-preference" });
  await expect(html).not.toHaveAttribute("data-contrast");
  expect(await muted()).toBe(usual);

  await page.locator("details#adv > summary").click();
  await page.locator("details#contrast > summary").click();
  const high = page.getByRole("switch", { name: "High contrast" });
  await expect(high).toHaveAttribute("aria-checked", "false");
  await high.press("Space");
  await expect(high).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => stored(app, "appearance.contrast")).toBe("high");
  await openApp(page, app, "#/library");
  await expect(html).toHaveAttribute("data-contrast", "high");
});

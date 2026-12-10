import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { installFakeLtex } from "../../../packages/workbench-server/test-fixtures/install-fake-ltex.mjs";
import { root } from "./fixtures.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { seedReferencesParity } from "./manuscript-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * Grammar and spelling in the manuscript editor (M8b). The checker is a stand-in LTeX+ that speaks the real protocol over
 * stdio (`test-fixtures/fake-ltex.mjs`: it finds the word `tset` and the words `results shows`): the application starts it,
 * asks it and draws what it answers. The real LTeX+ is `tests/live/electron-grammar.mjs`.
 */
const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
const ltexHome = (app: LibraryApp) => join(dirname(app.fixture.registry), "tools", "ltex-plus");
const SAMPLE = "\nWe ran a tset of the code. The results shows it is stable.\n";
const MOCKUP = readFileSync(join(root, "docs/design/mockups/context-menus.html"), "utf8");

async function open(page: Page, app: LibraryApp, options: { installed?: boolean; args?: string[] } = {}) {
  if (options.installed !== false) installFakeLtex(ltexHome(app), { args: options.args ?? [] });
  await seedReferencesParity(app);
  await fakeLatexmk(app, "built");
  await openApp(page, app, "#/manuscript");
  await source(page).waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Fatigue life of bonded joints");
}
const type = async (page: Page, text = SAMPLE) => {
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
};
const status = (page: Page) => page.getByRole("contentinfo", { name: "Status bar" });
const squiggles = (page: Page) => page.locator(".monaco-editor .squiggly-warning");
/** Whether the editor shows `needle`, wherever the long lines wrap and however the spaces are written. */
const lineText = async (page: Page, needle: string) =>
  (await page.locator(".monaco-editor .view-lines").innerText()).replace(/[\s\u00a0]+/g, "").includes(needle.replace(/\s+/g, ""));
const projectFile = (app: LibraryApp, ...parts: string[]) => join(app.fixture.projectDir, ...parts);
/** The word under the first squiggle, right-clicked. */
async function rightClickFinding(page: Page) {
  const box = await squiggles(page).first().boundingBox();
  if (!box) throw new Error("no squiggle");
  await page.mouse.click(box.x + box.width / 2, box.y + 8, { button: "right" });
}

test("the text being typed, saved or not, is checked: squiggles are drawn and the status bar counts them", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(status(page).getByRole("button", { name: /2 grammar/ })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(2);
  // The text was never saved: the file on disk has none of it.
  expect(readFileSync(projectFile(app, "manuscript", "main.tex"), "utf8")).not.toContain("tset");
  await expect(status(page).getByRole("button", { name: /2 grammar/ })).toHaveAttribute("title", "Grammar and spelling findings (LTeX+)");
  // The squiggle is the mockup's: a 1.5px wave in the inconclusive colour.
  const wave = await squiggles(page).first().evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundColor, mask: style.maskImage || style.webkitMaskImage };
  });
  expect(wave.mask).toContain("svg");
  expect(wave.background).not.toBe("rgba(0, 0, 0, 0)");
});

test("the status bar says it is checking until LTeX+ answers (the first check starts it), then counts", async ({ page, app }) => {
  await open(page, app, { args: ["--start-ms", "2500"] });
  await expect(status(page).getByRole("button", { name: "grammar: checking" })).toBeVisible();
  await expect(status(page).getByRole("button", { name: "grammar: checking" })).toHaveAttribute("title", /takes about ten seconds/);
  await type(page);
  await expect(status(page).getByRole("button", { name: /2 grammar/ })).toBeVisible({ timeout: 30_000 });
});

test("a finding's tooltip is the mockup's: the message, the fix and Ignore this rule as buttons, the source under them", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  const box = await squiggles(page).first().boundingBox();
  await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 8);
  const tip = page.getByRole("tooltip");
  await expect(tip.locator(".cm-diagnosticText")).toHaveText("'tset': Possible spelling mistake found.");
  await expect(tip.getByRole("button")).toHaveText(["test", "Ignore this rule"]);
  await expect(tip.locator(".cm-diagnosticSource")).toHaveText("LTeX+ · MORFOLOGIK_RULE_EN_US");
  // The same markup and order as manuscript-editor.js's tooltip (read from the running mockup in the shots spec): text, actions, source.
  expect(await tip.locator("li > *").evaluateAll((nodes) => nodes.map((n) => n.className))).toEqual(["cm-diagnosticText", "cm-diagnosticAction", "cm-diagnosticAction", "cm-diagnosticSource"]);
  // Above the word, and it goes when the pointer leaves.
  const at = await tip.boundingBox();
  expect((at?.y ?? 0) + (at?.height ?? 0)).toBeLessThanOrEqual((box?.y ?? 0) + 2);
  await page.mouse.move(5, 5);
  await expect(tip).toHaveCount(0);
  // A key pressed in the editor takes the tooltip away (the keyboard has Ctrl+.).
  await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 8);
  await expect(tip).toBeVisible();
  await source(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tip).toHaveCount(0);
  // The fix button writes the replacement where the finding is.
  await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 8);
  await tip.getByRole("button", { name: "Action: test." }).click();
  await expect.poll(() => lineText(page, "We ran a test of the code")).toBe(true);
  await expect(tip).toHaveCount(0);
});

test("the tooltip's Ignore this rule stops the rule in the project", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  const second = squiggles(page).nth(1);
  const box = await second.boundingBox();
  await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 8);
  const tip = page.getByRole("tooltip");
  await expect(tip.locator(".cm-diagnosticSource")).toContainText("LTeX+ · ");
  await tip.getByRole("button", { name: "Action: Ignore this rule." }).click();
  await expect(squiggles(page)).toHaveCount(1, { timeout: 30_000 });
  expect(Object.values(JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8")).ignoredRules).flat()).toHaveLength(1);
});

test("typing is never held up by a check, and only the newest text's findings are drawn", async ({ page, app }) => {
  await open(page, app, { args: ["--check-ms", "1500"] });
  await type(page, "\nwords ");
  await expect(status(page).getByRole("button", { name: /grammar/ })).toBeVisible();
  const started = Date.now();
  await page.keyboard.type("and more words while a check may be running, typed at once");
  expect(Date.now() - started).toBeLessThan(5000);
  await expect.poll(() => lineText(page, "typed at once")).toBe(true);
  await page.keyboard.type(" a tset");
  await expect(status(page).getByRole("button", { name: /1 grammar/ })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(1);
});

test("on a finding the menu is the 'on a grammar finding' card: the replacements apply as one undoable edit", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  await rightClickFinding(page);
  const menu = page.getByRole("menu", { name: "Editor, grammar finding" });
  await expect(menu).toBeVisible();
  // One reading for both: the app's menu and the card of the mockup, with what differs by content (the note, the suggestions) masked.
  const read = (nodes: Element[]) =>
    nodes.map((n) => {
      if (n.matches(".menu-sep")) return "separator";
      if (n.matches(".menu-note")) return "note";
      if (n.classList.contains("is-lead")) return "lead";
      const copy = n.cloneNode(true) as HTMLElement;
      const hint = copy.querySelector(".hint")?.textContent ?? "";
      for (const part of copy.querySelectorAll(".hint, svg")) part.remove();
      return `${copy.textContent?.trim()} | ${hint} | ${n.getAttribute("aria-haspopup") ?? ""}`;
    });
  const shown = await menu.locator(".menu-item, .menu-sep, .menu-note").evaluateAll(read);
  const mockup = await page.context().newPage();
  await mockup.setContent(MOCKUP, { waitUntil: "domcontentloaded" });
  const drawn = await mockup
    .locator("article.cm-card", { has: mockup.locator("h2", { hasText: "on a grammar finding" }) })
    .locator(".cm-menu")
    .locator(".menu-item, .menu-sep, .menu-note")
    .evaluateAll(read);
  await mockup.close();
  expect(drawn.slice(0, 4)).toEqual(["note", "lead", "lead", "separator"]);
  expect(shown).toEqual(drawn);
  expect(await menu.locator(".menu-note").innerText()).toBe("'tset': Possible spelling mistake found.");
  expect(await menu.locator(".is-lead").allInnerTexts()).toEqual(["test", "set"]);
  await menu.getByRole("menuitem", { name: "test", exact: true }).click();
  await expect.poll(() => lineText(page, "We ran a test of the code")).toBe(true);
  expect(await lineText(page, "tset")).toBe(false);
  await expect(page.getByRole("menu", { name: "Editor, grammar finding" })).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  await expect(status(page).getByRole("button", { name: /1 grammar/ })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Control+z");
  expect(await lineText(page, "We ran a tset of the code")).toBe(true);
});

test("Add to dictionary keeps the word in the project and stops reporting it; Ignore this rule stops the rule", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  await rightClickFinding(page);
  await page.getByRole("menu", { name: "Editor, grammar finding" }).getByRole("menuitem", { name: "Add to dictionary" }).click();
  await expect(status(page).getByRole("button", { name: /1 grammar/ })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(1);
  const saved = JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8"));
  expect(saved.dictionary).toEqual({ "en-US": ["tset"] });
  // The remaining finding is a grammar one: its menu offers the dictionary only for a single word, the rule always.
  await rightClickFinding(page);
  const menu = page.getByRole("menu", { name: "Editor, grammar finding" });
  await expect(menu.getByRole("menuitem", { name: "Add to dictionary" })).toHaveAttribute("aria-disabled", "true");
  await expect(menu.getByRole("menuitem", { name: "Add to dictionary" })).toHaveAttribute("title", /more than one word/);
  await menu.getByRole("menuitem", { name: "Ignore this rule" }).click();
  await expect(status(page).getByRole("button", { name: /0 grammar/ })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(0);
  expect(JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8")).ignoredRules).toEqual({ "en-US": ["SUBJECT_VERB_AGREEMENT"] });
});

test("Ctrl+. offers the replacements, the dictionary and the rule at the caret, and Enter applies one", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  await source(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
  for (let n = 0; n < 12; n++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+.");
  const list = page.getByRole("listbox");
  await expect(list.getByRole("option", { name: /Replace with “test”/ })).toBeVisible();
  await expect(list.getByRole("option", { name: /Replace with “set”/ })).toBeVisible();
  await expect(list.getByRole("option", { name: /Add “tset” to the dictionary/ })).toBeVisible();
  await expect(list.getByRole("option", { name: /Ignore this rule/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => lineText(page, "We ran a test of the code")).toBe(true);
});

test("a manuscript with LTeX+ not installed is not checked: the status item says so and leads to Settings", async ({ page, app }) => {
  await open(page, app, { installed: false });
  await type(page);
  const item = status(page).getByRole("link", { name: "grammar: not installed" });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toHaveAttribute("href", "#/settings/latex");
  await expect(item).toHaveAttribute("title", /not installed.*Settings/);
  await expect(squiggles(page)).toHaveCount(0);
  await item.click();
  await expect(page.getByRole("heading", { name: "Grammar and spelling" })).toBeVisible();
});

test("a checker that cannot run is said so, and writing goes on", async ({ page, app }) => {
  await open(page, app, { args: ["--die-at-start"] });
  await type(page);
  const item = status(page).getByRole("button", { name: "grammar: stopped" });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toHaveAttribute("title", /^LTeX\+ stopped and is not checking this manuscript: /);
  await expect(squiggles(page)).toHaveCount(0);
  await page.keyboard.type(" still typing");
  await expect.poll(() => lineText(page, "still typing")).toBe(true);
});

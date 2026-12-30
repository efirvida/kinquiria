import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { installFakeLtex } from "../../../packages/workbench-server/test-fixtures/install-fake-ltex.mjs";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { openState, panel, seedReferencesParity, statusBar as status } from "./manuscript-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * Grammar and spelling in the manuscript editor (M8b). The checker is a stand-in LTeX+ that speaks the real protocol over
 * stdio (`test-fixtures/fake-ltex.mjs`: it finds the word `tset` and the words `results shows`): the application starts it,
 * asks it and draws what it answers. The real LTeX+ is `tests/live/electron-grammar.mjs`.
 */
const source = (page: Page) => page.getByRole("textbox", { name: "main.tex source" });
const ltexHome = (app: LibraryApp) => join(dirname(app.fixture.registry), "tools", "ltex-plus");
const SAMPLE = "\nWe ran a tset of the code. The results shows it is stable.\n";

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
  await expect(status(page).getByRole("button", { name: "2 in spelling and grammar" })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(2);
  // The text was never saved: the file on disk has none of it.
  expect(readFileSync(projectFile(app, "manuscript", "main.tex"), "utf8")).not.toContain("tset");
  await expect(status(page).getByRole("button", { name: "2 in spelling and grammar" })).toHaveAttribute("title", "Spelling and grammar");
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
  await expect(status(page).getByText("Checking the spelling…")).toBeVisible();
  await type(page);
  await expect(status(page).getByRole("button", { name: "2 in spelling and grammar" })).toBeVisible({ timeout: 30_000 });
});

test("a finding's tooltip is the mockup's: the message, the fix and Ignore this rule as buttons, the source under them", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  const box = await squiggles(page).first().boundingBox();
  await page.mouse.move((box?.x ?? 0) + 6, (box?.y ?? 0) + 8);
  const tip = page.getByRole("tooltip");
  await expect(tip.locator(".cm-diagnosticText")).toHaveText("'tset': Possible spelling mistake found.");
  await expect(tip.getByRole("button")).toHaveText(["test", "Ignore this rule in the project"]);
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
  await tip.getByRole("button", { name: "Action: Ignore this rule in the project." }).click();
  await expect(squiggles(page)).toHaveCount(1, { timeout: 30_000 });
  expect(Object.values(JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8")).ignoredRules).flat()).toHaveLength(1);
});

test("typing is never held up by a check, and only the newest text's findings are drawn", async ({ page, app }) => {
  await open(page, app, { args: ["--check-ms", "1500"] });
  await type(page, "\nwords ");
  const started = Date.now();
  await page.keyboard.type("and more words while a check may be running, typed at once");
  expect(Date.now() - started).toBeLessThan(5000);
  await expect.poll(() => lineText(page, "typed at once")).toBe(true);
  await page.keyboard.type(" a tset");
  await expect(status(page).getByRole("button", { name: "1 in spelling and grammar" })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(1);
});

test("on a mistake the menu starts with what to write instead, and applies it as one undo", async ({ page, app }) => {
  // The rows are compared with the page in manuscript-context-menu.spec.ts.
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  await rightClickFinding(page);
  const menu = page.getByRole("menu", { name: "Spelling: “tset”" });
  await expect(menu.getByRole("menuitem").locator("b")).toHaveText(["test", "set"]);
  await menu.getByRole("menuitem", { name: "test", exact: true }).click();
  await expect.poll(() => lineText(page, "We ran a test of the code")).toBe(true);
  expect(await lineText(page, "tset")).toBe(false);
  await expect(menu).toHaveCount(0);
  await expect(source(page)).toBeFocused();
  await expect(status(page).getByRole("button", { name: "1 in spelling and grammar" })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Control+z");
  expect(await lineText(page, "We ran a tset of the code")).toBe(true);
});

test("Add to dictionary keeps the word in the project and stops reporting it; Ignore this rule stops the rule", async ({ page, app }) => {
  await open(page, app);
  await type(page);
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  await rightClickFinding(page);
  await page.getByRole("menuitem", { name: "Add to the dictionary" }).click();
  await expect(status(page).getByRole("button", { name: "1 in spelling and grammar" })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(1);
  const saved = JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8"));
  expect(saved.dictionary).toEqual({ "en-US": ["tset"] });
  // The remaining finding is a grammar one: its menu offers the dictionary only for a single word, the rule always.
  await rightClickFinding(page);
  const menu = page.getByRole("menu", { name: "Grammar: “results shows”" });
  await expect(menu.getByRole("menuitem", { name: "Add to the dictionary" })).toHaveAttribute("aria-disabled", "true");
  await expect(menu.getByRole("menuitem", { name: "Add to the dictionary" })).toHaveAttribute("title", "The dictionary takes one word, and this is more than one.");
  await menu.getByRole("menuitem", { name: "Ignore this rule in the project" }).click();
  await expect(squiggles(page)).toHaveCount(0, { timeout: 30_000 });
  await expect(status(page).getByRole("button", { name: /in spelling and grammar/ })).toHaveCount(0);
  expect(JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8")).ignoredRules).toEqual({ "en-US": ["SUBJECT_VERB_AGREEMENT"] });
});

test("Ignore it here stops one finding in its sentence, and the same mistake in another one is still marked", async ({ page, app }) => {
  await open(page, app);
  await type(page, "\nThe results shows it is stable. Again the results shows it.\n");
  await expect(squiggles(page)).toHaveCount(2, { timeout: 30_000 });
  await rightClickFinding(page);
  await page.getByRole("menuitem", { name: "Ignore it here" }).click();
  await expect(squiggles(page)).toHaveCount(1, { timeout: 30_000 });
  const saved = JSON.parse(readFileSync(projectFile(app, ".kinquiria", "grammar.json"), "utf8"));
  expect(saved.ignoredHere["en-US"]).toHaveLength(1);
  expect(saved.ignoredRules).toEqual({});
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

test("the count opens the Writing list, and a row of it goes to its line", async ({ page, app }) => {
  await openState(page, app, "writing");
  const rows = panel(page).locator(".fx-row");
  await expect(rows).toHaveText([/^main\.tex:16“results shows”: write results show$/]);
  await rows.first().click();
  await expect(status(page).getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 16,/);
  await expect(panel(page)).toBeVisible();
});

test("without the checker the status bar says so and leads to Settings", async ({ page, app }) => {
  await open(page, app, { installed: false });
  await type(page);
  const item = status(page).getByRole("link", { name: "No spelling check" });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toHaveAttribute("title", "The checker is not installed. Set it up in Settings, Writing.");
  await expect(squiggles(page)).toHaveCount(0);
  await item.click();
  await expect(page).toHaveURL(/#\/settings\/latex$/);
  await expect(page.getByRole("heading", { name: "Grammar and spelling" })).toBeVisible();
});

test("a checker that stopped is said so, writing goes on, and one press starts it again", async ({ page, app }) => {
  await open(page, app, { args: ["--die-at-start"] });
  await type(page);
  const item = status(page).getByRole("button", { name: "Spelling check stopped" });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toHaveAttribute("title", /^The checker ended( \d+ times in a row)?\. Press to start it again\.$/);
  await expect(squiggles(page)).toHaveCount(0);
  await page.keyboard.type(" still typing");
  await expect.poll(() => lineText(page, "still typing")).toBe(true);
  installFakeLtex(ltexHome(app), { args: [] });
  await item.click();
  await expect(status(page).getByRole("button", { name: "2 in spelling and grammar" })).toBeVisible({ timeout: 30_000 });
  await expect(squiggles(page)).toHaveCount(2);
});

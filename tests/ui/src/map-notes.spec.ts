import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";
import { expect, type Locator, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { seedMapParity } from "./map-parity.ts";

/**
 * Notes listed, read and edited in "Maps and notes" (ADR-0067 d.4, L7), against the real server over a project that has
 * the notes map.html draws. The file system is looked at too: a note is a file of `.kinquiria/notes/`, and the Files view
 * shows nothing new.
 */

const note = (app: LibraryApp, name: string) => layoutPath(app.fixture.projectDir, "notes", `${name}.md`);
const read = (app: LibraryApp, name: string) => readFileSync(note(app, name), "utf8");
const notes = (page: Page) => page.getByRole("tree", { name: "Notes", exact: true });
const row = (page: Page, name: RegExp | string) => notes(page).getByRole("treeitem", { name });
const pane = (page: Page, name: string) => page.getByRole("region", { name: `Note: ${name}.md` });
const SPECTRUM = "spectrum-loading-hypotheses";
const unsaved = (page: Page) => page.getByRole("img", { name: "Unsaved changes" });

async function open(page: Page, app: LibraryApp) {
  await seedMapParity(app);
  await openApp(page, app, "#/map");
  await expect(row(page, SPECTRUM)).toBeVisible();
}

/** The Monaco editor of the open note: focused, with its caret at the end of the text. */
async function editor(page: Page, name: string): Promise<Locator> {
  const box = page.getByRole("textbox", { name: `${name}.md`, exact: true });
  await box.waitFor({ state: "attached" });
  await box.focus();
  await page.keyboard.press("ControlOrMeta+End");
  return box;
}

const rootEntries = (app: LibraryApp) => readdirSync(app.fixture.projectDir).sort();

test("the Notes tree lists every note with where it lives and how many places use it", async ({ page, app }) => {
  await open(page, app);
  await expect(notes(page).getByRole("treeitem")).toHaveCount(6);
  await expect(page.locator(".section-label").filter({ hasText: /^Notes/ }).locator(".count")).toHaveText("6");
  await expect(page.getByRole("tree", { name: "All project notes" }).getByRole("treeitem", { name: /^All notes/ })).toContainText("6");
  // The icon of a row says where the note lives; it is the front matter's `type` (ADR-0063).
  await expect(row(page, /okonkwo-2019-p3-load-ratio/).getByRole("img", { name: "On a source" })).toBeVisible();
  await expect(row(page, /b2-residuals/).getByRole("img", { name: "On a notebook cell" })).toBeVisible();
  await expect(row(page, /interface-failure-modes/).getByRole("img", { name: "Free note" })).toBeVisible();
  // A map that has the note on its canvas, and a note that links to it, are uses; the others have no count.
  await expect(row(page, /okonkwo-2019-p3-load-ratio/).locator(".trail")).toHaveAttribute("title", "Used in 1 places");
  await expect(row(page, /rainflow-counting-vs-blocks/).locator(".trail")).toHaveAttribute("title", "Used in 1 places");
  await expect(row(page, /interface-failure-modes/).locator(".trail")).toHaveCount(0);
  // "All notes" is a view that has no page yet.
  await expect(page.getByRole("tree", { name: "All project notes" }).getByRole("treeitem", { name: /^All notes/ })).toHaveAttribute("aria-disabled", "true");
});

test("a note opens in Reading with its tags, links, backlinks, and a link to a missing note says so", async ({ page, app }) => {
  await open(page, app);
  await expect(page.getByRole("region", { name: "Notes", exact: true })).toContainText("Open a note from the list.");
  await row(page, SPECTRUM).click();
  const reading = pane(page, SPECTRUM);
  await expect(reading.getByRole("heading", { level: 1, name: "Spectrum loading hypotheses" })).toBeVisible();
  await expect(reading.locator(".note-meta .tag")).toHaveText(["fatigue", "spectrum-loading"]);
  await expect(reading.getByRole("button", { name: "Reading", exact: true })).toHaveAttribute("aria-pressed", "true");
  // The front matter is not drawn as prose.
  await expect(reading).not.toContainText("tags:");
  // [[Rainflow counting vs cycle blocks]] is the note `rainflow-counting-vs-blocks` (by its title); [[Test plan B3]] is none.
  const found = reading.getByRole("link", { name: "Rainflow counting vs cycle blocks" });
  await expect(found).not.toHaveClass(/is-missing/);
  const missing = reading.getByRole("link", { name: "Test plan B3" });
  await expect(missing).toHaveClass(/is-missing/);
  await expect(missing).toHaveAttribute("title", "[[Test plan B3]] does not exist yet. Click to create it.");
  // The claim chip is the ledger's, which has no method: drawn and unavailable.
  await expect(reading.getByRole("button", { name: /Claim C-004/ })).toHaveAttribute("aria-disabled", "true");
  // A link followed is a note opened.
  await found.click();
  await expect(pane(page, "rainflow-counting-vs-blocks").getByRole("heading", { level: 1, name: "Rainflow counting vs cycle blocks" })).toBeVisible();
  // Its backlinks: the note that links to it. Followed, they open that note.
  const foot = page.getByRole("button", { name: /^Backlinks/ });
  await expect(foot).toContainText("(1)");
  await expect(page.getByRole("list").filter({ has: page.locator(".kind") }).getByText("note", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Spectrum loading hypotheses" }).click();
  await expect(pane(page, SPECTRUM)).toBeVisible();
  // The backlinks fold.
  await foot.click();
  await expect(foot).toHaveAttribute("aria-expanded", "false");
  // The tab closes the note.
  await page.getByRole("img", { name: `Close ${SPECTRUM}.md` }).click();
  await expect(page.getByRole("tab", { name: new RegExp(`^${SPECTRUM}`) })).toHaveCount(0);
});

test("a note is edited in the app's text editor and Ctrl+S writes the file in the notes folder, and only that file", async ({ page, app }) => {
  await open(page, app);
  const before = read(app, SPECTRUM);
  const root = rootEntries(app);
  await row(page, SPECTRUM).click();
  await pane(page, SPECTRUM).getByRole("button", { name: "Editing", exact: true }).click();
  await expect(pane(page, SPECTRUM).getByRole("button", { name: "Editing", exact: true })).toHaveAttribute("aria-pressed", "true");
  await editor(page, SPECTRUM);
  await page.keyboard.type("\nA new thought on δσ.\n");
  await expect(unsaved(page)).toBeVisible();
  expect(read(app, SPECTRUM), "nothing is written before Save").toBe(before);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, SPECTRUM)).toBe(`${before}\nA new thought on δσ.\n`);
  // Reading shows what was written.
  await pane(page, SPECTRUM).getByRole("button", { name: "Reading", exact: true }).click();
  await expect(pane(page, SPECTRUM)).toContainText("A new thought on δσ.");
  expect(rootEntries(app), "the project root is as it was").toEqual(root);
  expect(existsSync(layoutPath(app.fixture.projectDir, "notes", `${SPECTRUM}.md`))).toBe(true);
});

test("a note that is a reference keeps its front matter: the server refuses a text that loses it", async ({ page, app }) => {
  await open(page, app);
  await app.call("notes.create", { title: "A reference" });
  await expect(row(page, /a-reference/)).toBeVisible();
  const text = read(app, "a-reference");
  expect(text).toMatch(/^---\nid: R-[0-9a-f]{8}\n/);
  await row(page, /a-reference/).click();
  await pane(page, "a-reference").getByRole("button", { name: "Editing", exact: true }).click();
  await editor(page, "a-reference");
  // The front matter is the editor's first lines: select it all and replace it with words.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Only words.");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("alert").filter({ hasText: /front matter/ })).toBeVisible();
  expect(read(app, "a-reference"), "the file is untouched").toBe(text);
  await expect(unsaved(page)).toBeVisible();
});

test("a file that changed under unsaved text is a conflict: Reload theirs or Keep mine", async ({ page, app }) => {
  await open(page, app);
  await row(page, SPECTRUM).click();
  await pane(page, SPECTRUM).getByRole("button", { name: "Editing", exact: true }).click();
  await editor(page, SPECTRUM);
  await page.keyboard.type("\nMine.\n");
  await expect(unsaved(page)).toBeVisible();
  appendFileSync(note(app, SPECTRUM), "\nTheirs.\n");
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  // Saving meets the newer file too, and writes nothing.
  await page.keyboard.press("ControlOrMeta+s");
  expect(read(app, SPECTRUM)).toContain("Theirs.");
  expect(read(app, SPECTRUM)).not.toContain("Mine.");
  // Keep mine writes the person's text over it.
  await card.getByRole("button", { name: "Keep mine (overwrite)" }).click();
  await expect(card).toHaveCount(0);
  expect(read(app, SPECTRUM)).toContain("Mine.");
  expect(read(app, SPECTRUM)).not.toContain("Theirs.");
  await expect(unsaved(page)).toHaveCount(0);
  // And again, taking theirs.
  await editor(page, SPECTRUM);
  await page.keyboard.type("\nMore of mine.\n");
  writeFileSync(note(app, SPECTRUM), "# Theirs only\n");
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Reload theirs" }).click();
  await expect(card).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, SPECTRUM)).toBe("# Theirs only\n");
  await pane(page, SPECTRUM).getByRole("button", { name: "Reading", exact: true }).click();
  await expect(pane(page, SPECTRUM).getByRole("heading", { level: 1, name: "Theirs only" })).toBeVisible();
});

test("a note changed from outside while nothing is unsaved is read again", async ({ page, app }) => {
  await open(page, app);
  await row(page, SPECTRUM).click();
  await expect(pane(page, SPECTRUM)).toContainText("Working hypotheses");
  writeFileSync(note(app, SPECTRUM), "# Rewritten elsewhere\n");
  await expect(pane(page, SPECTRUM).getByRole("heading", { level: 1, name: "Rewritten elsewhere" })).toBeVisible({ timeout: 15_000 });
});

test("+ makes a note: its file is in the notes folder, it opens for writing, and the project root and the Files view gain nothing", async ({ page, app }) => {
  await open(page, app);
  const root = rootEntries(app);
  await page.getByRole("button", { name: "New map or note" }).click();
  const dialog = page.getByRole("dialog", { name: "New map or note" });
  await expect(dialog.getByRole("button", { name: "Note", exact: true })).toHaveAttribute("aria-pressed", "true");
  // A title the server would refuse is said before the request, and nothing can be created.
  await dialog.getByRole("textbox", { name: "Note title" }).fill("x".repeat(121));
  await expect(dialog.getByText("A title has at most 120 characters.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Create note" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Note title" }).fill("Señal de fatiga: ¿qué pasó?");
  await dialog.getByRole("button", { name: "Create note" }).click();
  await expect(dialog).toHaveCount(0);
  const file = layoutRelative("notes", "senal-de-fatiga-que-paso.md");
  expect(existsSync(join(app.fixture.projectDir, file))).toBe(true);
  expect(read(app, "senal-de-fatiga-que-paso")).toMatch(/\ntitle: "Señal de fatiga: ¿qué pasó\?"\n[\s\S]*\n# Señal de fatiga: ¿qué pasó\?\n/);
  await expect(row(page, /senal-de-fatiga-que-paso/)).toHaveAttribute("aria-selected", "true");
  // It opens for writing, and what is typed is saved in it.
  await expect(pane(page, "senal-de-fatiga-que-paso").getByRole("button", { name: "Editing", exact: true })).toHaveAttribute("aria-pressed", "true");
  await editor(page, "senal-de-fatiga-que-paso");
  await page.keyboard.type("\nR = 0.1.\n");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, "senal-de-fatiga-que-paso")).toContain("R = 0.1.");
  // The same title again does not overwrite it.
  await page.getByRole("button", { name: "New map or note" }).click();
  await page.getByRole("textbox", { name: "Note title" }).fill("Señal de fatiga: ¿qué pasó?");
  await page.getByRole("button", { name: "Create note" }).click();
  await expect(row(page, /senal-de-fatiga-que-paso-2/)).toBeVisible();
  expect(read(app, "senal-de-fatiga-que-paso")).toContain("R = 0.1.");
  // Nothing else appeared: not at the root, and not in the Files view.
  expect(rootEntries(app)).toEqual(root);
  await openApp(page, app, "#/files");
  const tree = page.getByRole("tree", { name: "Project files" });
  await expect(tree.getByRole("treeitem").first()).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /kinquiria|senal-de-fatiga/i })).toHaveCount(0);
  await expect(tree.getByRole("treeitem", { name: /^notes\// })).toHaveCount(0);
});

test("a note a link names that does not exist is made by clicking the link", async ({ page, app }) => {
  await open(page, app);
  await row(page, SPECTRUM).click();
  await pane(page, SPECTRUM).getByRole("link", { name: "Test plan B3" }).click();
  await expect(row(page, /test-plan-b3/)).toHaveAttribute("aria-selected", "true");
  expect(read(app, "test-plan-b3")).toContain("# Test plan B3");
  await expect(pane(page, "test-plan-b3").getByRole("button", { name: "Editing", exact: true })).toHaveAttribute("aria-pressed", "true");
  // The link in the first note now resolves.
  await row(page, SPECTRUM).click();
  await expect(pane(page, SPECTRUM).getByRole("link", { name: "Test plan B3" })).not.toHaveClass(/is-missing/);
});

test("a note opens from the map's note node, by its menu, Enter and a double click", async ({ page, app }) => {
  await open(page, app);
  const node = page.locator('.react-flow__node[data-id="anch"]');
  await expect(node).toBeVisible();
  await node.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open note", exact: true }).click();
  await expect(pane(page, "okonkwo-2019-p3-load-ratio").getByRole("heading", { level: 1, name: "Okonkwo 2019, p. 3" })).toBeVisible();
  await expect(row(page, /okonkwo-2019-p3-load-ratio/)).toHaveAttribute("aria-selected", "true");
  // Its backlink is that map.
  await expect(page.getByRole("link", { name: "bonded-joints-early-failure" })).toBeVisible();
  await row(page, SPECTRUM).click();
  await expect(pane(page, SPECTRUM)).toBeVisible();
  await node.dblclick();
  await expect(pane(page, "okonkwo-2019-p3-load-ratio")).toBeVisible();
  await row(page, SPECTRUM).click();
  await node.focus();
  await page.keyboard.press("Enter");
  await expect(pane(page, "okonkwo-2019-p3-load-ratio")).toBeVisible();
  // A text node and a missing file have no such item.
  await page.locator('.react-flow__node[data-id="n-order"]').click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open note", exact: true })).toHaveCount(0);
});

test("leaving a note with unsaved text asks: Keep editing keeps it, Discard changes drops it", async ({ page, app }) => {
  await open(page, app);
  await row(page, SPECTRUM).click();
  await pane(page, SPECTRUM).getByRole("button", { name: "Editing", exact: true }).click();
  await editor(page, SPECTRUM);
  await page.keyboard.type("\nUnsaved.\n");
  await expect(unsaved(page)).toBeVisible();
  await row(page, /interface-failure-modes/).click();
  const ask = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await expect(ask).toContainText(`${SPECTRUM}.md has changes that are not saved.`);
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(pane(page, SPECTRUM)).toBeVisible();
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole("img", { name: `Close ${SPECTRUM}.md` }).click();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("tab", { name: new RegExp(`^${SPECTRUM}`) })).toHaveCount(0);
  expect(read(app, SPECTRUM)).not.toContain("Unsaved.");
});

test("the note and its unsaved text outlive leaving the view, and the guard for a project switch sees them", async ({ page, app }) => {
  await open(page, app);
  await row(page, SPECTRUM).click();
  await pane(page, SPECTRUM).getByRole("button", { name: "Editing", exact: true }).click();
  await editor(page, SPECTRUM);
  await page.keyboard.type("\nStill here.\n");
  await expect(unsaved(page)).toBeVisible();
  await openApp(page, app, "#/files");
  await page.getByRole("link", { name: "Maps and notes" }).click();
  await expect(pane(page, SPECTRUM)).toBeVisible();
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole("button", { name: "Editing", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reading", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("a note that is too large is refused with the reason, and the pane says it", async ({ page, app }) => {
  await open(page, app);
  writeFileSync(note(app, "huge"), `# Huge\n\n${"x".repeat(600 * 1024)}\n`);
  await expect(row(page, /huge/)).toBeVisible({ timeout: 15_000 });
  await row(page, /huge/).click();
  await expect(page.getByRole("alert").filter({ hasText: "too large to open" })).toBeVisible();
});

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { BATCH_NOTES, choose, fileTab, openFiles, rawLog } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

const git = (dir: string, ...args: string[]): string =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args],
    { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } },
  );

/** A committed project with data/batch-notes.txt, and a log above the 2 MB edit limit. */
function seed(app: LibraryApp): { notes: string; log: string } {
  const dir = app.fixture.projectDir;
  const notes = join(dir, "data", "batch-notes.txt");
  const log = join(dir, "data", "raw-log.txt");
  writeFileSync(notes, BATCH_NOTES);
  writeFileSync(log, rawLog());
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "first");
  return { notes, log };
}

const editor = (page: Page, name = "batch-notes.txt") => page.getByRole("textbox", { name, exact: true });
const tab = fileTab;

async function openNotes(page: Page): Promise<void> {
  await openFiles(page, "data/batch-notes.txt");
  await editor(page).waitFor({ state: "attached" });
}

test("edit batch-notes.txt: the tab shows a dot, Ctrl+S saves, the file changes only as typed", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  // Save has nothing to save until the person changes the text (owner, 2026-11-25).
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);

  await editor(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("  - dried overnight");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  // Nothing is written before the person saves.
  expect(readFileSync(notes, "utf8")).toBe(BATCH_NOTES);
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("Ln 20, Col 20");

  await page.keyboard.press("Control+S");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}  - dried overnight`);
  // git sees one added line and nothing removed or rewritten.
  expect(git(app.fixture.projectDir, "diff", "--numstat", "--", "data/batch-notes.txt").trim()).toBe("1\t0\tdata/batch-notes.txt");
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("Plain text");
  await expect(page.getByRole("complementary", { name: "Dock" })).toContainText("UTF-8, LF");
});

test("the Save button saves the same way as Ctrl+S", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  await editor(page).focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("# ");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(`# ${BATCH_NOTES}`);
});

test("a change outside while the buffer is dirty shows the conflict card; Keep mine overwrites", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  await editor(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("mine");
  appendFileSync(notes, "theirs\n");
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("Your text is still here and has not been saved.");
  // Nothing was overwritten while the person decides, and their text is still in the editor.
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}theirs\n`);
  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect(card).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}mine`);
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
});

test("Use the other version drops the unsaved text and shows the file as it is on disk", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  await editor(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("mine");
  writeFileSync(notes, `${BATCH_NOTES}theirs\n`);
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Use the other version" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole("main", { name: "File viewer" })).toContainText("theirs");
  await expect(page.getByRole("main", { name: "File viewer" })).not.toContainText("mine");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}theirs\n`);
});

test("a clean file that changes outside reloads without a conflict", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  writeFileSync(notes, `${BATCH_NOTES}added outside\n`);
  await expect(page.getByRole("main", { name: "File viewer" })).toContainText("added outside", { timeout: 15_000 });
  await expect(page.getByRole("alert").filter({ hasText: "The file changed outside the application" })).toHaveCount(0);
});

test("a file above the 2 MB edit limit opens read-only, with the reason", async ({ page, app }) => {
  const { log } = seed(app);
  const before = readFileSync(log, "utf8");
  await openApp(page, app, "#/files");
  await openFiles(page, "data/raw-log.txt");
  const box = editor(page, "raw-log.txt, read only");
  await box.waitFor({ state: "attached" });
  const notice = page.getByRole("status").filter({ hasText: "Read only." });
  await expect(notice).toContainText("Files over 2 MB open for reading. You can search and copy.");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("Read only · Plain text");
  await expect(page.getByRole("main", { name: "File viewer" })).toContainText("cycle=000001");

  await box.focus();
  await page.keyboard.type("typed");
  await page.keyboard.press("Control+S");
  await expect(tab(page, "raw-log.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(log, "utf8")).toBe(before);
});

test("the place in the text opens its menu: line endings and indentation are the file's, and the language is the page's", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  const place = page.getByTitle("Place in the text and kind of file");
  await expect(place).toContainText("Plain text");
  await place.click();
  await choose(page, "Line endings", "CRLF");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Dock" })).toContainText("UTF-8, CRLF");
  await page.keyboard.press("Control+S");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(BATCH_NOTES.replaceAll("\n", "\r\n"));
});

test("a Markdown file is a page, its source, or both side by side, over one text", async ({ page, app }) => {
  const dir = app.fixture.projectDir;
  writeFileSync(join(dir, "plan.md"), "# Plan\n\nFirst step.\n");
  await openApp(page, app, "#/files");
  await openFiles(page, "plan.md");
  const modes = page.getByRole("group", { name: "Show as" });
  const sheet = page.getByRole("textbox", { name: "plan.md as a page" });
  await expect(modes.getByRole("button")).toHaveText(["Page", "Source", "Both"]);
  await expect(sheet.getByRole("heading", { name: "Plan" })).toBeVisible();
  await modes.getByRole("button", { name: "Both" }).click();
  await expect(sheet).toBeVisible();
  await editor(page, "plan.md").focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Second step.");
  await expect(sheet).toContainText("Second step.");
  await modes.getByRole("button", { name: "Source" }).click();
  await expect(sheet).toHaveCount(0);
  await editor(page, "plan.md").focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("Control+b");
  await page.keyboard.press("Control+S");
  await expect(tab(page, "plan.md").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(join(dir, "plan.md"), "utf8")).toBe("# Plan\n\n**First step.**\nSecond step.");
});

test("the agent hears which file is open and which lines are selected, and no longer once the page is left", async ({ page, app }) => {
  seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  await editor(page).focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+ArrowDown");
  // What the harness reads at each message; the server of the test runs in this process.
  const looking = () => (globalThis as unknown as Record<symbol, () => unknown>)[Symbol.for("kinquiria.looking")]?.();
  await expect.poll(looking).toMatchObject({
    activeView: "files",
    openFile: { path: "data/batch-notes.txt", selection: "line 1 column 1 to line 2 column 1" },
  });
  await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Library" }).click();
  await expect.poll(looking).toEqual({ workspace: app.fixture.projectDir, activeView: "library" });
});

test("text and Markdown can be read and left with the keyboard alone, and axe finds nothing serious in them", async ({ page, app }) => {
  seed(app);
  writeFileSync(
    join(app.fixture.projectDir, "plan.md"),
    "# Plan\n\nA [link](https://example.test) and `code`.\n\n## Steps\n\n1. One\n2. Two\n\n- [ ] To do\n\n| Load | Cycles |\n| --- | --- |\n| 10 | 1000 |\n\n> A quote.\n",
  );
  const check = async (what: string) => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const bad = violations.filter(({ impact }) => impact === "serious" || impact === "critical");
    expect(bad.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(" ")).join(" | ")}`), what).toEqual([]);
  };
  await openApp(page, app, "#/files");
  await openNotes(page);
  await check("text");
  await openFiles(page, "plan.md");
  const modes = page.getByRole("group", { name: "Show as" });
  await expect(page.getByRole("textbox", { name: "plan.md as a page" })).toBeVisible();
  await check("Markdown as a page");
  await modes.getByRole("button", { name: "Both" }).press("Enter");
  await expect(editor(page, "plan.md")).toBeAttached();
  await check("Markdown, page and source");
  // Tab writes in the editor until Ctrl+M: then it goes on to the next control, and the text is as it was.
  await modes.getByRole("button", { name: "Source" }).press("Enter");
  await editor(page, "plan.md").focus();
  await page.keyboard.press("Control+m");
  await page.keyboard.press("Tab");
  await expect(editor(page, "plan.md")).not.toBeFocused();
  // The menu says that it is so, and changes it back.
  await page.getByRole("button", { name: "More for this file" }).press("Enter");
  const row = page.getByRole("menuitemcheckbox", { name: /Tab leaves the text/ });
  await expect(row).toBeChecked();
  await row.press("Enter");
  await editor(page, "plan.md").focus();
  await page.keyboard.press("Tab");
  await expect(editor(page, "plan.md")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(tab(page, "plan.md").locator(".mod-dot")).toHaveCount(0);
});

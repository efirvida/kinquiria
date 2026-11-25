import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { BATCH_NOTES, rawLog } from "./files-parity.ts";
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

const tree = (page: Page) => page.getByRole("tree", { name: "Project files" });
const editor = (page: Page, name = "batch-notes.txt") => page.getByRole("textbox", { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name.replace(".", "\\.")}`) });

async function openNotes(page: Page): Promise<void> {
  await tree(page).getByRole("treeitem", { name: /^data\// }).click();
  await tree(page).getByRole("treeitem", { name: /^batch-notes\.txt/ }).click();
  await editor(page).waitFor({ state: "attached" });
}

test("edit batch-notes.txt: the tab shows a dot, Ctrl+S saves, the file changes only as typed", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  // Save has nothing to save until the person changes the text (owner, 2026-11-25).
  await expect(page.getByRole("button", { name: /^Save/ })).toHaveAttribute("aria-disabled", "true");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);

  await editor(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("  - dried overnight");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Save/ })).not.toHaveAttribute("aria-disabled", "true");
  // Nothing is written before the person saves.
  expect(readFileSync(notes, "utf8")).toBe(BATCH_NOTES);
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("Ln 20, Col 20");

  await page.keyboard.press("Control+S");
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}  - dried overnight`);
  // git sees one added line and nothing removed or rewritten.
  expect(git(app.fixture.projectDir, "diff", "--numstat", "--", "data/batch-notes.txt").trim()).toBe("1\t0\tdata/batch-notes.txt");
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("UTF-8");
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("Plain Text");
});

test("the Save button saves the same way as Ctrl+S", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  await editor(page).focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("# ");
  await page.getByRole("button", { name: /^Save/ }).click();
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
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("Your text is still here and has not been saved.");
  // Nothing was overwritten while the person decides, and their text is still in the editor.
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}theirs\n`);
  await card.getByRole("button", { name: "Keep mine (overwrite)" }).click();
  await expect(card).toHaveCount(0);
  expect(readFileSync(notes, "utf8")).toBe(`${BATCH_NOTES}mine`);
  await expect(tab(page, "batch-notes.txt").locator(".mod-dot")).toHaveCount(0);
});

test("Reload theirs drops the unsaved text and shows the file as it is on disk", async ({ page, app }) => {
  const { notes } = seed(app);
  await openApp(page, app, "#/files");
  await openNotes(page);
  await editor(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("mine");
  writeFileSync(notes, `${BATCH_NOTES}theirs\n`);
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Reload theirs" }).click();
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
  await expect(page.getByRole("alert").filter({ hasText: "The file changed outside the app" })).toHaveCount(0);
});

test("a file above the 2 MB edit limit opens read-only, with the reason", async ({ page, app }) => {
  const { log } = seed(app);
  const before = readFileSync(log, "utf8");
  await openApp(page, app, "#/files");
  await tree(page).getByRole("treeitem", { name: /^data\// }).click();
  await tree(page).getByRole("treeitem", { name: /^raw-log\.txt/ }).click();
  const box = editor(page, "raw-log.txt, read-only");
  await box.waitFor({ state: "attached" });
  const notice = page.getByRole("status").filter({ hasText: "Read-only: too large to edit" });
  await expect(notice).toContainText("Files edits text files up to 2 MB, so it opens read-only.");
  const save = page.getByRole("button", { name: /^Save/ });
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("contentinfo", { name: "Status bar" })).toContainText("Read-only");
  await expect(page.getByRole("main", { name: "File viewer" })).toContainText("cycle=000001");

  await box.focus();
  await page.keyboard.type("typed");
  await page.keyboard.press("Control+S");
  await expect(tab(page, "raw-log.txt").locator(".mod-dot")).toHaveCount(0);
  expect(readFileSync(log, "utf8")).toBe(before);
});

import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron, expect, type Page } from "@playwright/test";
import { choose, fileTab, treeRow } from "./files-parity.ts";
import { makeProjectFolder, root } from "./fixtures.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

// ADR-0066 settlement 4: a dirty tab is never dropped silently. The questions are drawn by files-shell.js.

const ALPHA = "alpha line\n";
const BETA = "beta line\n";

function seed(app: LibraryApp): { alpha: string; beta: string; dir: string } {
  const dir = app.fixture.projectDir;
  writeFileSync(join(dir, "alpha-notes.txt"), ALPHA);
  writeFileSync(join(dir, "beta-notes.txt"), BETA);
  return { alpha: join(dir, "alpha-notes.txt"), beta: join(dir, "beta-notes.txt"), dir };
}

const editor = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const tab = fileTab;
const mark = (page: Page, name: string) => tab(page, name).locator(".mod-dot");
const ask = (page: Page) => page.getByRole("alertdialog");

async function open(page: Page, name: string): Promise<void> {
  await treeRow(page, name).click();
  await editor(page, name).waitFor({ state: "attached" });
}
/** Types a line at the end of the file, as a person does, and waits for the tab to say so. */
async function type(page: Page, name: string, text = "typed"): Promise<void> {
  await tab(page, name).click();
  await editor(page, name).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(text);
  await expect(mark(page, name)).toBeVisible();
}

test("a tab with unsaved text shows the mark with its name, before the one that closes it (#tab)", async ({ page, app }) => {
  seed(app);
  await openApp(page, app, "#/files");
  await open(page, "alpha-notes.txt");
  await open(page, "beta-notes.txt");
  await expect(page.getByRole("img", { name: "Close beta-notes.txt" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await type(page, "beta-notes.txt");
  await expect(mark(page, "beta-notes.txt")).toHaveAttribute("title", "Unsaved changes");
  await expect(tab(page, "beta-notes.txt")).toHaveAccessibleName("beta-notes.txt Unsaved changes Close beta-notes.txt");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(mark(page, "alpha-notes.txt")).toHaveCount(0);
  await expect(ask(page)).toHaveCount(0);
});

test("a clean tab closes at once, with no question", async ({ page, app }) => {
  seed(app);
  await openApp(page, app, "#/files");
  await open(page, "alpha-notes.txt");
  await open(page, "beta-notes.txt");
  await tab(page, "alpha-notes.txt").click();
  await page.getByRole("img", { name: "Close alpha-notes.txt" }).click();
  await expect(tab(page, "alpha-notes.txt")).toHaveCount(0);
  await expect(ask(page)).toHaveCount(0);
  await page.keyboard.press("Control+w");
  await expect(tab(page, "beta-notes.txt")).toHaveCount(0);
  await expect(ask(page)).toHaveCount(0);
});

test("Delete on a dirty tab asks; Cancel, the corner Close and Escape leave the tab open with its text (#one)", async ({ page, app }) => {
  const { beta } = seed(app);
  await openApp(page, app, "#/files");
  await open(page, "alpha-notes.txt");
  await open(page, "beta-notes.txt");
  await type(page, "beta-notes.txt", "kept text");
  await tab(page, "beta-notes.txt").focus();
  await page.keyboard.press("Delete");

  const dialog = ask(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName("Save changes to beta-notes.txt?");
  await expect(dialog).toHaveAccessibleDescription(/beta-notes\.txt has changes that are not saved\. If you close it without saving, they are lost\./);
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("Save changes to beta-notes.txt?");
  // The page's controls, and nothing else: the corner Close, Don’t save, Cancel, Save; Cancel has the focus.
  await expect(dialog.getByRole("button")).toHaveText(["", "Don’t save", "Cancel", "Save"]);
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toHaveAttribute("title", "Close");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(dialog.getByRole("list")).toHaveCount(0);

  // Escape answers nothing (identity.md, Modals).
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  // Cancel: the tab stays, its text stays, nothing is written, and the focus is back on the tab.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(mark(page, "beta-notes.txt")).toBeVisible();
  await expect(tab(page, "beta-notes.txt")).toBeFocused();
  expect(readFileSync(beta, "utf8")).toBe(BETA);

  // The corner Close does the same.
  await page.keyboard.press("Delete");
  await ask(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(ask(page)).toHaveCount(0);
  await expect(tab(page, "beta-notes.txt")).toBeFocused();
  await expect(mark(page, "beta-notes.txt")).toBeVisible();
  await expect(page.locator(".view-lines")).toContainText("kept text");
  expect(readFileSync(beta, "utf8")).toBe(BETA);
});

test("Ctrl+W on a dirty tab: Save writes the text and closes it", async ({ page, app }) => {
  const { beta } = seed(app);
  await openApp(page, app, "#/files");
  await open(page, "beta-notes.txt");
  await type(page, "beta-notes.txt", "saved text");
  await page.keyboard.press("Control+w");
  await expect(ask(page)).toBeVisible();
  // Nothing is written before the person answers.
  expect(readFileSync(beta, "utf8")).toBe(BETA);
  await ask(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(ask(page)).toHaveCount(0);
  await expect(tab(page, "beta-notes.txt")).toHaveCount(0);
  expect(readFileSync(beta, "utf8")).toContain("saved text");
});

test("Ctrl+W on a dirty tab: Don’t save closes it and drops the text", async ({ page, app }) => {
  const { beta } = seed(app);
  await openApp(page, app, "#/files");
  await open(page, "alpha-notes.txt");
  await open(page, "beta-notes.txt");
  await type(page, "beta-notes.txt", "dropped text");
  await page.keyboard.press("Control+w");
  await ask(page).getByRole("button", { name: "Don’t save" }).click();
  await expect(ask(page)).toHaveCount(0);
  await expect(tab(page, "beta-notes.txt")).toHaveCount(0);
  expect(readFileSync(beta, "utf8")).toBe(BETA);
  // Opened again, the file is as it is on disk.
  await open(page, "beta-notes.txt");
  await expect(page.locator(".view-lines")).toContainText("beta line");
  await expect(page.locator(".view-lines")).not.toContainText("dropped text");
  await expect(mark(page, "beta-notes.txt")).toHaveCount(0);
});

test("a save that fails keeps the tab and its text, says the real reason, and Save again works once it can (#save-failed)", async ({ page, app }) => {
  test.skip(process.getuid?.() === 0, "the administrator can write anywhere: nothing is refused");
  const { beta, dir } = seed(app);
  await openApp(page, app, "#/files");
  await open(page, "beta-notes.txt");
  await type(page, "beta-notes.txt", "unwritable text");
  // The folder and the file cannot be written: the server answers with the operating system's refusal.
  chmodSync(beta, 0o444);
  chmodSync(dir, 0o555);
  try {
    await page.keyboard.press("Control+w");
    await ask(page).getByRole("button", { name: "Save", exact: true }).click();
    const dialog = ask(page);
    await expect(dialog).toHaveAccessibleName("beta-notes.txt was not saved");
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("beta-notes.txt was not saved");
    await expect(dialog).toHaveAccessibleDescription("The tab stays open and your changes are still in it. Nothing was lost.");
    const notice = dialog.getByRole("alert");
    await expect(notice.getByRole("heading", { level: 3 })).toHaveText("The file could not be written");
    // The reason is the server's own words: for an operating-system refusal of a write it says only "internal error".
    await expect(notice.getByText("internal error", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button")).toHaveText(["", "Don’t save", "Cancel", "Save"]);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(tab(page, "beta-notes.txt")).toBeVisible();
    await expect(mark(page, "beta-notes.txt")).toBeVisible();
    expect(readFileSync(beta, "utf8")).toBe(BETA);

    // Cancel keeps it all.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(ask(page)).toHaveCount(0);
    await expect(page.locator(".view-lines")).toContainText("unwritable text");
  } finally {
    chmodSync(dir, 0o755);
    chmodSync(beta, 0o644);
  }
  // The cause is gone: closing asks again, and Save writes and closes.
  await page.keyboard.press("Control+w");
  await ask(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(tab(page, "beta-notes.txt")).toHaveCount(0);
  expect(readFileSync(beta, "utf8")).toContain("unwritable text");
});

test("leaving Files for another activity and coming back keeps the open tabs, the active tab and the unsaved text", async ({ page, app }) => {
  const { beta } = seed(app);
  await openApp(page, app, "#/files");
  await open(page, "alpha-notes.txt");
  await open(page, "beta-notes.txt");
  await type(page, "beta-notes.txt", "survives");
  await tab(page, "alpha-notes.txt").click();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await expect(page.getByRole("tab", { name: /alpha-notes/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Files", exact: true }).click();
  await expect(tab(page, "alpha-notes.txt")).toBeVisible();
  await expect(tab(page, "alpha-notes.txt")).toHaveAttribute("aria-selected", "true");
  await expect(mark(page, "beta-notes.txt")).toBeVisible();
  await expect(mark(page, "alpha-notes.txt")).toHaveCount(0);
  await tab(page, "beta-notes.txt").click();
  await expect(page.locator(".view-lines")).toContainText("survives");
  expect(readFileSync(beta, "utf8")).toBe(BETA);
});

test("closing several tabs with one of them unsaved asks once, and Cancel closes none", async ({ page, app }) => {
  seed(app);
  await openApp(page, app, "#/files");
  await open(page, "alpha-notes.txt");
  await type(page, "alpha-notes.txt");
  await open(page, "beta-notes.txt");
  await type(page, "beta-notes.txt");
  await treeRow(page, "analysis").click();
  await tab(page, "beta-notes.txt").click({ button: "right" });
  await choose(page, "Close the others");
  await expect(ask(page)).toHaveAccessibleName("Save changes to alpha-notes.txt?");
  await ask(page).getByRole("button", { name: "Cancel" }).click();
  await expect(tab(page, "alpha-notes.txt")).toBeVisible();
  await tab(page, "beta-notes.txt").click({ button: "right" });
  await choose(page, "Close the others");
  await ask(page).getByRole("button", { name: "Don’t save" }).click();
  await expect(tab(page, "alpha-notes.txt")).toHaveCount(0);
  await expect(mark(page, "beta-notes.txt")).toBeVisible();
});

// --- The desktop: switching project and closing the window, in the real app (Electron, headless) ---

const appDir = `${root}packages/workbench-app`;
const executablePath: string = createRequire(`${appDir}/package.json`)("electron");

test("in the desktop app, switching project and closing the window ask first (#many, #one, #save-failed)", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough for the process behaviour; the dialog is compared in both themes by the parity gate");
  const dir = await mkdtemp(join(tmpdir(), "wb-close-unsaved-"));
  const projectDir = makeProjectFolder(join(dir, "study"));
  const alpha = join(projectDir, "alpha-notes.txt");
  const beta = join(projectDir, "beta-notes.txt");
  writeFileSync(alpha, ALPHA);
  writeFileSync(beta, BETA);
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^ANTHROPIC|^OPENAI|^GEMINI|^WORKBENCH_|^KINQUIRIA_HOME)/i.test(key)) continue;
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  const app = await electron.launch({
    executablePath,
    args: [appDir, "--project", projectDir, ...(process.platform === "linux" ? ["--ozone-platform=headless"] : [])],
    env: { ...env, HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "config"), XDG_CACHE_HOME: join(dir, "cache"), XDG_DATA_HOME: join(dir, "data"), KINQUIRIA_HOME: join(dir, "global"), WORKBENCH_TEST: "1", WORKBENCH_REGISTRY: join(dir, "global", "libraries.json"), ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
    timeout: 60_000,
  });
  const alive = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900));
    await expect(page.getByRole("navigation", { name: "Activities" })).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => { location.hash = "#/files"; });
    await open(page, "alpha-notes.txt");
    await open(page, "beta-notes.txt");

    await type(page, "alpha-notes.txt", "A");
    await type(page, "beta-notes.txt", "B");

    await test.step("the guards still see the unsaved files while another view is shown", async () => {
      await page.getByRole("link", { name: "Library", exact: true }).click();
      await expect(page.getByRole("tab", { name: /alpha-notes/ })).toHaveCount(0);
      await page.getByTitle("Switch project", { exact: true }).click();
      await expect(ask(page)).toHaveAccessibleName("2 files have changes that are not saved");
      await ask(page).getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("link", { name: "Files", exact: true }).click();
      await expect(mark(page, "alpha-notes.txt")).toBeVisible();
      await expect(mark(page, "beta-notes.txt")).toBeVisible();
    });

    await test.step("Switch project with two files unsaved asks in the form for many; Cancel stays", async () => {
      await page.getByTitle("Switch project", { exact: true }).click();
      const dialog = ask(page);
      await expect(dialog).toHaveAccessibleName("2 files have changes that are not saved");
      await expect(dialog.getByRole("list", { name: "Files with unsaved changes" }).getByRole("listitem")).toHaveText(["alpha-notes.txt", "beta-notes.txt"]);
      await expect(dialog.getByRole("button")).toHaveText(["", "Don’t save", "Cancel", "Save all"]);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(ask(page)).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Switch project" })).toHaveCount(0);
      await expect(mark(page, "alpha-notes.txt")).toBeVisible();
      await expect(mark(page, "beta-notes.txt")).toBeVisible();
    });

    await test.step("Save all that fails writes nothing past the failure, switches nothing, and names the file", async () => {
      chmodSync(alpha, 0o444);
      chmodSync(projectDir, 0o555);
      try {
        await page.getByTitle("Switch project", { exact: true }).click();
        await ask(page).getByRole("button", { name: "Save all" }).click();
        await expect(ask(page)).toHaveAccessibleName("alpha-notes.txt was not saved");
        await expect(ask(page).getByRole("alert")).toContainText("internal error");
        await expect(page.getByRole("heading", { name: "Switch project" })).toHaveCount(0);
        await expect(mark(page, "alpha-notes.txt")).toBeVisible();
        await expect(mark(page, "beta-notes.txt")).toBeVisible();
        expect(readFileSync(alpha, "utf8")).toBe(ALPHA);
        await ask(page).getByRole("button", { name: "Cancel" }).click();
      } finally {
        chmodSync(projectDir, 0o755);
        chmodSync(alpha, 0o644);
      }
    });

    await test.step("Save all writes every file and then the project list opens", async () => {
      await page.getByTitle("Switch project", { exact: true }).click();
      await ask(page).getByRole("button", { name: "Save all" }).click();
      await expect(page.getByRole("heading", { name: "Switch project" })).toBeVisible();
      expect(readFileSync(alpha, "utf8")).toContain("A");
      expect(readFileSync(beta, "utf8")).toContain("B");
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Switch project" })).toHaveCount(0);
    });

    await test.step("closing the window with one file unsaved is held, and asks in the form for one", async () => {
      await type(page, "alpha-notes.txt", "C");
      await closeWindow();
      await expect(ask(page)).toHaveAccessibleName("Save changes to alpha-notes.txt?");
      expect(await alive()).toBe(1);
      // Cancel: the window stays, and closing again asks again.
      await ask(page).getByRole("button", { name: "Cancel" }).click();
      await expect(ask(page)).toHaveCount(0);
      expect(await alive()).toBe(1);
      await expect(mark(page, "alpha-notes.txt")).toBeVisible();
      await closeWindow();
      await expect(ask(page)).toHaveAccessibleName("Save changes to alpha-notes.txt?");
      // Save writes, and only then does main let the window go: the app ends.
      const ended = app.waitForEvent("close");
      await ask(page).getByRole("button", { name: "Save", exact: true }).click();
      await ended;
      expect(readFileSync(alpha, "utf8")).toContain("C");
    });
  } finally {
    await app.close().catch(() => undefined);
    chmodSync(projectDir, 0o755);
    await rm(dir, { recursive: true, force: true });
  }
});

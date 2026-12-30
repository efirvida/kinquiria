import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { BATCH_NOTES, button, choose, fileTab, openFiles, treeRow } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** Two files side by side, comparing, replacing in files, and the encoding of a text (all-records J10). */
const git = (dir: string, ...args: string[]): string =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args],
    { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } },
  );
function seed(app: LibraryApp): (path: string) => string {
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "data"), { recursive: true });
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "data", "batch-notes.txt"), BATCH_NOTES);
  writeFileSync(join(dir, "docs", "protocol.txt"), "resin lot R-4417\r\nresin again\r\n");
  writeFileSync(join(dir, "docs", "old.txt"), Buffer.from("Año 1: 23 °C\nEspaña\n", "latin1"));
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "first");
  return (path) => join(dir, path);
}
const editor = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const side = (page: Page, name: string) => page.getByRole("region", { name });
const dot = (page: Page, name: string) => fileTab(page, name).locator(".mod-dot");

test("two files side by side: the panels follow the person, and an empty side goes away", async ({ page, app }) => {
  const at = seed(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/batch-notes.txt");
  await treeRow(page, "docs").click();
  await treeRow(page, "protocol.txt").focus();
  await page.keyboard.press("Control+Enter");
  const left = side(page, "Files on the left");
  const right = side(page, "Files on the right");
  await editor(page, "protocol.txt").waitFor({ state: "attached" });
  await expect(left.getByRole("tab", { name: /batch-notes/ })).toBeVisible();
  const details = page.getByRole("complementary", { name: "Dock" });
  await expect(details).toContainText("docs/protocol.txt");

  // The side the person writes in is the one Ctrl+S and the panels are about.
  await left.locator(".monaco-editor").click();
  await expect(details).toContainText("data/batch-notes.txt");
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("# ");
  await page.keyboard.press("Control+S");
  await expect(dot(page, "batch-notes.txt")).toHaveCount(0);
  expect(readFileSync(at("data/batch-notes.txt"), "utf8")).toBe(`# ${BATCH_NOTES}`);

  // The handle gives one side more room, by the keyboard too.
  const width = async () => (await left.boundingBox())?.width ?? 0;
  const before = await width();
  await page.getByRole("separator", { name: "Room for each side. Arrows resize." }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(width).toBeGreaterThan(before + 10);

  await right.getByRole("tab", { name: /protocol/ }).click();
  await page.keyboard.press("Control+w");
  await expect(right).toHaveCount(0);
  await expect(left).toHaveCount(0);
  await expect(fileTab(page, "batch-notes.txt")).toBeVisible();
});

test("the same file on both sides is one text; closing one side asks nothing", async ({ page, app }) => {
  seed(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/batch-notes.txt");
  await editor(page, "batch-notes.txt").focus();
  await page.keyboard.press("Control+\\");
  const right = side(page, "Files on the right");
  await right.locator(".view-line").first().waitFor();
  await right.locator(".monaco-editor").click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("both ");
  await expect(side(page, "Files on the left").locator(".view-line").first()).toHaveText(/^both\sbatch-notes/);
  await page.keyboard.press("Control+w");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(right).toHaveCount(0);
  await expect(dot(page, "batch-notes.txt")).toBeVisible();
  // Now it is open once, so closing it would lose the text.
  await fileTab(page, "batch-notes.txt").click();
  await page.keyboard.press("Control+w");
  await expect(page.getByRole("alertdialog", { name: "Save changes to batch-notes.txt?" })).toBeVisible();
});

test("compare after a change outside: one place is taken from the other version, the rest is kept", async ({ page, app }) => {
  const at = seed(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/batch-notes.txt");
  await editor(page, "batch-notes.txt").focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("mine ");
  appendFileSync(at("data/batch-notes.txt"), "  - theirs\n");
  await button(page, "Compare").click();
  const compared = side(page, "Compared with the other version");
  await expect(compared).toContainText("2 differences");
  await compared.getByRole("button", { name: "Use the other text at line 20" }).click();
  await expect(compared).toContainText("1 difference");
  await button(page, "Keep mine").click();
  await expect(compared).toHaveCount(0);
  await expect.poll(() => readFileSync(at("data/batch-notes.txt"), "utf8")).toBe(`mine ${BATCH_NOTES}  - theirs\n`);
});

test("compare with the last snapshot and with another file", async ({ page, app }) => {
  const at = seed(app);
  writeFileSync(at("docs/protocol.txt"), "resin lot R-4502\r\nresin again\r\n");
  await openApp(page, app, "#/files");
  await openFiles(page, "docs/protocol.txt");
  await button(page, "More for this file").click();
  await choose(page, "Compare with", "The last snapshot");
  const old = side(page, "Compared with the last snapshot");
  await expect(old.locator("del")).toHaveText("4417");
  await expect(old.locator("ins")).toHaveText("4502");
  await button(page, "Back to the file").click();
  await expect(old).toHaveCount(0);

  await button(page, "More for this file").click();
  await choose(page, "Compare with", "Another file…");
  await page.getByRole("searchbox", { name: "Search the files of the project" }).fill("batch-notes");
  await page.getByRole("radio", { name: /batch-notes/ }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Compare" }).click();
  await expect(side(page, "Compared with data/batch-notes.txt")).toContainText("difference");
});

test("the versions of a script: what changed since one, going back to it, and a name for it", async ({ page, app }) => {
  const at = seed(app);
  writeFileSync(at("data/fit.py"), "slope = 2\n");
  await openApp(page, app, "#/files");
  await openFiles(page, "data/fit.py");
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock.getByRole("tab", { name: "Details" })).toBeVisible();
  // Nothing was saved yet: there is nothing to go back to.
  await expect(dock.getByRole("tab", { name: "Versions" })).toHaveCount(0);
  await editor(page, "fit.py").focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("offset = 1");
  await page.keyboard.press("Control+s");
  await dock.getByRole("tab", { name: "Versions" }).click();

  const old = dock.getByRole("listitem").filter({ hasNotText: "Now" }).last();
  await old.getByRole("button").first().click();
  const compared = page.getByRole("region", { name: /^Compared with its version/ });
  await expect(compared).toContainText("1 difference");
  await expect(old).toHaveAttribute("aria-current", "true");

  // What is written and not saved is kept before going back.
  await old.getByRole("button", { name: /^More for/ }).click();
  await choose(page, "Go back to it…");
  await page.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(compared).toHaveCount(0);
  await expect.poll(() => readFileSync(at("data/fit.py"), "utf8")).toBe("slope = 2\n");
  await expect(dock.getByRole("listitem").filter({ hasText: "Before going back" })).toBeVisible();

  await dock.getByRole("button", { name: "Name this version…" }).click();
  const asked = page.getByRole("dialog");
  await expect(asked).toContainText("It keeps this text as it is now.");
  await asked.getByRole("textbox").fill("First fit");
  await page.keyboard.press("Enter");
  await expect(dock.getByRole("listitem").filter({ hasText: "First fit" })).toBeVisible();
});

test("replace in files: only what is chosen, a file that is open stays unsaved, and Undo takes it back", async ({ page, app }) => {
  const at = seed(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/batch-notes.txt");
  await page.keyboard.press("Control+Shift+f");
  await page.getByRole("searchbox", { name: "Search in files" }).fill("resin");
  await button(page, "Search options").click();
  await choose(page, "Only some files…");
  await page.getByRole("textbox", { name: "Only in these files" }).fill("*.txt");
  await button(page, "Search options").click();
  await choose(page, "Replace in files…");
  await page.getByRole("textbox", { name: "Replace with" }).fill("epoxy");
  await expect(page.locator(".fx-hit ins").first()).toHaveText("epoxy");
  await page.getByRole("checkbox", { name: "Replace in line 2 of docs/protocol.txt" }).uncheck();
  await button(page, "Replace").click();
  await expect(page.locator(".fx-search")).toContainText("5 replaced in 2 files");
  // The closed file is written, with its line endings; the open one waits for the person to save it.
  expect(readFileSync(at("docs/protocol.txt"), "utf8")).toBe("epoxy lot R-4417\r\nresin again\r\n");
  expect(readFileSync(at("data/batch-notes.txt"), "utf8")).toBe(BATCH_NOTES);
  await expect(dot(page, "batch-notes.txt")).toBeVisible();
  // What is left is what was not chosen.
  await expect(page.locator(".fx-hit")).toHaveCount(1);

  await page.locator(".fx-search").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => readFileSync(at("docs/protocol.txt"), "utf8")).toBe("resin lot R-4417\r\nresin again\r\n");
  await expect(dot(page, "batch-notes.txt")).toHaveCount(0);
});

test("a Latin 1 file is read, kept in Latin 1, and saved in UTF-8 when the person says so", async ({ page, app }) => {
  const at = seed(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "docs/old.txt");
  await expect(page.locator(".view-line").nth(1)).toHaveText("España");
  await editor(page, "old.txt").focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("¡");
  await page.keyboard.press("Control+S");
  await expect(dot(page, "old.txt")).toHaveCount(0);
  expect(readFileSync(at("docs/old.txt"))).toEqual(Buffer.from("¡Año 1: 23 °C\nEspaña\n", "latin1"));
  const place = page.getByTitle("Place in the text and kind of file");
  await place.click();
  await choose(page, "Encoding", "UTF-8");
  await expect(dot(page, "old.txt")).toBeVisible();
  await page.keyboard.press("Control+S");
  await expect(dot(page, "old.txt")).toHaveCount(0);
  expect(readFileSync(at("docs/old.txt"), "utf8")).toBe("¡Año 1: 23 °C\nEspaña\n");
});

test("code is written with what an editor of code has: places by name, the words of the file, and what its commands switch on", async ({ page, app }) => {
  const at = seed(app);
  const code = "class Fit:\n    def mean_stress(self):\n        return 1\n\n\ndef residuals(x):\n    return x\n";
  writeFileSync(at("docs/fit.jl"), "function slope(x)\n  x\nend\n");
  writeFileSync(at("docs/fit.R"), code);
  writeFileSync(at("docs/refs.bib"), "@article{karlsson2019,\n  title = {One},\n}\n\n@book{ono2021,\n  year = 2021\n}\n");
  await openApp(page, app, "#/files");
  await openFiles(page, "docs/refs.bib");
  await editor(page, "refs.bib").focus();
  // Go to a place by its name.
  await page.keyboard.press("Control+Shift+O");
  await expect(page.getByRole("option", { name: /karlsson2019/ })).toBeVisible();
  await page.keyboard.type("ono");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("contentinfo")).toContainText("Ln 5");

  // The words of the file are offered while a word is written.
  await openFiles(page, "docs/fit.R");
  await editor(page, "fit.R").focus();
  await page.keyboard.press("Control+End");
  // At the pace of a person: the editor leaves out the word being written as it was when it asked for the others.
  await page.keyboard.type("resid", { delay: 80 });
  await expect(page.locator(".suggest-widget.visible .monaco-list-row.focused")).toContainText("residuals");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+S");
  await expect.poll(() => readFileSync(at("docs/fit.R"), "utf8")).toBe(`${code}residuals`);

  // The commands have the switches, and they hold for the next file.
  await expect(page.locator(".minimap:visible")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+P");
  const commands = page.getByRole("dialog", { name: "Search and commands" });
  await expect(commands.getByRole("combobox")).toHaveValue("> ");
  await expect(commands.getByRole("group", { name: "Editor" }).getByRole("option", { name: /Ctrl\+/ }).first()).toBeVisible();
  await page.keyboard.type("small picture");
  await expect(page.getByRole("option", { name: /small picture of the text/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".minimap:visible")).toHaveCount(1);
  await openFiles(page, "docs/protocol.txt");
  await expect(page.locator(".minimap:visible")).toHaveCount(1);

  // The same list from the menu of the file; the editor has the keyboard again when it closes.
  await page.getByRole("button", { name: "More for this file" }).click();
  await page.getByRole("menuitem", { name: /All commands of the editor/ }).click();
  await expect(commands.getByRole("group", { name: "Editor" })).toBeVisible();
  await expect(commands.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(commands).toHaveCount(0);

  // F1 is help, also in the editor.
  await editor(page, "protocol.txt").focus();
  await page.keyboard.press("F1");
  const help = page.getByRole("dialog", { name: "Help" });
  await expect(help.getByRole("button", { name: "What each file opens as" })).toBeVisible();
  await page.keyboard.type("go to line");
  await expect(help.locator("dt")).toHaveText(["Go to line…"]);
  await help.getByRole("button", { name: "Close" }).click();
  await expect(editor(page, "protocol.txt")).toBeFocused();
});

test("going to another tab and back keeps the caret and what can be undone", async ({ page, app }) => {
  seed(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/batch-notes.txt", "docs/protocol.txt");
  await fileTab(page, "batch-notes.txt").click();
  await editor(page, "batch-notes.txt").focus();
  await page.keyboard.press("Control+Home");
  for (let line = 1; line < 8; line++) await page.keyboard.press("ArrowDown");
  await page.keyboard.type("zz");
  await expect(page.getByRole("contentinfo")).toContainText("Ln 8, Col 3");
  await fileTab(page, "protocol.txt").click();
  await editor(page, "protocol.txt").waitFor({ state: "attached" });
  await fileTab(page, "batch-notes.txt").click();
  await expect(page.getByRole("contentinfo")).toContainText("Ln 8, Col 3");
  await editor(page, "batch-notes.txt").focus();
  await page.keyboard.press("Control+z");
  await expect(dot(page, "batch-notes.txt")).toHaveCount(0);
});

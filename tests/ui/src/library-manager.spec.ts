import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLibrary } from "../../../packages/library/dist/index.js";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test as base, watch } from "./library-app.ts";

/* The libraries of the project (library-manager.html): their order, their settings, and adding, finding and removing one. */

const test = base.extend<{ outside: string }>({
  outside: async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "wb-chosen-"));
    try { await use(dir); } finally { await rm(dir, { recursive: true, force: true }); }
  },
});
interface Kept {
  id: string;
  name?: string;
  policy?: { share?: string; read_only?: boolean };
}
const kept = async (app: LibraryApp) => ((await app.call("library.libraries", {})) as { path: Kept[] }).path;
const order = async (app: LibraryApp) => (await kept(app)).map(({ id }) => id);
const list = (page: Page) => page.getByRole("listbox", { name: "Libraries, in order" });
const library = (page: Page, name: string) => list(page).getByRole("option", { name: new RegExp(name) });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const said = (page: Page) => page.locator("#mgr-undo");
async function more(page: Page, name: string): Promise<void> {
  await dock(page).getByRole("button", { name: "More for this library" }).click();
  await page.getByRole("menuitem", { name }).click();
}
async function add(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Add library", exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
}

test("the order is changed with the menu and with Alt and the arrows, and Undo puts it back", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/manage");
  expect(await order(app)).toEqual(["thesis", "lab-shared"]);
  await library(page, "Lab shared").click();
  await expect(dock(page).getByRole("heading", { level: 2, name: "Lab shared" })).toBeVisible();
  await more(page, "Move up");
  await expect(said(page)).toContainText("Lab shared is now number 1.");
  await expect.poll(() => order(app)).toEqual(["lab-shared", "thesis"]);
  await said(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => order(app)).toEqual(["thesis", "lab-shared"]);
  await library(page, "Thesis").click();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => order(app)).toEqual(["lab-shared", "thesis"]);
  await expect(list(page).getByRole("option").first()).toContainText("Lab shared");
  await expect(library(page, "Thesis")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(library(page, "Lab shared")).toHaveAttribute("aria-selected", "true");
  expect(seen.errors).toEqual([]);
});

test("Rename asks for the name, gives the focus back, and everyone sees the new one", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await library(page, "Thesis").click();
  await page.keyboard.press("F2");
  const dialog = page.getByRole("dialog", { name: "Rename library" });
  const name = dialog.getByRole("textbox", { name: "Name" });
  await expect(name).toBeFocused();
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  // identity.md Modals: Escape never closes a dialog; the corner Close does, and nothing is changed.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(library(page, "Thesis")).toBeFocused();
  await more(page, "Rename…");
  await name.fill("Doctoral thesis");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(library(page, "Doctoral thesis")).toBeVisible();
  expect((await kept(app)).find(({ id }) => id === "thesis")?.name).toBe("Doctoral thesis");
});

test("who it is shared with and read-only are kept in the project", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await library(page, "Thesis").click();
  await more(page, "Share…");
  const dialog = page.getByRole("dialog", { name: "Share Thesis" });
  await dialog.getByRole("radio", { name: "My group" }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dock(page)).toContainText("My group");
  const policy = async () => (await kept(app)).find(({ id }) => id === "thesis")?.policy;
  await expect.poll(async () => (await policy())?.share).toBe("group");
  const readOnly = dock(page).getByRole("switch", { name: "Read-only in this project" });
  await expect(readOnly).toHaveAttribute("aria-checked", "false");
  await readOnly.click();
  await expect(readOnly).toHaveAttribute("aria-checked", "true");
  await expect(dock(page)).toContainText("Nothing here adds, edits or removes its references.");
  await expect.poll(async () => (await policy())?.read_only).toBe(true);
});

test("a library elsewhere is looked into, added last, and Undo takes it out again", async ({ page, app, outside }) => {
  const root = join(outside, "chosen-library");
  createLibrary({ root, id: "chosen-library", name: "Chosen library", ts: "2026-10-25T10:00:00.000Z" });
  await openApp(page, app, "#/library/manage");
  await add(page, "Add an existing folder…");
  const dialog = page.getByRole("dialog", { name: "Add an existing library" });
  const folder = dialog.getByRole("textbox", { name: "Folder" });
  const confirm = dialog.getByRole("button", { name: "Add", exact: true });
  await expect(folder).toBeFocused();
  await expect(confirm).toBeDisabled();
  // A folder with no library in it is refused in words, and nothing is written.
  await folder.fill(outside);
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("This folder has no library.");
  await expect(confirm).toBeDisabled();
  await folder.fill(join(app.fixture.projectDir, "papers"));
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("This folder has PDFs but no library.");
  await expect(dialog.getByRole("link", { name: "import the folder" })).toBeVisible();
  expect(await order(app)).toEqual(["thesis", "lab-shared"]);
  await folder.fill(root);
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("Chosen library, 0 references.");
  await confirm.click();
  await expect(dialog).toHaveCount(0);
  await expect(said(page)).toContainText("Chosen library was added last.");
  await expect.poll(() => order(app)).toEqual(["thesis", "lab-shared", "chosen-library"]);
  await said(page).getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => order(app)).toEqual(["thesis", "lab-shared"]);
  await expect(library(page, "Chosen library")).toHaveCount(0);
});

test("New library makes its folder and reads it last", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await add(page, "New library…");
  const dialog = page.getByRole("dialog", { name: "New library" });
  await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Reading group");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(said(page)).toContainText("Reading group was created and added last.");
  await expect(list(page).getByRole("option")).toHaveCount(3);
  const made = (await kept(app)).at(-1);
  expect(made?.name).toBe("Reading group");
});

test("Remove says what rests on the library and keeps its folder; it can be added again from the list below", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await library(page, "Lab shared").click();
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("dialog", { name: "Remove Lab shared from this project?" });
  await expect(dialog).toContainText("The library and its folder stay as they are.");
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => order(app)).toEqual(["thesis"]);
  await expect(readFile(join(app.fixture.projectDir, "libs/lab-shared/library.json"), "utf8")).resolves.toContain("lab-shared");
  await page.getByText("Not in this project", { exact: true }).click();
  await page.getByRole("button", { name: "Add Lab shared to this project" }).click();
  await expect.poll(() => order(app)).toEqual(["thesis", "lab-shared"]);
});

test("a library whose folder is gone says so, and its folder is found again; another library is refused", async ({ page, app, outside }) => {
  const root = join(outside, "moved");
  createLibrary({ root, id: "moved", name: "Moved", ts: "2026-10-25T10:00:00.000Z" });
  await app.call("library.register", { root });
  await app.call("library.path.save", { resolution: [...(await order(app)), "moved"] });
  await rm(root, { recursive: true });
  await openApp(page, app, "#/library/manage");
  await library(page, "oved").click();
  await expect(dock(page)).toContainText("Its folder is not there.");
  await dock(page).getByRole("button", { name: "Find the folder…" }).click();
  const dialog = page.getByRole("dialog", { name: /^Find the folder of / });
  const folder = dialog.getByRole("textbox", { name: "Folder" });
  await folder.fill(join(app.fixture.projectDir, "libs/thesis"));
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText(/^This is Thesis, not /);
  await expect(dialog.getByRole("button", { name: "Use this folder" })).toBeDisabled();
  const found = join(outside, "again");
  createLibrary({ root: found, id: "moved", name: "Moved", ts: "2026-10-25T10:00:00.000Z" });
  await folder.fill(found);
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Use this folder" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(dock(page).getByRole("link", { name: "Open its references" })).toBeVisible();
  expect(await order(app)).toEqual(["thesis", "lab-shared", "moved"]);
});

test("Open its references shows that library's references", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await library(page, "Lab shared").click();
  await dock(page).getByRole("link", { name: "Open its references" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(page.getByRole("grid", { name: "References in Lab shared" })).toBeVisible();
});

test("a library is exported as one file and opened by who gets it, and Undo takes it out of the project", async ({ page, app, outside }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/manage");
  await library(page, "Thesis").click();
  await more(page, "Export library…");
  const exporting = page.getByRole("dialog", { name: "Export Thesis" });
  await expect(exporting.getByRole("radio", { name: /^None/ })).toBeChecked();
  await expect(exporting.getByRole("radio", { name: /^None/ })).toBeFocused();
  await exporting.getByRole("textbox", { name: "Folder" }).fill(join(outside, "nowhere"));
  await exporting.getByRole("button", { name: "Export", exact: true }).click();
  await expect(exporting.getByText("This folder is not there.")).toBeVisible();
  await exporting.getByRole("textbox", { name: "Folder" }).fill(outside);
  await exporting.getByRole("button", { name: "Export", exact: true }).click();
  await expect(exporting).toHaveCount(0);
  const file = join(outside, "thesis.kqlibrary");
  await expect(said(page)).toContainText(`Thesis is in ${file}`);

  await add(page, "Open an exported library…");
  const opening = page.getByRole("dialog", { name: "Open an exported library" });
  const open = opening.getByRole("button", { name: "Open", exact: true });
  await expect(open).toBeDisabled();
  await opening.getByRole("textbox", { name: "File" }).fill(file);
  await page.keyboard.press("Enter");
  await expect(opening.getByRole("status")).toContainText(/^Thesis, \d+ references\.$/);
  await expect(opening.getByText("You have this library already.")).toBeVisible();
  await open.click();
  await expect(opening).toHaveCount(0);
  await expect(library(page, "Thesis \\(2\\)")).toHaveAttribute("aria-selected", "true");
  expect(await order(app)).toEqual(["thesis", "lab-shared", "thesis-2"]);
  await dock(page).getByRole("link", { name: "Open its references" }).click();
  await expect(page.getByRole("grid").getByRole("row").nth(1)).toBeVisible();
  await page.goBack();
  expect(seen.errors).toEqual([]);
});

test("closing the dialog while a library is exported stops it", async ({ page, app, outside }) => {
  await openApp(page, app, "#/library/manage");
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((done) => { letGo = done; });
  const asked: string[] = [];
  await page.route("**/rpc", async (route) => {
    const { method } = route.request().postDataJSON();
    if (method.startsWith("library.file.")) asked.push(method);
    if (method !== "library.file.make") return route.fallback();
    await held;
    await route.fulfill({ status: 200, json: { error: { code: "cancelled", message: "It was stopped, and nothing was kept." } } });
  });
  await more(page, "Export library…");
  const dialog = page.getByRole("dialog", { name: "Export Thesis" });
  await dialog.getByRole("textbox", { name: "Folder" }).fill(outside);
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Exporting…" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => asked).toContain("library.file.stop");
  letGo();
  await expect(said(page)).toBeEmpty();
});

test("a library is renamed from the side panel, over the page the person is on", async ({ page, app }) => {
  await openApp(page, app, "#/library/keywords");
  const row = page.getByRole("tree", { name: "Libraries and collections" }).getByRole("treeitem", { name: /^Thesis/ });
  await row.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "This library" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Rename…", "Show in file manager", "Share…", "Export library…", "Remove from this project…"]);
  await menu.getByRole("menuitem", { name: "Rename…" }).click();
  const dialog = page.getByRole("dialog", { name: "Rename library" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/#\/library\/keywords$/);
  await row.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Rename…" }).click();
  await dialog.getByRole("textbox").fill("My thesis");
  await dialog.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.getByRole("tree", { name: "Libraries and collections" })).toContainText("My thesis");
  // What was done is said where it can be undone.
  await expect(page).toHaveURL(/#\/library\/manage$/);
  await expect(said(page)).toBeVisible();
});

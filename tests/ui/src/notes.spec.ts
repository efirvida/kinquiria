import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { MAP, seedNotes } from "./notes-parity.ts";

/**
 * Notes (ADR-0030, 0063, 0072) against the real server, over the project notes.html draws. The file system is looked at
 * too: a note is a file of `.kinquiria/notes/`, and nothing else of the project changes.
 */
const SPECTRUM = "Spectrum loading hypotheses";
const RAINFLOW = "Rainflow counting or cycle blocks";
const INTERFACE = "Interface failure modes";
const RATIO = "Load ratio drifts between blocks";
const RESIDUALS = "Residuals of batch B2";

const slug = (title: string) => title.toLowerCase().replaceAll(" ", "-");
const file = (app: LibraryApp, title: string) => layoutPath(app.fixture.projectDir, "notes", `${slug(title)}.md`);
const read = (app: LibraryApp, title: string) => readFileSync(file(app, title), "utf8");
const list = (page: Page) => page.getByRole("grid", { name: "Notes" });
const row = (page: Page, title: string) => list(page).getByRole("row", { name: new RegExp(title) });
const titles = (page: Page) => list(page).locator(".cell-title");
const dock = (page: Page) => page.getByRole("region", { name: "Details" });
const item = (page: Page, name: string | RegExp) => page.getByRole("menuitem", { name });
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });
const text = (page: Page) => page.getByRole("region", { name: "Note text" });
const unsaved = (page: Page) => page.getByText(/^Not saved/);
const rootEntries = (app: LibraryApp) => readdirSync(app.fixture.projectDir).sort();

async function open(page: Page, app: LibraryApp) {
  await seedNotes(app);
  await openApp(page, app, "#/notes");
  await expect(row(page, SPECTRUM)).toBeVisible();
}
async function openNote(page: Page, title: string) {
  await row(page, title).dblclick();
  await expect(text(page).getByRole("heading", { level: 1, name: title })).toBeVisible();
}
/** Opens the text editor of the open note, with the caret at the end. */
async function edit(page: Page) {
  await page.getByRole("button", { name: "Editing", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Note text, Markdown" });
  await box.waitFor({ state: "attached" });
  await box.focus();
  await page.keyboard.press("ControlOrMeta+End");
}

/** An agent with a model, which has nothing to say: what asks it is drawn (ADR-0075, amendment of 2026-12-24). */
test.use({ agent: { version: 1, steps: [] } });

test("the list says what each note is, where it belongs and how much it is used; a row chosen is told in Details", async ({ page, app }) => {
  await open(page, app);
  await expect(titles(page)).toHaveText([SPECTRUM, RAINFLOW, INTERFACE, RATIO, RESIDUALS]);
  await expect(row(page, RATIO)).toContainText("Okonkwo 2019 · p. 3 · by the agent");
  await expect(row(page, RESIDUALS)).toContainText("fatigue-sn-fit");
  await expect(row(page, INTERFACE).locator("td.r")).toHaveText("0");
  // The first one is chosen from the start.
  await expect(dock(page).getByRole("heading", { level: 2, name: SPECTRUM })).toBeVisible();
  await row(page, RATIO).click();
  await expect(dock(page)).toContainText("Note on a source");
  await expect(dock(page)).toContainText("Written by the agent");
  await expect(dock(page).getByRole("link", { name: "Okonkwo 2019 · p. 3" })).toBeVisible();
  await expect(dock(page)).toContainText("Stiffness loss accelerated once the load ratio drifted between blocks.");
  // The used-in list opens the place.
  await dock(page).getByText("Used in").click();
  await dock(page).getByRole("link", { name: MAP }).click();
  await expect(page.getByRole("main", { name: "Map" })).toBeVisible();
  await expect(page.locator('.react-flow__node[data-id="anch"]')).toBeVisible();
});

test("the list is searched, filtered, sorted, and its columns are chosen", async ({ page, app }) => {
  await open(page, app);
  const count = page.getByRole("main").getByRole("status");
  await page.getByRole("searchbox", { name: "Search your notes" }).fill("adhesive lot");
  await expect(titles(page)).toHaveText([RESIDUALS]);
  await expect(count).toHaveText("1 of 5 notes");
  await page.getByRole("searchbox", { name: "Search your notes" }).fill("nothing says this");
  await page.getByRole("main").getByRole("button", { name: "Clear" }).click();
  await expect(titles(page)).toHaveCount(5);

  const filters = page.getByRole("button", { name: /^Filters/ });
  await filters.click();
  const panel = dialog(page, "Filters");
  await panel.getByRole("checkbox", { name: /^fatigue/ }).check();
  await expect(titles(page)).toHaveText([SPECTRUM, RAINFLOW, RATIO]);
  await panel.getByRole("combobox", { name: "Written by" }).selectOption({ label: "The agent" });
  await expect(titles(page)).toHaveText([RATIO]);
  await panel.getByRole("button", { name: "Clear filters" }).click();
  await panel.getByRole("combobox", { name: "Belongs to" }).selectOption({ label: "A notebook cell" });
  await expect(titles(page)).toHaveText([RESIDUALS]);
  await panel.getByRole("button", { name: "Clear filters" }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(filters).toBeFocused();

  await list(page).getByRole("button", { name: "Title" }).click();
  await expect(titles(page)).toHaveText([INTERFACE, RATIO, RAINFLOW, RESIDUALS, SPECTRUM]);
  await expect(list(page).getByRole("columnheader", { name: "Title" })).toHaveAttribute("aria-sort", "ascending");
  await page.getByRole("main").getByRole("button", { name: "More" }).click();
  await item(page, "Columns").hover();
  await page.getByRole("menuitemcheckbox", { name: "Written by" }).click();
  await expect(list(page).getByRole("columnheader", { name: "Written by" })).toBeVisible();
});

test("the keys of the list: move, extend, open, rename and delete", async ({ page, app }) => {
  await open(page, app);
  // N makes a note as soon as the page is open, with no row chosen.
  await expect(page.getByRole("row").nth(1)).toBeVisible();
  await page.keyboard.press("n");
  await page.getByRole("dialog", { name: "New note" }).getByRole("button", { name: "Cancel" }).click();
  await row(page, SPECTRUM).focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, RAINFLOW)).toBeFocused();
  await expect(row(page, RAINFLOW)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(dock(page)).toContainText("2 notes selected");
  // A dialog gives the focus back to the row it was asked from.
  for (const [key, name] of [["F2", "Rename note"], ["Delete", "Delete this note?"], ["n", "New note"]] as const) {
    await page.keyboard.press(key);
    await dialog(page, name).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page, name)).toHaveCount(0);
    await expect(row(page, INTERFACE)).toBeFocused();
  }
  await row(page, RAINFLOW).focus();
  await page.keyboard.press("Enter");
  await expect(text(page).getByRole("heading", { level: 1, name: RAINFLOW })).toBeVisible();
});

test("several notes make a map, and get a tag together", async ({ page, app }) => {
  await open(page, app);
  await row(page, SPECTRUM).click();
  await row(page, RAINFLOW).click({ modifiers: ["Control"] });
  await dock(page).getByRole("button", { name: "Add a tag…" }).click();
  const tag = dialog(page, "Add a tag to 2 notes");
  await tag.getByRole("combobox", { name: "Tags" }).fill("read again");
  await page.keyboard.press("Enter");
  await tag.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tag).toHaveCount(0);
  for (const title of [SPECTRUM, RAINFLOW]) expect(read(app, title)).toContain('"read again"');
  await dock(page).getByRole("button", { name: "Make a map" }).click();
  await dialog(page, "New map").getByRole("textbox", { name: "Name" }).fill("Order");
  await dialog(page, "New map").getByRole("button", { name: "Make map" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Order" })).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  const made = JSON.parse(readFileSync(join(app.fixture.projectDir, "maps/Order.canvas"), "utf8")) as { nodes: { file: string }[] };
  expect(made.nodes.map((node) => node.file).sort()).toEqual([layoutRelative("notes", `${slug(RAINFLOW)}.md`), layoutRelative("notes", `${slug(SPECTRUM)}.md`)]);
});

test("a note is read with its links, its claim and where it is used; a link to a note that does not exist makes it", async ({ page, app }) => {
  await open(page, app);
  await openNote(page, SPECTRUM);
  // The record of the note is not prose.
  await expect(text(page)).not.toContainText("tags:");
  await text(page).getByRole("button", { name: /^Claim C-004/ }).click();
  await expect(dock(page).getByRole("link", { name: "Open in Claims" })).toBeVisible();
  await dock(page).getByRole("button", { name: "Back to the note" }).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: SPECTRUM })).toBeVisible();
  await text(page).getByRole("link", { name: RAINFLOW }).click();
  await expect(text(page).getByRole("heading", { level: 1, name: RAINFLOW })).toBeVisible();
  await dock(page).getByRole("link", { name: SPECTRUM }).click();

  await text(page).getByRole("link", { name: "Test plan B3" }).click();
  await expect(dialog(page, "New note").getByRole("textbox", { name: "Title" })).toHaveValue("Test plan B3");
  await dialog(page, "New note").getByRole("button", { name: "Save note" }).click();
  await expect(text(page).getByRole("heading", { level: 1, name: "Test plan B3" })).toBeVisible();
  expect(existsSync(file(app, "Test plan B3"))).toBe(true);
  await expect(dock(page).getByRole("link", { name: SPECTRUM })).toBeVisible();
  await page.getByRole("link", { name: "All notes", exact: true }).click();
  await expect(row(page, "Test plan B3")).toHaveAttribute("aria-selected", "true");
});

test("a note is edited in the app's text editor; Ctrl+S writes its file, with its record, and only that file", async ({ page, app }) => {
  await open(page, app);
  const before = read(app, SPECTRUM);
  const root = rootEntries(app);
  await openNote(page, SPECTRUM);
  await edit(page);
  // What is written is the note, not the record the app keeps in the file.
  await expect(page.locator(".note-editor .view-line").first()).toHaveText(`# ${SPECTRUM}`);
  await page.keyboard.type("\nA new thought on δσ.\n");
  await expect(unsaved(page)).toBeVisible();
  expect(read(app, SPECTRUM), "nothing is written before Save").toBe(before);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, SPECTRUM)).toBe(`${before}\nA new thought on δσ.\n`);
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(text(page)).toContainText("A new thought on δσ.");
  expect(rootEntries(app), "the project root is as it was").toEqual(root);
});

test("everything of a note can be rewritten and its record stays", async ({ page, app }) => {
  await open(page, app);
  const record = /^---\n[\s\S]*?\n---\n/.exec(read(app, INTERFACE))?.[0] ?? "";
  expect(record).toContain("id: R-");
  await openNote(page, INTERFACE);
  await edit(page);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Only words.");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, INTERFACE).startsWith(record)).toBe(true);
  expect(read(app, INTERFACE).slice(record.length).trim()).toBe("Only words.");
});

test("a note that changed under unsaved text asks which one stays", async ({ page, app }) => {
  await open(page, app);
  await openNote(page, SPECTRUM);
  await edit(page);
  await page.keyboard.type("\nMine.\n");
  await expect(unsaved(page)).toBeVisible();
  appendFileSync(file(app, SPECTRUM), "\nTheirs.\n");
  const card = page.getByRole("alert").filter({ hasText: "This note changed outside the app" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  // Saving meets the newer file too, and writes nothing.
  await page.keyboard.press("ControlOrMeta+s");
  expect(read(app, SPECTRUM)).toContain("Theirs.");
  expect(read(app, SPECTRUM)).not.toContain("Mine.");
  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect(card).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, SPECTRUM)).toContain("Mine.");
  expect(read(app, SPECTRUM)).not.toContain("Theirs.");

  await edit(page);
  await page.keyboard.type("\nMore of mine.\n");
  await expect(unsaved(page)).toBeVisible();
  writeFileSync(file(app, SPECTRUM), "# Theirs only\n");
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Use the other one" }).click();
  await expect(card).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, SPECTRUM)).toBe("# Theirs only\n");
  await page.getByRole("button", { name: "Reading", exact: true }).click();
  await expect(text(page).getByRole("heading", { level: 1, name: "Theirs only" })).toBeVisible();
});

test("a note changed from outside while nothing is unsaved is read again", async ({ page, app }) => {
  await open(page, app);
  await openNote(page, SPECTRUM);
  writeFileSync(file(app, SPECTRUM), "# Rewritten elsewhere\n");
  await expect(text(page).getByRole("heading", { level: 1, name: "Rewritten elsewhere" })).toBeVisible({ timeout: 15_000 });
});

test("opening another note with unsaved text asks: Cancel stays, Don't save drops it", async ({ page, app }) => {
  await open(page, app);
  await openNote(page, SPECTRUM);
  await edit(page);
  await page.keyboard.type("\nUnsaved.\n");
  await expect(unsaved(page)).toBeVisible();
  const other = page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: INTERFACE });
  await other.click();
  const ask = page.getByRole("alertdialog");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(unsaved(page)).toBeVisible();
  await expect(dock(page).getByRole("heading", { level: 2, name: SPECTRUM })).toBeVisible();
  await other.click();
  await ask.getByRole("button", { name: "Don’t save" }).click();
  await expect(text(page).getByRole("heading", { level: 1, name: INTERFACE })).toBeVisible();
  expect(read(app, SPECTRUM)).not.toContain("Unsaved.");
});

test("the open note and its unsaved text outlive leaving the view", async ({ page, app }) => {
  await open(page, app);
  await openNote(page, SPECTRUM);
  await edit(page);
  await page.keyboard.type("\nStill here.\n");
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Notes" }).click();
  await row(page, SPECTRUM).dblclick();
  await expect(unsaved(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(unsaved(page)).toHaveCount(0);
  expect(read(app, SPECTRUM)).toContain("Still here.");
});

test("a new note has a title, words, what it is about and tags; the same title does not overwrite it", async ({ page, app }) => {
  await open(page, app);
  const root = rootEntries(app);
  const make = async (words: string) => {
    await page.getByRole("button", { name: "New note or map" }).click();
    await item(page, /^New note…/).click();
    const form = dialog(page, "New note");
    await form.getByRole("textbox", { name: "Title" }).fill("Señal de fatiga: ¿qué pasó?");
    await form.getByRole("textbox", { name: "Note", exact: true }).fill(words);
    await form.getByRole("combobox", { name: "Tags" }).fill("fatigue");
    await page.keyboard.press("Enter");
    await form.getByRole("button", { name: "Save note" }).click();
    await expect(form).toHaveCount(0);
  };
  await make("R = 0.1.");
  await expect(text(page)).toContainText("R = 0.1.");
  const made = readFileSync(layoutPath(app.fixture.projectDir, "notes", "senal-de-fatiga-que-paso.md"), "utf8");
  expect(made).toMatch(/\ntitle: "Señal de fatiga: ¿qué pasó\?"\n[\s\S]*\n# Señal de fatiga: ¿qué pasó\?\n/);
  expect(made).toContain('tags: ["[[kw:thesis/fatigue|fatigue]]"]');
  await make("Another.");
  await expect(text(page)).toContainText("Another.");
  expect(readFileSync(layoutPath(app.fixture.projectDir, "notes", "senal-de-fatiga-que-paso.md"), "utf8")).toBe(made);
  expect(existsSync(layoutPath(app.fixture.projectDir, "notes", "senal-de-fatiga-que-paso-2.md"))).toBe(true);
  // Nothing else appeared: not at the root, and not in Files.
  expect(rootEntries(app)).toEqual(root);
  await openApp(page, app, "#/files");
  const tree = page.getByRole("tree", { name: "Project files" });
  await expect(tree.getByRole("treeitem").first()).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /kinquiria|senal-de-fatiga/i })).toHaveCount(0);
});

test("a note renamed takes its links with it; one in use is not deleted; one that is not is, after asking", async ({ page, app }) => {
  await open(page, app);
  await row(page, RAINFLOW).click({ button: "right" });
  await item(page, /^Rename…/).click();
  const rename = dialog(page, "Rename note");
  await rename.getByRole("textbox", { name: "Title" }).fill("Counting cycles");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(row(page, "Counting cycles")).toBeVisible();
  await expect.poll(() => read(app, SPECTRUM)).toContain("[[Counting cycles]]");

  await row(page, SPECTRUM).click({ button: "right" });
  await item(page, /^Delete…/).click();
  const used = dialog(page, "This note is in use");
  await expect(used.getByRole("listitem")).toHaveCount(2);
  await used.getByRole("button", { name: "Close" }).last().click();
  expect(existsSync(file(app, SPECTRUM))).toBe(true);

  // A manuscript that names the note by its id keeps it too.
  const id = /^id: (R-[0-9a-f]{8})$/m.exec(read(app, INTERFACE))?.[1] ?? "";
  expect(id).not.toBe("");
  mkdirSync(join(app.fixture.projectDir, "manuscript"), { recursive: true });
  writeFileSync(join(app.fixture.projectDir, "manuscript/main.tex"), `\\documentclass{article}\nAs seen before \\kqcite{${id}}.\n`);
  await row(page, INTERFACE).click({ button: "right" });
  await item(page, /^Delete…/).click();
  await expect(used.getByRole("listitem")).toHaveText(/main\.tex/);
  await used.getByRole("button", { name: "Close" }).last().click();
  expect(existsSync(file(app, INTERFACE))).toBe(true);
  writeFileSync(join(app.fixture.projectDir, "manuscript/main.tex"), "\\documentclass{article}\n");

  await row(page, INTERFACE).click();
  await dock(page).getByRole("button", { name: "Note actions" }).click();
  await item(page, /^Delete…/).click();
  await dialog(page, "Delete this note?").getByRole("button", { name: "Delete" }).click();
  await expect(row(page, INTERFACE)).toHaveCount(0);
  expect(existsSync(file(app, INTERFACE))).toBe(false);
});

test("the tags of a note are edited in Details, from the project's words or new ones", async ({ page, app }) => {
  await open(page, app);
  await row(page, INTERFACE).click();
  const tags = dock(page).getByRole("region", { name: "Tags" });
  await tags.getByRole("button", { name: "Edit" }).click();
  await tags.getByRole("button", { name: "Remove tag bond-line damage" }).click();
  await tags.getByRole("combobox").fill("S–N");
  await page.getByRole("option", { name: /S–N curve/ }).click();
  await expect.poll(() => read(app, INTERFACE)).toMatch(/tags: \["\[\[kw:thesis\/interface failure\|interface failure\]\]","\[\[kw:thesis\/[^|]+\|S–N curve\]\]"\]/);
});

test("the graph groups the notes, says why one is connected and keeps the filters", async ({ page, app }) => {
  await open(page, app);
  await page.getByRole("button", { name: "Graph", exact: true }).click();
  const node = (title: string) => page.locator(".gc-node", { hasText: title });
  await expect(page.locator(".gc-node")).toHaveCount(5);
  await node(RESIDUALS).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: RESIDUALS })).toBeVisible();
  await expect(dock(page)).toContainText(`links to “${RATIO}”`);
  await page.getByRole("combobox", { name: "Group by" }).selectOption({ label: "Keyword" });
  await expect(page.getByText(/^fatigue · \d/).first()).toBeVisible();
  await page.getByRole("searchbox", { name: "Search your notes" }).fill("rainflow");
  await expect(page.locator(".gc-node")).toHaveCount(2);
  await page.getByRole("main").getByRole("button", { name: "More" }).click();
  await item(page, "Make a map from these notes…").click();
  await expect(dialog(page, "New map")).toBeVisible();
});

test("the agent is asked about the notes chosen, and the question waits in its box", async ({ page, app }) => {
  await open(page, app);
  await dock(page).getByRole("button", { name: "Ask the agent" }).click();
  await expect(page.getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
  const panel = page.getByRole("complementary", { name: "Dock" });
  await expect(panel).toContainText(SPECTRUM);
  await expect(panel.getByRole("button", { name: "Summarise this note" })).toBeVisible();
});

test("a note opens from its card on the map, with its menu, Enter and a double click", async ({ page, app }) => {
  await open(page, app);
  await page.getByRole("tree", { name: "Maps" }).getByRole("treeitem", { name: MAP }).click();
  const card = page.locator('.react-flow__node[data-id="n-early"]');
  const back = async () => {
    await expect(text(page).getByRole("heading", { level: 1, name: RAINFLOW })).toBeVisible();
    await page.goBack();
    await expect(card).toBeVisible();
  };
  // The map opens whole, with the cards the person put in it and not only what is suggested for it.
  await expect(card).toBeInViewport({ ratio: 1 });
  await card.locator(".nd-head").click({ button: "right" });
  await item(page, /^Open note/).click();
  await back();
  await card.locator(".nd-head").dblclick();
  await back();
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(text(page).getByRole("heading", { level: 1, name: RAINFLOW })).toBeVisible();
});

test("a note that is too large is refused with the reason", async ({ page, app }) => {
  await open(page, app);
  writeFileSync(layoutPath(app.fixture.projectDir, "notes", "huge.md"), `# Huge\n\n${"x".repeat(600 * 1024)}\n`);
  await expect(row(page, "Huge|huge")).toBeVisible({ timeout: 15_000 });
  await row(page, "Huge|huge").dblclick();
  await expect(page.getByRole("alert").filter({ hasText: "too large to open" })).toBeVisible();
});

test("the lists of the side panel are walked with the arrow keys, with one stop of Tab each", async ({ page, app }) => {
  for (const title of ["One", "Two"]) await app.call("notes.create", { title });
  await openApp(page, app, "#/notes");
  const tree = page.getByRole("tree", { name: "Notes", exact: true });
  const rows = tree.getByRole("treeitem");
  await page.locator("summary", { hasText: "Notes" }).click();
  await expect(rows).toHaveCount(3);
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);
  await rows.first().focus();
  await page.keyboard.press("End");
  await expect(rows.last()).toBeFocused();
  await expect(tree.locator('[role="treeitem"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(rows.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(rows.first()).toBeFocused();
});

test.describe("a note named in a conversation", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "text", text: "It asks for a run by blocks." } },
        { action: "event", event: { type: "turn_end" } },
      ],
    },
  });

  test("Details says in which conversation the agent read it, opens it there, and it can still be deleted", async ({ page, app }) => {
    await open(page, app);
    await row(page, INTERFACE).click();
    await expect(dock(page)).toContainText("nothing yet");
    const question = "What does this note leave open?";
    const { sessionId } = (await app.call("agent.session.create", { kind: "research" })) as { sessionId: string };
    const path = layoutRelative("notes", `${slug(INTERFACE)}.md`);
    await app.call("agent.prompt", { sessionId, text: question, mentions: [{ name: INTERFACE, kind: "note", ref: path }] });
    // It is told while the note is on screen.
    await dock(page).getByText("Used in").click();
    await expect(dock(page).locator(".np-used li")).toHaveText([`${question}conversation`]);

    await dock(page).getByRole("button", { name: "Note actions" }).click();
    await item(page, /^Delete/).click();
    await expect(dialog(page, "Delete this note?")).toContainText(`Nothing rests on “${INTERFACE}”.`);
    await dialog(page, "Delete this note?").getByRole("button", { name: "Cancel" }).click();

    await dock(page).getByRole("link", { name: question }).click();
    await expect(page.getByRole("region", { name: "Conversation" })).toContainText("It asks for a run by blocks.");
  });
});

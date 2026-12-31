import { existsSync, readdirSync, readFileSync, } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  GROUNDED_TITLE,
  mainScript,
  nothingScript,
  seedGrounded,
  selectFirstStatement,
  staleScript,
  ungroundedScript,
  unresolvedScript,
} from "./agent-grounded.ts";
import { openApp, test } from "./library-app.ts";
import { layoutPath } from "@kinquiria/workbench-server";

const session = (page: Page) => page.getByRole("region", { name: "Grounded research session", exact: true });
const convo = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const noteDialog = (page: Page) => page.getByRole("group", { name: "Make a note", exact: true });
const makeNote = (page: Page) => convo(page).getByRole("group", { name: "Answer actions", exact: true }).getByRole("button", { name: "Make a note", exact: true });
const cite = (page: Page, n: number) => convo(page).locator(`a.cite-n[data-n="${n}"]`);

/** The notes this test wrote: the notes folder's `*.md` files that name the agent as their origin. */
function agentNotes(projectDir: string) {
  const dir = layoutPath(projectDir, "notes");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }))
    .filter(({ text }) => /^origin: .*"by":"agent"/m.test(text))
    .map(({ name, text }) => ({
      name,
      type: /^type: (.+)$/m.exec(text)?.[1],
      origin: JSON.parse(/^origin: (.+)$/m.exec(text)?.[1] ?? "{}") as { by: string; actor: { id: string; session?: string }; project: string; from: string },
      anchor: JSON.parse(/^anchor: (.+)$/m.exec(text)?.[1] ?? "{}") as Record<string, unknown>,
      tags: JSON.parse(/^tags: (.+)$/m.exec(text)?.[1] ?? "[]") as string[],
      body: text.split(/^---$/m)[2] ?? "",
    }));
}

async function openGrounded(page: Page, app: Parameters<typeof seedGrounded>[0]): Promise<string> {
  const id = await seedGrounded(app);
  await openApp(page, app, "#/agent");
  await expect(page.getByRole("heading", { level: 1, name: GROUNDED_TITLE, exact: true })).toBeVisible();
  return id;
}

test.describe("a grounded session: scope, citations, notes", () => {
  test.use({ agent: mainScript });

  test("sources searched by words only: search by meaning is offered under the answer, and Not now is for good", async ({ page, app }) => {
    await openGrounded(page, app);
    const offer = convo(page).getByRole("list", { name: "Search by meaning", exact: true });
    await expect(offer).toContainText("Your sources were searched by words only");
    await offer.getByRole("button", { name: "Download the search model…" }).click();
    const question = page.getByRole("dialog", { name: "Download the search model?" });
    await expect(question).toContainText("huggingface.co");
    await question.getByRole("button", { name: "Not now", exact: true }).click();
    // Said to the question alone, it is still there.
    await offer.getByRole("button", { name: "Not now", exact: true }).click();
    await expect(offer).toHaveCount(0);
    await page.reload();
    await expect(cite(page, 3)).toBeVisible();
    await expect(offer).toHaveCount(0);
  });

  test("it starts from the New session menu with the page of a new session, and the list says what it is", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session", exact: true }).click();
    const menu = page.getByRole("menu", { name: "New session", exact: true });
    await expect(menu.getByRole("menuitem")).toHaveText(["Research session", "Only from my sources", "Have something reviewed…"]);
    await menu.getByRole("menuitem", { name: "Only from my sources", exact: true }).click();

    const fresh = page.getByRole("region", { name: "New session", exact: true });
    const box = fresh.getByRole("textbox", { name: "Ask your sources", exact: true });
    await expect(box).toBeFocused();
    await box.fill(GROUNDED_TITLE);
    await box.press("Enter");
    await expect(cite(page, 3)).toBeVisible();
    await expect(session(page).locator(".s-sub")).toHaveText("Answers only from 2 libraries and your notes");
    await expect(session(page).getByRole("textbox", { name: "Ask your sources", exact: true })).toBeVisible();
    const row = page.getByRole("listbox", { name: "Research sessions", exact: true }).getByRole("option");
    await expect(row.locator(".sess-sub")).toHaveText("Only from your sources");
  });

  test("the box of a new session says what it answers from, and what was written stays when that changes", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "New session", exact: true }).first().click();
    const fresh = page.getByRole("region", { name: "New session", exact: true });
    const mine = fresh.getByRole("button", { name: "Only from my sources", exact: true });
    await expect(mine).toHaveAttribute("aria-pressed", "false");
    await fresh.getByRole("textbox", { name: "Ask the agent", exact: true }).fill(GROUNDED_TITLE);
    await mine.click();
    await expect(mine).toHaveAttribute("aria-pressed", "true");
    const box = fresh.getByRole("textbox", { name: "Ask your sources", exact: true });
    await expect(box).toHaveValue(GROUNDED_TITLE);
    await box.press("Enter");
    await expect(session(page).locator(".s-sub")).toHaveText("Answers only from 2 libraries and your notes");
  });

  test("About this session: ticking a source changes the next search and the header; what it read is listed", async ({ page, app }) => {
    await openGrounded(page, app);
    const sub = session(page).locator(".s-sub");
    const chip = session(page).getByRole("button", { name: "About this session", exact: true });
    await expect(chip).toHaveAttribute("aria-expanded", "false");
    await chip.click();
    const pop = page.getByRole("dialog", { name: "About this session", exact: true });
    await expect(pop.getByRole("heading", { level: 2 })).toHaveText("Answers come only from these");
    const boxes = pop.getByRole("checkbox");
    await expect(boxes).toHaveCount(3);
    await expect(pop.locator(".scope-list li").nth(0)).toHaveText(/Thesis\s*\d+ sources/);
    await expect(pop.locator(".scope-list li").nth(2)).toHaveText(/Your notes\s*\d+ notes?/);
    await expect(pop.locator(".pop-sub")).toHaveText(/\d+ sources have no full text\. Only their abstract is searched, and the answer says so\./);
    for (let i = 0; i < 3; i++) await expect(boxes.nth(i)).toBeChecked();
    await pop.locator("summary", { hasText: "What it read" }).click();
    await expect(pop.locator(".ab-list li")).toHaveCount(5);
    await expect(pop.locator(".ab-list li", { hasText: "Okonkwo et al. 2019" }).first()).toContainText("cited");
    await expect(pop.locator(".ab-list li", { hasText: "read, not cited" }).first()).toBeVisible();

    // Untick the second library: the server applies it, announces it, and the header follows.
    await boxes.nth(1).click();
    await expect(sub).toHaveText("Answers only from 1 library and your notes");
    await expect(boxes.nth(1)).not.toBeChecked();
    await boxes.nth(2).click();
    await expect(sub).toHaveText("Answers only from 1 library");
    // Nothing left to answer from is refused, and says so.
    await boxes.nth(0).click();
    await expect(page.getByRole("alert")).toContainText(/at least one library, or the notes/);
    await expect(boxes.nth(0)).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(pop).toHaveCount(0);
    await expect(chip).toBeFocused();
  });

  test("what it looked in is one line in plain words, with its steps inside", async ({ page, app }) => {
    await openGrounded(page, app);
    const row = convo(page).locator("details.trace");
    await expect(row).toHaveCount(1);
    await expect(row.locator("summary")).toContainText("5 passages");
    await expect(row.locator("summary")).toContainText("Looked in your sources");
    await row.locator("summary").click();
    await expect(row.locator(".detail")).toContainText("Basquin exponent, glass/epoxy");
    await expect(row.locator(".detail")).toContainText("They were found, not checked against any claim.");
    // No tool name, handle or query syntax reaches the screen.
    await expect(convo(page)).not.toContainText(/library_retrieve|\[\[h:/);
  });

  test("numbered citations open a passage card: where, the stored quote, and that support is not checked", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("a.cite-n")).toHaveText(["[1]", "[2]", "[3]"]);
    const first = cite(page, 1);
    const card = first.locator("xpath=following-sibling::*[@role='tooltip']");
    await expect(card).toBeHidden();
    await first.hover();
    await expect(card).toBeVisible();
    await expect(card.locator(".cite-src")).toHaveText("Okonkwo et al. 2019 · page 7 · §4.1");
    await expect(card.locator(".cite-quote")).toContainText("b = −0.092 for the quasi-isotropic laminate at R = 0.1");
    await expect(card.locator(".cite-foot")).toContainText("Passage found. Support not checked.");
    await expect(first).toHaveAttribute("aria-describedby", (await card.getAttribute("id")) ?? "");
    // The number leads to the source, at the passage's page.
    const href = await first.getAttribute("href");
    expect(href).toMatch(/^#\/reader\?ref=thesis%3AS-0001&page=7(&q=.+)?$/);
  });

  test("the gap the agent wrote is a line of its own, and what is cited is listed with its way to the passage", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("p.gap")).toHaveCount(1);
    await expect(convo(page).locator("p.gap")).toContainText("Not found in the selected sources: the exponent under variable-amplitude loading — I will not assume one.");
    const list = convo(page).getByRole("region", { name: "Sources cited in this answer", exact: true });
    await expect(list.getByRole("heading", { level: 2 })).toHaveText("Cited in this answer");
    const rows = list.locator("ol.source-list > li");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).locator(".src-title")).toHaveText("Okonkwo et al. 2019");
    await expect(rows.nth(0).locator(".src-loc")).toHaveText("page 7 · §4.1");
    await expect(rows.nth(2).locator(".src-title")).toHaveText("Suresh 1998, Fatigue of Materials");
    await expect(rows.nth(2).locator(".src-loc")).toHaveText("ch. 4 · page 135");
    // Open at the passage: the reader, on that source, at its page.
    await list.getByRole("link", { name: "Open source 2 at the passage: Reyes & Lindqvist 2021", exact: true }).click();
    await expect(page).toHaveURL(/#\/reader\?ref=thesis%3AS-0002&page=4(&q=.+)?$/);
  });

  test("Copy takes the whole answer with its citations in words; Make a note takes it too when nothing is selected", async ({ page, app, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openGrounded(page, app);
    const actions = convo(page).getByRole("group", { name: "Answer actions", exact: true });
    await expect(actions.getByRole("button")).toHaveText(["Copy", "Make a note"]);
    await expect(makeNote(page)).toHaveAttribute("title", "Select text first to keep only that part");
    await actions.getByRole("button", { name: "Copy", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("gives no GFRP value [Suresh 1998, Fatigue of Materials, p. 135].");
    await makeNote(page).click();
    await expect(noteDialog(page).getByRole("textbox", { name: "Note", exact: true })).toHaveValue(/^Two sources in your libraries.*p\. 135\]\.$/s);
    await noteDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(noteDialog(page)).toHaveCount(0);
  });

  test("the citations of an answer stay on the page when it is drawn again, so a selection that ends in one keeps it", async ({ page, app }) => {
    await openGrounded(page, app);
    const mark = page.locator('.msg-agent .msg-body[data-message] a.cite-n[data-n="1"]');
    const first = await mark.elementHandle();
    await makeNote(page).click();
    await expect(noteDialog(page)).toBeVisible();
    expect(await first?.evaluate((element) => element.isConnected)).toBe(true);
  });

  test("a note from a selection with one cited passage is a source-passage note, written by the agent for this session", async ({ page, app }) => {
    const sessionId = await openGrounded(page, app);
    await selectFirstStatement(page);
    await makeNote(page).click();
    const dialog = noteDialog(page);
    await expect(dialog.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Okonkwo et al. 2019, p. 7");
    await expect(dialog.getByRole("textbox", { name: "Note", exact: true })).toHaveValue("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7]");
    const where = dialog.getByRole("combobox", { name: "About", exact: true });
    await expect(where.locator("option")).toHaveText(["Okonkwo et al. 2019, page 7 · §4.1", "Nothing in particular"]);
    await expect(dialog.locator(".dialog-note")).toHaveText("The note keeps that the agent wrote the text, and that the passage was found but its support was not checked.");
    // The person edits the words and adds a tag, then creates the note.
    await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Basquin exponent, Okonkwo 2019");
    await dialog.getByRole("textbox", { name: "Note", exact: true }).fill("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7].");
    const tags = dialog.getByRole("combobox", { name: "Tags", exact: true });
    await tags.fill("fatigue");
    await tags.press("Enter");
    await expect(dialog.getByRole("button", { name: "Remove tag fatigue", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Create note", exact: true }).click();

    const saved = page.getByRole("status").filter({ hasText: /^Added to Notes/ });
    await expect(saved).toContainText("Basquin exponent, Okonkwo 2019");
    await expect(saved.getByRole("link", { name: "Basquin exponent, Okonkwo 2019", exact: true })).toBeVisible();
    await expect(noteDialog(page)).toHaveCount(0);

    const [note, ...rest] = agentNotes(app.fixture.projectDir);
    expect(rest).toEqual([]);
    expect(existsSync(join(app.fixture.projectDir, "notes")), "no notes folder at the project's root").toBe(false);
    expect(note?.type).toBe("source-passage");
    expect(note?.origin).toMatchObject({ by: "agent", from: "agent", actor: { id: "agent:harness", session: sessionId } });
    expect(note?.origin.project).not.toBe("");
    expect(note?.tags).toEqual(["fatigue"]);
    expect(note?.anchor).toMatchObject({ target: { source: "thesis:S-0001" } });
    expect(JSON.stringify(note?.anchor)).toContain("page=7");
    expect(note?.body).toContain("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7].");

    // Making the same note again from the same text leaves one note, and the line says so.
    await selectFirstStatement(page);
    await makeNote(page).click();
    await noteDialog(page).getByRole("textbox", { name: "Note", exact: true }).fill("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7].");
    await noteDialog(page).getByRole("button", { name: "Create note", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Already in Notes/ })).toContainText("Basquin exponent, Okonkwo 2019");
    expect(agentNotes(app.fixture.projectDir)).toHaveLength(1);
  });

  test("choosing Nothing in particular on a passage writes a free note; a selection citing two passages is a note on the answer", async ({ page, app }) => {
    const sessionId = await openGrounded(page, app);
    await selectFirstStatement(page);
    await makeNote(page).click();
    await noteDialog(page).getByRole("combobox", { name: "About", exact: true }).selectOption("free");
    await noteDialog(page).getByRole("button", { name: "Create note", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Added to Notes/ })).toBeVisible();

    // From "Okonkwo" to the end of the second citation: two passages, no single one to anchor on.
    await page.evaluate(() => {
      const body = document.querySelector(".msg-agent .msg-body[data-message]") as HTMLElement;
      const second = body.querySelector('a.cite-n[data-n="2"]') as HTMLElement;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let start: Text | undefined;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent?.includes("Okonkwo et al. report")) { start = node as Text; break; }
      const range = document.createRange();
      range.setStart(start as Text, 0);
      range.setEndAfter(second);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
    });
    await makeNote(page).click();
    const dialog = noteDialog(page);
    await expect(dialog.getByRole("textbox", { name: "Note", exact: true })).toHaveValue(/\[Okonkwo et al\. 2019, p\. 7\].*\[Reyes & Lindqvist 2021, p\. 4\]/);
    await expect(dialog.getByRole("combobox", { name: "About", exact: true }).locator("option")).toHaveText(["Nothing in particular"]);
    await dialog.getByRole("button", { name: "Create note", exact: true }).click();
    await expect(noteDialog(page)).toHaveCount(0);

    const notes = agentNotes(app.fixture.projectDir);
    expect(notes.map((n) => n.type).sort()).toEqual(["answer", "note"]);
    const answer = notes.find((n) => n.type === "answer");
    expect(answer?.origin).toMatchObject({ by: "agent", actor: { session: sessionId } });
    expect(answer?.anchor).toMatchObject({ session: sessionId });
    expect(JSON.stringify(answer?.anchor)).toContain("Okonkwo et al. report");
    expect(JSON.stringify(answer?.anchor)).toContain("[2]");
    expect(notes.find((n) => n.type === "note")?.anchor).toEqual({});
  });

});

test.describe("a citation whose source changed", () => {
  test.use({ agent: staleScript });
  test("shows no quote and says so, in the card and in the list", async ({ page, app }) => {
    await openGrounded(page, app);
    const first = cite(page, 1);
    const card = first.locator("xpath=following-sibling::*[@role='tooltip']");
    await first.hover();
    await expect(card.locator(".cite-src")).toHaveText("Okonkwo et al. 2019 · page 7 · §4.1");
    await expect(card).toContainText("The PDF was replaced, and this passage was not found in the new one.");
    await expect(card).not.toContainText("quasi-isotropic");
    await expect(card).not.toContainText("Passage found");
    await expect(convo(page).locator("ol.source-list > li").nth(0)).toContainText("Passage not found in the new PDF");
    // The others still match their text.
    await expect(cite(page, 2).locator("xpath=following-sibling::*[@role='tooltip']")).toContainText("Passage found. Support not checked.");
  });
});

test.describe("a citation no search returned", () => {
  test.use({ agent: unresolvedScript });
  test("is drawn as unresolved, never as a source", async ({ page, app }) => {
    await openGrounded(page, app);
    const unresolved = convo(page).locator(".cite-unresolved");
    await expect(unresolved).toHaveText("[?]");
    await expect(unresolved).not.toHaveAttribute("href", /.+/);
    // The answer may be drawn again once more when the turn ends, which takes the focus away.
    await expect(async () => {
      await unresolved.focus();
      await expect(convo(page).getByRole("tooltip").filter({ hasText: "Not a source" })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    // Only the real citation is listed.
    await expect(convo(page).locator("ol.source-list > li")).toHaveCount(1);
  });
});

test.describe("an answer that did not search", () => {
  test.use({ agent: ungroundedScript });
  test("is drawn as not from the sources, with no citations to list", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("p.gap")).toContainText("Not from the selected sources: the agent answered without looking in them, so nothing here rests on a passage.");
    await expect(convo(page).locator("a.cite-n")).toHaveCount(0);
    await expect(convo(page).getByRole("region", { name: "Sources cited in this answer" })).toHaveCount(0);
    await expect(convo(page).locator("details.trace")).toHaveCount(0);
    await expect(convo(page).getByRole("button", { name: "Look in my sources", exact: true })).toBeVisible();
  });
});

test.describe("a search that found nothing", () => {
  test.use({ agent: nothingScript });
  test("gives the gap line with what was asked, and no citation", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("p.gap")).toContainText("Not found in the selected sources: “creep of carbon fibre”");
    await expect(convo(page).locator("a.cite-n")).toHaveCount(0);
    await expect(convo(page).getByRole("region", { name: "Sources cited in this answer" })).toHaveCount(0);
    await expect(convo(page).locator("details.trace summary")).toContainText("nothing found");
    await expect(page.getByRole("listbox", { name: "Research sessions", exact: true }).getByRole("option").locator(".sess-sub")).toHaveText("Only from your sources");
  });
});

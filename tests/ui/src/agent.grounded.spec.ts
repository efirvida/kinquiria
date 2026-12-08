import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  GROUNDED_TITLE,
  mainScript,
  nothingScript,
  seedGrounded,
  selectFirstStatement,
  selectionBar,
  staleScript,
  ungroundedScript,
  unresolvedScript,
} from "./agent-grounded.ts";
import { guardNetwork } from "./network.ts";
import { openApp, test } from "./library-app.ts";
import { startServer } from "./server.ts";
import { layoutPath } from "@kinquiria/workbench-server";

const session = (page: Page) => page.getByRole("region", { name: "Grounded research session", exact: true });
const convo = (page: Page) => page.getByRole("log", { name: "Conversation" });
const noteDialog = (page: Page) => page.getByRole("group", { name: "Make a note from the selected text", exact: true });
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

  test("it starts from the New session menu with the mockup's header, mode line, composer and hint", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session", exact: true }).click();
    const menu = page.getByRole("menu", { name: "New session", exact: true });
    await expect(menu.getByRole("menuitem")).toHaveText(["Research session", "Grounded research session", "Code session…"]);
    await menu.getByRole("menuitem", { name: "Grounded research session", exact: true }).click();

    const s = session(page);
    await expect(s.locator(".kind-badge")).toHaveText("Research session");
    await expect(s.getByRole("button", { name: /^Answers from · 2 libraries, notes$/ })).toBeVisible();
    await expect(s.getByRole("button", { name: "Session options", exact: true })).toHaveAttribute("aria-disabled", "true");
    await expect(s.locator(".s-meta")).toContainText(/\d+ sources?, \d+ notes?/);
    await expect(s.locator(".s-meta")).toContainText(/Started \w{3} \d\d:\d\d/);
    await expect(s.locator(".s-mode")).toContainText("Grounded. The agent answers from the sources you selected and cites the passage behind each statement.");
    await expect(s.getByRole("textbox", { name: "Ask your sources", exact: true })).toBeVisible();
    await expect(s.locator(".composer-for")).toContainText(/^Grounded · /);
    await expect(s.locator(".composer-hint")).toHaveText("Mention @ a source or a note to narrow the answer to it.");
    // The list says what it is, before and after the first answer.
    const row = page.getByRole("listbox", { name: "Research sessions", exact: true }).getByRole("option");
    await expect(row.locator(".sess-sub")).toHaveText("grounded · 0 sources cited");

    await s.getByRole("textbox", { name: "Ask your sources", exact: true }).fill(GROUNDED_TITLE);
    await s.getByRole("textbox", { name: "Ask your sources", exact: true }).press("Enter");
    await expect(cite(page, 3)).toBeVisible();
    await expect(row.locator(".sess-sub")).toHaveText("grounded · 3 sources cited");
  });

  test("the scope chip opens its popover; ticking a source changes the next search and the header", async ({ page, app }) => {
    await openGrounded(page, app);
    const chip = session(page).getByRole("button", { name: /^Answers from/ });
    await expect(chip).toHaveAttribute("aria-expanded", "false");
    await chip.click();
    const pop = page.getByRole("dialog", { name: "Sources the agent answers from", exact: true });
    await expect(pop.getByRole("heading", { level: 2 })).toHaveText("Answers come only from these");
    await expect(pop.locator(".pop-sub")).toHaveText("The agent retrieves passages from what is ticked and cites each one. With nothing found, it says so.");
    const boxes = pop.getByRole("checkbox");
    await expect(boxes).toHaveCount(3);
    await expect(pop.locator("li").nth(0)).toContainText(/Library ‘.+’\s*\d+ sources/);
    await expect(pop.locator("li").nth(2)).toContainText(/Notes · .+\s*\d+ notes/);
    await expect(pop.locator(".pop-note")).toContainText(/\d+ sources? (has|have) no full text; only (its|their) abstract is searched/);
    for (let i = 0; i < 3; i++) await expect(boxes.nth(i)).toBeChecked();

    // Untick the second library: the server applies it, announces it, and the chip and counts follow.
    const before = await session(page).locator(".s-meta .item").first().innerText();
    await boxes.nth(1).click();
    await expect(chip).toContainText("1 library, notes");
    await expect(boxes.nth(1)).not.toBeChecked();
    await expect(session(page).locator(".s-meta .item").first()).not.toHaveText(before);
    await boxes.nth(2).click();
    await expect(chip).toContainText("1 library");
    await expect(chip).not.toContainText("notes");
    // Nothing left to answer from is refused, and says so.
    await boxes.nth(0).click();
    await expect(page.getByRole("alert")).toContainText(/at least one library, or the notes/);
    await expect(boxes.nth(0)).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(pop).toHaveCount(0);
  });

  test("the trace is in plain words with its detail, its time and the read-only label", async ({ page, app }) => {
    await openGrounded(page, app);
    const label = convo(page).locator(".trace-label").first();
    await expect(label).toContainText("From your sources");
    await expect(label).toContainText("read-only");
    const row = convo(page).locator("details.trace");
    await expect(row).toHaveCount(1);
    await expect(row.locator("summary")).toContainText("5 passages");
    await expect(row.locator("summary")).toContainText("“Basquin exponent, glass/epoxy”");
    await expect(row.locator("summary .end")).toHaveText(/^\d\.\d s$/);
    await row.locator("summary").click();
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
    await expect(card.locator(".cite-src")).toHaveText("Okonkwo et al. 2019 · p. 7 · §4.1");
    await expect(card.locator(".cite-quote")).toContainText("b = −0.092 for the quasi-isotropic laminate at R = 0.1");
    await expect(card.locator(".cite-foot")).toContainText("Passage located. Support not checked.");
    await expect(first).toHaveAttribute("aria-describedby", (await card.getAttribute("id")) ?? "");
    // The number leads to the source, at the passage's page.
    const href = await first.getAttribute("href");
    expect(href).toMatch(/^#\/reader\?ref=thesis%3AS-0001&page=7(&q=.+)?$/);
  });

  test("the gap the agent wrote is a line of its own, and what is cited is listed with two actions", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("p.gap")).toHaveCount(1);
    await expect(convo(page).locator("p.gap")).toContainText("Not found in the selected sources: the exponent under variable-amplitude loading — I will not assume one.");
    const list = convo(page).getByRole("region", { name: "Sources cited in this answer", exact: true });
    await expect(list.locator(".trace-label")).toContainText("Cited in this answer");
    await expect(list.locator(".trace-label .rest")).toHaveText("3 sources");
    const rows = list.locator("ol.source-list > li");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0).locator(".src-title")).toHaveText("Okonkwo et al. 2019");
    await expect(rows.nth(0).locator(".src-loc")).toHaveText("p. 7 · §4.1");
    await expect(rows.nth(2).locator(".src-title")).toHaveText("Suresh 1998, Fatigue of Materials");
    await expect(rows.nth(2).locator(".src-loc")).toHaveText("ch. 4 · p. 135");
    // Open at the passage: the reader, on that source, at its page.
    await list.getByRole("button", { name: "Open source 2 at the passage", exact: true }).click();
    await expect(page).toHaveURL(/#\/reader\?ref=thesis%3AS-0002&page=4(&q=.+)?$/);
  });

  test("Make a note from selection is unavailable until text of an answer is selected; the toolbar offers Make a note and Copy", async ({ page, app, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openGrounded(page, app);
    const actions = convo(page).getByRole("group", { name: "Answer actions", exact: true });
    const make = actions.getByRole("button", { name: "Make a note from selection", exact: true });
    await expect(make).toHaveAttribute("aria-disabled", "true");
    await expect(make).toHaveAttribute("title", "Select text in the answer, then make a note from it");
    await expect(selectionBar(page)).toHaveCount(0);
    // It is drawn but does nothing while nothing is selected.
    await make.dispatchEvent("click");
    await expect(noteDialog(page)).toHaveCount(0);

    await selectFirstStatement(page);
    await expect(selectionBar(page).getByRole("button")).toHaveText(["Make a note", "Copy"]);
    await expect(make).not.toHaveAttribute("aria-disabled", "true");
    await selectionBar(page).getByRole("button", { name: "Copy", exact: true }).click();
    // The copied words carry the citation as plain text, not "[1]".
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7]");
    await page.evaluate(() => document.getSelection()?.removeAllRanges());
    await expect(selectionBar(page)).toHaveCount(0);
    // The whole answer copies with its citations as plain text.
    await actions.getByRole("button", { name: "Copy", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("gives no GFRP value [Suresh 1998, Fatigue of Materials, p. 135].");
  });

  test("a note from a selection with one cited passage is a source-passage note, written by the agent for this session", async ({ page, app }) => {
    const sessionId = await openGrounded(page, app);
    await selectFirstStatement(page);
    await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
    const dialog = noteDialog(page);
    await expect(dialog.locator(".dialog-note").first()).toContainText(/^The selection becomes the text of a new note in Notes · .+\. Edit it freely; the citation stays a link to its passage\.$/);
    await expect(dialog.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Okonkwo et al. 2019, p. 7");
    await expect(dialog.getByRole("textbox", { name: "Note", exact: true })).toHaveValue("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7]");
    const where = dialog.getByRole("combobox", { name: "Where it lives", exact: true });
    await expect(where.locator("option")).toHaveText(["On a source passage · Okonkwo et al. 2019 · p. 7 · §4.1", "Free note"]);
    await expect(dialog.locator(".dialog-note").last()).toHaveText("The note records that the agent wrote the text and in which session. Making it is not a claim: nothing is added to the ledger.");
    await expect(dialog.locator(".tag-proposed")).toHaveCount(0);
    await expect(dialog.locator(".field-help")).toHaveText("Tags come from your vocabulary. A dashed tag is suggested; creating the note confirms it.");
    // The person edits the words and adds a tag, then creates the note.
    await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Basquin exponent, Okonkwo 2019");
    await dialog.getByRole("textbox", { name: "Note", exact: true }).fill("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7].");
    const tags = dialog.getByRole("combobox", { name: "Tags", exact: true });
    await tags.fill("fatigue");
    await tags.press("Enter");
    await expect(dialog.getByRole("button", { name: "Remove tag fatigue", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Create note", exact: true }).click();

    const saved = page.getByRole("status").filter({ hasText: /^Created/ });
    await expect(saved).toContainText("Created Basquin exponent, Okonkwo 2019 in Notes · ");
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
    await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
    await noteDialog(page).getByRole("textbox", { name: "Note", exact: true }).fill("Okonkwo et al. report b = −0.092 at R = 0.1 [Okonkwo et al. 2019, p. 7].");
    await noteDialog(page).getByRole("button", { name: "Create note", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Already made/ })).toContainText("Basquin exponent, Okonkwo 2019");
    expect(agentNotes(app.fixture.projectDir)).toHaveLength(1);
  });

  test("choosing Free note on a passage writes a free note; a selection citing two passages is a note on the answer", async ({ page, app }) => {
    const sessionId = await openGrounded(page, app);
    await selectFirstStatement(page);
    await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
    await noteDialog(page).getByRole("combobox", { name: "Where it lives", exact: true }).selectOption("free");
    await noteDialog(page).getByRole("button", { name: "Create note", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Created/ })).toBeVisible();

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
    await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
    const dialog = noteDialog(page);
    await expect(dialog.getByRole("textbox", { name: "Note", exact: true })).toHaveValue(/\[Okonkwo et al\. 2019, p\. 7\].*\[Reyes & Lindqvist 2021, p\. 4\]/);
    await expect(dialog.getByRole("combobox", { name: "Where it lives", exact: true }).locator("option")).toHaveText(["Free note"]);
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

  test("a note from a passage card or a cited row is a source-passage note of that passage", async ({ page, app }) => {
    await openGrounded(page, app);
    const second = cite(page, 2);
    await second.hover();
    await second.locator("xpath=following-sibling::*[@role='tooltip']").getByRole("button", { name: "Make a note", exact: true }).click();
    await expect(noteDialog(page).getByRole("textbox", { name: "Note", exact: true })).toHaveValue(/^“…a Basquin exponent of −0\.087 was obtained.*” \[Reyes & Lindqvist 2021, p\. 4\]$/);
    await noteDialog(page).getByRole("button", { name: "Create note", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: /^Created/ })).toBeVisible();

    await convo(page).getByRole("button", { name: "Make a note from the passage of source 3", exact: true }).click();
    await expect(noteDialog(page).getByRole("combobox", { name: "Where it lives", exact: true })).toHaveValue("passage");
    await noteDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(noteDialog(page)).toHaveCount(0);

    const notes = agentNotes(app.fixture.projectDir);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.type).toBe("source-passage");
    expect(notes[0]?.anchor).toMatchObject({ target: { source: "thesis:S-0002" } });
  });
});

test.describe("a citation whose source changed", () => {
  test.use({ agent: staleScript });
  test("shows no quote and says so; it cannot start a note", async ({ page, app }) => {
    await openGrounded(page, app);
    const first = cite(page, 1);
    const card = first.locator("xpath=following-sibling::*[@role='tooltip']");
    await first.hover();
    await expect(card.locator(".cite-src")).toHaveText("Okonkwo et al. 2019 · p. 7 · §4.1");
    await expect(card).toContainText("The source changed after this answer; the passage is not shown.");
    await expect(card).not.toContainText("quasi-isotropic");
    await expect(card).not.toContainText("Passage located");
    await expect(card.getByRole("button", { name: "Make a note", exact: true })).toHaveAttribute("aria-disabled", "true");
    await expect(convo(page).getByRole("button", { name: "Make a note from the passage of source 1", exact: true })).toHaveAttribute("aria-disabled", "true");
    // The others still match their text.
    await expect(cite(page, 2).locator("xpath=following-sibling::*[@role='tooltip']")).toContainText("Passage located. Support not checked.");
  });
});

test.describe("a citation no search returned", () => {
  test.use({ agent: unresolvedScript });
  test("is drawn as unresolved, never as a source", async ({ page, app }) => {
    await openGrounded(page, app);
    const unresolved = convo(page).locator(".cite-unresolved");
    await expect(unresolved).toHaveText("[?]");
    await expect(unresolved).not.toHaveAttribute("href", /.+/);
    await unresolved.focus();
    await expect(convo(page).getByRole("tooltip").filter({ hasText: "Unresolved citation" })).toBeVisible();
    // Only the real citation is listed.
    await expect(convo(page).locator("ol.source-list > li")).toHaveCount(1);
  });
});

test.describe("an answer that did not search", () => {
  test.use({ agent: ungroundedScript });
  test("is drawn as not from the sources, with no citations to list", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("p.gap")).toContainText("Not from the selected sources: the agent answered without searching them, so nothing here rests on a cited passage.");
    await expect(convo(page).locator("a.cite-n")).toHaveCount(0);
    await expect(convo(page).getByRole("region", { name: "Sources cited in this answer" })).toHaveCount(0);
    await expect(convo(page).locator("details.trace")).toHaveCount(0);
    await expect(convo(page).locator(".trace-label")).toHaveCount(0);
  });
});

test.describe("a search that found nothing", () => {
  test.use({ agent: nothingScript });
  test("gives the gap line with what was asked, and no citation", async ({ page, app }) => {
    await openGrounded(page, app);
    await expect(convo(page).locator("p.gap")).toContainText("Not found in the selected sources: “creep of carbon fibre”");
    await expect(convo(page).locator("a.cite-n")).toHaveCount(0);
    await expect(convo(page).getByRole("region", { name: "Sources cited in this answer" })).toHaveCount(0);
    await expect(convo(page).locator("details.trace summary")).toContainText("no passages");
    await expect(page.getByRole("listbox", { name: "Research sessions", exact: true }).getByRole("option").locator(".sess-sub")).toHaveText("grounded · 0 sources cited");
  });
});

test.describe("the grounded session beside agent.html", () => {
  test.use({ agent: mainScript });
  /** The app and the mockup, scrolled to the end of the conversation, for a person to look at (GROUNDED_SHOTS=<dir>). */
  test("screenshots, with the note dialog open and a note made", async ({ page, app, browser }, info) => {
    test.skip(process.env.GROUNDED_SHOTS === undefined, "set GROUNDED_SHOTS=<dir> to save the screenshots");
    const dir = process.env.GROUNDED_SHOTS as string;
    const boxes: { app?: unknown; mockup?: unknown; pop?: unknown; mockupPop?: unknown } = {};
    /** Where the parts of the session sit, for comparing the app with the mockup in numbers. */
    const measure = (target: Page, scope: string) =>
      target.evaluate((root) => {
        const parts = [".s-title", ".kind-badge", ".pop-chip", ".s-meta", ".s-mode p", ".msg-user .msg-body", ".trace summary", ".msg-agent .msg-body", "p.gap", ".sources", ".source-list li", ".msg-actions", ".dialog", ".dialog-actions .btn-primary", ".dialog-actions .btn:not(.btn-primary)", ".dialog-field .tag-edit", ".saved-line", ".composer-box", ".composer-hint", ".composer-for", ".sel-bar"];
        const out: Record<string, number[] | null> = {};
        for (const part of parts) {
          const el = document.querySelector(root)?.querySelector(part);
          const r = el?.getBoundingClientRect();
          out[part] = r === undefined ? null : [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
        }
        // Children of the chip and of the primary button, and the first paragraph of the answer.
        const kids = (selector: string) => [...(document.querySelector(root)?.querySelector(selector)?.childNodes ?? [])].map((n) => {
          if (n.nodeType === 3) { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return `text:${JSON.stringify(n.textContent)}:${Math.round(b.width * 10) / 10}`; }
          const b = (n as Element).getBoundingClientRect();
          return `${(n as Element).tagName}.${(n as Element).getAttribute("class")}:${Math.round(b.width * 10) / 10}x${Math.round(b.height * 10) / 10}`;
        });
        (out as Record<string, unknown>)["chip kids"] = kids(".pop-chip");
        (out as Record<string, unknown>)["create kids"] = kids(".dialog-actions .btn-primary");
        (out as Record<string, unknown>)["answer p"] = (() => { const p = document.querySelector(root)?.querySelector(".msg-agent .msg-body p"); const b = p?.getBoundingClientRect(); return p === null || p === undefined || b === undefined ? null : [p.tagName, b.height, getComputedStyle(p).lineHeight, getComputedStyle(p).margin, getComputedStyle(p.parentElement as Element).lineHeight]; })();
        return out;
      }, scope);
    await openGrounded(page, app);
    await page.evaluate((theme) => document.documentElement.setAttribute("data-theme", theme), info.project.name);
    const scrolled = async (target: Page) => {
      await target.evaluate(() => { for (const c of document.querySelectorAll(".convo")) c.scrollTop = c.scrollHeight; });
    };
    await selectFirstStatement(page);
    await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
    await noteDialog(page).getByRole("textbox", { name: "Title", exact: true }).fill("Basquin exponent, Okonkwo 2019");
    await noteDialog(page).getByRole("button", { name: "Create note", exact: true }).click();
    await selectFirstStatement(page);
    await selectionBar(page).getByRole("button", { name: "Make a note", exact: true }).click();
    await scrolled(page);
    boxes.app = await measure(page, 'section[aria-label="Grounded research session"]');
    await page.screenshot({ path: join(dir, `grounded-end-app-${info.project.name}.png`) });
    // The popover.
    await page.evaluate(() => { for (const c of document.querySelectorAll(".convo")) c.scrollTop = 0; });
    await session(page).getByRole("button", { name: /^Answers from/ }).click();
    const popBoxes = (target: Page) => target.evaluate(() => {
      const pop = document.querySelector('#session-grounded .pop:not([hidden]), section[aria-label="Grounded research session"] .pop') as HTMLElement;
      const out: Record<string, unknown> = {};
      for (const sel of [".pop", "h2", ".pop-sub", ".scope-list", ".scope-list li", ".scope-list label", ".pop-note", ".pop-note span"]) {
        const el = sel === ".pop" ? pop : pop.querySelector(sel);
        if (!el) { out[sel] = null; continue; }
        const r = el.getBoundingClientRect(); const c = getComputedStyle(el);
        out[sel] = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), c.fontSize, c.lineHeight, c.margin, c.padding];
      }
      return out;
    });
    boxes.pop = await popBoxes(page);
    await page.screenshot({ path: join(dir, `grounded-pop-app-${info.project.name}.png`) });
    await page.keyboard.press("Escape");
    // A card.
    await cite(page, 1).hover();
    await page.screenshot({ path: join(dir, `grounded-card-app-${info.project.name}.png`) });

    const server = await startServer();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light", reducedMotion: "reduce" });
    try {
      await guardNetwork(context, server.origin, []);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/agent.html?theme=${info.project.name}#grounded-end`, { waitUntil: "networkidle" });
      await mockup.evaluate(() => document.fonts.ready);
      await scrolled(mockup);
      boxes.mockup = await measure(mockup, "#session-grounded");
      writeFileSync(join(dir, `grounded-boxes-${info.project.name}.json`), JSON.stringify(boxes, null, 1));
      await mockup.screenshot({ path: join(dir, `grounded-end-mockup-${info.project.name}.png`) });
      await mockup.evaluate(() => { for (const c of document.querySelectorAll(".convo")) c.scrollTop = 0; });
      await mockup.locator("#session-grounded .pop-chip").click();
      boxes.mockupPop = await popBoxes(mockup);
      writeFileSync(join(dir, `grounded-boxes-${info.project.name}.json`), JSON.stringify(boxes, null, 1));
      await mockup.screenshot({ path: join(dir, `grounded-pop-mockup-${info.project.name}.png`) });
      await mockup.keyboard.press("Escape");
      await mockup.locator("#session-grounded a.cite-n").first().hover();
      await mockup.screenshot({ path: join(dir, `grounded-card-mockup-${info.project.name}.png`) });
    } finally {
      await context.close();
      await server.close();
    }
  });
});

export type { Locator };

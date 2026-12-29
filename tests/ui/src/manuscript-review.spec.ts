import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutRelative } from "@kinquiria/workbench-server";
import { expect, type Locator, type Page } from "@playwright/test";
import { modelServer, type Asked, type Said } from "../../../packages/workbench-server/src/test-model-server.ts";
import { button, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { caret, dock, saved, seedComment, seedManuscript, selectWords, source, statusBar, suggestInstead } from "./manuscript-parity.ts";

/** What a person does with the review of a manuscript (files-manuscript.html #review; ADR-0034, amendment of 2026-12-24). */

test.beforeEach(async ({ app }) => {
  await seedManuscript(app, { grammar: "missing", proposals: false });
  await fakeLatexmk(app, "built");
});
async function open(page: Page, app: LibraryApp): Promise<void> {
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
}
const write = (app: LibraryApp, change: (text: string) => string) =>
  writeFileSync(join(app.fixture.projectDir, "main.tex"), change(saved(app)));
const said = (page: Page, text: string) => expect(statusBar(page).getByText(text)).toBeVisible();
const card = (page: Page, name: string) => dock(page).getByRole("article", { name, exact: true });
const mark = (page: Page, look: string) => page.locator(`.monaco-editor .view-line .${look}`);
/** The words of a mark, without how the editor wraps them. */
const marked = async (page: Page, look: string) =>
  (await mark(page, look).allTextContents()).join("").replace(/\s+/g, " ").trim();
const kept = (app: LibraryApp, folder: "comments" | "proposals", inside = "") => {
  const at = join(app.fixture.projectDir, layoutRelative(folder), inside);
  try {
    return readdirSync(at).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(readFileSync(join(at, name), "utf8"))).filter((one) => (one.path ?? one.target?.path) === "main.tex");
  } catch {
    return [];
  }
};

async function comment(page: Page, line: number, words: string, text: string): Promise<void> {
  await selectWords(page, line, words);
  await page.keyboard.press("Control+Alt+m");
  await expect(dock(page).getByRole("textbox", { name: "Comment" })).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press("Control+Enter");
  await expect(card(page, "Comment by You").filter({ hasText: text })).toBeVisible();
}

test("a person comments on some words, answers, resolves, opens again and deletes, and the .tex holds none of it", async ({ page, app }) => {
  const text = saved(app);
  await open(page, app);
  await dock(page).getByRole("tab", { name: "Review" }).click();
  await expect(dock(page)).toContainText("Nothing to review yet.");
  await dock(page).getByRole("button", { name: "Comment" }).click();
  // With nothing selected, it is of the sentence where the cursor is.
  await expect(dock(page).getByRole("article", { name: "New comment on line 1" })).toBeVisible();
  await dock(page).getByRole("button", { name: "Cancel" }).click();
  await selectWords(page, 15, "48 coupons");
  await page.keyboard.press("Control+Alt+m");
  const draft = dock(page).getByRole("article", { name: "New comment on line 15" });
  await expect(draft.locator(".quote")).toHaveText("48 coupons");
  await draft.getByRole("button", { name: "Comment" }).click();
  await expect(draft.getByRole("alert")).toHaveText("Write something first.");
  await page.keyboard.type("Before or after exclusions?");
  await draft.getByRole("combobox", { name: "Kind" }).selectOption("Question");
  await draft.getByRole("button", { name: "Comment" }).click();
  await said(page, "Comment added");
  // The first time, how the person signs (manuscript-history.html #your-name). It is asked once.
  const sign = page.getByRole("dialog", { name: "How do you sign?" });
  await expect(sign).toHaveAccessibleDescription("Your comments and suggestions carry this name. You can change it in Settings.");
  await expect(sign.getByRole("textbox", { name: "Name" })).toBeFocused();
  await expect(sign.getByRole("button", { name: "Save" })).toBeDisabled();
  await page.keyboard.type("Ana Ruiz");
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `sign-${test.info().project.name}.png`) });
  await page.keyboard.press("Enter");
  await expect(sign).toHaveCount(0);
  await expect.poll(async () => ((await app.call("manuscript.comments", { path: "main.tex" })) as { you: string }).you).toBe("Ana Ruiz");
  const mine = card(page, "Comment by You");
  await expect(mine).toContainText("Question");
  await expect(mine).toHaveAttribute("aria-current", "true");
  await expect(mark(page, "anchor")).toHaveText("48 coupons");
  await expect(page.getByRole("img", { name: "1 comment on line 15, by you" })).toBeVisible();

  // An answer, by the keyboard: R opens it, Ctrl+Enter sends it.
  await mine.focus();
  await page.keyboard.press("r");
  await expect(mine.getByRole("textbox", { name: "Your answer" })).toBeFocused();
  await page.keyboard.type("After them, it is in Table 2.");
  await page.keyboard.press("Control+Enter");
  await expect(mine.locator(".thread-item")).toHaveCount(2);
  await expect(page.getByRole("img", { name: "2 comments on line 15, by you" })).toBeVisible();
  await expect(dock(page).getByRole("tab", { name: /^Review/ })).toContainText("1");

  await mine.getByRole("button", { name: "Resolve" }).click();
  await said(page, "Resolved. It is still in Show, Resolved.");
  await expect(mine).toHaveCount(0);
  await expect(mark(page, "anchor")).toHaveCount(0);
  await expect(dock(page).getByText("1 resolved")).toBeVisible();
  await button(page, "Show all").click();
  await page.getByRole("menuitemradio", { name: "Resolved" }).click();
  await mine.click();
  await mine.getByRole("button", { name: "Open again" }).click();
  await expect(dock(page).getByText("Nothing here.")).toBeVisible();
  await button(page, "Resolved").click();
  await page.getByRole("menuitemradio", { name: "All" }).click();

  await mine.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete your answer…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(mine.locator(".thread-item")).toHaveCount(1);
  await mine.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete comment…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(mine).toHaveCount(0);
  expect(kept(app, "comments")).toEqual([]);
  expect(saved(app)).toBe(text);
});

test("the comment of somebody else can be answered and resolved, not deleted", async ({ page, app }) => {
  seedComment(app, { by: "Priya Nair", words: "constant-amplitude tests", text: "Which standard?" });
  await open(page, app);
  const theirs = card(page, "Comment by Priya Nair");
  // A press on its mark in the text shows it.
  await mark(page, "anchor").first().click();
  await expect(theirs).toHaveAttribute("aria-current", "true");
  await theirs.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Delete comment…/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await theirs.getByRole("button", { name: "Reply" }).click();
  await page.keyboard.type("@pri");
  await expect(theirs.getByRole("listbox", { name: "Mention" }).getByRole("option")).toHaveText(["Priya Nair"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("EN 12345.");
  await theirs.getByRole("button", { name: "Reply" }).click();
  await expect(theirs.locator(".thread-item").last()).toHaveText("You @Priya Nair EN 12345.");
  // Who does not want to say it now goes on: the answer is kept, and it is not asked again.
  const sign = page.getByRole("dialog", { name: "How do you sign?" });
  await sign.getByRole("button", { name: "Cancel" }).click();
  await theirs.getByRole("button", { name: "Reply" }).click();
  await page.keyboard.type("Or ISO.");
  await page.keyboard.press("Control+Enter");
  await expect(theirs.locator(".thread-item").last()).toHaveText("You Or ISO.");
  await expect(sign).toHaveCount(0);
});

test("a comment keeps its place when the file is changed outside, and says so when its words are gone", async ({ page, app }) => {
  await app.call("settings.set", { scope: "user", key: "person.name", value: "Ana Ruiz" });
  await open(page, app);
  await comment(page, 15, "48 coupons", "How many?");
  // Lines before it, and the words round it, changed by another program.
  write(app, (text) => text.replace("\\begin{abstract}", "% a line\n% another\n\\begin{abstract}").replace("Across 48", "Over all 48"));
  const mine = card(page, "Comment by You");
  await expect(mine.locator(".when")).toHaveText("line 17");
  await expect(page.getByRole("img", { name: "1 comment on line 17, by you" })).toBeVisible();
  // Typed here before it: it moves with the text.
  await caret(page, 1);
  await page.keyboard.type("% typed\n");
  await expect(mine.locator(".when")).toHaveText("line 18");
  await page.keyboard.press("Control+s");
  await expect.poll(() => saved(app)).toContain("% typed");

  write(app, (text) => text.replace(/Over all 48.*\n/, "Nothing of that sentence is left here.\n"));
  const lost = card(page, "Comment by You, its place was lost");
  await expect(lost).toContainText("Lost its place");
  await expect(lost.locator(".quote")).toHaveText("48 coupons");
  await expect(mark(page, "anchor")).toHaveCount(0);

  await lost.click();
  await lost.getByRole("button", { name: "Choose its place…" }).click();
  await said(page, "Select the words in the text, then press Enter");
  await caret(page, 18, 1);
  for (const _ of "Nothing of that") await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  await expect(mine.locator(".when")).toHaveText("line 18");
  expect(saved(app), "Enter chose the words, it wrote nothing").toContain("Nothing of that sentence is left here.\n");
  await expect.poll(() => kept(app, "comments")[0]?.anchor.exact).toBe("Nothing of that");
});

test("in the suggesting mode what is typed is a suggestion, accepted or rejected one by one", async ({ page, app }) => {
  const before = saved(app);
  await open(page, app);
  await suggestInstead(page);
  await said(page, "Your changes become suggestions");
  await selectWords(page, 14, "yet");
  await page.keyboard.type("but");
  await selectWords(page, 16, "robust");
  await page.keyboard.type("strong");
  const mine = card(page, "You suggest a change");
  await expect(mine).toHaveCount(2);
  const [but, strong] = ["but", "strong"].map((text) => mine.filter({ has: page.locator("ins", { hasText: text }) })) as [Locator, Locator];
  await expect(but.locator("del")).toHaveText("yet");
  await expect(strong.locator("del")).toHaveText("robust");
  expect(await marked(page, "ms-ins")).toBe("butstrong");
  await page.keyboard.press("Control+s");
  await expect.poll(() => kept(app, "proposals", "proposals").length).toBe(2);
  expect(saved(app), "the file is as it was").toBe(before);

  // What is typed back is a suggestion no more.
  await selectWords(page, 16, "robust");
  await page.keyboard.type("robust");
  await expect(mine).toHaveCount(1);
  await selectWords(page, 16, "robust");
  await page.keyboard.type("strong");
  await expect(mine).toHaveCount(2);

  await but.click();
  await but.getByRole("button", { name: "Accept" }).click();
  await expect(dock(page).getByText("Accepted. It is in the text now.")).toBeVisible();
  await expect.poll(() => saved(app)).toBe(before.replace("service, yet", "service, but"));
  await mine.click();
  await mine.getByRole("button", { name: "Reject" }).click();
  await expect(dock(page).getByText("Rejected. The text did not change.")).toBeVisible();
  await expect(mark(page, "ms-ins")).toHaveCount(0);
  expect(saved(app)).toBe(before.replace("service, yet", "service, but"));

  // Out of the mode the person writes in the text again.
  await page.getByRole("main").getByRole("button", { name: "Suggesting" }).click();
  await said(page, "Your changes go straight into the text");
  await caret(page, 1);
  await page.keyboard.type("% mine\n");
  await page.keyboard.press("Control+s");
  await expect.poll(() => saved(app)).toMatch(/^% mine\n/);
});

test("a suggestion of a person is still there, and still theirs to change, when the paper is opened again", async ({ page, app }) => {
  await open(page, app);
  await suggestInstead(page);
  await selectWords(page, 14, "yet");
  await page.keyboard.type("but");
  await expect(card(page, "You suggest a change")).toBeVisible();
  await expect.poll(() => kept(app, "proposals", "proposals").length).toBe(1);
  await page.reload();
  await openFiles(page, "main.tex");
  await dock(page).getByRole("tab", { name: /^Review/ }).click();
  await expect(card(page, "You suggest a change")).toBeVisible();
  // Outside the mode it is drawn on the words of the file.
  await expect(mark(page, "ms-del")).toHaveText("yet");
  await suggestInstead(page);
  await expect(mark(page, "ms-ins")).toHaveText("but");
  await selectWords(page, 14, "yet");
  await page.keyboard.type("while");
  await expect(card(page, "You suggest a change").locator("ins")).toHaveText("while");
  await expect.poll(() => kept(app, "proposals", "proposals").map(({ change }) => change.replacement)).toEqual(["while"]);
});

test("what a person suggests stays on its words when the file is changed outside, and is out of date when they changed", async ({ page, app }) => {
  await open(page, app);
  await suggestInstead(page);
  await selectWords(page, 14, "yet");
  await page.keyboard.type("but");
  const mine = card(page, "You suggest a change");
  await expect(mine).toBeVisible();
  await expect.poll(() => kept(app, "proposals", "proposals").length).toBe(1);
  write(app, (text) => text.replace("\\begin{abstract}", "% a line\n\\begin{abstract}"));
  await expect(mine.locator(".when")).toHaveText("line 15");
  await expect(mark(page, "ms-ins")).toHaveText("but");
  write(app, (text) => text.replace("service, yet", "service, although"));
  await expect(mine).toContainText("Out of date:");
  await expect(mark(page, "ms-ins")).toHaveCount(0);
  await mine.click();
  await expect(mine.getByRole("button")).toHaveText(["Copy the text", "Reject"]);
  await mine.getByRole("button", { name: "Reject" }).click();
  await expect(mine).toHaveCount(0);
  expect(saved(app)).toContain("service, although");
});

/** A model that suggests what the test says, the first time it is spoken to in each message of the person. */
async function withAgent(app: LibraryApp, answer: (asked: Asked) => Said, run: (asked: readonly Asked[]) => Promise<void>): Promise<void> {
  const server = await modelServer((asked) => (asked.messages.at(-1)?.role === "tool" ? "I left a suggestion in the review." : answer(asked)));
  try {
    await app.call("providers.connect", { id: "ollama", authMethod: "local", baseUrl: server.baseUrl });
    await app.call("routing.set", { scope: "user", kind: "conversation", model: { provider: "ollama", id: "talk", family: "talk" } });
    await run(server.asked);
  } finally {
    await server.close();
  }
}
const suggest = (quote: string, replacement: string, more: object = {}): Said => ({
  call: "manuscript_suggest",
  input: { path: "main.tex", quote, replacement, why: "It reads better.", ...more },
});

test("the agent is asked from the text, and its suggestion is accepted, rejected or blocked", async ({ page, app }) => {
  const before = saved(app);
  const answers = [
    suggest("markedly", "clearly"),
    suggest("Across 48 coupons", "Across 60 coupons"),
    suggest("Across 48 coupons", "Across 46 coupons", { asked: "say 46 coupons, not 48" }),
  ];
  await withAgent(app, () => answers.shift() ?? "Nothing to add.", async (asked) => {
    await open(page, app);
    await selectWords(page, 15, "markedly");
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Ask the agent" }).click();
    await page.getByRole("menuitem", { name: /^Rewrite|clear/i }).first().click();
    const theirs = card(page, "The agent suggests a change");
    // It comes to the review by itself, and says what was checked.
    await expect(theirs).toBeVisible({ timeout: 20_000 });
    await expect(theirs).toContainText("It reads better.");
    await expect(theirs).toContainText("Checked: citations, numbers and formulas did not change.");
    expect(saved(app), "the agent wrote nothing in the file").toBe(before);
    expect(asked[0]?.tools).toContain("manuscript_suggest");
    await theirs.getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => saved(app)).toBe(before.replace("markedly", "clearly"));

    // Another, from its card: it changes a number that nobody asked for, so it is blocked, counted, and can be seen.
    await dock(page).getByRole("tab", { name: "Agent" }).click();
    const box = dock(page).getByRole("textbox").last();
    await box.fill("Write the start of the sentence again.");
    await page.keyboard.press("Enter");
    await dock(page).getByRole("tab", { name: /^Review/ }).click();
    await dock(page).getByText("1 blocked suggestion").click();
    const blocked = card(page, "A blocked suggestion of the agent");
    await blocked.click();
    await expect(blocked).toContainText("Blocked: it changes the number 48");
    await expect(blocked.getByRole("button", { name: "Accept" })).toHaveCount(0);
    await blocked.getByRole("button", { name: "Reject" }).click();
    await expect(dock(page).getByText("Rejected. The text did not change.")).toBeVisible();

    // The same change, with the words of the person who asked for it.
    await dock(page).getByRole("tab", { name: "Agent" }).click();
    await box.fill("Please say 46 coupons, not 48.");
    await page.keyboard.press("Enter");
    await dock(page).getByRole("tab", { name: /^Review/ }).click();
    await expect(theirs).toContainText("You asked for this: “say 46 coupons, not 48”");
    await theirs.click();
    await theirs.getByRole("button", { name: "Reject" }).click();
    await expect(theirs).toHaveCount(0);
    expect(saved(app)).toBe(before.replace("markedly", "clearly"));
  });
});

test("a comment that mentions the agent asks it, and its suggestion comes to the review", async ({ page, app }) => {
  await withAgent(app, () => suggest("the layup is robust", "the layup is robust under this loading"), async (asked) => {
    await open(page, app);
    await selectWords(page, 16, "robust");
    await page.keyboard.press("Control+Alt+m");
    await expect(dock(page).getByRole("textbox", { name: "Comment" })).toBeFocused();
    await page.keyboard.type("Robust to what? Name the loading. @agent");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+Enter");
    await expect(card(page, "Comment by You")).toContainText("The agent was asked. Its answer comes here as a suggestion.");
    await expect(card(page, "The agent suggests a change")).toBeVisible({ timeout: 20_000 });
    await expect(dock(page).getByRole("tab", { name: /^Review/ })).toHaveAttribute("aria-selected", "true");
    expect(asked[0]?.text).toContain("Robust to what?");
  });
});

test("a paragraph is put in English: the person's own text stands beside it, stays after they accept, and comes back", async ({ page, app }) => {
  const own = "El daño acumulado se modela como una suma lineal~\\cite{okonkwo2019}.", english = "Cumulative damage is modelled as a linear sum~\\cite{okonkwo2019}.";
  write(app, (text) => text.replace(/^Cumulative fatigue damage.*$/m, () => own));
  const before = saved(app);
  const answers = [suggest(own, english, { language: "en" })];
  await withAgent(app, () => answers.shift() ?? "Done.", async (asked) => {
    await open(page, app);
    // With nothing selected, it is about the paragraph the person is in.
    await caret(page, 20);
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "Show the text you wrote" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Ask the agent" }).click();
    await expect(page.getByRole("menuitem", { name: "Correct the language" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Put it in English" }).click();
    const pair = card(page, "The agent suggests this paragraph in English");
    await expect(pair).toBeVisible({ timeout: 20_000 });
    expect(asked[0]?.text).toContain("El daño acumulado");
    await expect(pair).toContainText(own);
    await expect(pair).toContainText(english);
    await expect(pair).toContainText("Your own text is kept beside it.");
    await expect(page.getByRole("group", { name: "The agent suggests this paragraph in English" })).toContainText(english);
    expect(saved(app)).toBe(before);
    await pair.getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => saved(app)).toBe(before.replace(own, () => english));

    await caret(page, 20, 5);
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Show the text you wrote" }).click();
    await expect(dock(page).getByText("The text you wrote")).toBeVisible();
    await expect(dock(page)).toContainText("put in English");
    await expect(dock(page).locator("blockquote")).toHaveText(own);
    await dock(page).getByRole("tab", { name: /^Review/ }).click();
    await dock(page).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => saved(app)).toBe(before);
  });
});

test("translation turned off in Settings is not offered, and one the agent sends all the same is refused", async ({ page, app }) => {
  const own = "El daño acumulado se modela como una suma lineal~\\cite{okonkwo2019}.", english = "Cumulative damage is modelled as a linear sum~\\cite{okonkwo2019}.";
  write(app, (text) => text.replace(/^Cumulative fatigue damage.*$/m, () => own));
  await openApp(page, app, "#/settings/latex");
  const toggle = page.getByRole("switch", { name: "Let the agent translate your text" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(async () => ((await app.call("settings.get", { scope: "project" })) as { values: Record<string, { value: unknown }> }).values["manuscript.translate"]?.value).toBe(false);
  const answers = [suggest(own, english, { language: "en" })];
  await withAgent(app, () => answers.shift() ?? "Done.", async (asked) => {
    await open(page, app);
    await caret(page, 20);
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Ask the agent" }).click();
    await expect(page.getByRole("menuitem", { name: "Put it in English" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Correct the language" }).click();
    await expect.poll(() => JSON.stringify(asked.at(-1)?.messages), { timeout: 20_000 }).toContain("turned translation off");
    expect(kept(app, "proposals", "proposals")).toEqual([]);
  });
});

test("a suggestion that repeats words of a source is blocked, and says of which one", async ({ page, app }) => {
  const copied = "Fixture full text number 1 about wave propagation and";
  const before = saved(app);
  const answers = [suggest("markedly", copied)];
  // The full texts of the libraries are read once: a suggestion is compared only with what was read.
  await app.call("voice.copied", { path: "main.tex" });
  await withAgent(app, () => answers.shift() ?? "Nothing to add.", async () => {
    await open(page, app);
    await selectWords(page, 15, "markedly");
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Ask the agent" }).click();
    await page.getByRole("menuitem", { name: /^Rewrite|clear/i }).first().click();
    await dock(page).getByRole("tab", { name: /^Review/ }).click();
    // It is the answer to what was just asked, so it is shown with its fold already open.
    const blocked = card(page, "A blocked suggestion of the agent");
    await expect(blocked).toBeVisible();
    await blocked.click();
    await expect(blocked).toContainText(/Blocked: it adds the number 1, it repeats 9 words of “.+”\. Copy the words you want by hand\./);
    await expect(blocked.getByRole("button", { name: "Accept" })).toHaveCount(0);
    await blocked.getByRole("button", { name: "Reject" }).click();
    await expect(dock(page).getByText("Rejected. The text did not change.")).toBeVisible();
    expect(saved(app)).toBe(before);
  });
});

test("a note of the person's own is kept with their notes, beside the comments and not one of them", async ({ page, app }) => {
  const text = saved(app);
  await open(page, app);
  await selectWords(page, 15, "48 coupons");
  await page.keyboard.press("Control+Alt+m");
  const draft = dock(page).getByRole("article", { name: "New comment on line 15" });
  await draft.getByRole("button", { name: "Only me" }).click();
  await expect(draft.getByRole("combobox", { name: "Kind" })).toHaveCount(0);
  await draft.getByRole("textbox", { name: "Comment" }).fill("Ask Ana which ones");
  await draft.getByRole("button", { name: "Keep note" }).click();
  await said(page, "Note kept");
  const note = card(page, "Comment by You");
  await expect(note).toContainText("Only you");
  await expect(page.getByRole("dialog", { name: "How do you sign?" })).toHaveCount(0);
  await expect(note.getByRole("button", { name: "Resolve" })).toHaveCount(0);
  expect(kept(app, "comments")).toEqual([]);
  expect(saved(app)).toBe(text);

  await note.getByRole("link", { name: "Open in Notes" }).click();
  await expect(page.getByRole("heading", { name: "Ask Ana which ones" }).first()).toBeVisible();
  await expect(page.getByText("48 coupons").first()).toBeVisible();

  await page.goBack();
  await dock(page).getByRole("tab", { name: /^Review/ }).click();
  await note.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete note…" }).click();
  await page.getByRole("alertdialog", { name: "Delete this note?" }).getByRole("button", { name: "Delete" }).click();
  await expect(note).toHaveCount(0);
});

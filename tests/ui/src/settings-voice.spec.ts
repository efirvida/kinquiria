import { writeFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** What a person does with how the texts of their project are written (settings-project.html #written; ADR-0080). */

type Held = { text: string; sections: Record<string, string>; version: number; versions: unknown[] };
const held = async (app: LibraryApp) => (await app.call("voice.get", {})) as Held;
const whole = (page: Page) => page.getByRole("textbox", { name: "The whole text" });
const learn = (page: Page) => page.getByRole("button", { name: "Learn from texts…" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Learn how it is written" });
const open = (page: Page, app: LibraryApp) => openApp(page, app, "#/settings/project");

async function serious(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).include("#written").analyze();
  expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

/** A chapter long enough to count in it: every sentence is of ten words, and the methods are in the passive. */
function chapter(app: LibraryApp): void {
  const said = (sentence: string) => Array.from({ length: 6 }, () => Array.from({ length: 5 }, () => sentence).join(" ")).join("\n\n");
  writeFileSync(
    join(app.fixture.projectDir, "chapter.tex"),
    `\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\n${said("We study how the colour of the resin changes behaviour.")}\n\n\\section{Methods}\n${said("The coupons were cured in the oven for ten hours.")}\n\\end{document}\n`,
  );
}

test("a person learns how they write from a text of theirs, edits it, and goes back to an earlier version, with the keyboard", async ({ page, app }) => {
  chapter(app);
  writeFileSync(join(app.fixture.projectDir, "thesis.md"), "# A thesis\n\nWe begin here.\n");
  await open(page, app);
  await expect(page.getByText("Nothing is written here yet")).toBeVisible();
  await serious(page);
  await learn(page).focus();
  await page.keyboard.press("Enter");

  // The manuscripts of the project are there and chosen; another text is added from its files.
  await expect(dialog(page).getByRole("checkbox").first()).toBeFocused();
  const main = dialog(page).getByRole("checkbox", { name: /main\.tex/ });
  await expect(main).toBeChecked();
  await main.press("Space");
  await expect(main).not.toBeChecked();
  await dialog(page).getByRole("button", { name: "Add a text of yours…" }).press("Enter");
  const files = page.getByRole("dialog", { name: "Add a text of yours" });
  await files.getByText("thesis.md").click();
  await files.getByRole("button", { name: "Add" }).press("Enter");
  await expect(files).toHaveCount(0);
  const added = dialog(page).getByRole("checkbox", { name: /thesis\.md/ });
  await expect(added).toBeChecked();
  await added.press("Space");
  const theirs = dialog(page).getByRole("checkbox", { name: /chapter\.tex/ });
  await expect(theirs).toBeChecked();
  await expect(dialog(page).getByText("600 words")).toBeVisible();
  await dialog(page).getByRole("button", { name: /^Learn from \d+ texts?$/ }).press("Enter");
  await expect(dialog(page)).toHaveCount(0);

  // What was counted is written, in words that can be edited, and it is what the agent follows.
  await expect(whole(page)).toBeFocused();
  await expect(whole(page)).toHaveValue(/Sentences have about 10 words/);
  await expect(page.getByText("Learned from 1 text of yours")).toBeVisible();
  const learned = await held(app);
  expect(learned.text).toBe(await whole(page).inputValue());
  await page.locator("#written-sections > summary").press("Enter");
  const methods = page.getByRole("textbox", { name: "Methods" });
  await expect(methods).toHaveValue(/passive/);
  await serious(page);

  await whole(page).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Short sentences. British spelling.");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect.poll(async () => (await held(app)).text).toBe("Short sentences. British spelling.");
  await page.reload();
  await expect(whole(page)).toHaveValue("Short sentences. British spelling.");
  await expect(whole(page)).not.toBeFocused();

  await page.getByRole("button", { name: "Earlier versions" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(whole(page)).toHaveValue(learned.text);
  expect((await held(app)).text).toBe(learned.text);
  await expect(page.getByRole("button", { name: "Earlier versions" })).toBeFocused();
});

test("with too few texts it says how many there are and how many are needed, and the person can write it", async ({ page, app }) => {
  await open(page, app);
  await learn(page).click();
  await dialog(page).getByRole("checkbox", { name: /main\.tex/ }).uncheck();
  await dialog(page).getByRole("button", { name: /^Learn from/ }).click();
  await expect(page.getByText("Too few texts to say how it is written")).toBeVisible();
  await expect(page.getByText(/^There are \d articles with their full text; at least 5 are needed, or one text of yours\.$/)).toBeVisible();
  await expect(learn(page)).toBeFocused();
  // What was left out is remembered.
  await learn(page).press("Enter");
  await expect(dialog(page).getByRole("checkbox", { name: /main\.tex/ })).not.toBeChecked();
  await dialog(page).getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect(learn(page)).toBeFocused();

  await page.getByRole("button", { name: "Write it yourself" }).press("Enter");
  await expect(whole(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Earlier versions" })).toHaveCount(0);
  await page.keyboard.type("British spelling.");
  await page.keyboard.press("Tab");
  await expect.poll(async () => (await held(app)).text).toBe("British spelling.");
});

test("a text changed in another window is not overwritten, and a change in another text of the section stays", async ({ page, app }) => {
  await app.call("voice.save", { text: "Long sentences.", sections: {}, base: 0 });
  await open(page, app);
  await whole(page).fill("Short sentences.");
  await app.call("voice.save", { text: "Long sentences, in the passive.", sections: { methods: "In the past tense." }, base: 1 });
  await whole(page).blur();
  const question = page.getByRole("alert").filter({ hasText: "while you were writing" });
  await expect(question.getByRole("group", { name: "What differs" })).toContainText("passive");
  expect((await held(app)).text).toBe("Long sentences, in the passive.");
  await serious(page);
  await question.getByRole("button", { name: "Keep mine" }).press("Enter");
  await expect(question).toHaveCount(0);
  await expect.poll(async () => await held(app)).toMatchObject({ text: "Short sentences.", sections: { methods: "In the past tense." } });

  // Only another text of the section changed: nothing is asked, and both changes stay.
  const { version } = await held(app);
  await whole(page).fill("Short sentences. No contractions.");
  await app.call("voice.save", { text: "Short sentences.", sections: { methods: "In the passive." }, base: version });
  await whole(page).blur();
  await expect.poll(async () => await held(app)).toMatchObject({ text: "Short sentences. No contractions.", sections: { methods: "In the passive." } });
  await expect(question).toHaveCount(0);
});

test("a manuscript has a text of its own, and goes back to that of all of them", async ({ page, app }) => {
  chapter(app);
  await app.call("voice.save", { text: "Long sentences.", sections: { methods: "In the passive." }, base: 0 });
  await open(page, app);
  const used = page.getByRole("combobox", { name: "Used for" });
  await used.selectOption("chapter.tex");
  await expect(page.getByText("This manuscript follows the text of all the manuscripts")).toBeVisible();
  await expect(whole(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Write one of its own" }).press("Enter");
  // It begins as that of all of them.
  await expect(whole(page)).toHaveValue("Long sentences.");
  await expect(whole(page)).toBeFocused();
  await whole(page).fill("Short sentences, for slides.");
  await whole(page).blur();
  const own = async () => ((await app.call("voice.get", { manuscript: "chapter.tex" })) as { manuscript?: object }).manuscript;
  await expect.poll(own).toEqual({ path: "chapter.tex", text: "Short sentences, for slides.", sections: { methods: "In the passive." } });
  expect(await held(app)).toMatchObject({ text: "Long sentences.", sections: { methods: "In the passive." } });
  await serious(page);

  await used.selectOption("");
  await expect(whole(page)).toHaveValue("Long sentences.");
  await used.selectOption({ label: "chapter.tex (its own)" });
  await expect(whole(page)).toHaveValue("Short sentences, for slides.");
  await page.getByRole("button", { name: "Use the text of all the manuscripts" }).click();
  await expect(page.getByText("This manuscript follows the text of all the manuscripts")).toBeVisible();
  expect(await own()).toBeUndefined();
});

test("a manuscript can have a text of its own when there is none for all of them", async ({ page, app }) => {
  chapter(app);
  await open(page, app);
  await page.getByRole("combobox", { name: "Used for" }).selectOption("chapter.tex");
  await page.getByRole("button", { name: "Write one of its own" }).click();
  await expect(whole(page)).toHaveValue("");
  // Nothing was written: it goes back with nothing kept.
  await page.getByRole("button", { name: "Use the text of all the manuscripts" }).click();
  await expect(whole(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Write one of its own" }).click();
  await whole(page).fill("Short sentences.");
  await whole(page).blur();
  await expect
    .poll(async () => ((await app.call("voice.get", { manuscript: "chapter.tex" })) as { manuscript?: object }).manuscript)
    .toEqual({ path: "chapter.tex", text: "Short sentences.", sections: {} });
  expect(await held(app)).toMatchObject({ text: "" });
});

test("the manner of one journal is learned from its articles only", async ({ page, app }) => {
  const rows = [["S-1", "Bone"], ["S-2", "PLOS ONE"], ["S-3", "Bone"]].map(([sourceId, venue]) => ({
    libraryId: "main", libraryName: "Main", sourceId, citeKey: "key", pdf: "attached", searchable: "full_text", workKind: "article", attachments: [],
    qualifiedRef: `main:${sourceId}`, title: `Article ${sourceId}`, venue,
  }));
  const asked: unknown[] = [];
  const handle = app.server.handle.bind(app.server);
  app.server.handle = async (request, ...rest) => {
    const { method, params } = request as { method: string; params: { searchable?: string } };
    if (method === "voice.learn") asked.push(params);
    const answer = await handle(request, ...rest);
    if (answer.ok && method === "library.sources" && params.searchable === "full_text") answer.result = { total: rows.length, rows };
    return answer;
  };
  await open(page, app);
  await learn(page).click();
  await dialog(page).getByRole("combobox", { name: "Journal" }).selectOption({ label: "Bone (2)" });
  await expect(dialog(page).getByRole("checkbox", { name: /Article/ })).toHaveCount(2);
  const first = dialog(page).getByText("Yours count first: leave them out to write in the manner of this journal.");
  // The person's own texts would count first, so they are left out, and that is said.
  const own = dialog(page).getByRole("checkbox", { name: /main\.tex/ });
  await expect(own).not.toBeChecked();
  await expect(dialog(page).getByText("Your texts are left out, to write in the manner of this journal.")).toBeVisible();
  await own.check();
  await expect(first).toBeVisible();
  await own.uncheck();
  await expect(first).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Learn from 2 texts" }).click();
  await expect.poll(() => asked).toEqual([{ own: [], leaveOut: ["main:S-2"], journal: "Bone" }]);
});

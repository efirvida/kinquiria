import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openFiles } from "./files-parity.ts";
import { type AgentScript, type LibraryApp, openApp, test } from "./library-app.ts";
import { askFor, chooseJournal, dock, REVIEWS, saved, seedManuscript, seedVersions, source } from "./manuscript-parity.ts";
import { offered, seedSuggestion } from "./suggestion-seed.ts";

/** The letter to the editor and the answer to the reviewers (files-manuscript.html #letter, #answer; ADR-0023). */
test.beforeEach(({ app }) => seedManuscript(app, { grammar: "missing", proposals: false }));

const event = (value: object) => ({ action: "event", event: value }) as AgentScript["steps"][number];
const draft = (said: string): AgentScript => ({
  version: 1,
  steps: [{ action: "prompt", text: "*" }, event({ type: "turn_start" }), event({ type: "text", text: said }), ...offered("P-draft"), event({ type: "turn_end" })],
});

async function open(page: Page, app: LibraryApp): Promise<void> {
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
}
const inProject = (app: LibraryApp, path: string) => join(app.fixture.projectDir, path);
const shot = (page: Page, name: string) =>
  process.env.SHOTS === undefined ? undefined : page.screenshot({ path: join(process.env.SHOTS, `${name}-${test.info().project.name}.png`) });
async function accessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(({ impact }) => ["serious", "critical"].includes(impact ?? ""))).toEqual([]);
}

const ANSWER = `# Answer to the reviewers

## Reviewer 1

### Point 1

> The number of coupons differs between the abstract and the methods.

Thank you. The abstract now gives the number of coupons.

Where: [main.tex, line 15](main.tex#L15)

### Point 2

> Please say why the spectrum was chosen.

[to complete: why the spectrum was chosen]. Nothing changed in the text.
`;

test.describe("the answer to the reviewers", () => {
  test.use({ agent: draft("The reason for the spectrum is yours to complete.") });

  test("is asked with the comments and a version, is accepted, and its links open the manuscript at the line", async ({ page, app }) => {
    await seedVersions(app);
    seedSuggestion(app, "P-draft", "answer-to-reviewers.md", { type: "create", content: ANSWER }, undefined, undefined, undefined, { points: 3, missing: [{ by: "Reviewer 2", point: 1 }] });
    await open(page, app);
    const dialog = await askFor(page, "Answer the reviewers…");
    const ask = dialog.getByRole("button", { name: "Ask the agent" });
    await expect(dialog.getByRole("textbox", { name: "What the reviewers wrote" })).toBeFocused();
    await expect(ask).toBeDisabled();
    // The versions the application gave a name to are there too; the last one that the person named is chosen.
    const since = dialog.getByRole("combobox", { name: "Changes since" });
    await expect(since.locator("option:checked")).toHaveText(/^Sent to Priya, /);
    await expect(since.locator("option")).toHaveText([/^Before the changes of the agent, /, /^Sent to Priya, /, /^First full draft, /, "None"]);
    await page.keyboard.insertText(REVIEWS);
    await accessible(page);
    await ask.click();
    await expect(dialog).toHaveCount(0);

    // The conversation shows what was asked, and not all that the agent was given.
    await expect(dock(page).getByRole("tab", { name: "Agent" })).toHaveAttribute("aria-selected", "true");
    await expect(dock(page)).toContainText("Answer the reviewers.");
    await expect(dock(page)).not.toContainText("BEGIN MATERIAL");
    const card = dock(page).getByRole("region", { name: "Add answer-to-reviewers.md?" });
    await expect(card).toContainText("Not quoted whole: Reviewer 2, point 1.");
    await card.scrollIntoViewIfNeeded();
    await accessible(page);
    await shot(page, "app-answer-suggested");
    expect(existsSync(inProject(app, "answer-to-reviewers.md"))).toBe(false);
    await card.getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => existsSync(inProject(app, "answer-to-reviewers.md"))).toBe(true);
    expect(readFileSync(inProject(app, "answer-to-reviewers.md"), "utf8")).toBe(ANSWER);

    await openFiles(page, "answer-to-reviewers.md");
    const link = page.getByRole("main").getByRole("link", { name: "main.tex, line 15" });
    await expect(link).toBeVisible();
    await accessible(page);
    await shot(page, "app-answer-file");
    await link.click();
    await source(page).waitFor({ state: "attached" });
    await expect(page.getByRole("contentinfo")).toContainText(/Ln 15|Line 15/);
  });

  test("what cannot be answered is said in the dialog, which keeps the comments", async ({ page, app }) => {
    await open(page, app);
    const dialog = await askFor(page, "Answer the reviewers…");
    await expect(dialog.getByRole("combobox", { name: "Changes since" })).toBeDisabled();
    const box = dialog.getByRole("textbox", { name: "What the reviewers wrote" });
    const long = `1. ${"word ".repeat(13_000)}`;
    await box.fill(long);
    await dialog.getByRole("button", { name: "Ask the agent" }).click();
    await expect(dialog.getByRole("alert")).toContainText("too long to be answered at once");
    await expect(box).toHaveValue(long);
  });
});

test("with no model, the menu has neither of them", async ({ page, app }) => {
  await open(page, app);
  await page.getByRole("button", { name: "More for this manuscript" }).click();
  await expect(page.getByRole("menuitem", { name: "Check before submitting…" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /letter to the editor|Answer the reviewers/ })).toHaveCount(0);
});

test.describe("the letter to the editor", () => {
  test.use({ agent: draft("Who signs is yours to complete.") });

  test("is asked for the journal of the last check about the text as it is, and waits to be accepted", async ({ page, app }) => {
    await chooseJournal(app);
    const LETTER = "Dear editor,\n\nWe send you our work on bonded joints.\n\n[to complete: who signs]\n";
    seedSuggestion(app, "P-draft", "cover-letter.md", { type: "create", content: LETTER });
    await open(page, app);
    await source(page).focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("% not saved yet");
    const dialog = await askFor(page, "Write the letter to the editor…");
    const journal = dialog.getByRole("textbox", { name: "Journal" });
    await expect(journal).toHaveValue("Composite Structures");
    await expect(journal).toBeFocused();
    await dialog.getByRole("textbox", { name: "What should the editor know?" }).fill("It answers the call of March.");
    await accessible(page);
    await dialog.getByRole("button", { name: "Ask the agent" }).click();
    await expect(dock(page)).toContainText("Write the letter to the editor of Composite Structures.");
    expect(saved(app)).toContain("% not saved yet");
    await dock(page).getByRole("region", { name: "Add cover-letter.md?" }).getByRole("button", { name: "Accept" }).click();
    await expect.poll(() => existsSync(inProject(app, "cover-letter.md"))).toBe(true);
    await openFiles(page, "cover-letter.md");
    await expect(page.getByRole("main")).toContainText("[to complete: who signs]");
    await shot(page, "app-letter-file");
  });
});

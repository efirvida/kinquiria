import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { modelServer } from "../../../packages/workbench-server/src/test-model-server.ts";
import { button, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { fakeLatexmk } from "./manuscript-build-fake.ts";
import { panelModels } from "./review-parity.ts";
import { dock, saved, seedManuscript, source, statusBar } from "./manuscript-parity.ts";

/** What a person does with the check before submitting (submission-check.html; ADR-0023). */

test.beforeEach(async ({ app }) => {
  await seedManuscript(app, { grammar: "missing", proposals: false });
  await fakeLatexmk(app, "built");
});
const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const section = (page: Page, name: string) => viewer(page).locator("details").filter({ has: page.locator("summary b", { hasText: new RegExp(`^${name}$`) }) });
const row = (page: Page, words: string | RegExp) => viewer(page).getByRole("button", { name: words });
const dialog = (page: Page) => page.getByRole("dialog");
const more = async (page: Page, name: string) => {
  await viewer(page).getByRole("button", { name: name.startsWith("Check before") ? "Submit and share" : /^More/ }).click();
  await page.getByRole("menuitem", { name }).or(page.getByRole("menuitemcheckbox", { name })).click();
};
const openSection = async (page: Page, name: string) => {
  const one = section(page, name);
  if ((await one.getAttribute("open")) === null) await one.locator("summary").click();
  await expect(one).toHaveAttribute("open", "");
};

async function open(page: Page, app: LibraryApp): Promise<void> {
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
  await more(page, "Check before submitting…");
  await expect(viewer(page).getByRole("heading", { name: "Check main.tex before you send it" })).toBeVisible();
}
/** Writes the rules of a journal and a checklist, as a person does, and checks. */
async function write(page: Page): Promise<void> {
  await viewer(page).getByRole("button", { name: "Choose the journal…" }).click();
  await dialog(page).getByRole("radio", { name: /Write them yourself/ }).check();
  await dialog(page).getByLabel("Checklist").selectOption("Write it yourself…");
  await dialog(page).getByRole("button", { name: "Continue" }).click();
  await dialog(page).getByLabel("Journal").fill("Journal of Tests");
  await dialog(page).getByLabel("Where the rules are from").fill("Guide for authors, page 2");
  await dialog(page).getByLabel("Words in the abstract").fill("5");
  await dialog(page).getByLabel("Figures", { exact: true }).fill("40");
  await dialog(page).getByLabel("Sections it asks for").fill("Limitations of the study");
  await dialog(page).getByRole("button", { name: "Keep and check" }).click();
  await dialog(page).getByLabel("Name").fill("Items of the group");
  await dialog(page).getByLabel("Where it is from").fill("Our group");
  await dialog(page).getByLabel("Items").fill("How many specimens were tested\nWho paid for the work");
  await dialog(page).getByRole("button", { name: "Keep and check" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(viewer(page)).toContainText("checked");
}

test("a person writes the rules of a journal and a checklist, checks, and follows a finding to the text", async ({ page, app }) => {
  const text = saved(app);
  await open(page, app);
  await write(page);
  await expect(viewer(page)).toContainText("There is no score");
  await openSection(page, "Rules of the journal");
  await expect(row(page, /No section “Limitations of the study” was found/)).toBeVisible();
  await expect(viewer(page)).not.toContainText(/ready to submit|all good|passed/i);

  // Each finding shows what it rests on.
  await row(page, /No section “Limitations of the study” was found/).click();
  await expect(dock(page)).toContainText("It may have another name.");
  await expect(viewer(page)).toContainText("from: Guide for authors, page 2.");

  // Set aside with a reason, it goes out of the list and stays out in the next check; it can come back.
  await dock(page).getByRole("button", { name: "Set aside…" }).click();
  await dialog(page).getByLabel("Reason").fill("It is in the discussion.");
  await dialog(page).getByRole("button", { name: "Set aside" }).click();
  await expect(row(page, /Limitations of the study/)).toHaveCount(0);
  await viewer(page).getByRole("button", { name: /Check again/ }).click();
  await expect(row(page, /Limitations of the study/)).toHaveCount(0);
  await more(page, "Findings set aside");
  await openSection(page, "Rules of the journal");
  await row(page, /Limitations of the study/).click();
  await expect(dock(page)).toContainText("It is in the discussion.");
  await dock(page).getByRole("button", { name: "Bring it back" }).click();
  await expect(dock(page).getByRole("button", { name: "Set aside…" })).toBeVisible();

  // References: never looked up is said, and is no good news.
  await openSection(page, "References");
  await expect(viewer(page)).toContainText(/Retractions? of \d+ references?: not checked/);
  expect(saved(app), "a check writes nothing in the manuscript").toBe(text);
});

test("a person points at the passage of an item, and the check follows the manuscript to its new name", async ({ page, app }) => {
  await open(page, app);
  await write(page);
  await openSection(page, "Checklist");
  await row(page, /How many specimens were tested: not checked/).click();
  await dock(page).getByRole("button", { name: "Point at the passage…" }).click();
  await dialog(page).getByRole("searchbox").or(dialog(page).getByRole("textbox")).first().fill("48 coupons");
  await dialog(page).getByRole("option").or(dialog(page).getByRole("radio")).first().click();
  await dialog(page).getByRole("button", { name: "It answers the item" }).click();
  await expect(row(page, /How many specimens were tested: present/)).toBeVisible();
  await expect(dock(page)).toContainText("48 coupons");
  await row(page, /Who paid for the work: not checked/).click();
  await dock(page).getByRole("button", { name: "Does not apply…" }).click();
  await dialog(page).getByLabel("Reason").fill("Nobody paid.");
  await dialog(page).getByRole("button", { name: "Does not apply" }).or(dialog(page).getByRole("button", { name: "It does not apply" })).first().click();
  await expect(row(page, /Who paid for the work: does not apply/)).toBeVisible();

  // The passage is shown where it is.
  await row(page, /How many specimens were tested: present/).click();
  await dock(page).getByRole("button", { name: "Show in the text" }).click();
  await expect(statusBar(page).getByTitle("Place in the text and kind of file")).toHaveText(/^Ln 1[0-9]/);
  await app.call("files.rename", { from: "main.tex", to: "paper.tex" });
  const view = (await app.call("submission.get", { path: "paper.tex" })) as { check?: { sections: { id: string; findings: { kind: string }[] }[] } };
  expect(view.check?.sections.find(({ id }) => id === "list")?.findings.map(({ kind }) => kind)).toEqual(["item_present", "item_na"]);
});

test("the agent looks for the passages of a checklist, and an item is present only when the person says so", async ({ page, app }) => {
  const server = await modelServer(() => JSON.stringify({ items: [{ item: 1, quote: "48 coupons", why: "It gives the number." }, { item: 2, quote: "Words that are not in the text.", why: "" }] }));
  try {
    await app.call("providers.connect", { id: "ollama", authMethod: "local", baseUrl: server.baseUrl });
    await app.call("routing.set", { scope: "user", kind: "conversation", model: { provider: "ollama", id: "talk", family: "talk" } });
    await open(page, app);
    await write(page);
    await openSection(page, "Checklist");
    await viewer(page).getByRole("button", { name: "Ask the agent to look for the passages" }).click();
    await row(page, /How many specimens were tested: to confirm/).click({ timeout: 20_000 });
    await expect(row(page, /Who paid for the work: not checked/), "words that are not in the text are no answer").toBeVisible();
    await expect(dock(page)).toContainText("It counts as present when you confirm it.");
    await dock(page).getByRole("button", { name: "It answers the item" }).click();
    await expect(row(page, /How many specimens were tested: present/)).toBeVisible();
    await expect(dock(page)).toContainText("Suggested by the agent, confirmed by");
  } finally {
    await server.close();
  }
});

test("the statement on the use of AI is a draft until the person confirms it, and goes to the text as a suggestion", async ({ page, app }) => {
  const text = saved(app);
  await open(page, app);
  await write(page);
  const statement = section(page, "Statement on the use of AI");
  await openSection(page, "Statement on the use of AI");
  await statement.getByLabel("Statement", { exact: true }).fill("The authors used a tool to edit the language of section 1.");
  await statement.getByLabel("Statement", { exact: true }).blur();
  await expect(statement.locator("summary")).toContainText("draft, not confirmed");
  await statement.getByRole("checkbox", { name: "I reviewed the text and I take responsibility for it" }).click();
  await expect(statement.locator("summary")).toContainText("confirmed by");
  await statement.getByRole("button", { name: "Put it in the manuscript" }).click();
  await expect(viewer(page).or(statusBar(page)).getByText("It is a suggestion in main.tex now").first()).toBeVisible();
  expect(readFileSync(join(app.fixture.projectDir, "main.tex"), "utf8"), "only a suggestion").toBe(text);
  await viewer(page).getByRole("button", { name: "main.tex", exact: true }).or(viewer(page).getByRole("tab", { name: "main.tex", exact: true })).first().click();
  const waiting = dock(page).getByRole("article").filter({ hasText: "edit the language of section 1" });
  await dock(page).getByRole("tab", { name: /^Review/ }).click();
  await waiting.getByRole("button", { name: "Accept" }).click();
  await expect.poll(() => saved(app)).toContain("edit the language of section 1");
});

test("the check is read beside its manuscript: a finding is shown in the text on the other side, and each side keeps its place", async ({ page, app }, info) => {
  await open(page, app);
  await write(page);
  const side = (name: string) => page.getByRole("region", { name });
  // The manuscript opens beside the check, from the tree.
  await page.getByRole("treeitem", { name: /^main\.tex/ }).focus();
  await page.keyboard.press("Control+Enter");
  const left = side("Files on the left"), right = side("Files on the right");
  await expect(right.getByRole("tab", { name: "main.tex" })).toHaveAttribute("aria-selected", "true");
  await expect(right.locator(".view-line").first()).toBeVisible();
  await expect(left.getByRole("heading", { name: "Check before submitting" })).toBeVisible();
  // Its own commands are on its side only.
  await expect(left.getByRole("button", { name: "Check again" })).toBeVisible();
  await expect(right.getByRole("button", { name: "Check again" })).toHaveCount(0);

  // A passage is chosen in the check; the Details follow the side the person is in.
  await openSection(page, "Checklist");
  await row(page, /How many specimens were tested/).click();
  await dock(page).getByRole("button", { name: "Point at the passage…" }).click();
  await dialog(page).getByRole("searchbox").or(dialog(page).getByRole("textbox")).first().fill("48 coupons");
  await dialog(page).getByRole("option").or(dialog(page).getByRole("radio")).first().click();
  await dialog(page).getByRole("button", { name: "It answers the item" }).click();
  await row(page, /How many specimens were tested: present/).click();
  await dock(page).getByRole("button", { name: "Show in the text" }).click();
  // The text goes to it where it is open, and the check stays in view with its finding.
  const place = statusBar(page).getByTitle("Place in the text and kind of file");
  await expect(place).toHaveText(/^Ln \d+/);
  const line = await place.textContent();
  await expect(left.getByRole("tab", { name: "main.tex" })).toHaveAttribute("aria-selected", "false");
  await expect(left.locator(".sc-row[aria-current=true]")).toContainText("How many specimens were tested");
  await expect(dock(page)).not.toContainText("Show in the text");
  await page.screenshot({ path: info.outputPath("beside.png") });

  // Going to the check and back moves nothing in the text.
  await page.keyboard.press("Control+End");
  const end = await place.textContent();
  expect(end).not.toBe(line);
  await left.getByRole("heading", { name: "Check before submitting" }).click();
  await expect(dock(page).getByRole("button", { name: "Show in the text" })).toBeVisible();
  await right.getByRole("tab", { name: "main.tex" }).click();
  await expect(place).toHaveText(end ?? "");

  // The same check on both sides is one: what is set aside on one is set aside on the other.
  await left.getByRole("tab", { name: "Check before submitting" }).click();
  await page.keyboard.press("Control+\\");
  await expect(right.getByRole("tab", { name: "Check before submitting" })).toHaveAttribute("aria-selected", "true");
  await expect(right.locator(".sc-row[aria-current=true]")).toContainText("How many specimens were tested");
  await page.keyboard.press("Control+w");
  await expect(right.getByRole("tab", { name: "Check before submitting" })).toHaveCount(0);
  await expect(left.getByRole("heading", { name: "Check before submitting" })).toBeVisible();
});

test.describe("with models", () => {
  test.use({ agent: { each: [{ version: 1, steps: [] }], openModels: panelModels() } });

  test("without a journal it checks too, and a review begun from it comes back to the same finding", async ({ page, app }) => {
    await app.call("routing.set", { scope: "project", kind: "conversation", model: { provider: "anthropic", id: "claude-sonnet", family: "Claude" } });
    const reviewer = { provider: "anthropic", id: "claude-opus", family: "Claude" };
    for (const kind of ["reviewing", "judging"]) await app.call("routing.set", { scope: "project", kind, models: [reviewer] });
    await open(page, app);
    await viewer(page).getByRole("button", { name: "Check without a journal" }).click();
    await expect(viewer(page)).toContainText("checked");
    await openSection(page, "Claims");
    await row(page, /no panel/i).first().click();
    await dock(page).getByRole("button", { name: "Have it reviewed…" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Open in Agent" }).click();
    await page.getByRole("link", { name: "Back to Files" }).click();
    await expect(viewer(page).locator(".sc-row[aria-current=true]")).toContainText(/no panel/i);
  });
});

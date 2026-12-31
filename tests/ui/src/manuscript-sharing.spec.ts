import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, type Page } from "@playwright/test";
import { button, choose, openFiles } from "./files-parity.ts";
import { samplePdf } from "./manuscript-build-fake.ts";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { annotatedPaper, caret, dock, installWord, saved, seedManuscript, seedReceived, selectWords, source, takeReview } from "./manuscript-parity.ts";

/** A manuscript shared as a file: it goes out, somebody reviews it, and it comes back (manuscript-history.html; ADR-0086). */
test.beforeEach(({ app }) => seedManuscript(app, { grammar: "missing", proposals: false }));

async function open(page: Page, app: LibraryApp): Promise<void> {
  await openApp(page, app, "#/files");
  await openFiles(page, "main.tex");
  await source(page).waitFor({ state: "attached" });
}
const shot = (page: Page, name: string) =>
  process.env.SHOTS === undefined ? undefined : page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
const dialog = (page: Page) => page.getByRole("dialog");
async function fileOf(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog(page).getByRole("button", { name: "Save the file…" }).click(),
  ]);
  return { name: download.suggestedFilename(), holds: JSON.parse(gunzipSync(readFileSync(await download.path())).toString()) };
}

test("the manuscript goes out in one file, signed, and that version is kept", async ({ page, app }) => {
  await open(page, app);
  await button(page, "Submit and share").click();
  await choose(page, "Send for review…");
  // Others see the name, so it is asked before the first file.
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("M. Alvarez");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog(page).getByRole("heading", { name: "Send for review" })).toBeVisible();
  await expect(dialog(page).getByRole("list")).toContainText("Never: the documents of your library");
  await dialog(page).getByRole("textbox", { name: "What you ask of them" }).fill("Please look at the results first.");
  await shot(page, "send");
  const { name, holds } = await fileOf(page);
  expect(name).toBe("main-review.kqreview");
  expect([holds.from, holds.ask, holds.main]).toEqual(["M. Alvarez", "Please look at the results first.", "main.tex"]);
  expect(holds.files.map(({ path }: { path: string }) => path)).toEqual(expect.arrayContaining(["main.tex", "sections/results.tex"]));
  await expect(page.getByRole("status").filter({ hasText: "The review copy is in main-review.kqreview" })).toBeVisible();
  await dock(page).getByRole("tab", { name: "Versions" }).click();
  await expect(dock(page).getByRole("listitem").filter({ hasText: "Sent for review" })).toBeVisible();
  await shot(page, "sent");
  await button(page, "OK").click();
  await expect(page.getByText("The review copy is in")).toHaveCount(0);
});

test("one .tex for the journal is made in a folder of its own, without comments and without macros of the application", async ({ page, app }) => {
  await open(page, app);
  await button(page, "Submit and share").click();
  await choose(page, "Export", "One .tex for the journal…");
  await expect(dialog(page).getByRole("button", { name: "Choose the folder…" })).toBeFocused();
  await dialog(page).getByRole("button", { name: "Choose the folder…" }).click();
  await expect(page.getByRole("status").filter({ hasText: "The folder is main-journal" })).toBeVisible();
  const tex = readFileSync(join(app.fixture.projectDir, "main-journal", "main.tex"), "utf8");
  expect(tex).not.toMatch(/\\(input|include)\b|\\kq|% \w/);
  expect(tex).toContain("\\section{Results}");
  await button(page, "OK").click();
  await expect(page.getByText("The folder is")).toHaveCount(0);
});

test("a PDF older than the text is said before it goes to the journal or to a reviewer", async ({ page, app }) => {
  const pdf = join(app.fixture.projectDir, "main.pdf");
  writeFileSync(pdf, "%PDF-1.4\n");
  utimesSync(pdf, new Date(), new Date(0));
  await open(page, app);
  const note = dialog(page).getByRole("note").filter({ hasText: "The text changed after its PDF was made." });
  await button(page, "Submit and share").click();
  await choose(page, "Export", "One .tex for the journal…");
  await expect(note).toBeVisible();
  await shot(page, "old-pdf");
  await dialog(page).getByRole("checkbox", { name: "Include the PDF" }).uncheck();
  await expect(note).toHaveCount(0);
});

test("a Word document is made once its program is here, with the styles of a file when one is given", async ({ page, app }) => {
  await open(page, app);
  const ask = async () => {
    await button(page, "Submit and share").click();
    await choose(page, "Export", "Word document…");
  };
  const make = dialog(page).getByRole("button", { name: "Export…" });
  await ask();
  await expect(button(page, "Download Pandoc…")).toBeVisible();
  await expect(make).toBeDisabled();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  installWord(app);
  await ask();
  await page.getByLabel("Word file to take the styles from").setInputFiles({ name: "not.docx", mimeType: "application/octet-stream", buffer: Buffer.from("plain") });
  await expect(dialog(page).getByRole("radio", { name: /A Word file as the model/ })).toBeChecked();
  await make.click();
  await expect(dialog(page).getByRole("alert")).toContainText("the model is not a Word document");
  await dialog(page).getByRole("radio", { name: /The styles of Word/ }).click();
  const made = page.waitForEvent("download");
  await make.click();
  expect((await made).suggestedFilename()).toBe("main.docx");
  await expect(page.getByRole("status").filter({ hasText: "The Word document is main.docx" })).toBeVisible();
});

test("slides and a poster begin another file beside the manuscript, which opens, and never over one that is there", async ({ page, app }) => {
  await open(page, app);
  const before = saved(app);
  const file = (name: string) => join(app.fixture.projectDir, name);
  const ask = async (what: string) => {
    await button(page, "Submit and share").click();
    await choose(page, "Export", "Slides or a poster…");
    await dialog(page).getByRole("radio", { name: what }).click();
    await expect(dialog(page).getByText(/^It takes .*figure/)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Make it" }).click();
    await expect(dialog(page)).toBeHidden();
  };
  await ask("Slides");
  await expect(page.getByRole("tab", { name: "main-slides.tex" })).toHaveAttribute("aria-selected", "true");
  expect(readFileSync(file("main-slides.tex"), "utf8")).toContain("{beamer}");
  await page.getByRole("tab", { name: "main.tex" }).click();
  await ask("Slides");
  await expect(page.getByRole("tab", { name: "main-slides-2.tex" })).toBeVisible();
  await page.getByRole("tab", { name: "main.tex" }).click();
  await ask("Poster");
  expect(readFileSync(file("main-poster.tex"), "utf8")).toContain("\\begin{multicols}{3}");
  expect(saved(app)).toBe(before);
});

test("a review that came back is added beside the text, what lost its words apart, and twice is once", async ({ page, app }) => {
  const before = saved(app);
  await open(page, app);
  await takeReview(page, app);
  await expect(page.getByText("1 suggestion and 2 comments were added. Your text did not change.")).toBeVisible();
  expect(saved(app)).toBe(before);
  await expect(dock(page).getByRole("article", { name: "Priya Nair suggests a change" })).toBeVisible();
  await expect(dock(page).getByRole("article", { name: "Comment by Priya Nair", exact: true })).toBeVisible();
  const gone = dock(page).getByText("1 on words that are no longer in the text");
  await expect(dock(page).getByText("Compared with what?")).toBeHidden();
  await shot(page, "returned");
  await gone.click();
  await expect(dock(page).getByText("Compared with what?")).toBeVisible();
  await dock(page).getByRole("button", { name: "Accept", exact: true }).click();
  await expect.poll(() => saved(app)).toContain("1.4 times");
});

test("a PDF goes to somebody without the application, and their notes come back as comments", async ({ page, app }) => {
  await app.call("settings.set", { scope: "user", key: "person.name", value: "M. Alvarez" });
  await open(page, app);
  const send = async () => {
    await button(page, "Submit and share").click();
    await choose(page, "Send for review…");
  };
  await send();
  const pdf = dialog(page).getByRole("radio", { name: /^A PDF, for anybody/ });
  await expect(pdf).toBeDisabled();
  await expect(dialog(page)).toContainText("This manuscript has no PDF yet. Make it first.");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  writeFileSync(join(app.fixture.projectDir, "main.pdf"), samplePdf());
  await send();
  await pdf.click();
  await expect(dialog(page).getByRole("textbox")).toHaveCount(0);
  await shot(page, "send-pdf");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog(page).getByRole("button", { name: "Save the file…" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("main-review.pdf");
  expect(readFileSync(await download.path(), "utf8")).toBe(samplePdf());
  await expect(page.getByText("The review copy is in main-review.pdf.")).toBeVisible();

  const before = saved(app);
  const take = () => page.getByLabel("A review that came back").setInputFiles(annotatedPaper());
  await take();
  const notice = page.getByRole("status").filter({ hasText: "The notes of a PDF are in." });
  await expect(notice).toContainText("1 found its place, 2 did not. Your text did not change.");
  const cards = dock(page).getByRole("article", { name: /^Comment by Ines Karlsson/ });
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText("line 15, page 1");
  const loose = cards.filter({ hasText: "The axis has no units." });
  await expect(loose).toContainText("page 2, on Figure 1");
  await expect(dock(page).getByText("2 notes without a place in the text")).toBeVisible();
  await shot(page, "returned-pdf");
  await loose.click();
  await loose.getByRole("button", { name: "Choose its place…" }).click();
  await selectWords(page, 16, "These results");
  await page.keyboard.press("Enter");
  await expect(loose).toContainText("line 16, page 2");
  expect(saved(app)).toBe(before);
  await take();
  await expect(page.getByText("The notes of this PDF were already in.")).toBeVisible();
});

test("a file that is no review says so and adds nothing", async ({ page, app }) => {
  await open(page, app);
  await page
    .getByLabel("A review that came back")
    .setInputFiles({ name: "x.kqreview", mimeType: "application/octet-stream", buffer: Buffer.from("hello") });
  await expect(page.getByRole("alert").filter({ hasText: "The review could not be opened." })).toContainText("Nothing was added.");
});

test("in a copy to review what is typed is a suggestion, and it is given back in a file", async ({ page, app }) => {
  await seedReceived(app, false);
  const before = saved(app);
  await open(page, app);
  await expect(page.getByRole("status").filter({ hasText: "A review copy of M. Alvarez" })).toContainText("What you change becomes a suggestion.");
  await expect(dock(page).getByRole("tab", { name: "Versions" })).toHaveCount(0);
  await caret(page, 16);
  await page.keyboard.type("We looked twice. ");
  await expect(dock(page).getByRole("article", { name: "You suggest a change" })).toBeVisible({ timeout: 15_000 });
  await expect(dock(page).getByRole("button", { name: "Accept" })).toHaveCount(0);
  await shot(page, "received");
  await button(page, "Give it back…").click();
  await expect(dialog(page)).toContainText("Makes one file with your 1 suggestion. Send it to M. Alvarez as you like.");
  await dialog(page).getByRole("textbox", { name: "Your name" }).fill("Priya Nair");
  const { name, holds } = await fileOf(page);
  expect(name).toBe("main-review-priya-nair.kqreview");
  expect([holds.from, holds.suggestions.length, holds.comments.length]).toEqual(["Priya Nair", 1, 0]);
  expect(saved(app)).toBe(before);
  await dock(page).getByRole("button", { name: "Take back" }).click();
  await expect(dock(page).getByRole("article", { name: "You suggest a change" })).toHaveCount(0);
});

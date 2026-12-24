import { readFileSync } from "node:fs";
import { layoutPath } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { suggestNoteTags } from "../../../packages/harness/dist/index.js";
import { type LibraryApp, openApp, test } from "./library-app.ts";
import { seedNotes } from "./notes-parity.ts";

/** The tags of notes against the vocabulary (ADR-0030 decisions 2 to 5): by id, free, suggested, and offered to the review queue. */
const read = (app: LibraryApp, name: string) => readFileSync(layoutPath(app.fixture.projectDir, "notes", `${name}.md`), "utf8");
const row = (page: Page, title: string) => page.getByRole("grid", { name: "Notes" }).getByRole("row", { name: new RegExp(title) });
const tags = (page: Page) => page.getByRole("region", { name: "Details" }).getByRole("region", { name: "Tags" });

async function open(page: Page, app: LibraryApp) {
  await seedNotes(app);
  await openApp(page, app, "#/notes");
  await expect(row(page, "Spectrum loading")).toBeVisible();
}

test("a tag of the person's own is offered, accepted in the review queue and followed by every note; undoing frees it", async ({ page, app }) => {
  await open(page, app);
  await row(page, "Rainflow counting").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add “block-order” to the vocabulary…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add “block-order” to the vocabulary?" });
  await dialog.getByRole("button", { name: "Send to review" }).click();
  await expect(dialog).toHaveCount(0);
  expect(read(app, "rainflow-counting-or-cycle-blocks")).toContain('"block-order"');

  await page.goto(`${new URL(page.url()).origin}${new URL(page.url()).pathname}${new URL(page.url()).search}#/library/review-queue`);
  const offered = page.getByRole("article", { name: "block-order" });
  await expect(offered).toContainText("from a tag of your notes");
  await expect(offered).toContainText("on 2 notes");
  await offered.click();
  await page.locator("#pd-accept").click();
  await expect(page.getByText("Accepted: block-order")).toBeVisible();
  for (const name of ["rainflow-counting-or-cycle-blocks", "spectrum-loading-hypotheses"])
    expect(read(app, name)).toContain("[[kw:thesis/block order|block-order]]");

  await page.goto(page.url().replace(/#.*/, "#/notes"));
  await row(page, "Rainflow counting").click();
  await expect(tags(page).locator(".tag-solid", { hasText: "block-order" })).toBeVisible();

  await page.goto(page.url().replace(/#.*/, "#/library/review-queue"));
  await page.getByRole("button", { name: "More", exact: true }).first().click();
  await page.getByRole("menuitemcheckbox", { name: "Show decided ones" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("article", { name: "block-order" }).click();
  await page.locator("#pd-undo").click();
  await expect.poll(() => read(app, "rainflow-counting-or-cycle-blocks")).not.toContain("[[kw:thesis/block order");
});

test("a tag the agent suggests is a tag only when the person accepts it, and a rejected one is not asked again", async ({ page, app }) => {
  await open(page, app);
  await expect(row(page, "Spectrum loading").locator(".tag-proposed")).toHaveText("interface failure");
  const suggested = tags(page).getByRole("region", { name: "Suggested tag" });
  await suggested.getByRole("button", { name: "Accept" }).click();
  await expect(suggested).toHaveCount(0);
  await expect(tags(page).locator(".tag-solid", { hasText: "interface failure" })).toBeVisible();
  expect(read(app, "spectrum-loading-hypotheses")).toContain("[[kw:thesis/interface failure|interface failure]]");

  // The agent suggests another one while the page is open.
  const suggest = () => suggestNoteTags(app.fixture.projectDir, { note: "spectrum-loading-hypotheses", tags: [{ label: "not this" }], model: "m", ts: "2026-12-24T10:00:00.000Z" });
  suggest();
  await suggested.getByRole("button", { name: "Reject" }).click();
  await expect(suggested).toHaveCount(0);
  expect(read(app, "spectrum-loading-hypotheses")).not.toContain("not this");
  expect(suggest().refused).toHaveLength(1);
});

test("Details says what became of a tag, and the person takes the vocabulary's word or keeps theirs", async ({ page, app }) => {
  await open(page, app);
  await row(page, "Interface failure").click();
  await expect(tags(page)).toContainText("“bond-line damage” is no longer in your vocabulary, so it is a plain tag now.");
  // A theme is itself only as it is written: another spelling is a tag of the person's own until they take its word.
  await app.call("taxonomy.theme.save", { theme: { label: "Bonded Joints", definition: "Joints." }, libraryId: "thesis" });
  await tags(page).getByRole("button", { name: "Edit" }).click();
  await tags(page).getByRole("combobox", { name: "Tags" }).fill("bonded joints");
  await page.keyboard.press("Enter");
  await expect.poll(() => read(app, "interface-failure-modes")).toContain('"bonded joints"');
  await page.getByRole("region", { name: "Details" }).getByRole("link", { name: "Open note" }).focus();
  await tags(page).getByRole("button", { name: "Use “Bonded Joints”" }).click();
  await expect.poll(() => read(app, "interface-failure-modes")).toMatch(/\[\[theme:thesis\/[^|]+\|Bonded Joints\]\]/);
  // The filters list the vocabulary first and the person's own tags after it.
  await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("dialog", { name: "Filters" }).getByRole("checkbox")).toHaveCount(9);
  await expect(page.getByRole("dialog", { name: "Filters" })).toContainText("Your own tags");
});

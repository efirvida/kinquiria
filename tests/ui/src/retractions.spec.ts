import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { openApp, startLibraryApp, test } from "./library-app.ts";

/*
 * Retractions (ADR-0020, library.html `#retraction`): the person starts the check, a report waits for them in For you and in
 * the dock with what rests on the reference, and only their answer marks it. The answers of Crossref and OpenAlex are
 * invented: no live answer with a retraction was ever recorded.
 */
const RETRACTED = "10.5555/thesis.3";
const http = {
  async get(url: string) {
    const about = decodeURIComponent(url).includes(RETRACTED);
    const body = url.startsWith("https://api.crossref.org/")
      ? { message: about ? { "updated-by": [{ type: "retraction", DOI: "10.5555/notice.1", updated: { "date-parts": [[2026, 12, 12]] } }] } : {} }
      : { results: [{ is_retracted: false }] };
    return { status: 200, headers: {}, body: JSON.stringify(body) };
  },
};
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const forYou = (page: Page) => page.getByRole("dialog", { name: "For you" });

async function checkThem(page: Page): Promise<void> {
  await page.getByRole("toolbar", { name: "Library filters" }).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Complete / }).click();
  const dialog = page.getByRole("dialog", { name: /^Complete / });
  await expect(dialog.getByRole("checkbox", { name: /^Retractions \d+ references were never checked/ })).toBeChecked();
  for (const name of [/^Missing details/, /^Full texts/]) await dialog.getByRole("checkbox", { name }).uncheck();
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect(dialog).toContainText("Finished.", { timeout: 25_000 });
  await expect(dialog).toContainText(/\d+ checked, 1 reported/);
  await dialog.getByRole("button", { name: "Close" }).last().click();
}

test("a check, the report in For you, what rests on the reference, and the person's answer", async ({ page }) => {
  const app = await startLibraryApp({ discoverHttp: http });
  try {
    await seedLedger(app.fixture.thesisRoot, new Date());
    await openApp(page, app);
    await checkThem(page);
    await page.getByRole("button", { name: /^For you/ }).click();
    const item = forYou(page).getByRole("listitem").filter({ hasText: "A reference may be retracted" });
    await expect(item).toContainText(/\d+ claims? rests? on it/);
    await item.getByRole("link").click();

    const card = dock(page).getByRole("article", { name: "Retraction suggestion" });
    await expect(card).toContainText("Crossref says this work was retracted on 2026-12-12. OpenAlex does not say.");
    await expect(card.getByRole("link", { name: /^C-\d+/ }).first()).toBeVisible();
    await expect(card.getByRole("link", { name: "Read the notice" })).toHaveAttribute("href", "https://doi.org/10.5555/notice.1");
    // The tab is there only for the reference that has something to decide.
    await grid(page).getByRole("row").nth(1).click();
    await expect(dock(page).getByRole("tab", { name: "Review" })).toHaveCount(0);
    const reported = grid(page).getByRole("row").filter({ hasText: "Retraction reported" });
    await reported.click();
    // The review was open, so it is open again for the one that waits; its details lead to it too.
    await expect(card).toBeVisible();
    await dock(page).getByRole("tab", { name: "Details" }).click();
    await dock(page).getByRole("button", { name: "See what rests on it" }).click();

    // Rejecting needs a reason, and leaves no mark.
    await card.getByRole("button", { name: "Reject…" }).click();
    await expect(card.getByRole("textbox", { name: "Why not?" })).toBeFocused();
    await expect(card.getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
    await page.keyboard.type("The notice is about another version");
    await card.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(dock(page)).toContainText("Not marked. Your reason is kept in its history.");
    await expect(reported).toHaveCount(0);
    await dock(page).getByRole("button", { name: "More for this reference" }).click();
    await page.getByRole("menuitem", { name: "History…" }).click();
    await expect(page.getByRole("dialog")).toContainText("Not marked: The notice is about another version");
  } finally {
    await app.close();
  }
});

test("accepting marks the reference where it is shown, and its claims need their checks again", async ({ page }) => {
  const app = await startLibraryApp({ discoverHttp: http });
  try {
    await seedLedger(app.fixture.thesisRoot, new Date());
    await openApp(page, app);
    await checkThem(page);
    await grid(page).getByRole("row").filter({ hasText: "Retraction reported" }).click();
    await dock(page).getByRole("tab", { name: /^Review/ }).click();
    await dock(page).getByRole("button", { name: "Accept", exact: true }).click();
    await expect(dock(page)).toContainText(/Retracted\. Accepted by you on .* claims? needs? (its|their) checks again\./);
    await expect(grid(page).getByRole("row").filter({ hasText: "Retracted" })).toHaveCount(1);
    await expect(dock(page).getByRole("tab", { name: /^Review/ })).toHaveCount(0);
    const { pending } = (await app.call("library.retractions.list", {})) as { pending: object[] };
    expect(pending).toHaveLength(0);
    await page.getByRole("navigation").getByRole("link", { name: "Claims", exact: true }).click();
    await expect(page.getByRole("main").getByRole("row").getByText("Rests on a retracted source").first()).toBeVisible();
  } finally {
    await app.close();
  }
});

test("what a claim rests on is retracted: For you says it, and leads to Claims", async ({ page, app }) => {
  await seedLedger(app.fixture.thesisRoot, new Date());
  await openApp(page, app, "#/ledger");
  await expect(page.getByRole("main").getByRole("row").nth(1)).toBeVisible();
  const { evidence } = (await app.call("ledger.claim", { id: "C-011" })) as { evidence: { target: { ref?: string } }[] };
  await app.call("ledger.source.retract", { ref: evidence[0]?.target.ref, reason: "The journal withdrew it." });
  const { claims } = (await app.call("ledger.waiting", {})) as { claims: { id: string }[] };
  expect(claims.map(({ id }) => id)).toContain("C-011");
  await page.getByRole("button", { name: /^For you: \d+ waiting$/ }).click();
  const row = page.getByRole("dialog", { name: "For you" }).getByRole("listitem").filter({ hasText: /to look at again/ });
  await expect(row).toContainText(/on a retracted source/);
  await row.getByRole("link").click();
  await expect(page).toHaveURL(/#\/ledger$/);
});

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { changeByHand, selectClaim } from "./ledger-parity.ts";
import { openApp, test, watch } from "./library-app.ts";

/** Claims (ledger.html): what the person defends, the evidence for and against it, and its four checks. */
const table = (page: Page) => page.getByRole("table", { name: "Claims", exact: true });
const rows = (page: Page) => table(page).locator("tbody tr");
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const side = (page: Page) => page.getByRole("complementary", { name: "Claims side panel" });
const view = (page: Page, name: RegExp) => side(page).getByRole("treeitem", { name });
const menu = async (page: Page, button: string, item: string) => {
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("menu").getByText(item, { exact: true }).click();
};
const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations
    .filter((v) => ["serious", "critical"].includes(v.impact ?? ""))
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);

/** An agent with a model, which has nothing to say: what asks it is drawn (ADR-0075, amendment of 2026-12-24). */
test.use({ agent: { version: 1, steps: [] } });

test("a project with no claims begins with one: it is written by hand, kept as a draft and discarded", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ask the agent to draft some" })).toHaveAttribute("href", "#/agent");
  expect(await serious(page)).toEqual([]);
  await page.getByRole("main").getByRole("button", { name: "New claim" }).click();
  const dialog = page.getByRole("dialog", { name: "New claim" });
  await dialog.getByRole("textbox", { name: "What do you claim?" }).fill("Bonded repairs fail in the adhesive");
  await dialog.getByRole("textbox", { name: "Applies to" }).fill("Scarf repair");
  await dialog.getByRole("button", { name: "Save as a draft" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Draft");
  // It has no passage yet, so it cannot be accepted, and the button says why.
  const accept = dock(page).getByRole("button", { name: "Accept" });
  await expect(accept).toBeDisabled();
  await expect(accept).toHaveAttribute("title", /found in its source/);
  await dock(page).getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test("claims are found, filtered, sorted, kept as a view and read in the dock", async ({ page, app }) => {
  await seedLedger(app.fixture.thesisRoot);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library");
  await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Claims", exact: true }).click();
  await expect(rows(page)).toHaveCount(24);
  await expect(rows(page).first()).toContainText("C-004");
  expect(await serious(page)).toEqual([]);

  await page.getByRole("searchbox", { name: "Filter claims" }).fill("scarf");
  await expect(rows(page)).toHaveCount(6);
  await page.getByRole("searchbox", { name: "Filter claims" }).fill("");
  await menu(page, "More", "Sort by last check");
  await expect(rows(page).first()).not.toContainText("C-004");
  await menu(page, "More", "Last check");
  await expect(table(page).getByRole("columnheader", { name: "Last check" })).toBeVisible();
  await page.keyboard.press("Escape"); // a menu of columns stays open for the next one
  await menu(page, "More", "Sort by number");

  // The places of the side panel are filters, and so is the panel behind Filters.
  await view(page, /^Drafts to accept/).click();
  await expect(rows(page)).toHaveCount(4);
  await view(page, /^Open comments/).click();
  await expect(rows(page)).toHaveCount(1);
  await view(page, /^All claims/).click();
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("checkbox", { name: "Has evidence against it" }).check();
  await expect(rows(page).first()).toContainText("C-011");
  await expect(page.getByRole("button", { name: "Filters · 1" })).toBeVisible();
  await page.keyboard.press("Escape");
  await menu(page, "More", "Save this view…");
  await page.getByRole("dialog", { name: "Save this view" }).getByRole("textbox", { name: "Name" }).fill("Disputed");
  await page.getByRole("dialog", { name: "Save this view" }).getByRole("button", { name: "Save", exact: true }).click();
  await page.reload();
  await side(page).locator("summary", { hasText: "Saved views" }).click();
  const disputed = await rows(page).count();
  await view(page, /^Disputed/).click();
  expect(await rows(page).count()).toBeLessThan(disputed);
  await view(page, /^All claims/).click();

  // The keyboard moves the selection, and the dock follows.
  await selectClaim(page, "C-011");
  await expect(dock(page).getByRole("region", { name: "Evidence" })).toContainText("Duarte et al. 2023");
  await dock(page).locator("summary", { hasText: "Comments" }).click();
  await expect(dock(page).getByRole("article", { name: /answered$/ })).toContainText("Tomás Herrera");
  await page.keyboard.press("Escape");
  await page.locator("summary", { hasText: "All checks of this project" }).click();
  await expect(page.getByRole("table", { name: "Checks of all claims, by kind" }).locator("tbody tr")).toHaveCount(4);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(await serious(page)).toEqual([]);
});

test("a draft is accepted, checked, changed and its source retracted, each with the person's name", async ({ page, app }) => {
  await seedLedger(app.fixture.thesisRoot);
  await openApp(page, app, "#/ledger");
  await selectClaim(page, "C-019");
  await dock(page).getByRole("button", { name: "Accept" }).click();
  await expect(dock(page).getByRole("region", { name: "Draft" })).toBeHidden();
  expect(existsSync(join(app.fixture.thesisRoot, "claims", "C-019.json"))).toBe(true);

  await menu(page, "Check", "Record what you checked…");
  const check = page.getByRole("dialog", { name: "Record a check" });
  await check.getByRole("combobox", { name: "What did you check?" }).selectOption({ label: "Source supports it" });
  // Nothing is answered for the person: recording asks for what they found.
  await expect(check.getByRole("radio", { checked: true })).toHaveCount(0);
  await check.getByRole("button", { name: "Record" }).click();
  await expect(check.getByRole("radio", { name: "It passes" })).toBeFocused();
  await check.getByRole("radio", { name: "Inconclusive" }).check();
  await check.getByRole("textbox", { name: "Why" }).fill("One humidity level only.");
  await check.getByRole("button", { name: "Record" }).click();
  await expect(check).toBeHidden();
  const checks = dock(page).getByRole("region", { name: "Checks" });
  await checks.locator("summary", { hasText: "Source supports it" }).click();
  await expect(checks).toContainText("One humidity level only.");
  await expect(checks).toContainText("You");

  // Nothing against says something only when somebody looked for it, and where.
  const evidence = dock(page).getByRole("region", { name: "Evidence" });
  await expect(evidence).toContainText("none, nobody looked for it yet");
  await menu(page, "Check", "Record a search against it…");
  const search = page.getByRole("dialog", { name: "Record a search against it" });
  await search.getByRole("button", { name: "Record" }).click();
  await expect(search.getByRole("textbox", { name: "Where did you look?" })).toBeFocused();
  await search.getByRole("textbox", { name: "Where did you look?" }).fill("OpenAlex, 84 works");
  await search.getByRole("button", { name: "Record" }).click();
  await expect(search).toBeHidden();
  await expect(evidence).toContainText("none found");
  await expect(evidence).toContainText(/Looked for by you, .*: OpenAlex, 84 works/);

  // Another text is another version, and what was checked was the one before.
  await menu(page, "Claim options", "Edit…");
  const edit = page.getByRole("dialog", { name: "Edit C-019" });
  await edit.getByRole("textbox", { name: "What do you claim?" }).fill("Humidity ageing shifts the slope by less than 12 %");
  await edit.getByRole("textbox", { name: "What would show that it is false? (optional)" }).fill("a change of 15 % after 1000 h");
  await edit.getByRole("button", { name: "Save version 2" }).click();
  await expect(dock(page).getByRole("heading", { level: 2 }).first()).toContainText("12 %");
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText("False if a change of 15 % after 1000 h");
  // The passage is of the source, not of the sentence: that check stays.
  await expect(checks.getByText("Not checked")).toHaveCount(3);

  await menu(page, "Claim options", "A source was retracted…");
  const retract = page.getByRole("dialog", { name: "Mark Moreau et al. 2017 as retracted?" });
  await retract.getByRole("textbox").fill("Notice of 2026-11-02");
  await retract.getByRole("button", { name: "Mark as retracted" }).click();
  await expect(rows(page).filter({ hasText: "C-019" })).toContainText("Rests on a retracted source");

  // From a source to a claim that rests on it.
  await page.locator("summary", { hasText: "What claims rest on" }).click();
  await page.getByRole("treeitem", { name: /^Sources/ }).click();
  await page.getByRole("table", { name: "Sources claims rest on" }).getByRole("row", { name: /Moreau/ }).getByRole("link", { name: "C-019" }).click();
  await expect(dock(page)).toContainText("C-019");
  // The list it was opened from stays, for the next one.
  await expect(page.getByRole("table", { name: "Sources claims rest on" })).toBeVisible();
});

test("a claim changed outside the application is said, seen, and kept or brought back", async ({ page, app }) => {
  await seedLedger(app.fixture.thesisRoot);
  const file = join(app.fixture.thesisRoot, "claims", "C-012.json");
  const recorded = readFileSync(file, "utf8");
  changeByHand(app);
  await openApp(page, app, "#/ledger");
  await expect(page.getByRole("main")).toContainText("C-012 was changed outside the application.");
  await page.getByRole("button", { name: "Bring back the recorded text" }).click();
  await expect(page.getByRole("status").filter({ hasText: "C-012" })).toContainText("is back");
  expect(readFileSync(file, "utf8")).toBe(recorded);
  expect(await serious(page)).toEqual([]);
});

test("a note is made on a claim, and a commit made elsewhere reaches the open page", async ({ page, app }) => {
  await openApp(page, app, "#/ledger");
  await expect(page.getByRole("heading", { name: "No claims yet" })).toBeVisible();
  await seedLedger(app.fixture.thesisRoot);
  await expect(rows(page)).toHaveCount(24);
  await selectClaim(page, "C-004");
  await menu(page, "Claim options", "Make a note");
  const note = page.getByRole("dialog", { name: "New note" });
  await note.getByRole("textbox", { name: "Note", exact: true }).fill("Ask Priya for the spectra.");
  await note.getByRole("button", { name: "Create note" }).click();
  await expect(note).toBeHidden();
  const notes = app.fixture.projectDir;
  const texts = readdirSync(notes, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".md")).map((name) => readFileSync(join(notes, name), "utf8"));
  expect(texts.some((text) => text.includes("Ask Priya") && text.includes("[[C-004]]"))).toBe(true);
});

import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { openApp, test, watch } from "./library-app.ts";

/** The Ledger page (ledger.html, ADR-0056 decision 9): the claims of the project's ledgers, read only. */
const table = (page: Page) => page.getByRole("table", { name: "Claims", exact: true });
const rows = (page: Page) => table(page).locator("tbody tr");
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const side = (page: Page) => page.getByRole("complementary", { name: "Ledger side panel" });
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Ledger filters" });

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations
    .filter((v) => ["serious", "critical"].includes(v.impact ?? ""))
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);

test("a project with no claims says zero, and nothing is invented", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await expect(page.getByText("across all 0 claims in the project", { exact: false })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(dock(page)).toContainText("No claim is selected.");
  expect(seen.errors).toEqual([]);
  expect(await serious(page)).toEqual([]);
});

test("claims are paged, sorted, filtered and read in the dock", async ({ page, app }) => {
  await seedLedger(app.fixture.thesisRoot);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library");
  await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Ledger", exact: true }).click();
  await expect(rows(page)).toHaveCount(10);
  await expect(rows(page).first()).toContainText("C-004");
  await expect(page.getByRole("contentinfo")).toContainText("24 claims · 4 drafts");
  expect(await serious(page)).toEqual([]);

  // Pages: the last one holds four, and has no next.
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByText("Page 3 of 3")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next page" })).toHaveAttribute("aria-disabled", "true");

  // The text filter goes back to the first page; the sort goes from id to last check to revision.
  await toolbar(page).getByRole("searchbox", { name: "Filter claims" }).fill("scarf");
  await expect(rows(page)).toHaveCount(2);
  await toolbar(page).getByRole("searchbox").fill("");
  await toolbar(page).getByRole("button", { name: "Sort: id" }).click();
  await toolbar(page).getByRole("button", { name: "Sort: last check" }).click();
  await expect(toolbar(page).getByRole("button", { name: "Sort: revision" })).toBeVisible();
  await expect(rows(page).first()).toContainText("C-016");
  await toolbar(page).getByRole("button", { name: "Sort: revision" }).click();

  // The saved view and the second tab are one filter.
  await side(page).getByRole("treeitem", { name: /Drafts to promote/ }).click();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole("tab", { name: "Drafts to promote" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /^Ledger/ }).click();
  await expect(rows(page)).toHaveCount(10);

  // The kind chip empties the list, and the side panel's box brings the claims back.
  await toolbar(page).getByRole("button", { name: "Kind: claims, remove this filter" }).click();
  await expect(rows(page)).toHaveCount(0);
  await side(page).getByRole("checkbox", { name: /Claims/ }).check();
  await expect(rows(page)).toHaveCount(10);

  // An open finding shows its lifecycle and leads to the Review tab.
  await side(page).getByRole("checkbox", { name: /Has open findings/ }).check();
  await expect(rows(page).first()).toBeVisible();
  await rows(page).first().click();
  await expect(dock(page).getByRole("list", { name: /^Lifecycle of / }).first()).toBeVisible();
  await dock(page).getByRole("button", { name: "Open in Review" }).first().click();
  await expect(dock(page).getByRole("tab", { name: "Review" })).toHaveAttribute("aria-selected", "true");
  await side(page).getByRole("checkbox", { name: /Has open findings/ }).uncheck();

  // A finding a later revision left behind is addressed; a draft waits for a person, and promoting it says why it cannot act.
  await table(page).getByRole("button", { name: /^Claim C-011\./ }).click();
  await expect(dock(page).getByRole("article", { name: /addressed$/ })).toContainText("Tomás Herrera");
  await table(page).getByRole("button", { name: /^Claim C-019\./ }).click();
  await expect(dock(page).getByRole("button", { name: "Confirm" })).toHaveAttribute("aria-disabled", "true");
  await expect(dock(page).getByRole("button", { name: "Confirm" })).toHaveAttribute("title", /^Not yet available/);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(await serious(page)).toEqual([]);
});

test("a commit made elsewhere reaches the open page", async ({ page, app }) => {
  await openApp(page, app, "#/ledger");
  await expect(rows(page)).toHaveCount(0);
  await seedLedger(app.fixture.thesisRoot);
  await expect(rows(page)).toHaveCount(10);
});

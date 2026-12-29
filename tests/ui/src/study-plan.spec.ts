import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { keepTable, selectClaim } from "./ledger-parity.ts";
import { openApp, test, watch } from "./library-app.ts";
import { dock } from "./reader-app.ts";
import { openPlan } from "./study-plan-parity.ts";

/** The plan of the study (ADR-0092): written, fixed with its date, changed with a reason, and what each claim says of it. */
const asks = (page: Page, name: string) => page.getByRole("textbox", { name });
const plan = (page: Page) => page.getByRole("main", { name: "Study plan" });
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);

test("a person writes the plan, fixes it, changes it with a reason, and says which claim it foresaw", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await expect(page.getByRole("treeitem", { name: /^Study plan/ })).toContainText("Not written");
  await openPlan(page);
  await expect(page.getByRole("button", { name: "Register the plan…" })).toBeDisabled();
  await asks(page, "What do you want to find out?").fill("Does thickness shorten the life?");
  await asks(page, "What do you expect to find?").fill("Life falls with thickness\nOrder matters less");
  // What is still being typed is there after a look at another list, and after the page is opened again.
  await page.getByRole("treeitem", { name: /^All claims/ }).click();
  await openPlan(page);
  await expect(asks(page, "What do you expect to find?")).toHaveValue("Life falls with thickness\nOrder matters less");
  await asks(page, "How will you analyse it?").fill("A log-linear fit");
  await expect(plan(page).getByRole("status")).toHaveText("Draft, saved");
  await page.reload();
  await openPlan(page);
  await expect(asks(page, "How will you analyse it?")).toHaveValue("A log-linear fit");
  expect(await serious(page)).toEqual([]);

  await press(page, "Register the plan…");
  await page.getByRole("dialog", { name: "Register the plan?" }).getByRole("button", { name: "Register the plan" }).click();
  await expect(plan(page).getByRole("status")).toHaveText(/^Registered on /);
  await expect(plan(page).getByText("No claim yet")).toHaveCount(2);
  expect(await serious(page)).toEqual([]);

  await press(page, "New claim");
  const fresh = page.getByRole("dialog", { name: "New claim" });
  await fresh.getByRole("textbox", { name: "What do you claim?" }).fill("Life falls by a half");
  await fresh.getByRole("combobox", { name: "Was it in the plan of the study?" }).selectOption({ label: "Life falls with thickness" });
  await fresh.getByRole("button", { name: "Save as a draft" }).click();
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText("Planned “Life falls with thickness”");
  await expect(page.getByRole("table", { name: "Claims", exact: true })).toContainText("Planned");
  await dock(page).getByRole("link", { name: "plan" }).click();
  await expect(plan(page).getByText("No claim yet")).toHaveCount(1);

  await press(page, "Change the plan…");
  await asks(page, "What do you expect to find?").fill("Order matters less");
  await press(page, "Fix version 2");
  await expect(asks(page, "Why does the plan change?")).toBeFocused();
  await asks(page, "Why does the plan change?").fill("Too few joints");
  await press(page, "Fix version 2");
  await expect(plan(page).getByRole("status")).toHaveText(/^Version 2, registered on /);
  await expect(dock(page).getByRole("region", { name: "Versions" })).toContainText("Too few joints");
  // The first version stays, with the claim that answers it.
  await press(page, "See version 1");
  await plan(page).getByRole("link", { name: "C-001" }).click();
  await selectClaim(page, "C-001");
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText("Life falls with thickness");
  expect(seen.errors).toEqual([]);
});

test("a plan fixed after a result was kept says so, and so does the claim that rests on it", async ({ page, app }) => {
  const result = await keepTable(app, "Fatigue life of the coupons", 5);
  const { id } = (await app.call("ledger.claim.save", { text: "Life falls", evidence: [{ result, relation: "supports" }] })) as { id: string };
  await openApp(page, app, "#/ledger");
  await openPlan(page);
  await asks(page, "What do you want to find out?").fill("Does life fall?");
  await asks(page, "What do you expect to find?").fill("It falls");
  await press(page, "Register the plan…");
  const sure = page.getByRole("dialog", { name: "Register the plan?" });
  await expect(sure).toContainText("1 of your results is already kept.");
  await sure.getByRole("button", { name: "Register the plan" }).click();
  await expect(plan(page)).toContainText("1 of your results was kept before this plan was registered.");
  await app.call("ledger.claim.save", { id, text: "Life falls", plan: "E-1" });
  await page.getByRole("treeitem", { name: /^All claims/ }).click();
  await selectClaim(page, id);
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText("A result it rests on was kept before that.");
});

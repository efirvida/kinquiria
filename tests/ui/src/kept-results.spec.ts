import { expect } from "@playwright/test";
import { answerKeptResults, type KeptResultsState, seedKeptResults } from "./kept-results-parity.ts";
import { openApp, test } from "./library-app.ts";

/** What a person does with the kept results in Analysis (analysis-results.html). What a run finds is tested in the server. */
test("from Analysis one runs everything, sees how it went, and goes to the analysis that made a result", async ({ page, app }) => {
  await seedKeptResults(app);
  let state: KeptResultsState = "first";
  const asked: string[] = [];
  await answerKeptResults(page, () => state, asked);
  await openApp(page, app);
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  const side = page.getByRole("complementary", { name: "Analysis side panel" });
  await side.getByRole("link", { name: "Kept results" }).click();
  await expect(page).toHaveURL(/#\/kept-results$/);
  const main = page.getByRole("main", { name: "Kept results" });
  await expect(main.getByRole("status")).toContainText("the 4 analyses behind your 5 kept results");
  await expect(main.getByText("Different")).toHaveCount(0);

  state = "running";
  await main.getByRole("button", { name: "Run", exact: true }).click();
  await expect(main.getByRole("status")).toContainText("Running, 1 of 4 done");
  expect(asked).toContain("results.check.start");

  state = "stopped";
  await main.getByRole("button", { name: "Stop" }).click();
  await expect(main.getByRole("status")).toContainText("with 1 of 4 done");
  expect(asked).toContain("results.check.stop");

  state = "done";
  await main.getByRole("button", { name: "Run again" }).click();
  await expect(main.getByText("Did not come out: 1")).toBeVisible();
  const interval = main.getByRole("button", { name: "See both: Interval of the slope" });
  await interval.focus();
  await page.keyboard.press("Enter");
  await expect(main.getByRole("table")).toContainText("-0.097");
  await page.keyboard.press("Enter");
  await expect(main.getByRole("table")).toHaveCount(0);

  await main.getByRole("link", { name: "bootstrap.py" }).click();
  await expect(page).toHaveURL(/#\/notebook$/);
  await expect(page.getByRole("tab", { name: /^bootstrap\.py/ })).toBeVisible();
  await expect(side.getByRole("link", { name: "bootstrap.py" })).toHaveAttribute("aria-current", "page");
});

test("with nothing kept it says what to do and leads to the documents", async ({ page, app }) => {
  await openApp(page, app, "#/kept-results");
  const main = page.getByRole("main", { name: "Kept results" });
  await expect(main.getByRole("heading", { name: "Keep a figure or a table" })).toBeVisible();
  await main.getByRole("link", { name: "Open Analysis" }).click();
  await expect(page).toHaveURL(/#\/notebook/);
});

test("with no environment nothing can be pressed that would not run, and it says why", async ({ page, app }) => {
  await seedKeptResults(app);
  await answerKeptResults(page, () => "no-environment");
  await openApp(page, app);
  await page.goto(`${page.url().split("#")[0]}#/kept-results`);
  const run = page.getByRole("main").getByRole("button", { name: "Run", exact: true });
  await expect(run).toBeDisabled();
  await expect(run).toHaveAccessibleDescription(/There is no environment they can run in/);
});

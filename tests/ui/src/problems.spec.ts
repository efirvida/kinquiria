import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { seedPassages } from "./ledger-parity.ts";
import { openApp, test, watch } from "./library-app.ts";
import { openProblems, proposeSame, seedProblems, selectProblem } from "./problems-parity.ts";
import { dock } from "./reader-app.ts";

/** Open problems (ADR-0017): written by the person with the words of a work, or proposed by the agent and decided by the person. */
const TEXT = "Whether the adhesive damps the waves at every frequency";
const rows = (page: Page) => page.getByRole("table", { name: "Open problems" }).locator("tbody tr");
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const part = (page: Page, name: string) => page.getByRole("tree", { name: "Open problems to show" }).getByRole("treeitem", { name: new RegExp(`^${name}`) });
const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
async function choose(page: Page, kind: "passage" | "note", words: string): Promise<void> {
  await page.getByRole("button", { name: `From a ${kind}…` }).click();
  const picker = dialog(page, `Add a ${kind}`);
  await picker.getByRole("searchbox").fill(words);
  await expect(picker.getByRole("radio")).toHaveCount(1);
  await picker.getByRole("button", { name: "Add", exact: true }).click();
  await expect(picker).toBeHidden();
}

test("a person writes an open problem with the words of a work, and adds a later work to it", async ({ page, app }) => {
  await seedPassages(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await page.getByRole("button", { name: "New open problem" }).click();
  const fresh = dialog(page, "New open problem");
  // What is missing is asked for, and nothing is kept without it.
  await fresh.getByRole("button", { name: "Save" }).click();
  await expect(fresh.getByRole("textbox", { name: "What is not known?" })).toBeFocused();
  await fresh.getByRole("textbox", { name: "What is not known?" }).fill(TEXT);
  await fresh.getByRole("textbox", { name: "Applies to" }).fill("Bonded joints");
  await fresh.getByRole("button", { name: "Save" }).click();
  await expect(fresh.getByRole("alert")).toBeVisible(); // no work says so yet
  await choose(page, "passage", "adaptive");
  expect(await serious(page)).toEqual([]);
  await fresh.getByRole("button", { name: "Save" }).click();
  await expect(fresh).toBeHidden();
  await expect(part(page, "All problems")).toHaveAttribute("aria-selected", "true");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("None found in your library");
  await expect(dock(page).getByRole("region", { name: "Stated by" })).toContainText("Adaptive mesh refinement");

  // A later work, with what it does about the problem.
  await dock(page).getByRole("button", { name: "Look for more" }).click();
  await page.getByRole("menuitem", { name: "Add a passage…" }).click();
  // It opens where a passage is chosen.
  const picker = dialog(page, "Add a passage");
  await picker.getByRole("searchbox").fill("wave");
  await expect(picker.getByRole("radio")).toHaveCount(1);
  await picker.getByRole("button", { name: "Add", exact: true }).click();
  const edit = dialog(page, /^Edit P-/);
  await edit.getByRole("combobox", { name: "What it says about the problem" }).selectOption({ label: "Says it solves it" });
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(rows(page).first()).toContainText("1 work says it solves it");
  await expect(dock(page).getByRole("region", { name: "Later work" }).getByRole("heading", { name: /^Say they solve it/ })).toBeVisible();
  expect(await serious(page)).toEqual([]);

  // Its words lead to the page of the work.
  await expect(dock(page).getByRole("region", { name: "Stated by" }).getByRole("link")).toHaveAttribute("href", /#\/reader\?ref=.*page=1/);

  await dock(page).getByRole("button", { name: "Problem options" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No open problems yet" })).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test("problems are filtered by the theme of the works that state them, and a solution leads to what it leaves open", async ({ page, app }) => {
  await seedProblems(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await openProblems(page);
  const theme = page.getByRole("combobox", { name: "Theme" });
  await theme.selectOption({ label: "Scarf repair" });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("P-003");
  await theme.selectOption({ label: "Fatigue of bonded joints" });
  await page.getByRole("searchbox", { name: "Filter problems" }).fill("P-001");
  await selectProblem(page, "P-001");
  // The work that solves it states another one, which these filters do not show: following it clears them.
  const solved = dock(page).getByRole("region", { name: "Later work" });
  await expect(solved).toContainText("Leaves open");
  await solved.getByRole("link", { name: "P-003" }).click();
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText("P-003");
  await expect(rows(page)).toHaveCount(3);
  await expect(theme).toHaveValue("");
  expect(await serious(page)).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("two problems that are one are merged and separated; what the agent says of them the person decides", async ({ page, app }) => {
  await seedProblems(app);
  await proposeSame(app, "P-003", "P-001");
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/ledger");
  await openProblems(page);
  const statement = dock(page).getByRole("region", { name: "Statement" });
  const twin = dock(page).getByRole("region", { name: "Same problem" });
  const also = dock(page).getByRole("region", { name: "Also said as" });
  await expect(rows(page).nth(0)).toContainText("Same as P-003?");
  await expect(rows(page).nth(2)).toContainText("Same as P-001?");
  await selectProblem(page, "P-001");
  await expect(twin).toContainText("What the humidity of service does to the fatigue threshold");
  await expect(twin).toContainText("a model that answers one answers the other");
  expect(await serious(page)).toEqual([]);
  await twin.getByRole("button", { name: "Discard" }).click();
  await expect(twin).toBeHidden();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByRole("table", { name: "Open problems" })).not.toContainText("Same as");

  // The person says it of another two: nothing is chosen for them.
  await dock(page).getByRole("button", { name: "Problem options" }).click();
  await page.getByRole("menuitem", { name: "Same problem as…" }).click();
  const ask = dialog(page, "P-001 is the same problem as…");
  await expect(ask.getByRole("radio")).toHaveCount(2);
  await ask.getByRole("button", { name: "Merge" }).click();
  await expect(ask.getByRole("radio").first()).toBeFocused();
  await ask.getByRole("radio", { name: /mode I hold/ }).check();
  expect(await serious(page)).toEqual([]);
  await ask.getByRole("button", { name: "Merge" }).click();
  await expect(ask).toBeHidden();
  // Who did not merge them looks for the one that left: its number is on the row, and its words find it.
  await expect(rows(page).nth(0)).toContainText("Also P-002");
  await page.getByRole("searchbox", { name: "Filter problems" }).fill("mode I hold");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("P-001");
  await page.getByRole("searchbox", { name: "Filter problems" }).fill("");
  await expect(rows(page)).toHaveCount(2);
  await expect(statement).toContainText("How the thickness of the bond line");
  await expect(also).toContainText("P-002");
  // The work proposed for the one that was merged is decided here.
  const later = dock(page).getByRole("region", { name: "Later work" });
  await expect(later.getByRole("heading", { name: /^Work on it/ })).toContainText("1");
  await later.getByRole("button", { name: "Keep" }).click();
  await expect(later.getByRole("heading", { name: /^Work on it/ })).toContainText("2");
  await also.getByRole("button", { name: "Separate" }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(also).toBeHidden();
  await expect(rows(page).nth(1)).toContainText("2 works try");
  expect(seen.errors).toEqual([]);
});

test.describe("with an agent", () => {
  test.use({ agent: { each: ["ends soon"] } });

  test("what the agent proposes waits apart until the person keeps it or discards it", async ({ page, app }) => {
    await seedProblems(app);
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/ledger");
    // Looked for by its number, it is found in the list that it is in.
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").last().fill("P-004");
    await page.getByRole("option", { name: /Open problem/ }).first().click();
    await expect(rows(page)).toHaveCount(3);
    await expect(dock(page).getByRole("region", { name: "Proposal" })).toBeVisible();
    await openProblems(page, "Proposed by the agent");
    await expect(rows(page)).toHaveCount(3);
    await selectProblem(page, "P-004");
    expect(await serious(page)).toEqual([]);
    await dock(page).getByRole("region", { name: "Proposal" }).getByRole("button", { name: "Keep" }).click();
    await expect(rows(page)).toHaveCount(2);
    await selectProblem(page, "P-005");
    await dock(page).getByRole("region", { name: "Proposal" }).getByRole("button", { name: "Discard" }).click();
    await expect(rows(page)).toHaveCount(1);
    await openProblems(page);
    await expect(rows(page)).toHaveCount(4);

    // A work proposed for a kept problem is not counted until it is kept.
    await selectProblem(page, "P-002");
    const later = dock(page).getByRole("region", { name: "Later work" });
    await expect(later.getByRole("heading", { name: /^Work on it/ })).toContainText("1");
    await later.getByRole("button", { name: "Keep" }).click();
    await expect(later.getByRole("heading", { name: /^Work on it/ })).toContainText("2");
    await expect(rows(page).nth(1)).toContainText("2 works try");

    // Asking the agent: the page says it reads, and does not ask twice.
    await page.getByRole("button", { name: "Look in my library…" }).click();
    const look = dialog(page, "Look for open problems");
    await expect(look).toContainText(/\d+ of \d+ works/);
    expect(await serious(page)).toEqual([]);
    await look.getByRole("button", { name: "Look", exact: true }).click();
    await expect(look).toBeHidden();
    await expect(page.getByRole("main").getByRole("status").filter({ hasText: "The agent is reading your library" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Look in my library…" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Look in my library…" })).toBeVisible({ timeout: 15_000 });
    expect(seen.errors).toEqual([]);
  });
});

test("a theme says how many open problems its references state, and leads to them", async ({ page, app }) => {
  await seedProblems(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/taxonomy");
  const themes = page.getByRole("table", { name: "Themes and their references" });
  const scarf = themes.getByRole("row", { name: /Scarf repair/ });
  await expect(scarf.getByRole("cell").nth(3)).toHaveText("1");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("menuitemcheckbox", { name: "With open problems" }).click();
  await page.keyboard.press("Escape");
  await expect(themes.locator("tbody tr").first()).toBeVisible();
  await scarf.click();
  await dock(page).getByRole("link", { name: "1 open problem" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("P-003");
  await expect(page.getByRole("combobox", { name: "Theme" })).toHaveValue(/:/);
  expect(await serious(page)).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("each thing the agent proposes of the problems has its row in For you, and a problem is found from any place", async ({ page, app }) => {
  await seedProblems(app);
  await proposeSame(app, "P-003", "P-001");
  await openApp(page, app, "#/library");
  await page.getByRole("button", { name: /^For you/ }).click();
  const items = page.getByRole("dialog", { name: /^For you/ }).getByRole("listitem");
  // Said of the two, it is one thing to decide, and it leads to one of them.
  await items.filter({ hasText: "1 open problem may be another one" }).getByRole("link").click();
  await expect(dock(page).getByRole("region", { name: "Same problem" })).toBeVisible();

  await openApp(page, app, "#/library");
  await page.keyboard.press("Control+k");
  const box = page.getByRole("dialog", { name: "Search and commands" });
  await box.getByRole("combobox").fill("humidity threshold");
  await expect(box.getByRole("option").filter({ hasText: "problem-links" })).toHaveCount(0);
  await box.getByRole("option").filter({ hasText: "Open problem" }).click();
  await expect(dock(page).getByRole("region", { name: "Statement" })).toContainText("P-003");
  await openApp(page, app, "#/library");
  await page.keyboard.press("Control+k");
  await box.getByRole("combobox").fill("unsolved");
  await box.getByRole("option", { name: /^Open problems/ }).click();
  await expect(rows(page)).toHaveCount(3);
});

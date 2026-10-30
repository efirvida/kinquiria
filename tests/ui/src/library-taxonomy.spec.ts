import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openApp, test, type LibraryApp } from "./library-app.ts";

const regions = (page: Page) => ({
  side: page.getByRole("complementary", { name: "Library side panel", exact: true }),
  main: page.getByRole("main", { name: "Taxonomy", exact: true }),
  dock: page.getByRole("complementary", { name: "Dock", exact: true }),
  status: page.getByRole("contentinfo", { name: "Status bar", exact: true }),
});
const row = (page: Page, name: string | RegExp) => regions(page).main.getByRole("table", { name: /^Sources by theme/ }).getByRole("row", { name });

async function seedSources(app: LibraryApp): Promise<void> {
  const keywords = ["variable amplitude", "variable amplitude, ageing", "variable amplitude, constant amplitude", "ageing"];
  const bibtex = keywords.map((words, index) =>
    `@article{flow-${index + 1},\n  title={Taxonomy flow source ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/taxonomy-flow.${index + 1}},\n  keywords={${words}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "taxonomy-flow.bib"), bibtex);
  await app.call("library.importFile", { path: "taxonomy-flow.bib", libraryId: "thesis" });
}

const save = (app: LibraryApp, theme: object, note?: string) => app.call("taxonomy.theme.save", { theme, ...(note === undefined ? {} : { note }) });

test("Taxonomy: a version, proposed assignments, a person's confirmation, a new version and the reassessment it causes", async ({ page, app }) => {
  await seedSources(app);
  await save(app, { label: "Loading and spectra", definition: "How the load history is described." });
  await save(app, { label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });

  await openApp(page, app, "#/library/taxonomy");
  const { side, main, dock, status } = regions(page);
  await expect(main.getByRole("tab", { name: /^Taxonomy · / })).toHaveAttribute("aria-selected", "true");
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("2");
  await expect(main.getByRole("tree", { name: "Themes of v2" }).getByRole("treeitem")).toHaveCount(2);
  await expect(main.getByRole("tree", { name: "Reserved routes" }).getByRole("treeitem")).toHaveText([/none/, /other/, /unclear/]);
  await expect(side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Taxonomy/ }).locator(".badge-count")).toHaveText("v2");
  await expect(status.getByRole("button", { name: "Taxonomy v2 · 2 themes" })).toBeVisible();

  // The view proposes on opening (the mockup draws no Run control): two sources match, one is excluded, one is unrelated.
  const variable = row(page, /^Variable amplitude/);
  await expect(variable.locator(".n-proposed")).toHaveText("2");
  await expect(variable.locator(".n-confirmed")).toHaveText("0");
  await expect(main.getByRole("complementary", { name: "Reassessment" })).toHaveCount(0);
  await expect(main.getByText("Mode: all.", { exact: false })).toBeVisible();

  // Only a person confirms: nothing on the screen did.
  const { assignments } = await app.call("taxonomy.theme.assignments", { themeId: "loading-and-spectra.variable-amplitude" }) as { assignments: { sourceRef: string; state: string }[] };
  expect(assignments.map((a) => a.state)).toEqual(["proposed", "proposed"]);
  await app.call("taxonomy.assign.confirm", { sourceRef: assignments[0]!.sourceRef, themeId: "loading-and-spectra.variable-amplitude" });
  await expect(variable.locator(".n-confirmed")).toHaveText("1");
  await expect(variable.locator(".n-proposed")).toHaveText("1");
  await expect(main.getByText(/1 confirmed in at least one theme/)).toBeVisible();

  // A person approves a new version: what was made under v2 now needs reassessment, and nothing was edited.
  await save(app, { label: "Environment and ageing", definition: "Ageing of the adhesive.", includes: ["ageing"] }, "Adds ageing");
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("3");
  const banner = main.getByRole("complementary", { name: "Reassessment" });
  await expect(banner).toContainText("2 assignments were made under v2 and need reassessment.");
  await expect(variable.locator(".n-unstable")).toHaveText("2");
  await expect(variable.locator(".n-confirmed")).toHaveText("0");
  await expect(status.getByRole("button", { name: "2 need reassessment" })).toBeVisible();
  await expect(side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Taxonomy/ }).locator(".badge-count")).toHaveText("v3");

  // Opening the view again runs the rules under v3: the proposals that still match move to v3; a person's confirmation does not.
  await page.reload();
  await expect(main.getByRole("table", { name: "Sources by theme in v3" })).toBeVisible();
  await expect(banner).toContainText("1 assignment was made under v2 and needs reassessment.");
  await expect(variable.locator(".n-unstable")).toHaveText("1");
  await expect(variable.locator(".n-proposed")).toHaveText("1");
  await expect(variable.locator(".n-confirmed")).toHaveText("0");

  // The old version is still there, as it was approved.
  await main.getByLabel("Taxonomy version").selectOption("2");
  await expect(main.getByRole("tree", { name: "Themes of v2" }).getByRole("treeitem")).toHaveCount(2);
  await main.getByLabel("Taxonomy version").selectOption("3");

  // Review them goes to the theme that needs it; the dock says what is unstable and since when.
  await banner.getByRole("button", { name: "Review them" }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "Variable amplitude" })).toBeVisible();
  await expect(dock.getByRole("region", { name: "Assignments in this theme" })).toContainText("0 confirmed · 1 proposed · 1 unstable");
  await expect(dock.getByRole("region", { name: "Assignments in this theme" })).toContainText("1 was made under v2 and needs reassessment against the v3 definition.");
  await expect(dock.getByRole("region", { name: /^Version history/ })).toContainText("v2");

  // The person confirms it again under v3: the banner goes and the count is current.
  const again = await app.call("taxonomy.theme.assignments", { themeId: "loading-and-spectra.variable-amplitude" }) as { assignments: { sourceRef: string; state: string }[] };
  await app.call("taxonomy.assign.confirm", { sourceRef: again.assignments.find((a) => a.state === "unstable")!.sourceRef, themeId: "loading-and-spectra.variable-amplitude" });
  await expect(banner).toHaveCount(0);
  await expect(variable.locator(".n-confirmed")).toHaveText("1");

  // Confirmed only keeps the model's proposals out; the table says so.
  await main.getByRole("button", { name: "Confirmed only" }).click();
  await expect(main.getByRole("table", { name: /^Sources by theme/ })).toHaveAttribute("data-mode", "confirmed");
  await expect(main.getByText("Mode: confirmed only.", { exact: false })).toBeVisible();

  // Every denominator is given, and the theme controls are live.
  await expect(main.getByText(/sources · 1 confirmed in at least one theme/)).toBeVisible();
  await expect(main.getByText(/so theme rows add up to more than the sources/)).toBeVisible();
  await expect(main.getByRole("button", { name: "New theme" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(dock.getByRole("button", { name: /^Edit \(creates v4\)/ })).not.toHaveAttribute("aria-disabled", "true");

  // Reserved routes cannot be removed or defined by a person.
  await expect(app.call("taxonomy.theme.save", { theme: { id: "other", label: "Other", definition: "x" } })).rejects.toThrow();

  // Reload keeps all of it: the file is the state.
  await page.reload();
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("3");
  await expect(variable.locator(".n-confirmed")).toHaveText("1");
});

test("Taxonomy: confirm and override sources of a theme, edit it (v+1), create a theme, validation, reload", async ({ page, app }) => {
  await seedSources(app);
  await save(app, { label: "Loading and spectra", definition: "How the load history is described." });
  await save(app, { label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });
  await save(app, { label: "Environment and ageing", definition: "Ageing of the adhesive.", includes: ["ageing"] });

  await openApp(page, app, "#/library/taxonomy");
  const { main, dock } = regions(page);
  const tree = main.getByRole("tree", { name: /^Themes of v/ });
  const list = dock.getByRole("list", { name: "Sources in this theme" });
  const table = (name: string | RegExp) => row(page, name);
  await tree.getByRole("treeitem", { name: /^Variable amplitude/ }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "Variable amplitude" })).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByText("Proposed", { exact: true })).toHaveCount(2);
  await expect(list.getByText("Researcher 2024 · proposed by rule").first()).toBeVisible();

  // Confirm: the row becomes Confirmed and loses its Confirm button; the counts follow.
  const first = list.getByRole("listitem").first();
  const title = await first.locator(".as-title").textContent();
  await first.getByRole("button", { name: "Confirm" }).click();
  const confirmed = list.getByRole("listitem").filter({ hasText: title ?? "" });
  await expect(confirmed.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(confirmed.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  await expect(dock.getByRole("region", { name: "Assignments in this theme" })).toContainText("1 confirmed · 1 proposed · 0 unstable");
  await expect(table(/^Variable amplitude/).locator(".n-confirmed")).toHaveText("1");

  // Override: Move to theme opens inline; the source leaves this theme for the chosen one.
  const other = list.getByRole("listitem").filter({ has: page.getByText("Proposed", { exact: true }) });
  const moved = await other.locator(".as-title").textContent();
  await expect(other.getByRole("combobox", { name: "Move to theme" })).toBeHidden();
  await other.getByRole("button", { name: "Override" }).click();
  await expect(other.getByRole("button", { name: "Override" })).toHaveAttribute("aria-expanded", "true");
  const choices = other.getByRole("combobox", { name: "Move to theme" });
  await expect(choices.locator("option")).toHaveText(["Loading and spectra", "Environment and ageing", "none", "other", "unclear"]);
  await choices.selectOption({ label: "Environment and ageing" });
  await other.getByRole("button", { name: "Move here" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(table(/^Variable amplitude/).locator(".n-proposed")).toHaveText("0");
  await expect(table(/^Environment and ageing/).locator(".n-confirmed")).toHaveText("1");
  await tree.getByRole("treeitem", { name: /^Environment and ageing/ }).click();
  await expect(dock.getByRole("list", { name: "Sources in this theme" }).getByText(moved ?? "")).toBeVisible();
  await tree.getByRole("treeitem", { name: /^Variable amplitude/ }).click();

  // A reserved route is a place to move to as well.
  await list.getByRole("button", { name: "Override" }).click();
  await list.getByRole("combobox", { name: "Move to theme" }).selectOption("unclear");
  await list.getByRole("button", { name: "Move here" }).click();
  // Override is a move: the confirmed source leaves this theme and is confirmed under the route only.
  await expect(list.getByRole("listitem")).toHaveCount(0);
  await expect(table(/^Variable amplitude/).locator(".n-confirmed")).toHaveText("0");
  await expect(main.getByRole("table", { name: /^Sources by theme/ }).locator("tr.is-reserved", { hasText: "unclear" }).locator(".n-confirmed")).toHaveText("1");

  // Edit: validation first, then save creates v4 and the view shows it.
  await dock.getByRole("button", { name: /^Edit \(creates v4\)/ }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "Edit Variable amplitude" })).toBeVisible();
  await expect(dock.getByLabel("Parent theme")).toHaveValue("loading-and-spectra");
  await dock.getByLabel("Theme name").fill("  ");
  await dock.getByRole("button", { name: "Save as v4" }).click();
  await expect(dock.getByRole("alert")).toHaveText("A theme needs a name.");
  await dock.getByLabel("Theme name").fill("environment AND ageing");
  await dock.getByLabel("Parent theme").selectOption("");
  await dock.getByRole("button", { name: "Save as v4" }).click();
  await expect(dock.getByRole("alert")).toContainText("already a theme named “Environment and ageing”");
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("3");
  await dock.getByLabel("Theme name").fill("Variable amplitude loading");
  await dock.getByLabel("Includes").fill("Variable  Amplitude\n\nrainflow counting\nvariable-amplitude\n");
  await dock.getByRole("button", { name: "Save as v4" }).click();
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("4");
  await expect(main.getByLabel("Taxonomy version").locator("option:checked")).toHaveText("v4 · current");
  await expect(dock.getByRole("heading", { level: 2, name: "Variable amplitude loading" })).toBeVisible();
  await expect(dock.getByRole("region", { name: /^Includes/ })).toContainText("variable amplitude");
  await expect(dock.getByRole("region", { name: /^Includes/ }).locator(".count").first()).toHaveText("2");
  await expect(main.getByRole("complementary", { name: "Reassessment" })).toContainText("were made under v3 and need reassessment.");
  await expect(main.getByRole("tree", { name: "Themes of v4" })).toBeVisible();

  // Cancel throws the draft away.
  await dock.getByRole("button", { name: /^Edit \(creates v5\)/ }).click();
  await dock.getByLabel("Theme name").fill("Discarded");
  await dock.getByRole("button", { name: "Cancel" }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "Variable amplitude loading" })).toBeVisible();
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("4");

  // New theme: empty fields, a parent from the real themes (not a reserved route), saved as v5.
  await main.getByRole("button", { name: "New theme" }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "New theme" })).toBeVisible();
  await expect(dock.getByLabel("Theme name")).toHaveValue("");
  await expect(dock.getByLabel("Parent theme").locator("option")).toHaveText(["None (top level)", "Loading and spectra", "Variable amplitude loading", "Environment and ageing"]);
  await dock.getByRole("button", { name: "Save as v5" }).click();
  await expect(dock.getByRole("alert")).toHaveText("A theme needs a name.");
  await dock.getByLabel("Theme name").fill("Joints");
  await dock.getByLabel("Parent theme").selectOption({ label: "Loading and spectra" });
  await dock.getByLabel("Definition").fill("Bonded joints.");
  await dock.getByRole("button", { name: "Save as v5" }).click();
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("5");
  await expect(dock.getByRole("heading", { level: 2, name: "Joints" })).toBeVisible();
  await expect(main.getByRole("tree", { name: "Themes of v5" }).getByRole("treeitem", { name: /^Joints/ })).toHaveAttribute("aria-level", "2");

  // Reload keeps all of it.
  await page.reload();
  await expect(main.getByLabel("Taxonomy version")).toHaveValue("5");
  await expect(main.getByRole("tree", { name: "Themes of v5" }).getByRole("treeitem", { name: /^Joints/ })).toBeVisible();
  await expect(table(/^Environment and ageing/).locator(".n-unstable")).toHaveText("1");
});

import { importBibliography } from "./bibliography-seed.ts";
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
// A parent's row also names its twisty ("Fold <theme>"), so a theme row is found by its text, not by the start of its name.
const row = (page: Page, name: string | RegExp) => regions(page).main.getByRole("table", { name: "Themes and their sources" }).locator("tr[data-theme-label]").filter({ hasText: name });

async function seedSources(app: LibraryApp): Promise<void> {
  const keywords = ["variable amplitude", "variable amplitude, ageing", "variable amplitude, constant amplitude", "ageing"];
  const bibtex = keywords.map((words, index) =>
    `@article{flow-${index + 1},\n  title={Taxonomy flow source ${index + 1}},\n  author={Researcher, Example},\n  year={2024},\n  doi={10.5555/taxonomy-flow.${index + 1}},\n  keywords={${words}}\n}`).join("\n\n");
  await writeFile(join(app.fixture.projectDir, "taxonomy-flow.bib"), bibtex);
  await importBibliography(app, "taxonomy-flow.bib", "thesis");
}

const save = (app: LibraryApp, theme: object, note?: string) => app.call("taxonomy.theme.save", { theme, ...(note === undefined ? {} : { note }) });

test("Taxonomy: themes, proposed assignments, a person's confirmation, and a definition change that marks nothing (ADR-0040)", async ({ page, app }) => {
  await seedSources(app);
  await save(app, { label: "Loading and spectra", definition: "How the load history is described." });
  await save(app, { label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });

  await openApp(page, app, "#/library/taxonomy");
  const { side, main, dock, status } = regions(page);
  await expect(main.getByRole("tab", { name: /^Taxonomy · / })).toHaveAttribute("aria-selected", "true");
  await expect(main.getByLabel("Taxonomy version")).toHaveCount(0);
  await expect(main.getByRole("table", { name: "Themes and their sources" }).locator("tr[data-theme-label]")).toHaveCount(2);
  await expect(main.locator("tr.is-reserved")).toHaveText([/none/, /other/, /unclear/]);
  await expect(side.getByRole("navigation", { name: "Vocabulary", exact: true }).getByRole("link", { name: /Taxonomy/ }).locator(".badge-count")).toHaveAttribute("title", "2 themes");
  await expect(status.getByRole("button", { name: "Taxonomy · 2 themes" })).toBeVisible();

  // The view proposes on opening (the mockup draws no Run control): two sources match, one is excluded, one is unrelated.
  const variable = row(page, /^Variable amplitude/);
  await expect(variable.locator(".n-proposed")).toHaveText("2");
  await expect(variable.locator(".n-confirmed")).toHaveText("0");
  await expect(main.getByText("Mode: all.", { exact: false })).toBeVisible();

  // Only a person confirms: nothing on the screen did.
  const { assignments } = await app.call("taxonomy.theme.assignments", { themeId: "loading-and-spectra.variable-amplitude" }) as { assignments: { sourceRef: string; state: string }[] };
  expect(assignments.map((a) => a.state)).toEqual(["proposed", "proposed"]);
  await app.call("taxonomy.assign.confirm", { sourceRef: assignments[0]!.sourceRef, themeId: "loading-and-spectra.variable-amplitude" });
  await expect(variable.locator(".n-confirmed")).toHaveText("1");
  await expect(variable.locator(".n-proposed")).toHaveText("1");
  await expect(main.getByText(/1 confirmed in at least one theme/)).toBeVisible();

  // A new theme is just a theme: nothing already confirmed is marked, no banner asks for anything.
  await save(app, { label: "Environment and ageing", definition: "Ageing of the adhesive.", includes: ["ageing"] }, "Adds ageing");
  await expect(main.getByRole("table", { name: "Themes and their sources" }).locator("tr[data-theme-label]")).toHaveCount(3);
  await expect(main.getByRole("complementary", { name: "Reassessment" })).toHaveCount(0);
  await expect(variable.locator(".n-confirmed")).toHaveText("1");
  await expect(status.getByRole("button", { name: "Taxonomy · 3 themes" })).toBeVisible();

  // Changing a definition leaves its assignments as they are.
  await save(app, { id: "loading-and-spectra.variable-amplitude", label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude or mean changes.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });
  await page.reload();
  await expect(variable.locator(".n-confirmed")).toHaveText("1");
  await expect(variable.locator(".n-proposed")).toHaveText("1");

  // The dock lists the theme's history, newest first.
  await variable.click();
  await expect(dock.getByRole("region", { name: "Articles in this theme" })).toContainText("1 confirmed · 1 proposed");
  await expect(dock.getByRole("region", { name: /^History/ })).toContainText("Definition changed");

  // Confirmed only keeps the model's proposals out; the table says so.
  await main.getByRole("button", { name: "Confirmed only" }).click();
  await expect(main.getByRole("table", { name: "Themes and their sources" })).toHaveAttribute("data-mode", "confirmed");
  await expect(main.getByText("Mode: confirmed only.", { exact: false })).toBeVisible();

  // Every denominator is given, and the theme controls are live.
  await expect(main.getByText(/sources · 1 confirmed in at least one theme/)).toBeVisible();
  await expect(main.getByText(/so theme rows add up to more than the sources/)).toBeVisible();
  await expect(main.getByRole("button", { name: "New theme" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(dock.getByRole("button", { name: "Edit", exact: true })).not.toHaveAttribute("aria-disabled", "true");

  // Reserved routes cannot be removed or defined by a person.
  await expect(app.call("taxonomy.theme.save", { theme: { id: "other", label: "Other", definition: "x" } })).rejects.toThrow();

  // Reload keeps all of it: the file is the state.
  await page.reload();
  await expect(variable.locator(".n-confirmed")).toHaveText("1");
});

test("Taxonomy: confirm and override sources of a theme, edit it, create a theme, validation, reload", async ({ page, app }) => {
  await seedSources(app);
  await save(app, { label: "Loading and spectra", definition: "How the load history is described." });
  await save(app, { label: "Variable amplitude", parentId: "loading-and-spectra", definition: "Amplitude changes during the test.", includes: ["variable amplitude"], excludes: ["constant amplitude"] });
  await save(app, { label: "Environment and ageing", definition: "Ageing of the adhesive.", includes: ["ageing"] });

  await openApp(page, app, "#/library/taxonomy");
  const { main, dock } = regions(page);
  const list = dock.getByRole("list", { name: "Articles in this theme" });
  const table = (name: string | RegExp) => row(page, name);
  await table(/^Variable amplitude/).click();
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
  await expect(dock.getByRole("region", { name: "Articles in this theme" })).toContainText("1 confirmed · 1 proposed");
  await expect(table(/^Variable amplitude/).locator(".n-confirmed")).toHaveText("1");

  // Move to…: Move to theme opens inline; the source leaves this theme for the chosen one.
  const other = list.getByRole("listitem").filter({ has: page.getByText("Proposed", { exact: true }) });
  const moved = await other.locator(".as-title").textContent();
  await expect(other.getByRole("combobox", { name: "Move to theme" })).toBeHidden();
  await other.getByRole("button", { name: "Move to…" }).click();
  await expect(other.getByRole("button", { name: "Move to…" })).toHaveAttribute("aria-expanded", "true");
  const choices = other.getByRole("combobox", { name: "Move to theme" });
  await expect(choices.locator("option")).toHaveText(["Loading and spectra", "Environment and ageing", "none", "other", "unclear"]);
  await choices.selectOption({ label: "Environment and ageing" });
  await other.getByRole("button", { name: "Move", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(table(/^Variable amplitude/).locator(".n-proposed")).toHaveText("0");
  await expect(table(/^Environment and ageing/).locator(".n-confirmed")).toHaveText("1");
  await table(/^Environment and ageing/).click();
  await expect(dock.getByRole("list", { name: "Articles in this theme" }).getByText(moved ?? "")).toBeVisible();
  await table(/^Variable amplitude/).click();

  // A reserved route is a place to move to as well.
  await list.getByRole("button", { name: "Move to…" }).click();
  await list.getByRole("combobox", { name: "Move to theme" }).selectOption("unclear");
  await list.getByRole("button", { name: "Move", exact: true }).click();
  // Move to… is a move: the confirmed source leaves this theme and is confirmed under the route only.
  await expect(list.getByRole("listitem")).toHaveCount(0);
  await expect(table(/^Variable amplitude/).locator(".n-confirmed")).toHaveText("0");
  await expect(main.getByRole("table", { name: "Themes and their sources" }).locator("tr.is-reserved", { hasText: "unclear" }).locator(".n-confirmed")).toHaveText("1");

  // Edit opens the three-column dialog: validation first, then Save and the view shows it.
  await dock.getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit Variable amplitude" });
  await expect(editor.getByLabel("Parent theme")).toHaveValue("loading-and-spectra");
  await expect(editor.getByRole("group", { name: "Picked: Includes" })).toContainText("variable amplitude");
  await editor.getByLabel("Theme name").fill("  ");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor.getByRole("alert")).toHaveText("A theme needs a name.");
  await editor.getByLabel("Theme name").fill("environment AND ageing");
  await editor.getByLabel("Parent theme").selectOption("");
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("already a theme named “Environment and ageing”");
  await editor.getByLabel("Theme name").fill("Variable amplitude loading");
  await editor.getByRole("group", { name: "Includes", exact: true }).getByLabel("ageing").check();
  await editor.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "Variable amplitude loading" })).toBeVisible();
  // Its sources were all moved away above, so the dock explains why it is empty and hides Includes, as taxonomy.html does
  // for an empty theme (`th-empty`); Edit shows that the saved theme includes both keywords.
  await expect(dock.getByRole("region", { name: "No sources yet", exact: true })).toBeVisible();
  await dock.getByRole("button", { name: "Edit", exact: true }).click();
  const saved = page.getByRole("dialog", { name: "Edit Variable amplitude loading" });
  const picked = saved.getByRole("group", { name: "Picked: Includes" });
  await expect(picked).toContainText("variable amplitude");
  await expect(picked).toContainText("ageing");
  await expect(picked.getByRole("button")).toHaveCount(2);
  await saved.getByRole("button", { name: "Cancel" }).click();
  await expect(main.getByRole("complementary", { name: "Reassessment" })).toHaveCount(0);

  // Cancel throws the draft away.
  await dock.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("dialog", { name: "Edit Variable amplitude loading" }).getByLabel("Theme name").fill("Discarded");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(dock.getByRole("heading", { level: 2, name: "Variable amplitude loading" })).toBeVisible();

  // New theme: empty fields, a parent from the real themes (not a reserved route).
  await main.getByRole("button", { name: "New theme" }).click();
  const creating = page.getByRole("dialog", { name: "New theme" });
  await expect(creating.getByLabel("Theme name")).toHaveValue("");
  await expect(creating.getByLabel("Parent theme").locator("option")).toHaveText(["None (top level)", "Loading and spectra", "Variable amplitude loading", "Environment and ageing"]);
  await creating.getByRole("button", { name: "Save", exact: true }).click();
  await expect(creating.getByRole("alert")).toHaveText("A theme needs a name.");
  await creating.getByLabel("Theme name").fill("Joints");
  await creating.getByLabel("Parent theme").selectOption({ label: "Loading and spectra" });
  await creating.getByLabel("Definition").fill("Bonded joints.");
  await creating.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dock.getByRole("heading", { level: 2, name: "Joints" })).toBeVisible();
  await expect(table(/^Joints/)).toHaveAttribute("data-level", "1");

  // Reload keeps all of it.
  await page.reload();
  await expect(table(/^Joints/)).toBeVisible();
  await expect(table(/^Environment and ageing/)).toBeVisible();
});

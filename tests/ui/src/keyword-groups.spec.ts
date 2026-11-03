import { importBibliography } from "./bibliography-seed.ts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
import { IEA_TURBINE, IEA_WIND_TURBINE, seedIeaGroups } from "./keyword-parity.ts";

/** "New" is one primary button with a menu of the two things to make. */
const openNew = async (page: Page, item: string) => {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
const editor = (page: Page, title: string) => page.getByRole("dialog", { name: title, exact: true });
const pick = (dialog: ReturnType<typeof editor>, form: RegExp) => dialog.getByRole("group", { name: /^Keywords in/ }).getByRole("checkbox", { name: form });
const titled = (page: Page, name: string | RegExp) => page.getByRole("table", { name: /^Keywords in/ }).locator("tbody tr:not(.is-child) .cell-title").filter({ hasText: name });

test("FEM collapse, the preferred term editor, cancellation, reopen and membership extension", async ({ page, app }) => {
  const words = ["finite element method", "FEM", "metodo de elementos finitos", "finite-element method", "structural analysis"];
  await writeFile(join(app.fixture.projectDir, "fem-groups.bib"), words.map((word, i) =>
    `@article{fem-group-${i}, title={FEM source ${i}}, author={Researcher, Example}, year={2024}, doi={10.5555/fem-group.${i}}, keywords={${word}}}`).join("\n"));
  await importBibliography(app, "fem-groups.bib", "thesis");
  await openApp(page, app, "#/library/keywords");
  const table = page.getByRole("table", { name: /^Keywords in/ });
  await expect(table.getByRole("columnheader")).toHaveText(["Keyword", "Documents", "Provenance", "Project"]);
  // The disabled Expansion control is gone: variants are shown by a switch, off by default.
  await expect(page.getByRole("group", { name: "Query expansion", exact: true })).toHaveCount(0);
  const variants = page.getByRole("switch", { name: "Show variants", exact: true });
  await expect(variants).toHaveAttribute("aria-checked", "false");

  const baseline = await app.call("vocabulary.concepts.list", {});
  await openNew(page, "New preferred term…");
  let dialog = editor(page, "New preferred term");
  await expect(dialog.getByRole("textbox", { name: "Preferred term", exact: true })).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Save preferred term", exact: true })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Preferred term", exact: true }).fill("Cancelled");
  await expect(dialog.getByRole("alert")).toHaveText("A preferred term needs at least two variants.");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await app.call("vocabulary.concepts.list", {})).toEqual(baseline);

  // Variants are picked from the keywords that exist, with a filter; nothing is typed.
  await openNew(page, "New preferred term…");
  dialog = editor(page, "New preferred term");
  await dialog.getByRole("textbox", { name: "Preferred term", exact: true }).fill("FEM");
  await dialog.getByRole("searchbox", { name: /^Filter Keywords in/ }).fill("structural");
  await expect(dialog.getByRole("group", { name: /^Keywords in/ }).getByRole("checkbox")).toHaveCount(1);
  await dialog.getByRole("searchbox", { name: /^Filter Keywords in/ }).fill("");
  for (const form of [/^fem\b/i, /^finite element method\b/i, /^metodo de elementos finitos\b/i]) await pick(dialog, form).check();
  await expect(dialog.getByRole("group", { name: /^Picked: Keywords in/ }).getByRole("button")).toHaveCount(3);
  await dialog.getByRole("button", { name: "Save preferred term", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const fem = table.locator("tbody tr").filter({ has: page.locator(".cell-title", { hasText: /^FEM$/ }) });
  await expect(fem).toHaveCount(1);
  await expect(fem).toHaveCSS("cursor", "pointer");
  await expect(fem.locator(".cell-meta")).toHaveText("3 variants");
  await expect(fem.locator("td").nth(1)).toHaveText("4");
  await expect(fem.locator("td").nth(2)).toHaveText("4 extracted");
  // Grouped forms are never shown separately by default; they expand with the switch.
  const shown = table.locator("tbody tr:not(.is-child) .cell-title");
  await expect(shown.filter({ hasText: /^FEM$/ })).toHaveCount(1);
  await expect(shown.filter({ hasText: /^(finite element method|metodo de elementos finitos)$/i })).toHaveCount(0);
  await expect(titled(page, /^structural analysis$/i)).toHaveCount(1);
  await variants.click();
  await expect(table.locator("tr.is-child .cell-title")).toHaveText(["FEM", "finite element method", "metodo de elementos finitos"]);
  await variants.click();
  await expect(table.locator("tr.is-child")).toHaveCount(0);
  const saved = await app.call("vocabulary.concepts.list", {}) as { concepts: { id: string; preferredLabel: string; forms: string[] }[] };
  const original = saved.concepts.find((term) => term.preferredLabel === "FEM")!;

  await fem.click();
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("heading", { level: 2, name: "FEM", exact: true })).toBeVisible();
  const documents = dock.getByRole("region", { name: /^Documents/ });
  // Documents are titles only; a title opens the reference in a modal, the same component as the Library dock.
  await expect(documents.getByRole("button")).toHaveCount(4);
  await documents.getByRole("button").first().click();
  const reference = page.getByRole("dialog", { name: /^FEM source/ });
  await expect(reference.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await expect(reference.getByText("Reference", { exact: true })).toBeVisible();
  // Escape does not close a modal (identity.md, Modals): the corner Close button does.
  await page.keyboard.press("Escape");
  await expect(reference).toBeVisible();
  await reference.getByRole("button", { name: "Close", exact: true }).click();
  await expect(reference).toHaveCount(0);

  await dock.getByRole("button", { name: "Edit…", exact: true }).click();
  dialog = editor(page, "Edit preferred term");
  await expect(dialog.getByRole("textbox", { name: "Preferred term", exact: true })).toHaveValue("FEM");
  for (const form of original.forms) await expect(dialog.getByRole("group", { name: /^Picked: Keywords in/ }).getByText(new RegExp(`^${form}$`, "i"))).toBeVisible();
  await pick(dialog, /^structural analysis\b/i).check();
  await dialog.getByRole("textbox", { name: "Preferred term", exact: true }).fill("Finite elements");
  await dialog.getByRole("button", { name: "Save preferred term", exact: true }).click();
  await expect(titled(page, /^Finite elements$/)).toHaveCount(1);
  const extended = await app.call("vocabulary.concepts.list", {}) as typeof saved;
  const updated = extended.concepts.find((term) => term.id === original.id)!;
  expect(updated.preferredLabel).toBe("Finite elements");
  expect(updated.forms).toEqual(expect.arrayContaining([...original.forms, "structural analysis"]));
  await expect(titled(page, /^structural analysis$/i)).toHaveCount(0);
});

test("a taken keyword is listed disabled with its holder, a duplicate keyword is refused as you type, and a new one is written", async ({ page, app }) => {
  await seedIeaGroups(app);
  await app.call("vocabulary.concept.bind", { forms: [IEA_TURBINE, IEA_WIND_TURBINE], preferredLabel: "IEA turbine" });
  await openApp(page, app, "#/library/keywords");
  await openNew(page, "New preferred term…");
  const dialog = editor(page, "New preferred term");
  const taken = pick(dialog, new RegExp(`^${IEA_TURBINE}\\b`, "i"));
  await expect(taken).toBeDisabled();
  await expect(taken.locator("xpath=..")).toContainText("in IEA turbine");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await openNew(page, "New keyword…");
  const keyword = editor(page, "New keyword");
  const name = keyword.getByRole("textbox", { name: "Keyword", exact: true });
  await name.fill("IEA turbine");
  await expect(keyword.locator("#keyword-check")).toHaveText("Already a preferred term: IEA turbine.");
  await name.fill(IEA_TURBINE);
  await expect(keyword.locator("#keyword-check")).toContainText(new RegExp(`Already exists: ${IEA_TURBINE}`, "i"));
  await expect(keyword.locator("#keyword-check")).toContainText("a variant of IEA turbine");
  await name.fill("a keyword nobody wrote");
  await expect(keyword.locator("#keyword-check")).toHaveText("Not in the vocabulary yet.");
  const add = keyword.getByRole("button", { name: "Add keyword", exact: true });
  await expect(add).toBeEnabled();
  await add.click();
  await expect(keyword).toHaveCount(0);

  // A keyword a person wrote is a row of its own, marked as theirs, with no documents until they add it to a reference.
  const written = page.getByRole("table", { name: /^Keywords in/ }).locator("tbody tr").filter({ has: page.locator(".cell-title", { hasText: /^a keyword nobody wrote$/ }) });
  await expect(written).toHaveCount(1);
  await expect(written.locator("td").nth(1)).toHaveText("0");
  await expect(written.locator("td").nth(2)).toHaveText("manual, no documents yet");
  await written.click();
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByText("You wrote this keyword; no source prints it.", { exact: true })).toBeVisible();
  await expect(dock.getByRole("region", { name: /^History/ })).toContainText(/Written by human:/);
  expect(await app.call("keywords.provenance", {})).toMatchObject({ keywords: expect.arrayContaining([expect.objectContaining({ normalForm: "a keyword nobody wrote", manual: 0 })]) });

  // Writing it again is refused as you type.
  await openNew(page, "New keyword…");
  await keyword.getByRole("textbox", { name: "Keyword", exact: true }).fill("A keyword nobody wrote");
  await expect(keyword.locator("#keyword-check")).toContainText("Already exists: a keyword nobody wrote · 0 documents");
  await expect(keyword.getByRole("button", { name: "Add keyword", exact: true })).toBeDisabled();
  await keyword.getByRole("button", { name: "Close", exact: true }).click();
  await expect(keyword).toHaveCount(0);
});

test("selecting keywords and Make a preferred term… opens the same editor and keeps modifiers, keyboard selection and cancellation", async ({ page, app }) => {
  await seedIeaGroups(app);
  await openApp(page, app, "#/library/keywords");
  const rows = page.getByRole("table", { name: /^Keywords in/ }).locator("tbody tr");
  const row = (form: string) => rows.filter({ has: page.locator(".cell-title", { hasText: new RegExp(`^${form}$`, "i") }) });
  await row(IEA_TURBINE).click();
  await row(IEA_WIND_TURBINE).click({ modifiers: ["Control"] });
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("heading", { name: "2 keywords selected", exact: true })).toBeVisible();
  const before = await app.call("vocabulary.concepts.list", {});
  await dock.getByRole("button", { name: "Make a preferred term…", exact: true }).click();
  const dialog = editor(page, "New preferred term");
  await expect(dialog.getByRole("group", { name: /^Picked: Keywords in/ }).getByRole("button")).toHaveCount(2);
  await expect(dialog.getByRole("textbox", { name: "Preferred term", exact: true })).toHaveValue("");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await app.call("vocabulary.concepts.list", {})).toEqual(before);
  await rows.first().click();
  await rows.first().press("ArrowDown");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await rows.nth(1).press("Shift+ArrowDown");
  await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true");
});

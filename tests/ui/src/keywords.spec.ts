import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { bindConcept, loadCatalogState } from "../../../packages/library/dist/index.js";
import { normalizeKeyword } from "../../../packages/library/dist/keywords.js";
import { importBibliography } from "./bibliography-seed.ts";
import { openApp, seedDiscover, test } from "./library-app.ts";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";

const chooseNote = "Choose the ones that matter to this project. Studying, merging and organising them comes later in Vocabulary.";

test("keywords choices import gate, keyboard, persistence and cross-work recognition", async ({ page, app }) => {
  const run = seedDiscover(app, undefined, false, true);
  await openApp(page, app, "#/discover");
  const list = page.locator("#kw-list");
  await expect(list.getByRole("button")).toHaveCount(3);
  for (const chip of await list.getByRole("button").all()) await expect(chip).toBeDisabled();
  await expect(page.locator("#kw-note")).toHaveText("Import the work to choose its keywords for the project.");
  await page.locator("#rs-import").click();
  await expect(list.getByRole("button", { name: "fatigue", exact: true })).toBeEnabled();
  await expect(page.locator("#kw-note")).toHaveText(chooseNote);
  // Tab reaches the native button, then both activation keys toggle aria-pressed.
  await page.locator(".abstract-more").focus();
  await page.keyboard.press("Tab");
  const fatigue = list.getByRole("button", { name: "fatigue", exact: true });
  await expect(fatigue).toBeFocused();
  await page.keyboard.press("Space");
  await expect(fatigue).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await expect(fatigue).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await list.getByRole("button", { name: "C++", exact: true }).click();
  await expect(page.locator("#kw-add")).toHaveText("Add 2 to project keywords");
  await page.locator("#kw-add").click();
  await expect(list.locator("span.chip-selected")).toHaveCount(2);
  await expect(page.locator("#kw-add")).toBeDisabled();
  await expect(page.locator("#kw-add")).toHaveText("Add to project keywords");
  await page.reload();
  await expect(list.locator("span.chip-selected")).toHaveCount(2, { timeout: 20_000 });
  await page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(4).click();
  await expect(list.locator("span.chip-selected")).toHaveCount(2);
  await expect(list.getByText("fatigue", { exact: true })).toHaveAttribute("title", "In the project’s keywords");
  const stored = await app.call("keywords.selection.list", { libraryId: "thesis" }) as { items: { kind: string; id: string; addedBy: string }[] };
  expect(stored.items.map((item) => item.id).sort()).toEqual(["fatigue", normalizeKeyword("C++")].sort());
  expect(stored.items.every((item) => item.kind === "keyword" && item.addedBy === "person")).toBe(true);
  await page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(2).click();
  await expect(page.locator("#kw-note")).toHaveText("The providers gave no keywords for this work.");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  expect(run.keys.length).toBe(9);
});

/** The Keywords of the reference in the dock are a section that opens. */
async function openKeywords(page: Page) {
  await page.getByRole("complementary", { name: "Dock", exact: true }).locator("summary", { hasText: "Keywords" }).click();
}

test("library keywords choices are the project selection and a preferred term does not select its variants", async ({ page, app }) => {
  await writeFile(join(app.fixture.projectDir, "choices.bib"), "@article{choice, title={Project keyword choices}, doi={10.5555/keywordchoices}, abstract={A fixture abstract.}, keywords={fatigue; fatigue-alias; C++; café; models}}\n");
  // S14: the file is read into the inbox; the promotion admits the document, and its source id is what the project keeps.
  const { sourceIds } = await importBibliography(app, "choices.bib", "thesis");
  const labels = loadCatalogState(app.fixture.thesisRoot).state.keywordLabels;
  const fatigue = labels.find((label) => label.label === "fatigue")!;
  const binding = await bindConcept({ root: app.fixture.thesisRoot, preferredLabel: "Fatigue study", labelIds: [fatigue.id, labels.find((label) => label.label === "fatigue-alias")!.id], approvedBy: "human:test", actor: { id: "test" }, ts: "2026-10-25" });
  expect(binding.accepted).toBe(true);
  const recognition = await app.call("keywords.recognise", { labels: [" FATIGUE ", "fatigues", "cafe", "C"] });
  expect(recognition).toEqual({ recognised: [{ label: " FATIGUE ", by: "concept", concept: "Fatigue study" }] });
  await openApp(page, app);
  await page.getByRole("searchbox", { name: "Search your references" }).fill("Project keyword choices");
  await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
  await openKeywords(page);
  const list = page.locator("#kw-list");
  // Binding a preferred term does not put its variants in the project: only a person's choice, or a citation, does.
  await expect(list.locator("span.chip-selected")).toHaveCount(0);
  await expect(list.getByRole("button", { name: "fatigue", exact: true })).toBeEnabled();
  await list.getByRole("button", { name: "C++", exact: true }).click();
  await list.getByRole("button", { name: "café", exact: true }).click();
  await expect(page.locator("#kw-add")).toHaveText("Add 2 to project keywords");
  await page.locator("#kw-add").click();
  await expect(list.locator("span.chip-selected")).toHaveCount(2);
  await page.reload();
  await page.getByRole("searchbox", { name: "Search your references" }).fill("Project keyword choices");
  await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
  await openKeywords(page);
  await expect(list.locator("span.chip-selected")).toHaveCount(2);
  // A change from elsewhere refreshes this mounted picker through keywords.changed.
  await app.call("keywords.selection.add", { items: [{ libraryId: "thesis", kind: "keyword", id: normalizeKeyword("models") }] });
  await expect(list.locator("span.chip-selected")).toHaveCount(3);
  // The older project keywords (keywords.project.add) still count as selected.
  await app.call("keywords.project.add", { labels: [{ label: "fatigue", libraryId: "thesis", sourceId: sourceIds[0] }] });
  await expect(list.locator("span.chip-selected")).toHaveCount(4);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
});

test("keywords visual evidence app and mockup in both themes", async ({ page, app, browser }, info) => {
  const run = seedDiscover(app, undefined, false, true);
  await app.call("discover.import", { keys: [run.keys[3]], libraryId: "thesis" });
  await app.call("keywords.project.add", { labels: [{ label: "fatigue" }] });
  const server = await startServer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light" });
  await guardNetwork(context, server.origin, []);
  const mockup = await context.newPage();
  try {
    await page.addInitScript((theme) => localStorage.setItem("gs-theme", theme), info.project.name);
    await openApp(page, app, "#/discover");
    await mockup.goto(`${server.origin}/mockups/discover.html?theme=${info.project.name}`);
    await expect(page.locator("#kw-list button").first()).toBeDisabled();
    await page.evaluate(() => document.fonts.ready);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("discover-disabled-app.png") });
    await mockup.screenshot({ path: info.outputPath("discover-disabled-mockup.png") });
    await page.getByRole("table", { name: "Search results", exact: true }).getByRole("row").nth(4).click();
    await mockup.locator('tr[data-id="r4"]').click();
    await expect(page.locator("#kw-list button").first()).toBeEnabled();
    await page.screenshot({ path: info.outputPath("discover-library-app.png") });
    await mockup.screenshot({ path: info.outputPath("discover-library-mockup.png") });
    await page.evaluate(() => { location.hash = "#/library"; });
    await page.getByRole("searchbox", { name: "Search your references" }).fill("Rainflow counting");
    await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
    await openKeywords(page);
    await expect(page.locator("#kw-list")).toBeVisible();
    await mockup.goto(`${server.origin}/mockups/library.html?theme=${info.project.name}`);
    await mockup.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("library-app.png") });
    await mockup.screenshot({ path: info.outputPath("library-mockup.png") });
  } finally { await context.close(); await server.close(); }
});

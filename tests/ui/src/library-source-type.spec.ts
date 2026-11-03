import { expect } from "@playwright/test";
import { admitImport, ingestBibtex, loadLibraryState } from "../../../packages/library/dist/index.js";
import { openApp, test } from "./library-app.ts";
import { startServer } from "./server.ts";

test("source type tree filters references and library parents clear only the type", async ({ page, app, browser }, info) => {
  const parsed = ingestBibtex("@article{a,title={Typed mesh journal},doi={10.5555/typed.a}}\n@book{b,title={Typed mesh book},doi={10.5555/typed.b}}\n@article{c,title={Typed waves journal},doi={10.5555/typed.c}}");
  const admitted = await admitImport({ root: app.fixture.thesisRoot, importId: "I-0099", format: "bibtex", adapterVersion: parsed.adapterVersion,
    payloadHash: parsed.payloadHash, entries: parsed.entries.map((entry, i) => ({ ...entry, fields: { ...entry.fields, sourceType: i === 1 ? "book" : i === 2 ? "repository" : "journal" } })),
    state: loadLibraryState(app.fixture.thesisRoot), actor: { id: "test" }, ts: "2026-10-26T00:00:00Z" });
  expect(admitted.accepted).toBe(true);
  await openApp(page, app);
  const tree = page.getByRole("complementary", { name: "Library side panel", exact: true }).getByRole("tree");
  const grid = page.getByRole("grid", { name: /^References in/ });
  await tree.getByRole("treeitem", { name: /^Thesis/ }).click();
  const journal = tree.getByRole("treeitem", { name: "Journal article 14", exact: true });
  const book = tree.getByRole("treeitem", { name: "Book 1", exact: true });
  await expect(journal).toHaveCSS("cursor", "pointer");
  await journal.click();
  await expect(journal).toHaveAttribute("aria-selected", "true");
  await expect(tree.getByRole("treeitem", { selected: true })).toHaveCount(1);
  await expect(grid.getByRole("row")).toHaveCount(15);
  const search = page.getByRole("toolbar", { name: "Library filters" }).getByRole("searchbox");
  await search.fill("mesh");
  await expect(grid.getByRole("row")).toHaveCount(4);
  await book.focus();
  await book.press("Enter");
  await expect(grid.getByRole("row")).toHaveCount(2);
  await expect(grid).toContainText("Typed mesh book");
  await tree.getByRole("treeitem", { name: /^Thesis/ }).click();
  await expect(search).toHaveValue("mesh");
  await expect(grid.getByRole("row")).toHaveCount(5);
  await tree.getByRole("treeitem", { name: /^All libraries in the path/ }).click();
  await expect(grid.getByRole("row")).toHaveCount(7);
  await search.fill("");
  await expect(grid.getByRole("row")).toHaveCount(22);
  await tree.getByRole("treeitem", { name: /^Lab shared/ }).click();
  await expect(tree.locator('[aria-level="2"]')).toHaveCount(1);
  await expect(tree.getByRole("treeitem", { name: "Journal article 6", exact: true })).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /^Repository/ })).toHaveCount(0);
  await expect(grid.getByRole("row")).toHaveCount(7);
  await tree.getByRole("treeitem", { name: /^Thesis/ }).click();
  await expect(journal).toBeVisible();
  await page.screenshot({ path: info.outputPath("app-source-types.png") });
  const server = await startServer();
  const context = await browser.newContext({ colorScheme: info.project.name === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 } });
  try {
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library.html?theme=${info.project.name}`, { waitUntil: "load" });
    await mockup.getByRole("treeitem", { name: /^thesis/ }).click();
    await mockup.screenshot({ path: info.outputPath("mockup-source-types.png") });
  } finally { await context.close(); await server.close(); }
});

test("forty journal articles have one tree child, regardless of journal or repository hosting", async ({ page, app }, info) => {
  const parsed = ingestBibtex(Array.from({ length: 28 }, (_, i) =>
    `@article{a${i},title={Hosted article ${i}},doi={10.5555/hosted.${i}}}`).join("\n"));
  const admitted = await admitImport({
    root: app.fixture.thesisRoot,
    importId: "I-0099",
    format: "bibtex",
    adapterVersion: parsed.adapterVersion,
    payloadHash: parsed.payloadHash,
    entries: parsed.entries.map((entry, i) => ({
      ...entry, fields: { ...entry.fields, sourceType: i < 22 ? "journal" : "repository" },
    })),
    state: loadLibraryState(app.fixture.thesisRoot),
    actor: { id: "test" },
    ts: "2026-10-26T00:00:00Z",
  });
  expect(admitted.accepted).toBe(true);
  await openApp(page, app);
  const tree = page.getByRole("complementary", { name: "Library side panel", exact: true }).getByRole("tree");
  await tree.getByRole("treeitem", { name: /^Thesis/ }).click();
  await expect(tree.locator('[aria-level="2"]')).toHaveCount(1);
  const articles = tree.getByRole("treeitem", { name: "Journal article 40", exact: true });
  await expect(articles).toBeVisible();
  await articles.click();
  await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row")).toHaveCount(41);
  const summary = await app.call("library.bibliometrics", { libraryId: "thesis" }) as { byKind: { rows: { key: string; count: number }[] } };
  expect(summary.byKind.rows.map(({ key, count }) => [key, count])).toEqual([["article", 40]]);
  await page.screenshot({ path: info.outputPath("app-forty-articles.png") });
});

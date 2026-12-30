import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { makeEndnote } from "../../../packages/workbench-server/dist/endnote-fixture.js";
import { openApp, standInDesktop, test, watch } from "./library-app.ts";
import { ENDNOTE } from "./library-parity.ts";

const NEEDS_DESKTOP = "Choosing a file needs the desktop app";

async function importBib(page: Page) {
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import references (.bib, .ris)…", exact: true }).click();
}

test("in the browser the .bib item is live, and a click refuses in words, never by method name", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const rpcMethods: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc")) rpcMethods.push(request.postDataJSON().method);
  });
  await openApp(page, app, "#/library");
  await importBib(page);
  const refusal = page.getByRole("alert").filter({ hasText: NEEDS_DESKTOP });
  await expect(refusal).toHaveText(NEEDS_DESKTOP);
  await expect(page.locator("body")).not.toContainText("unknown method");
  expect(rpcMethods).not.toContain("dialog.chooseFile");
  expect(rpcMethods).not.toContain("library.importFile");
  expect(seen.forbidden).toEqual([]);
});

test("with the desktop chooser, a .bib import ends with its report in Documents to review", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const folder = join(app.fixture.projectDir, "refs");
  await mkdir(folder, { recursive: true });
  const file = join(folder, "desktop.bib");
  await writeFile(
    file,
    [
      "@article{desk2021, title = {The {\\TeX}book on {DNA}}, author = {Knuth, Donald}, year = 2021, doi = {10.1000/desk.2021}}",
      "@misc{nodoi2021, title = {Without an identifier}, year = 2021}",
      "",
    ].join("\n"),
  );
  const before = (await app.call("library.sources", { libraryId: "thesis" })) as { total: number };
  await standInDesktop(page, { "dialog.chooseFile": file });
  await openApp(page, app, "#/library");
  await importBib(page);
  // The report is on the page where the entries wait.
  await expect(page).toHaveURL(/#\/library\/imports$/);
  const report = page.locator("#imported");
  await expect(report).toContainText("desktop.bib: 2 entries added to this list.");
  await expect(page.getByRole("grid", { name: "Documents waiting for a library" }).getByRole("row", { name: /Without an identifier/ })).toBeVisible();
  // S14: a .bib file adds nothing to a library; its entries wait in Documents to review.
  expect(((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total).toBe(before.total);
  await importBib(page);
  await expect(report).toContainText("0 entries added to this list. 2 were already here.");
  await report.getByRole("button", { name: "Dismiss" }).click();
  await expect(report).toHaveCount(0);
  expect(seen.forbidden).toEqual([]);
});

test("a library of EndNote is looked at first, and what is read waits in Documents to review with its PDFs", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const file = await makeEndnote(app.fixture.projectDir, "My thesis", ENDNOTE);
  await standInDesktop(page, { "dialog.chooseEndnote": file });
  await openApp(page, app, "#/library");
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import from EndNote…" }).click();
  const dialog = page.getByRole("dialog", { name: "Import from EndNote" });
  // Nothing can be read before there is a file.
  await expect(dialog.getByRole("button", { name: /^Read/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Choose file…" }).click();
  await expect(dialog.getByRole("checkbox", { name: /^Copy the PDFs/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Read 2 references" }).click();
  await expect(page).toHaveURL(/#\/library\/imports$/);
  await expect(page.locator("#imported")).toContainText("EndNote: 2 entries added to this list.");
  await expect(page.getByRole("grid", { name: "Documents waiting for a library" }).getByRole("row", { name: /Handbook of adhesion/ })).toBeVisible();
  expect(seen.forbidden).toEqual([]);
});

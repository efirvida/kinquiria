import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fixturePdf } from "../../../packages/workbench-server/dist/fixture.js";
import { openApp, test } from "./library-app.ts";
import { secondRecord } from "./library-parity.ts";

/* Joining two references of one work and splitting them again (library.html `#merge` and `#split`, ADR-0005). */

const grid = (page: Page) => page.getByRole("grid", { name: /^References in/ });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock", exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const rows = (page: Page) => grid(page).getByRole("row", { name: /^Reduced order models/ });
const fold = (page: Page, text: string) => dock(page).getByRole("group").filter({ hasText: new RegExp(`^${text.replace(/ (?=\d)/, " ?")}`) });
async function act(page: Page, name: string): Promise<void> {
  await dock(page).getByRole("button", { name: "More for this reference" }).click();
  await page.getByRole("menuitem", { name }).click();
}

test("two references are merged and split, and what was made on each keeps working", async ({ page, app }) => {
  const dir = app.fixture.projectDir;
  const { qualifiedRef, otherRef } = await secondRecord(app);
  const [libraryId, sourceId] = otherRef.split(":");
  writeFileSync(join(dir, "first.pdf"), fixturePdf("The parametric flow is reduced to a few modes. ".repeat(4)));
  const [mine, own] = qualifiedRef.split(":");
  await app.call("library.attachFile", { libraryId: mine, sourceId: own, path: join(dir, "first.pdf") });
  writeFileSync(join(dir, "second.pdf"), fixturePdf("The reduced model was tested on a flow over a step. ".repeat(4)));
  await app.call("library.attachFile", { libraryId, sourceId, path: join(dir, "second.pdf") });
  const { byteHash } = (await app.call("reader.open", { qualifiedRef: otherRef })) as { byteHash: string };
  const selectors = [
    { type: "FragmentSelector", conformsTo: "http://tools.ietf.org/rfc/rfc3778", value: "page=1" },
    { type: "TextQuoteSelector", exact: "reduced model", prefix: "The ", suffix: " was" },
  ];
  await app.call("references.create", { from: "pdf", kind: "note", qualifiedRef: otherRef, text: "Only one flow.", anchor: { asset: byteHash, page: 1, rects: [[60, 700, 120, 12]], selectors } });
  const { key } = (await app.call("library.source.citation", { qualifiedRef: otherRef })) as { key: string };
  writeFileSync(join(dir, "chapter.tex"), `\\documentclass{article}\\begin{document}See~\\cite{${key}}.\\end{document}\n`);
  mkdirSync(join(dir, "maps"), { recursive: true });
  writeFileSync(join(dir, "maps", "flows.canvas"), JSON.stringify({ nodes: [`[[ref:${otherRef}]]`, `As [[ref:${otherRef}]] says`].map((text, i) => ({ id: `n${i}`, type: "text", text, x: 0, y: i * 120, width: 220, height: 90 })), edges: [] }));

  await openApp(page, app);
  await expect(rows(page)).toHaveCount(2);
  await rows(page).filter({ hasText: "2023" }).click();
  await act(page, "Merge with another…");
  // The one most like it is offered, with what differs and what has to be checked again.
  await expect(dialog(page).getByRole("radio", { name: /^Reduced order models of parametric flow/ }).first()).toBeChecked();
  await expect(dialog(page)).toContainText("They differ in 3 fields. Keep:");
  await expect(dialog(page)).toContainText("C-0011 cites the other record. Its check of the passage has to be done again.");
  // Any other one can be searched for.
  await dialog(page).getByRole("searchbox", { name: "The other reference" }).fill("Krylov");
  await expect(dialog(page).getByRole("radio", { name: /^Krylov/ }).first()).toBeChecked();
  await dialog(page).getByRole("searchbox", { name: "The other reference" }).fill("");
  await expect(dialog(page)).toContainText("They differ in 3 fields. Keep:");
  await dialog(page).getByRole("row", { name: /^Year/ }).getByRole("radio", { name: "2018" }).check();
  await dialog(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(dock(page)).toContainText("Merged. Split them again");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("2018");
  await expect(fold(page, "Notes 1")).toBeVisible();
  await expect(fold(page, "Used in 1 claim, 1 map, 1 manuscript")).toBeVisible();
  await dock(page).locator("#ref-details > summary").click();
  await expect(dock(page)).toContainText("2 joined · by you,");
  // Each of its files opens.
  for (const name of ["PDF 1", "PDF 2"]) await expect(dock(page).getByRole("link", { name, exact: true })).toHaveAttribute("href", /&file=sha256/);
  await fold(page, "Notes 1").locator("summary").click();
  await expect(fold(page, "Notes 1").locator(`a[href*="${encodeURIComponent(byteHash)}"]`)).toHaveCount(1);
  await act(page, "History…");
  await expect(dialog(page).getByRole("row", { name: /^Records 1 2 joined You/ })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Close" }).first().click();

  // A link that names the other record opens the reference it is part of.
  await grid(page).getByRole("row", { name: /^Krylov/ }).click();
  await page.evaluate(() => { location.hash = "#/map"; });
  await page.getByRole("treeitem", { name: "flows" }).click();
  await expect(page.locator(".react-flow__node").getByRole("heading", { name: "Mirzakhani 2018" })).toBeVisible();
  await page.locator(".react-flow__node").getByRole("link", { name: otherRef }).click();
  await expect(dock(page).getByRole("heading", { level: 2, name: /^Reduced order models/ })).toBeVisible();
  expect(((await app.call("library.source", { qualifiedRef: otherRef })) as { qualifiedRef: string }).qualifiedRef).toBe(qualifiedRef);

  await act(page, "Split into 2 records…");
  await expect(dialog(page).getByRole("listitem")).toHaveCount(2);
  await expect(dialog(page).getByRole("listitem").nth(1)).toContainText("2018 · Fluid Dynamics Research · 1 PDF");
  await dialog(page).getByRole("button", { name: "Split", exact: true }).click();
  await expect(dock(page)).toContainText("Split. Both records are in Thesis.");
  await expect(rows(page)).toHaveCount(2);
  await rows(page).filter({ hasText: "2018" }).click();
  await expect(fold(page, "Notes 1")).toBeVisible();
  await expect(fold(page, "Used in 1 claim, 1 map, 1 manuscript")).toBeVisible();
});

test("a read-only library offers neither", async ({ page, app }) => {
  await openApp(page, app);
  await grid(page).getByRole("row", { name: /^Reproducible runs/ }).click();
  await dock(page).getByRole("button", { name: "More for this reference" }).click();
  await expect(page.getByRole("menuitem", { name: "History…" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Merge|Split/ })).toHaveCount(0);
});

test("two references chosen in the list are merged from there, and only two of one library can be", async ({ page, app }) => {
  await secondRecord(app);
  await openApp(page, app);
  const merge = dock(page).getByRole("button", { name: "Merge these two…" });
  await rows(page).nth(0).click();
  await rows(page).nth(1).click({ modifiers: ["ControlOrMeta"] });
  await expect(merge).toBeEnabled();
  await grid(page).getByRole("row", { name: /^Krylov/ }).click({ modifiers: ["ControlOrMeta"] });
  await expect(merge).toBeDisabled();
  await expect(merge).toHaveAttribute("title", "Select two references of the same library.");
  await grid(page).getByRole("row", { name: /^Krylov/ }).click({ modifiers: ["ControlOrMeta"] });
  await merge.click();
  await expect(dialog(page).getByRole("radio", { name: /^Reduced order models/ }).first()).toBeChecked();
  await dialog(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(1);
});

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { layoutPath, layoutRelative } from "@kinquiria/workbench-server";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { keepTable, selectClaim } from "./ledger-parity.ts";
import { openApp, startLibraryApp, test } from "./library-app.ts";

/*
 * What a person kept is in the application's folder (ADR-0067 d.6 as amended): it is not in the tree of the files, it opens to
 * be looked at from what rests on it, and a copy of it is the person's to change.
 */
test("a kept table opens from its claim to be read, and a copy of it is saved in the project", async ({ page }) => {
  const app = await startLibraryApp();
  try {
    const { projectDir } = app.fixture;
    await seedLedger(app.fixture.thesisRoot, new Date());
    const result = await keepTable(app, "Lives of the coupons", 3);
    const file = readdirSync(layoutPath(projectDir, "keptOutputs"))[0] as string;
    // Read from a chart: what comes out of a notebook opens the notebook.
    const record = layoutPath(projectDir, "keptOutputRecords", `${file}.artifact.json`);
    const source = { chart: "data/charts/lives.chart.json", figure: "Figure 2" };
    writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, "utf8")), source }));
    await app.call("ledger.claim.evidence", { id: "C-015", evidence: { result, relation: "supports" } });
    await openApp(page, app, "#/ledger");
    await selectClaim(page, "C-015");
    await page.getByRole("link", { name: "Your result: Lives of the coupons" }).click();

    const said = page.getByRole("status").filter({ hasText: "This is a kept result" });
    await expect(said).toContainText("To change it, save a copy in the folder of the project.");
    const cell = page.getByRole("gridcell", { name: "3", exact: true });
    await cell.dblclick();
    await expect(page.getByRole("grid").getByRole("textbox")).toHaveCount(0);
    await expect(page.getByRole("tree").getByText("kept-outputs")).toHaveCount(0);

    await said.getByRole("button", { name: "Save a copy" }).click();
    await expect(page.getByRole("tab", { name: file }).and(page.locator("[aria-selected=true]"))).toBeVisible();
    await expect(said).toHaveCount(0);
    expect(readFileSync(join(projectDir, file), "utf8")).toBe(readFileSync(join(projectDir, layoutRelative("keptOutputs", file)), "utf8"));
    await cell.dblclick();
    await expect(page.getByRole("grid").getByRole("textbox")).toBeVisible();
    expect(existsSync(join(projectDir, "artifacts"))).toBe(false);
  } finally {
    await app.close();
  }
});

test("a kept table that a claim rests on is not deleted, and says who uses it; one that nothing uses is", async ({ page }) => {
  const app = await startLibraryApp();
  try {
    const { projectDir } = app.fixture;
    await seedLedger(app.fixture.thesisRoot, new Date());
    const result = await keepTable(app, "Lives of the coupons", 3);
    const file = readdirSync(layoutPath(projectDir, "keptOutputs"))[0] as string;
    const record = layoutPath(projectDir, "keptOutputRecords", `${file}.artifact.json`);
    const source = { chart: "data/charts/lives.chart.json", figure: "Figure 2" };
    writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, "utf8")), source }));
    await app.call("ledger.claim.evidence", { id: "C-015", evidence: { result, relation: "supports" } });
    await openApp(page, app, "#/ledger");
    await selectClaim(page, "C-015");
    await page.getByRole("link", { name: "Your result: Lives of the coupons" }).click();
    const said = page.getByRole("status").filter({ hasText: "This is a kept result" });
    await said.getByRole("button", { name: "Delete…" }).click();
    const used = page.getByRole("alertdialog", { name: `${file} is in use` });
    await expect(used.getByRole("listitem").filter({ hasText: "Claim C-015" })).toBeVisible();
    await expect(used.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await used.getByRole("button", { name: "Close" }).last().click();

    // Nothing uses it any more.
    await page.route("**/rpc", (route) => {
      const asked = route.request().postDataJSON();
      return asked.method === "results.uses" ? route.fulfill({ json: { id: asked.id, ok: true, result: { uses: [] } } }) : route.fallback();
    });
    await said.getByRole("button", { name: "Delete…" }).click();
    const question = page.getByRole("alertdialog", { name: `Delete ${file}?` });
    await question.getByRole("button", { name: "Delete" }).click();
    // The server looks again by itself, and refuses.
    await expect(question.getByRole("alert")).toContainText("Something in the project uses this result now.");
    expect(existsSync(layoutPath(projectDir, "keptOutputs", file))).toBe(true);
  } finally {
    await app.close();
  }
});

import { recordRun } from "../../../packages/harness/dist/index.js";
import { ingestBibtex } from "../../../packages/library/dist/index.js";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";

test("Discover combines two providers into one row and one complete dock description", async ({ page, app }, info) => {
  const parsed = ingestBibtex("@article{merged, title={Combined provider discovery paper}, doi={10.5555/ui-merge}, keywords={cohesive calibration}}");
  const first = parsed.entries[0]!;
  const abstract = "The second provider supplies the complete abstract for this combined discovery paper.";
  recordRun(app.fixture.projectDir, {
    ts: new Date().toISOString(), origin: "agent", question: "Which papers?",
    queries: [{ query: "paper", providers: ["openalex", "crossref"], coverage: [], works: [
      { ...first.fields, provider: "openalex", entry: first, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash },
      { title: first.fields.title!, provider: "crossref", entry: { ...first, fields: { title: first.fields.title!, abstract } }, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash },
    ] }],
  });
  const seen = await watch(page, app.origin);
  await page.addInitScript((theme) => localStorage.setItem("gs-theme", theme), info.project.name);
  await openApp(page, app, "#/discover");
  const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).locator(".cell-meta")).toContainText("OpenAlex");
  await expect(rows.nth(1).locator(".cell-meta")).toContainText("Crossref");
  await rows.nth(1).click();
  const dock = page.getByRole("complementary", { name: "Dock", exact: true });
  await expect(dock.getByRole("heading", { name: "Details", exact: true })).toBeVisible();
  // Keywords have their own section now, above Details: the choice of the project belongs there.
  await expect(dock.getByRole("list", { name: "Keywords of this work" })).toContainText("cohesive calibration");
  await expect(dock).toContainText(abstract);
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
  expect(seen.failed).toEqual([]);
});

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { choose, fileTab, more, openFiles, packageOf } from "./files-parity.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

/** The data package of somebody else in Files (ADR-0106; files-media.html#package). */
test.use({ agent: { version: 1, steps: [] } });

const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const PACKAGE = "scarf-joints/ro-crate-metadata.json";
async function seeded(page: Page, app: LibraryApp): Promise<void> {
  execFileSync("git", ["init", "-q"], { cwd: app.fixture.projectDir });
  await packageOf(true)(page, app);
}

test("a package says whose it is, what came from what and which files are not as they were, and its lines open them", async ({ page, app }) => {
  await seeded(page, app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/files");
  await openFiles(page, PACKAGE);
  const main = viewer(page);
  await expect(main.getByRole("status")).toHaveText("1 file has changed since the package was made. 1 file is missing. 3 are as they were.");
  await expect(main.getByText("Ingrid Solberg, Tomás Ferreira")).toBeVisible();
  // A missing file is told and does not open.
  await expect(main.getByRole("button", { name: /^residuals\.csv/ })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
  await main.getByText("Programs").click();
  await expect(main.getByText("3.0.2")).toBeVisible();

  await main.getByRole("button", { name: /^sn-scarf\.csv Made by fit\.py from scarf\.csv/ }).click();
  await expect(fileTab(page, "sn-scarf.csv")).toHaveAttribute("aria-selected", "true");
  await expect(viewer(page).getByRole("grid")).toBeVisible();

  // It is a text all the same, for who wants to see it.
  await fileTab(page, "ro-crate-metadata.json").click();
  await more(page, "More for this file");
  await choose(page, "Open as", "Text");
  await expect(viewer(page).getByRole("textbox", { name: "ro-crate-metadata.json" })).toBeAttached();
  expect(seen.errors).toEqual([]);
});

test("nothing outside the folder of a package is looked at, and what is not said is said", async ({ page, app }) => {
  const folder = join(app.fixture.projectDir, "other");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "a.txt"), "a");
  const graph = [
    { "@id": "ro-crate-metadata.json", about: { "@id": "./" } },
    { "@id": "./", hasPart: [{ "@id": "a.txt" }, { "@id": "../project.yaml" }, { "@id": "https://example.org/big.nc" }] },
  ];
  writeFileSync(join(folder, "ro-crate-metadata.json"), JSON.stringify({ "@graph": graph }));
  await openApp(page, app, "#/files");
  await openFiles(page, "other/ro-crate-metadata.json");
  const main = viewer(page);
  await expect(main.getByRole("heading", { name: "A package without a title" })).toBeVisible();
  await expect(main.getByText("It does not say. Ask its authors before you use it.")).toBeVisible();
  await expect(main.getByRole("status")).toHaveText("1 is outside the package and was not looked at. The package does not say how 1 file was, so a change in it cannot be seen.");
  await expect(main.getByText("on the web")).toBeVisible();
  await expect(main.getByRole("button", { name: /project\.yaml/ })).toHaveCount(0);
});

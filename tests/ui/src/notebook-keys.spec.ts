import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { fakeKernel, type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * The drawings of notebook-keys.html (ADR-0064 decisions 1–2): the confirmation `0 0` asks (with "Do not ask me again"), a heading that hides cells, the
 * line that stands for hidden outputs and a Markdown cell beside its source (Shift+R). The app is built with the same cells the mockup shows and both are photographed in the
 * theme of the project (light, dark) to /tmp/keys-shots. The journeys of the keys themselves are in notebook-keyboard.spec.ts.
 */
test.use({ kernel: fakeKernel });

const SHOTS = "/tmp/keys-shots";
const CELL = /^(Code|Markdown|Raw) cell/;
const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);

function seed(app: LibraryApp) {
  const current = JSON.parse(readFileSync(file(app), "utf8")) as object;
  const md = (id: string, source: string, metadata: object = {}) => ({ cell_type: "markdown", id, metadata, source: [source] });
  const cells = [
    md("p", "# Data preparation", { heading_collapsed: true }),
    { cell_type: "code", id: "p1", metadata: {}, execution_count: 1, outputs: [], source: ["coupons = pd.read_csv('c.csv')"] },
    md("p2", "Aborted tests are left out."),
    md("f", "# S–N fit"),
    {
      cell_type: "code",
      id: "f1",
      metadata: { jupyter: { outputs_hidden: true }, kinquiria: { run: { wallSeconds: 1.2, cpuSeconds: 1.1, peakRssKb: 212 * 1024 } } },
      execution_count: 2,
      outputs: [{ output_type: "stream", name: "stdout", text: ["b = -0.088   R² = 0.883\n"] }],
      source: ["b, logA = np.polyfit(logN, logS, 1)\n", 'print(f"b = {b:.3f}   R² = {r2:.3f}")'],
    },
    md("side", "The fit leaves out the **aborted** tests."),
  ];
  writeFileSync(file(app), `${JSON.stringify({ ...current, nbformat: 4, nbformat_minor: 5, cells }, null, 1)}\n`);
}

const theme = (page: Page, name: string) => page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), name);

test("the app and notebook-keys.html: the collapsed heading, the hidden output, the cell beside its source and the restart question", async ({ page, app }, info) => {
  mkdirSync(SHOTS, { recursive: true });
  const mode = info.project.name;
  seed(app);
  // notebook-keys.html draws the dock collapsed to its rail.
  await page.addInitScript(() => localStorage.setItem("gs-panels", JSON.stringify({ dock: { hidden: true } })));
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("region", { name: CELL })).toHaveCount(4);
  // Shift+R draws the last Markdown cell beside its source; the heading of the S–N fit is the selected cell.
  await page.getByRole("region", { name: CELL }).nth(3).focus();
  await page.keyboard.press("Shift+r");
  await expect(page.getByLabel("Markdown source")).toBeVisible();
  await page.getByRole("region", { name: CELL }).nth(1).focus();
  const shot = async (name: string, target: "page" | "cells") => {
    const path = `${SHOTS}/${mode}-${name}.png`;
    if (target === "page") await page.screenshot({ path });
    else await page.locator(".nb").screenshot({ path });
    return path;
  };
  await shot("app-cells", "cells");
  await page.keyboard.press("0");
  await page.keyboard.press("0");
  await expect(page.getByRole("alertdialog", { name: "Restart the kernel?" })).toBeVisible();
  await shot("app-dialog", "page");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`file://${join(root, "docs/design/mockups/notebook-keys.html")}`);
  await theme(page, mode);
  await expect(page.getByRole("alertdialog", { name: "Restart the kernel?" })).toBeVisible();
  await shot("mockup-dialog", "page");
  await page.locator(".scrim:not([hidden])").evaluate((el) => el.setAttribute("hidden", ""));
  await shot("mockup-cells", "cells");
});

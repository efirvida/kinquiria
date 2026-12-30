import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";
test("the details of a file say where it is used, once a person asks", async ({ page, app }) => {
  const put = (p: string, t: string) => { mkdirSync(join(app.fixture.projectDir, p, ".."), { recursive: true }); writeFileSync(join(app.fixture.projectDir, p), t); };
  put("data/a.csv", "x,y\n1,2\n"); put("code/fit.py", "read('../data/a.csv')\n");
  await openApp(page, app, "#/files");
  await page.getByRole("treeitem", { name: /^data/ }).click(); await page.getByRole("treeitem", { name: /^a\.csv/ }).click();
  await page.locator("summary", { hasText: "Used in" }).click();
  await page.getByRole("complementary", { name: "Dock" }).getByRole("button", { name: "code/fit.py" }).click();
  await expect(page.getByRole("tab", { name: /^fit\.py/ })).toHaveAttribute("aria-selected", "true");
});

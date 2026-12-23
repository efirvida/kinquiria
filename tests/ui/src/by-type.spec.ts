import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

// ADR-0067 decision 5: notebooks, manuscripts, maps and data are found by file type wherever the person keeps them.
// Nothing here is configured: the files are put in folders with arbitrary names, and each view lists them.

const NOTEBOOK = "analysis/coupons.ipynb";
const put = (app: { fixture: { projectDir: string } }, path: string, text: string) => {
  const full = join(app.fixture.projectDir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
};
/** The notebooks of the side panel of Analysis. */
const notebooks = (page: Page) => page.getByRole("list", { name: "Notebooks", exact: true });
const tree = (page: Page, name: string) => page.getByRole("tree", { name, exact: true });

test("files in folders of any name are listed by their views, without configuration", async ({ page, app }, info) => {
  const fit = readFileSync(join(app.fixture.projectDir, NOTEBOOK), "utf8");
  put(app, "work/exp1/fit.ipynb", fit);
  put(app, "text/paper/main.tex", "\\documentclass{article}\n\\title{Found by type}\n\\begin{document}\nHello\n\\end{document}\n");
  put(app, "notes-viz/idea.canvas", JSON.stringify({ nodes: [], edges: [] }));
  put(app, "raw/obs.csv", "t,y\n1,2\n2,3\n");

  await openApp(page, app, "#/notebook");
  await expect(notebooks(page).getByRole("link", { name: "fit" })).toBeVisible();
  if (process.env.BT_OUT) await page.screenshot({ path: join(process.env.BT_OUT, `notebook-${info.project.name}.png`) });

  await openApp(page, app, "#/map");
  await expect(tree(page, "Maps").getByRole("treeitem", { name: "idea" })).toBeVisible();
  if (process.env.BT_OUT) await page.screenshot({ path: join(process.env.BT_OUT, `map-${info.project.name}.png`) });

  const listed = (await app.call("manuscript.list", {})) as { files: { path: string }[] };
  expect(listed.files.map((file) => file.path)).toContain("text/paper/main.tex");

  await openApp(page, app, "#/files");
  await tree(page, "Project files").getByRole("treeitem", { name: /^raw\// }).click();
  await expect(tree(page, "Project files").getByRole("treeitem", { name: /^obs\.csv/ })).toBeVisible();
  if (process.env.BT_OUT) await page.screenshot({ path: join(process.env.BT_OUT, `files-${info.project.name}.png`) });
});

test("a file made while the app runs appears at once, and a removed one goes", async ({ page, app }) => {
  await openApp(page, app, "#/notebook");
  await expect(notebooks(page).getByRole("link", { name: "coupons" })).toBeVisible();
  put(app, "later/deep/new-run.ipynb", readFileSync(join(app.fixture.projectDir, NOTEBOOK), "utf8"));
  await expect.poll(async () => ((await app.call("notebook.list", {})) as { notebooks: { path: string }[] }).notebooks.map((n) => n.path)).toContain("later/deep/new-run.ipynb");
  await expect(notebooks(page).getByRole("link", { name: "new-run" })).toBeVisible();
  rmSync(join(app.fixture.projectDir, "later"), { recursive: true });
  await expect.poll(async () => ((await app.call("notebook.list", {})) as { notebooks: { path: string }[] }).notebooks.map((n) => n.path)).not.toContain("later/deep/new-run.ipynb");
  await expect(notebooks(page).getByRole("link", { name: "new-run" })).toHaveCount(0);
});

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { cellAt, choose, openEditor, outputAt, toolbar } from "./notebook-cells.ts";

/**
 * Notebooks in another language than Python, in the kernel their environment has, and the same notebook in the environment's JupyterLab
 * (ADR-0013 decision 10, ADR-0064 decision 4). The kernel and JupyterLab are stand-ins that speak as the real ones do.
 */
test.use({ environments: true });

const create = (app: LibraryApp, name: string, packages: string[], language: "python" | "r") =>
  app.call("environments.create", { name, packages, language, makeDefault: true });
const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);
const written = (app: LibraryApp, metadata: object, source: string) =>
  writeFileSync(file(app), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata, cells: [{ cell_type: "code", id: "c", metadata: {}, execution_count: null, source: [source], outputs: [] }] }));
const R = { kernelspec: { name: "ir", language: "R", display_name: "R" } };
const where = (page: Page) => toolbar(page).getByTitle("Where this runs");
const more = (page: Page) => toolbar(page).getByRole("button", { name: "More" });

test("an environment for R is made, and a new notebook in it is written and run in R", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/notebook");
  const form = page.getByRole("group", { name: "Create an environment to run code" });
  await form.getByLabel("Name").fill("stats-r");
  await form.getByRole("group", { name: "Language" }).getByRole("button", { name: "R", exact: true }).click();
  await expect(form.getByRole("checkbox", { name: /^r-irkernel/ })).toBeDisabled();
  await expect(form.getByRole("checkbox", { name: /^r-base 4\.4/ })).toBeChecked();
  await expect(form.getByRole("checkbox", { name: /^pandas/ })).toHaveCount(0);
  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();

  // The notebook that was there is in Python: it says what this environment lacks, and nothing of it runs.
  await expect(where(page)).toContainText("no kernel");
  await where(page).click();
  await expect(page.getByRole("menu")).toContainText("The environment stats-r has no kernel for Python.");
  await page.keyboard.press("Escape");

  written(app, R, 'fit <- lm(y ~ x)\nprint("fitted")');
  await page.reload();
  await openApp(page, app, "#/notebook");
  await expect(where(page)).toContainText("stats-r · idle");
  const source = cellAt(page, 1).getByLabel("R source");
  await expect(source.locator(".b", { hasText: "lm" })).toBeVisible();
  await openEditor(cellAt(page, 1), "R source");
  await page.keyboard.press("Escape");
  await cellAt(page, 1).getByRole("button", { name: "Run cell" }).first().click();
  await expect(outputAt(page, 1)).toContainText("ok");

  // Where it runs, what the run keeps, and the variables, which only Python's kernel can say.
  await where(page).click();
  await expect(page.getByRole("menu")).toContainText("R 4.4 in the environment stats-r");
  await choose(page, "Use another environment");
  await expect(page.getByRole("menu").nth(1)).toContainText("R 4.4");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Results of the kernel")).toContainText("The variables of R cannot be listed here: only Python’s can.");
  await expect(page.getByRole("button", { name: "Search variables" })).toBeDisabled();
  await cellAt(page, 1).getByRole("button", { name: /Run details/ }).click();
  await expect(page.getByRole("group", { name: "Run details of cell 1" })).toContainText("stats-r, R 4.4.2");
  expect(seen.errors, "console and uncaught errors").toEqual([]);
});

test("a notebook in Julia uses the kernel its environment has", async ({ page, app }) => {
  await create(app, "ode", ["julia"], "python");
  const { environments } = (await app.call("environments.status", {})) as { environments: { python: string }[] };
  const kernel = join(dirname(dirname(environments[0]!.python)), "share", "jupyter", "kernels", "julia-1.11");
  mkdirSync(kernel, { recursive: true });
  writeFileSync(join(kernel, "kernel.json"), JSON.stringify({ argv: ["julia"], display_name: "Julia 1.11.2", language: "julia" }));
  written(app, { kernelspec: { name: "julia-1.11", language: "julia", display_name: "Julia 1.11.2" } }, "function f(x)\n  x'\nend");
  await openApp(page, app, "#/notebook");
  await expect(cellAt(page, 1).getByLabel("Julia source").locator(".k", { hasText: "function" })).toBeVisible();
  await where(page).click();
  await expect(page.getByRole("menu")).toContainText("Julia in the environment ode");
});

test("a notebook opens in the JupyterLab of its environment, saved first; without JupyterLab the menu says what is missing", async ({ page, app, context }) => {
  await create(app, "fatigue-fe", ["python"], "python");
  await openApp(page, app, "#/notebook");
  await more(page).click();
  const row = page.getByRole("menuitem", { name: "Open in JupyterLab" });
  await expect(row).toHaveAttribute("aria-disabled", "true");
  await expect(row).toHaveAttribute("title", "JupyterLab is not in fatigue-fe. Add the package jupyterlab in Environments");
  await page.keyboard.press("Escape");

  await app.call("environments.add", { name: "fatigue-fe", packages: ["jupyterlab"] });
  await page.reload();
  await openApp(page, app, "#/notebook");
  const code = page.getByRole("region", { name: /^Code cell/ }).first();
  await openEditor(code);
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("# seen in both\n");
  const opened = context.waitForEvent("page");
  await more(page).click();
  await row.click();
  const lab = await opened;
  await expect(lab.locator("body")).toContainText(`JupyterLab /lab/tree/${app.fixture.notebook} of ${app.fixture.projectDir}`);
  expect(new URL(lab.url()).hostname).toBe("127.0.0.1");
  expect(readFileSync(file(app), "utf8")).toContain("# seen in both");
  // The page that was opened cannot reach back.
  expect(await lab.evaluate(() => window.opener)).toBeNull();
});

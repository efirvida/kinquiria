import { AxeBuilder } from "@axe-core/playwright";
import { rmSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { proposePackages } from "../../../packages/harness/dist/index.js";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { bringEnvironment } from "./analysis-parity.ts";
import { toolbar } from "./notebook-cells.ts";

/**
 * The environments notebooks run in (ADR-0048, ADR-0050, ADR-0061): a project with none offers to create one (notebook-first-use.html), and
 * the Environments page (environments.html) lists what pixi made and adds packages to it. A pixi that needs no network stands in for the
 * real one.
 */
const first = (page: Page) => page.getByRole("group", { name: "Create an environment to run code" });
const packages = (page: Page) => page.getByRole("table", { name: "Installed packages" }).locator("tbody tr");
type Env = { name: string; requested: string[]; lockDigest: string; ready: boolean };
const status = async (app: LibraryApp) => (await app.call("environments.status", {})) as { default?: string; environments: Env[]; creating?: unknown };
const more = async (page: Page, row: string) => {
  await page.getByRole("main").getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: row }).click();
};

test.describe("a project with no environment", () => {
  test.use({ environments: true });

  test("offers to create one before it shows cells that cannot run", async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("main", { name: "Create an environment" })).toBeVisible();
    await expect(first(page)).toContainText("This project has none yet. Nothing is downloaded until you press Create.");
    // The kernel's package is required, the others are the person's.
    const kernel = first(page).getByRole("checkbox", { name: /ipykernel/ });
    await expect(kernel).toBeChecked();
    await expect(kernel).toBeDisabled();
    for (const name of ["python", "pandas", "matplotlib"]) await expect(first(page).getByRole("checkbox", { name: new RegExp(`^${name}`) })).toBeChecked();
    for (const name of ["numpy", "scipy"]) await expect(first(page).getByRole("checkbox", { name: new RegExp(`^${name}`) })).not.toBeChecked();
    await expect(first(page).getByRole("checkbox", { name: /by default/ })).toBeChecked();
    expect(seen.errors, "console and uncaught errors").toEqual([]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id)).toEqual([]);
  });

  test("creates the one the person chose and the notebook runs in it", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await first(page).getByLabel("Name").fill("fatigue-fe");
    await first(page).getByRole("checkbox", { name: /^pandas/ }).uncheck();
    await first(page).getByRole("checkbox", { name: /^scipy/ }).check();
    // A package that is not in the list is looked for and added to it.
    await first(page).getByRole("combobox", { name: "Add a package" }).fill("meshio");
    await page.keyboard.press("Enter");
    await expect(first(page).getByRole("checkbox", { name: "meshio" })).toBeChecked();
    await first(page).getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
    await expect(toolbar(page)).toContainText("fatigue-fe · idle");
    const made = await status(app);
    expect(made.default).toBe("fatigue-fe");
    expect(made.environments[0]?.requested).toEqual(["ipykernel", "python=3.12", "matplotlib", "scipy", "meshio"]);
    // A reload still has it: it is on disk, and the project's default is a file of the project.
    await page.reload();
    await openApp(page, app, "#/notebook");
    await expect(toolbar(page)).toContainText("fatigue-fe");
  });

  test("Not now leaves it: the notebook opens, says that cells cannot run and offers it again", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await first(page).getByRole("button", { name: "Not now" }).click();
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
    await expect(toolbar(page)).toContainText("no environment");
    await expect(toolbar(page).getByRole("button", { name: "Run all" })).toBeDisabled();
    const notice = page.getByRole("region", { name: "About this notebook" });
    await expect(notice).toContainText("You can read and write, but cells cannot run yet.");
    await page.getByRole("region", { name: /^Code cell/ }).first().getByRole("button", { name: "Run cell" }).click();
    await expect(page.getByRole("region", { name: /^Code cell/ }).first().getByRole("status")).toContainText("This cell did not run");
    await notice.getByRole("link", { name: "Create an environment…" }).click();
    await expect(first(page)).toBeVisible();
  });

  test("a project that brings its environment has it made with the same versions", async ({ page, app }) => {
    await bringEnvironment(app, { total: 3 });
    const brings = page.getByRole("group", { name: "This project brings its environment" });
    await openApp(page, app, "#/notebook");
    await expect(brings).toContainText("fatigue-fe was made on another computer. The same versions are installed on this one: 3 packages with everything they need.");
    await expect(brings.getByRole("list", { name: "Packages to install" })).toContainText("python 3.12.*");
    // The packages can be chosen instead, and the first question is there again after coming back.
    await brings.getByRole("button", { name: "Choose the packages" }).click();
    await expect(first(page)).toBeVisible();
    await page.reload();
    await openApp(page, app, "#/notebook");
    await brings.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
    await expect(toolbar(page)).toContainText("fatigue-fe · idle");
    expect((await status(app)).default).toBe("fatigue-fe");
  });

  test("another environment of the same name is used only when the person says so", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: false });
    await bringEnvironment(app, { total: 3 });
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("status").filter({ hasText: "This computer has another fatigue-fe" })).toBeVisible();
    await page.getByRole("button", { name: "Use that one" }).click();
    await expect(toolbar(page)).toContainText("fatigue-fe · idle");
    expect((await status(app)).environments).toHaveLength(1);
  });

  test("the Environments page has the form when there is none", async ({ page, app }) => {
    await openApp(page, app, "#/environments");
    await expect(page.getByRole("complementary", { name: "Environments side panel" })).toContainText("There is no environment yet.");
    await expect(page.getByRole("group", { name: "New environment" }).getByRole("button", { name: "Create", exact: true })).toBeEnabled();
  });

  test("without pixi one press downloads it and makes the environment", async ({ page, app }) => {
    rmSync(app.pixiPath);
    await openApp(page, app, "#/notebook");
    await expect(first(page).getByRole("status")).toContainText(/downloads it, \d+ MB from github\.com/);
    await first(page).getByRole("button", { name: "Download pixi and create" }).press("Enter");
    await expect(toolbar(page)).toContainText("idle");
    expect((await status(app)).environments).toHaveLength(1);
  });
});

test.describe("a failing install", () => {
  test.use({ environments: { failAdd: "error: no match for `nosuchpackage`" } });

  test("says why, keeps what was chosen and leaves nothing behind", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await first(page).getByRole("checkbox", { name: /^scipy/ }).check();
    await first(page).getByRole("button", { name: "Create", exact: true }).click();
    await expect(first(page).getByRole("alert")).toContainText("The environment was not made");
    await expect(first(page).getByRole("alert")).toContainText("no match for `nosuchpackage`");
    await expect(first(page).getByRole("checkbox", { name: /^scipy/ })).toBeChecked();
    await expect(first(page).getByRole("button", { name: "Create", exact: true })).toBeEnabled();
    const left = await status(app);
    expect(left.environments).toEqual([]);
    expect(left.default).toBeUndefined();
  });
});

test.describe("while an environment is made", () => {
  test.use({ environments: { delayMs: 60_000 } });

  test("the page says what pixi does, wherever the person looks, and Cancel leaves nothing", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await first(page).getByLabel("Name").fill("slow");
    await first(page).getByRole("button", { name: "Create", exact: true }).click();
    const making = page.getByRole("group", { name: "Creating slow" });
    await expect(making).toContainText("You can go on working.");
    await openApp(page, app, "#/environments");
    await expect(making).toBeVisible();
    await making.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("group", { name: "New environment" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect.poll(async () => (await status(app)).environments).toEqual([]);
  });
});

test.describe("the Environments page", () => {
  test.use({ environments: true });

  test("lists what was made, its packages and its details", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/environments");
    const option = page.getByRole("listbox", { name: "Environments" }).getByRole("option", { name: /fatigue-fe/ });
    await expect(option).toHaveAttribute("aria-selected", "true");
    await expect(option).toContainText("Python 3.12");
    await expect(option).toContainText("default");
    const main = page.getByRole("main", { name: "Environment fatigue-fe" });
    await expect(main.getByRole("heading", { level: 1, name: "fatigue-fe" })).toBeVisible();
    await expect(main).toContainText("15 packages");
    // Ten at first, then all; the search narrows what is listed.
    await expect(packages(page)).toHaveCount(10);
    await main.getByRole("button", { name: "Show all 15" }).click();
    await expect(packages(page)).toHaveCount(15);
    await expect(packages(page).filter({ hasText: "pyvista" })).toContainText("PyPI");
    await main.getByRole("searchbox", { name: "Search packages" }).fill("numpy");
    await expect(packages(page)).toHaveCount(1);
    await main.getByRole("searchbox", { name: "Search packages" }).fill("no-such-name-anywhere");
    await expect(main.getByRole("status")).toHaveText("No package has this name, here or on the network.");
    // The details, by the keyboard: what was asked for and every version are the files' own text.
    await main.getByRole("tab", { name: "Packages" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(main.getByRole("tab", { name: "Details" })).toBeFocused();
    await expect(main).toContainText("Ready. Every version is written down, so it can be made again.");
    await expect(main).toContainText("pixi, from conda-forge (14) and PyPI (1)");
    await main.getByText("What was asked for", { exact: true }).click();
    await expect(main.getByLabel("pixi.toml")).toContainText('python = "*"');
    await main.getByText("Every version", { exact: true }).click();
    await expect(main.getByLabel("pixi.lock")).toContainText("pyvista");
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });

  test("makes a second environment and chooses the default among several", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    await openApp(page, app, "#/environments");
    // The only environment is the default: the row of the menu is there and says so.
    await page.getByRole("main").getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Use it by default" })).toHaveAttribute("title", "It is the default already");
    await page.getByRole("menuitem", { name: "New environment…" }).click();
    const form = page.getByRole("group", { name: "New environment" });
    await expect(form.getByLabel("Name")).toHaveValue("fatigue-fe-2");
    await expect(form.getByRole("checkbox", { name: /by default/ })).not.toBeChecked();
    await form.getByLabel("Name").fill("stats");
    await form.getByRole("button", { name: "Create", exact: true }).click();
    // It exists, is chosen, and the default is still the first.
    const second = page.getByRole("main", { name: "Environment stats" });
    await expect(second).toBeVisible();
    await expect(second.getByText("Default", { exact: true })).toHaveCount(0);
    await more(page, "Use it by default");
    await expect(second.getByText("Default", { exact: true })).toBeVisible();
    expect((await status(app)).default).toBe("stats");
    // Cancel leaves the list as it was.
    await page.getByRole("button", { name: "New environment" }).click();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(second).toBeVisible();
  });

  test("is reached from a notebook, and goes back to it", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    await openApp(page, app, "#/notebook");
    await toolbar(page).getByTitle("Where this runs").click();
    await page.getByRole("menuitem", { name: "Manage environments…" }).click();
    await expect(page).toHaveURL(/#\/environments$/);
    await expect(page.getByRole("complementary", { name: "Environments side panel" })).toBeVisible();
    await page.getByRole("link", { name: "Back to Analysis" }).click();
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
  });
});

test.describe("adding a package", () => {
  test.use({ environments: { delayMs: 1200 } });

  const found = (page: Page) => page.getByRole("region", { name: "Not installed" });
  const confirm = (page: Page) => page.getByRole("group", { name: /^Add .* to fatigue-fe\?$/ });
  const search = (page: Page) => page.getByRole("searchbox", { name: "Search packages" });

  test("one search looks here and on the network; it asks before adding, and the table gains the package", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/environments");
    // The button puts the cursor in the search.
    await page.getByRole("button", { name: "Add a package" }).click();
    await expect(search(page)).toBeFocused();
    // An installed match shows in the installed table; the network lists only what is not installed.
    await search(page).fill("numpy");
    await expect(packages(page)).toHaveCount(1);
    await search(page).fill("meshio");
    const table = found(page).getByRole("table", { name: "Packages you can add" });
    await expect(table.locator("tbody tr")).toHaveCount(3);
    await expect(table.getByRole("row", { name: /^meshio 5\.3\.5 I\/O for many mesh formats/ })).toBeVisible();
    // Nothing is asked of pixi to add until the person agrees.
    const add = table.getByRole("button", { name: "Add meshio", exact: true });
    await add.click();
    await expect(confirm(page)).toContainText("Runs you already made keep the record of the versions they used.");
    await confirm(page).getByRole("button", { name: "Cancel" }).click();
    await expect(confirm(page)).toHaveCount(0);
    const before = (await status(app)).environments[0];
    await add.click();
    await confirm(page).getByRole("button", { name: "Add", exact: true }).click();
    await expect(found(page).getByRole("status")).toContainText("Adding meshio. You can go on working.");
    // Installed now: it is in the first table and no longer offered.
    await expect(packages(page)).toHaveCount(1);
    await expect(packages(page).first()).toContainText("meshio");
    await expect(packages(page).first()).toContainText("5.3.5");
    await expect(found(page).getByRole("row", { name: /^meshio 5/ })).toHaveCount(0);
    const after = (await status(app)).environments[0];
    expect(after?.lockDigest).not.toBe(before?.lockDigest);
    expect(after?.requested).toContain("meshio=*");
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });

  test("says what pixi said when it cannot be added, and Cancel stops it; the environment stays as it was", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    await openApp(page, app, "#/environments");
    const before = (await status(app)).environments[0];
    await search(page).fill("nosuchpackage");
    await found(page).getByRole("button", { name: "Add nosuchpackage" }).click();
    await confirm(page).getByRole("button", { name: "Add", exact: true }).click();
    await expect(found(page).getByRole("alert")).toContainText("The package was not added");
    await expect(found(page).getByRole("alert")).toContainText("No candidates were found for nosuchpackage");
    app.pixi.delayMs = 60_000;
    await search(page).fill("meshio");
    await found(page).getByRole("button", { name: "Add meshio", exact: true }).click();
    await confirm(page).getByRole("button", { name: "Add", exact: true }).click();
    await found(page).getByRole("status").getByRole("button", { name: "Cancel" }).click();
    await expect(found(page).getByRole("status")).toHaveCount(0);
    await expect(found(page).getByRole("alert")).toHaveCount(0);
    const after = await status(app);
    expect(after.environments[0]?.lockDigest).toBe(before?.lockDigest);
    expect(after.environments[0]?.ready).toBe(true);
    expect(after.creating).toBeUndefined();
  });
});

/** What the agent suggests (environments.html, Review): it says what would change, and only the person installs. */
test.describe("packages the agent suggests", () => {
  test.use({ environments: true });
  const suggest = (app: LibraryApp, packages: string[], more: object = {}) =>
    proposePackages(app.fixture.projectDir, { packages, reason: "It reads the `.msh` files in `data/`.", ...more }, { model: "test-model" });
  const review = (page: Page) => page.getByRole("region", { name: "Suggestions" });
  const tab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Dock panels" }).getByRole("tab", { name });

  test("For you leads to it, the person reads what would change, accepts, and it is installed", async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    await openApp(page, app, "#/environments");
    // Nothing waits: there is no Review to look at.
    await expect(tab(page, /Agent/)).toBeVisible();
    await expect(tab(page, /Review/)).toHaveCount(0);
    suggest(app, ["meshio"]);
    await openApp(page, app, "#/files");
    await page.reload();
    await page.getByRole("button", { name: /^For you/ }).click();
    await page.getByRole("dialog", { name: "For you" }).getByRole("link", { name: /Add meshio to fatigue-fe/ }).click();
    const card = review(page).getByRole("article", { name: "Suggestion: add meshio" });
    await expect(card).toContainText("Add meshio to fatigue-fe. It reads the .msh files in data/.");
    await expect(card).toContainText("1 package, 500 KB.");
    await card.getByText("Details").click();
    await expect(card.getByRole("group", { name: "The change to pixi.toml" })).toContainText('meshio = "*"');
    const { violations } = await new AxeBuilder({ page }).include(".dock").analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id)).toEqual([]);
    // Looking changed nothing.
    await expect(packages(page).filter({ hasText: "meshio" })).toHaveCount(0);
    app.pixi.delayMs = 600;
    await card.getByRole("button", { name: "Accept" }).click();
    await expect(review(page)).toContainText("Accepted. It is being installed");
    await expect(review(page)).toContainText("Accepted. It is installed.");
    expect((await status(app)).environments[0]?.requested).toContain("meshio");
    expect(((await app.call("environments.suggestions", {})) as { suggestions: unknown[] }).suggestions).toEqual([]);
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });

  test("a rejected one changes nothing; one that fails says why and can be tried again", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"], makeDefault: true });
    suggest(app, ["pygmsh"]);
    suggest(app, ["r-desolve"], { environment: "ode", language: "r" });
    await openApp(page, app, "#/environments");
    const add = review(page).getByRole("article", { name: "Suggestion: add pygmsh" });
    const create = review(page).getByRole("article", { name: "Suggestion: create ode" });
    await expect(create).toContainText("to download.");
    await expect(tab(page, /Review/)).toContainText("2");
    await add.getByRole("button", { name: "Reject" }).click();
    await expect(review(page)).toContainText("Rejected.");
    await expect(tab(page, /Review/)).toContainText("1");
    app.pixi.failAdd = "The network cannot be reached.";
    await create.getByRole("button", { name: "Accept" }).click();
    await expect(create.getByRole("alert")).toContainText("The network cannot be reached.");
    delete app.pixi.failAdd;
    await create.getByRole("button", { name: "Accept" }).click();
    await expect(review(page)).toContainText("Accepted. It is installed.");
    const after = await status(app);
    expect(after.environments.map(({ name, requested }) => [name, requested.includes("pygmsh")])).toEqual([["fatigue-fe", false], ["ode", false]]);
    expect(after.default).toBe("fatigue-fe");
    // The conversation with the agent is one tab away.
    await tab(page, /Agent/).click();
    await expect(page.getByRole("tabpanel", { name: /Agent/ })).toBeVisible();
    await expect(review(page)).toBeHidden();
  });
});

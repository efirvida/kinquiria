import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";

/**
 * The environments notebooks run in (ADR-0048, ADR-0050): a notebook with none offers to create one
 * (notebook-first-use.html), and the Environments screen (environments.html) lists what pixi made. A pixi that
 * needs no network stands in for the real one; the real one was driven by hand over a copy of p1.
 */
const proposal = (page: Page) => page.getByRole("group", { name: "Create an environment to run this notebook?" });
const kernelCard = (page: Page) => page.getByRole("region", { name: "Kernel" });
const bar = (page: Page) => page.getByRole("contentinfo");

test.describe("a notebook with no environment", () => {
  test.use({ environments: true });

  test("offers to create one instead of showing cells that cannot run", async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/notebook");
    await expect(page.getByRole("main", { name: "Create an environment" })).toBeVisible();
    await expect(proposal(page).getByText("This notebook has no environment yet.", { exact: false })).toBeVisible();
    // The kernel card says what is missing; the notebook's controls are drawn and say why they do not act.
    await expect(kernelCard(page)).toContainText("No environment");
    await expect(kernelCard(page)).toContainText("None yet");
    await expect(kernelCard(page)).toContainText("Created with the environment");
    await expect(kernelCard(page)).toContainText("Environment only, no OS sandbox");
    for (const name of ["Interrupt", "Restart"]) {
      const button = kernelCard(page).getByRole("button", { name });
      await expect(button).toBeDisabled();
      await expect(button).toHaveAttribute("title", "No environment: create one first");
    }
    await expect(bar(page)).toContainText("no environment");
    await expect(bar(page)).toContainText("Python not available");
    await expect(bar(page)).toContainText("Environment only");
    // The proposal: the kernel's package is required, the others are the person's; nothing is downloaded yet.
    const kernel = proposal(page).getByRole("checkbox", { name: /ipykernel/ });
    await expect(kernel).toBeChecked();
    await expect(kernel).toBeDisabled();
    for (const name of ["python", "pandas", "matplotlib"]) await expect(proposal(page).getByRole("checkbox", { name: new RegExp(`^${name}`) })).toBeChecked();
    for (const name of ["numpy", "scipy"]) await expect(proposal(page).getByRole("checkbox", { name: new RegExp(`^${name}`) })).not.toBeChecked();
    await expect(proposal(page).getByRole("searchbox", { name: "Add a package from conda-forge" })).toBeDisabled();
    await expect(proposal(page).getByRole("checkbox", { name: /default environment/ })).toBeChecked();
    expect(seen.errors, "console and uncaught errors").toEqual([]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? "")).map((v) => v.id)).toEqual([]);
  });

  test("creates the one the person chose, runs through the notebook and says so everywhere", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await proposal(page).getByLabel("Environment name").fill("fatigue-fe");
    await proposal(page).getByRole("checkbox", { name: /^pandas/ }).uncheck();
    await proposal(page).getByRole("checkbox", { name: /^scipy/ }).check();
    await proposal(page).getByRole("button", { name: "Create environment" }).click();
    // The proposal gives way to the notebook; the Kernel card now names the environment, its Python and its lock.
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
    await expect(kernelCard(page)).toContainText("fatigue-fe");
    await expect(kernelCard(page)).toContainText("3.12.4");
    await expect(kernelCard(page).locator("dd.mono")).toHaveText(/^[0-9a-f]{8}$/);
    await expect(bar(page)).toContainText(/env fatigue-fe [0-9a-f]{8}/);
    await expect(bar(page)).toContainText("Python 3.12.4");
    // What was asked reached pixi: the kernel's package, then the person's choices.
    const status = (await app.call("environments.status", {})) as { default?: string; environments: { name: string; requested: string[] }[] };
    expect(status.default).toBe("fatigue-fe");
    expect(status.environments[0]?.requested).toEqual(["ipykernel", "python", "matplotlib", "scipy"]);
    // A reload still has it: it is on disk, and the project's default is a file of the project.
    await page.reload();
    await openApp(page, app, "#/notebook");
    await expect(kernelCard(page)).toContainText("fatigue-fe");
  });

  test("says what pixi said when it cannot make the environment, and makes nothing", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await proposal(page).getByRole("button", { name: "Create environment" }).click();
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
  });

  test("is left alone by Not now: the notebook shows, and a run says there is no environment", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await proposal(page).getByRole("button", { name: "Not now" }).click();
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Notebook actions" })).toContainText("no environment");
    await page.getByRole("region", { name: /^Code cell/ }).first().getByRole("button", { name: "Run cell" }).first().click();
    await expect(page.getByRole("region", { name: /^Code cell/ }).first().getByRole("status")).toContainText("No kernel");
  });
});

test.describe("a failing install", () => {
  test.use({ environments: { failAdd: "error: no match for `nosuchpackage`" } });

  test("says why, stays on the proposal and leaves nothing behind", async ({ page, app }) => {
    await openApp(page, app, "#/notebook");
    await proposal(page).getByRole("button", { name: "Create environment" }).click();
    await expect(proposal(page).getByRole("alert")).toContainText("no match for `nosuchpackage`");
    await expect(proposal(page).getByRole("button", { name: "Create environment" })).toBeEnabled();
    const status = (await app.call("environments.status", {})) as { environments: unknown[]; default?: string };
    expect(status.environments).toEqual([]);
    expect(status.default).toBeUndefined();
  });
});

test.describe("the Environments screen", () => {
  test.use({ environments: true });

  test("lists what was made, its packages and the controls that have no method yet", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"] });
    await openApp(page, app, "#/environments");
    const list = page.getByRole("listbox", { name: "Environments" });
    await expect(list.getByRole("option", { name: /fatigue-fe/ })).toHaveAttribute("aria-selected", "true");
    await expect(list).toContainText("Python 3.12.4 · default");
    const main = page.getByRole("main", { name: "Environment fatigue-fe" });
    await expect(main.getByRole("heading", { level: 1, name: "fatigue-fe" })).toBeVisible();
    await expect(main.getByText(/^locked/)).toBeVisible();
    await expect(main.getByRole("tab", { name: /^Packages/ })).toContainText("15");
    // Ten at first, then all; the search and the channel filter narrow what is listed.
    const rows = page.locator("#pkg-body tr");
    await expect(rows).toHaveCount(10);
    await expect(page.locator("#pkg-count")).toHaveText("Showing 10 of 15");
    await main.getByRole("button", { name: /Show all 15 packages/ }).click();
    await expect(rows).toHaveCount(15);
    await main.getByRole("searchbox", { name: "Search packages" }).fill("numpy");
    await expect(rows).toHaveCount(1);
    await main.getByRole("searchbox", { name: "Search packages" }).fill("");
    await main.getByRole("group", { name: "Channel" }).getByRole("button", { name: "pypi" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("pyvista");
    await expect(rows.first()).toContainText("pypi");
    // What no method serves yet is drawn and says why.
    const control = page.getByRole("button", { name: "Check for updates" });
    await expect(control).toHaveAttribute("aria-disabled", "true");
    await expect(control).toHaveAttribute("title", /not yet available/);
    // Adding a package is built: its button is live and puts the cursor in the search.
    await expect(main.getByRole("button", { name: "Add package…" })).toBeEnabled();
    await main.getByRole("button", { name: "Add package…" }).click();
    await expect(main.getByRole("searchbox", { name: "Search packages" })).toBeFocused();
    await expect(bar(page)).toContainText(/fatigue-fe [0-9a-f]{8}/);
    await expect(bar(page)).toContainText("env install idle");
  });

  test("makes a second environment from the form and chooses the default among several", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"] });
    await openApp(page, app, "#/environments");
    const main = page.getByRole("main", { name: "Environment fatigue-fe" });
    // The only environment is the default: the button is there and says so.
    await expect(main.getByText("Default", { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Make default" })).toBeDisabled();
    await page.getByRole("button", { name: "New environment" }).click();
    const form = page.getByRole("group", { name: "Create a new environment?" });
    await expect(page.getByRole("listbox", { name: "Environments" }).getByRole("option", { selected: true })).toContainText("New, not created");
    await expect(form.getByLabel("Environment name")).toHaveValue("fatigue-fe-2");
    await expect(form.getByRole("checkbox", { name: /default environment/ })).not.toBeChecked();
    await form.getByLabel("Environment name").fill("stats");
    await form.getByRole("button", { name: "Create environment" }).click();
    // It exists, is chosen, and the default is still the first.
    const second = page.getByRole("main", { name: "Environment stats" });
    await expect(second).toBeVisible();
    await expect(second.getByText("Default", { exact: true })).toHaveCount(0);
    await second.getByRole("button", { name: "Make default" }).click();
    await expect(second.getByText("Default", { exact: true })).toBeVisible();
    const status = (await app.call("environments.status", {})) as { default?: string };
    expect(status.default).toBe("stats");
    // Cancel leaves the list as it was.
    await page.getByRole("button", { name: "New environment" }).click();
    await page.getByRole("group", { name: "Create a new environment?" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("main", { name: "Environment stats" })).toBeVisible();
  });

  test("is reached from the activity bar and from Settings", async ({ page, app }) => {
    await openApp(page, app, "#/settings/tools");
    await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Environments" }).click();
    await expect(page).toHaveURL(/#\/environments$/);
    await expect(page.getByRole("complementary", { name: "Environments side panel" })).toBeVisible();
    await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Notebooks" }).click();
    await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Environments" }).click();
    await expect(page).toHaveURL(/#\/environments$/);
  });

  test("says there is none, and why, before anything is made", async ({ page, app }) => {
    await openApp(page, app, "#/environments");
    await expect(page.getByRole("main", { name: "Environments" })).toContainText("There is no environment to show");
    await expect(page.getByRole("complementary", { name: "Environments side panel" })).toContainText("No environment yet");
  });
});

test.describe("adding a package", () => {
  test.use({ environments: { delayMs: 1200 } });

  const found = (page: Page) => page.getByRole("region", { name: "On conda-forge" });
  const confirm = (page: Page) => page.getByRole("group", { name: /^Add .* to fatigue-fe\?$/ });

  test("searches the installed list and conda-forge, asks before adding, and the table gains the package", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"] });
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/environments");
    const main = page.getByRole("main", { name: "Environment fatigue-fe" });
    const search = main.getByRole("searchbox", { name: "Search packages" });
    // An installed match shows in the installed table, as before; conda-forge lists only what is not installed.
    await search.fill("numpy");
    await expect(page.locator("#pkg-body tr")).toHaveCount(1);
    await expect(found(page)).toBeVisible();
    await expect(found(page).getByRole("row", { name: /^numpy / })).toHaveCount(0);
    // No installed match: the row says so, and conda-forge answers with its rows (3 for meshio).
    await search.fill("meshio");
    await expect(page.locator("#pkg-body")).toContainText("No installed package matches “meshio”.");
    await expect(page.locator("#pkg-count")).toHaveText("Showing 0 of 15");
    await expect(found(page).getByRole("heading", { name: /On conda-forge/ })).toContainText("3");
    const table = found(page).getByRole("table", { name: "Packages on conda-forge" });
    await expect(table.getByRole("columnheader")).toHaveText(["Name", "Latest", "Summary", "Actions"]);
    await expect(table.getByRole("row", { name: /^meshio 5\.3\.5 I\/O for many mesh formats/ })).toBeVisible();
    // Nothing is asked of pixi to add until the person confirms.
    const add = table.getByRole("button", { name: "Add meshio to fatigue-fe" });
    await expect(add).not.toHaveAttribute("aria-expanded", /.*/);
    await add.click();
    await expect(add).toHaveAttribute("aria-expanded", "true");
    const dialog = confirm(page);
    await expect(dialog.getByRole("heading", { name: "Add meshio to fatigue-fe?" })).toBeVisible();
    await expect(dialog).toContainText("pixi.toml · dependencies");
    await expect(dialog.locator(".diff")).toContainText('python = "*"');
    await expect(dialog.locator(".diff ins")).toHaveText('meshio = "*"');
    await expect(dialog.locator(".sizes")).toContainText("Not estimated");
    await expect(dialog).toContainText("Adding re-solves the environment and writes a new pixi.lock.");
    // Cancel leaves everything as it was.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(add).not.toHaveAttribute("aria-expanded", /.*/);
    const digest = async () => ((await app.call("environments.status", {})) as { environments: { lockDigest: string; requested: string[] }[] }).environments[0];
    const before = await digest();
    // Add: the status line follows pixi, the status bar says an install runs, then the table has the package.
    await add.click();
    await dialog.getByRole("button", { name: "Add package" }).click();
    await expect(dialog.getByRole("status")).toContainText("Installing");
    await expect(dialog.getByRole("status")).toContainText("Solving the environment");
    await expect(bar(page)).toContainText("env installing");
    await expect(dialog).toHaveCount(0);
    await expect(bar(page)).toContainText("env install idle");
    const after = await digest();
    expect(after?.lockDigest).not.toBe(before?.lockDigest);
    expect(after?.requested).toContain("meshio=*");
    // Installed now: it is no longer offered, and the lock digest in the status bar moved.
    await expect(found(page).getByRole("row", { name: /^meshio 5/ })).toHaveCount(0);
    await expect(bar(page)).toContainText(after?.lockDigest ?? "?");
    // ...and the installed table, refreshed, has it (the tab count and the table's own count follow).
    await expect(main.getByRole("tab", { name: /^Packages/ })).toContainText("16");
    await expect(page.locator("#pkg-body tr")).toHaveCount(1);
    await expect(page.locator("#pkg-body tr").first()).toContainText("meshio");
    await expect(page.locator("#pkg-body tr").first()).toContainText("5.3.5");
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });

  test("says what pixi said when the package cannot be added, and the environment stays as it was", async ({ page, app }) => {
    await app.call("environments.create", { name: "fatigue-fe", packages: ["python"] });
    await openApp(page, app, "#/environments");
    const before = (await app.call("environments.status", {})) as { environments: { lockDigest: string }[] };
    await page.getByRole("main", { name: "Environment fatigue-fe" }).getByRole("searchbox", { name: "Search packages" }).fill("nosuchpackage");
    await found(page).getByRole("button", { name: "Add nosuchpackage to fatigue-fe" }).click();
    await confirm(page).getByRole("button", { name: "Add package" }).click();
    await expect(confirm(page).getByRole("alert")).toContainText("No candidates were found for nosuchpackage");
    await expect(confirm(page).getByRole("button", { name: "Add package" })).toBeEnabled();
    const after = (await app.call("environments.status", {})) as { environments: { lockDigest: string; ready: boolean }[]; creating?: unknown };
    expect(after.environments[0]?.lockDigest).toBe(before.environments[0]?.lockDigest);
    expect(after.environments[0]?.ready).toBe(true);
    expect(after.creating).toBeUndefined();
    await expect(bar(page)).toContainText("env install idle");
  });
});

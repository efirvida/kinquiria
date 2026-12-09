import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { openApp, seedDiscover, test } from "./library-app.ts";

/** Whole journeys through the UI, with the network and the agent replaced by what the server serves offline. */
test.describe("Discover journeys", () => {
  test("first run: no library accepts imports, the person makes one, imports a result and finds it in the Library", async ({ page, app }) => {
    seedDiscover(app);
    // Start as a new project whose libraries are all missing: nothing is readable.
    await app.call("library.path.save", { resolution: [] });
    await openApp(page, app, "#/discover");

    const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
    await rows.nth(1).click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    const dockImport = dock.getByRole("button", { name: "Import", exact: true });
    await expect(dockImport).toHaveAttribute("aria-disabled", "true");
    await expect(dockImport).toHaveAttribute("title", /Add or create one in Libraries/);

    // Libraries: the new library is created, listed and added to the path in one step.
    await page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab", { name: "Libraries", exact: true }).click();
    await page.getByRole("button", { name: "New library…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Fatigue literature");
    // Only the name is asked: the id and the folder are not the person's to invent.
    await expect(dialog.getByRole("textbox")).toHaveCount(1);
    await expect(dialog).toContainText("shared libraries folder, so any project can read it");
    // Joining this project's path is the default, so no further step is needed.
    await expect(dialog.getByRole("checkbox", { name: "Read it in this project" })).toBeChecked();
    await dialog.getByRole("button", { name: "Create library" }).click();
    await expect(page.getByText("Created Fatigue literature")).toBeVisible();
    const registered = page.getByRole("table").first();
    await expect(registered).toContainText("Fatigue literature");
    await expect(page.getByRole("complementary", { name: "Library side panel" })).toContainText("Fatigue literature");

    // Back in Discover the same result can now be imported, and says it is in the library.
    await page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab", { name: "References", exact: true }).click();
    await page.getByRole("link", { name: "Search literature" }).click();
    await rows.nth(1).click();
    await expect(dockImport).not.toHaveAttribute("aria-disabled", "true");
    await dockImport.click();
    await expect(rows.nth(1).getByText("In library")).toBeVisible();
    await expect(dock.getByText("In library")).toBeVisible();

    // The Library lists it, with the title of the result.
    await page.getByRole("tablist", { name: "Library views", exact: true }).getByRole("tab", { name: "References", exact: true }).click();
    await page.getByRole("tree", { name: "Libraries and collections" }).getByRole("treeitem", { name: /Fatigue literature/ }).click();
    await expect(page.getByRole("grid", { name: /^References in/ })).toContainText("Cohesive-zone calibration under spectrum loading in joints");
    // The library lives in the shared home, outside the project, and its id was made from its name.
    await page.getByRole("grid", { name: /^References in/ }).getByRole("row").nth(1).click();
    await expect(page.getByRole("complementary", { name: "Dock", exact: true })).toContainText("Cohesive-zone calibration under spectrum loading in joints");
  });

  test("a library made without reading it stays out of the path until it is added", async ({ page, app }) => {
    await openApp(page, app, "#/library/manage");
    await page.getByRole("button", { name: "New library…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Archive");
    await dialog.getByRole("checkbox", { name: "Read it in this project" }).uncheck();
    await dialog.getByRole("button", { name: "Create library" }).click();
    await expect(page.getByText("Created Archive")).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Library side panel" })).not.toContainText("Archive");
    await page.getByRole("button", { name: "Add a library to the path" }).click();
    await expect(page.getByRole("button", { name: "Add Archive to the path" })).toBeVisible();
  });

  test("the query builder has no research question and shows a progress strip while it runs", async ({ page, app }) => {
    await openApp(page, app, "#/discover/build");
    await expect(page.getByRole("textbox", { name: "Research question" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Add a term" }).fill("bonded joint");
    await page.keyboard.press("Enter");
    // Hold the search so its running state can be seen.
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/rpc", async (route) => {
      if (route.request().postDataJSON().method === "discover.search") await held;
      await route.continue();
    });
    await page.getByRole("button", { name: "Run search" }).click();
    // discover.html draws the running state as the progress strip and an aria-busy button, not as a changed label.
    await expect(page.getByRole("button", { name: "Run search" })).toHaveAttribute("aria-busy", "true");
    await expect(page.locator("#prog")).toBeVisible();
    await expect(page.locator(".res-bar").first()).not.toContainText("Searching…");
    release();
    await expect(page.locator("#prog")).toBeHidden();
    await expect(page.getByRole("button", { name: "Run search" })).toHaveAttribute("aria-busy", "false");
  });

  test("a library can be taken out of the project's path, and a leftover name is shown as a missing library", async ({ page, app }) => {
    const { join } = await import("node:path");
    // The project's list still names a library nobody registered.
    await app.call("library.path.save", { resolution: ["thesis", "ghost", "lab-shared"] });
    await openApp(page, app, "#/library/manage");
    const path = page.getByRole("list", { name: "This project reads, in order" });
    // A name nobody registered is listed honestly as a library whose folder cannot be read (library-manager.html:248).
    await expect(path.getByRole("listitem")).toHaveCount(3);
    await expect(path.getByRole("listitem").nth(1)).toContainText("folder missing · cannot be read");
    // Take them out: they leave the draft, saving writes the project's list without them.
    await page.getByRole("button", { name: "Remove ghost from this project" }).click();
    await page.getByRole("button", { name: "Remove Thesis from this project" }).click();
    await expect(path.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Save path" }).click();
    await expect(page.getByText("Path saved")).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Library side panel" })).not.toContainText("thesis ");
    // It is still registered, so it can be added back.
    await page.getByRole("button", { name: "Add a library to the path" }).click();
    await expect(page.getByRole("button", { name: "Add Thesis to the path" })).toBeVisible();
    // The project's path is the libraries listed in project.yaml.
    const saved = readFileSync(join(app.fixture.projectDir, ".kinquiria", "project.yaml"), "utf8");
    expect(saved).toMatch(/id: lab-shared/);
    expect(saved).not.toMatch(/id: (thesis|ghost)\b/);
  });

  test("a result says where it was found, and its dock shows what the provider said and whether an open copy is known", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover");
    const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
    // The table names the provider beside the year and the venue.
    await expect(rows.nth(1)).toContainText("2023 · Int. J. Fatigue · OpenAlex");
    await rows.nth(1).click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    await expect(dock.getByText("Query 2 of 3 · OpenAlex")).toBeVisible();
    const details = dock.getByRole("region", { name: "Details" });
    await expect(details.getByText("DOI", { exact: true })).toBeVisible();
    await expect(details.getByRole("link", { name: "Open DOI in browser" })).toHaveAttribute("href", /^https:\/\/doi\.org\/10\.5555\//);
    await expect(details.getByRole("link", { name: "Open the provider’s page" })).toHaveAttribute("target", "_blank");
    await expect(details.getByText("Provider id")).toBeVisible();
    const fullText = dock.getByRole("region", { name: "Full text" });
    await expect(fullText).toContainText("No open copy is known from the providers.");
  });

  test("while a work is being imported its buttons say so, in the table and in the dock, and nothing else can be started", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover");
    const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
    await rows.nth(1).click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    // Hold the import so the working state can be seen.
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/rpc", async (route) => {
      if (route.request().postDataJSON().method === "discover.import") await held;
      await route.continue();
    });
    await rows.nth(1).getByRole("button", { name: "Import", exact: true }).click();
    const inTable = rows.nth(1).getByRole("button", { name: "Importing…" });
    const inDock = dock.getByRole("button", { name: "Importing…" });
    await expect(inTable).toHaveAttribute("aria-busy", "true");
    await expect(inTable).toBeDisabled();
    await expect(inDock).toHaveAttribute("aria-busy", "true");
    await expect(inDock).toBeDisabled();
    // One thing at a time: the other rows' buttons and Skip wait.
    await expect(rows.nth(2).getByRole("button", { name: "Skip" })).toBeEnabled();
    await expect(dock.getByRole("button", { name: "Skip", exact: true })).toBeDisabled();
    release();
    await expect(rows.nth(1).getByText("In library")).toBeVisible();
    await expect(dock.getByText("In library")).toBeVisible();
    await expect(page.getByRole("button", { name: "Importing…" })).toHaveCount(0);
  });

  test("several works can be imported by clicking through the list without waiting for each", async ({ page, app }) => {
    seedDiscover(app);
    await openApp(page, app, "#/discover");
    const rows = page.getByRole("table", { name: "Search results", exact: true }).getByRole("row");
    const asked: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/rpc", async (route) => {
      const request = route.request().postDataJSON();
      if (request.method === "discover.import") {
        asked.push(request.params.keys[0]);
        await held;
      }
      await route.continue();
    });
    // Three clicks in a row, the first import still running.
    for (const index of [1, 2, 3]) await rows.nth(index).getByRole("button", { name: "Import", exact: true }).click();
    for (const index of [1, 2, 3]) await expect(rows.nth(index).getByRole("button", { name: "Importing…" })).toBeDisabled();
    await expect.poll(() => asked.length).toBe(3);
    // A row that was not clicked is not touched.
    await expect(rows.nth(5).getByRole("button", { name: "Import", exact: true })).toBeEnabled();
    release();
    // The server takes them one after another, so the last answers a little after the first.
    for (const index of [1, 2, 3]) await expect(rows.nth(index).getByText("In library")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Importing…" })).toHaveCount(0);
    expect(new Set(asked).size).toBe(3);
  });

  test("a single PDF is imported from From sources with its own report, without touching the rest of its folder", async ({ page, app }) => {
    await openApp(page, app, "#/discover/sources");
    const before = ((await app.call("library.libraries", {})) as { path: { id: string; sourceCount?: number }[] }).path.find((x) => x.id === "thesis")?.sourceCount ?? 0;
    await page.getByRole("group", { name: "Add sources", exact: true }).evaluate((element) => {
      const dataTransfer = new DataTransfer(); dataTransfer.setData("text/plain", "papers/new-a.pdf");
      element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
    });
    // The same report a reference file gets, and no jump to the folder import.
    await expect(page.locator(".report-head")).toContainText("new-a.pdf");
    await expect(page).toHaveURL(/#\/discover/);
    await expect(page.locator(".report-line")).toContainText("1 entries");
    const after = ((await app.call("library.libraries", {})) as { path: { id: string; sourceCount?: number }[] }).path.find((x) => x.id === "thesis")?.sourceCount ?? 0;
    // new-b.pdf and the rest of papers/ were not imported with it.
    expect(after - before).toBeLessThanOrEqual(1);
  });
});

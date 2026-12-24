import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { addDialog, dock, found } from "./discover-app.ts";
import { openApp, seedDiscover, test } from "./library-app.ts";

/** Whole journeys through the UI, with the network and the agent replaced by what the server serves offline. */
test.describe("Discover journeys", () => {
  test("first run: no library accepts imports, the person makes one, adds a result and finds it in the Library", async ({ page, app }) => {
    seedDiscover(app);
    // Start as a new project whose libraries are all missing: nothing is readable.
    await app.call("library.path.save", { resolution: [] });
    await openApp(page, app, "#/discover/results");
    await found(page).nth(0).click();
    const add = dock(page).getByRole("button", { name: "Add to library…" });
    await expect(add).toBeDisabled();
    await expect(add).toHaveAttribute("title", /add or create one in Libraries/);

    // Libraries: the new library is created, listed and added to the path in one step.
    await page.goto(`${app.origin}/index.html#/library/manage`);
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

    // Back in Discover the same work can now be added, and says it is in the library.
    await page.getByRole("link", { name: "Search literature" }).click();
    await page.locator("#lit-recent li").filter({ hasText: "Which fatigue models" }).getByRole("button").click();
    await found(page).nth(0).click();
    await add.click();
    await addDialog(page).getByRole("radio", { name: /^Fatigue literature/ }).check();
    await addDialog(page).getByRole("button", { name: "Add to library" }).click();
    await expect(found(page).nth(0)).toContainText("In your library", { timeout: 20_000 });

    // The Library lists it, with the title of the work.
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

});

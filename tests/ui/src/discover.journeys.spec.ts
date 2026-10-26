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

    // Libraries: the new library is created, listed, added to the path and saved.
    await page.getByRole("link", { name: "Manage libraries…" }).click();
    await page.getByRole("button", { name: "New library…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Fatigue literature");
    // The id and the folder follow the name.
    await expect(dialog.getByRole("textbox", { name: "Id", exact: true })).toHaveValue("fatigue-literature");
    await expect(dialog.getByRole("textbox", { name: "Folder, inside the project" })).toHaveValue("libs/fatigue-literature");
    await dialog.getByRole("button", { name: "Create library" }).click();
    await expect(page.getByText("Created Fatigue literature")).toBeVisible();
    const registered = page.getByRole("table").first();
    await expect(registered).toContainText("Fatigue literature");
    await page.getByRole("button", { name: "Add a library to the path" }).click();
    await page.getByRole("button", { name: "Add Fatigue literature to the path" }).click();
    await page.getByRole("button", { name: "Save path" }).click();
    await expect(page.getByRole("complementary", { name: "Library side panel" })).toContainText("Fatigue literature");

    // Back in Discover the same result can now be imported, and says it is in the library.
    await page.getByRole("link", { name: "Search literature" }).click();
    await rows.nth(1).click();
    await expect(dockImport).not.toHaveAttribute("aria-disabled", "true");
    await dockImport.click();
    await expect(rows.nth(1).getByText("In library")).toBeVisible();
    await expect(dock.getByText("In library")).toBeVisible();

    // The Library lists it, with the title of the result.
    await page.getByRole("list", { name: "Libraries" }).getByRole("button", { name: /Fatigue literature/ }).click();
    await expect(page.getByRole("grid", { name: /^References in/ })).toContainText("Cohesive-zone calibration under spectrum loading in joints");
  });
});

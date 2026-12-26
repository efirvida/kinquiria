import { expect } from "@playwright/test";
import { addDialog, dock, found } from "./discover-app.ts";
import { openApp, seedDiscover, test } from "./library-app.ts";

/** Whole journeys through the UI, with the network and the agent replaced by what the server serves offline. */
test.describe("Discover journeys", () => {
  test("first run: no library accepts imports, the person makes one, adds a result and finds it in the Library", async ({ page, app }) => {
    const run = seedDiscover(app);
    // Start as a new project whose libraries are all missing: nothing is readable.
    await app.call("library.path.save", { resolution: [] });
    await openApp(page, app, `#/discover/results/run/${run.id}`);
    await found(page).nth(0).click();
    const add = dock(page).getByRole("button", { name: "Add to library…" });
    await expect(add).toBeDisabled();
    await expect(add).toHaveAttribute("title", /add or create one in Libraries/);

    // Libraries: the new library is created, listed and added to the path in one step.
    await page.goto(`${app.origin}/index.html#/library/manage`);
    await page.getByRole("button", { name: "Add library", exact: true }).click();
    await page.getByRole("menuitem", { name: "New library…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Fatigue literature");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText("Fatigue literature was created and added last.")).toBeVisible();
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
    // It came with what the search said, not with what a file said, and the rest can be asked for.
    await expect(dock(page)).toContainText("Only what the search found is known");
    await expect(dock(page).getByRole("button", { name: "Complete this reference" })).toBeEnabled();
  });
});

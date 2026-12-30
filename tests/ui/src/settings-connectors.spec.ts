import { expect, type Page } from "@playwright/test";
import { connectorProgram, serveConnector } from "../../../packages/workbench-server/dist/connector-fixture.js";
import { type LibraryApp, openApp, test } from "./library-app.ts";

/** Settings › Library and sources › Connectors (ADR-0116): over programs that speak the protocol and stand in for the real ones. */
const rows = (page: Page) => page.getByRole("list", { name: "Your connectors" }).getByRole("listitem");
async function openAdd(page: Page, app: LibraryApp) {
  await openApp(page, app, "#/settings/sources/connectors");
  await page.getByRole("button", { name: "Add a connector…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a connector" });
  const fill = async (name: string, target: string) => {
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await dialog.getByRole("textbox", { name: "Command or address" }).fill(target);
  };
  return { dialog, fill, add: () => dialog.getByRole("button", { name: "Test and add" }).click() };
}

test("a program of this computer is added once it answers, tried again and removed", async ({ page, app }) => {
  const { dialog, fill, add } = await openAdd(page, app);
  await fill("Materials", "no-such-program");
  await add();
  await expect(dialog.getByText("The program no-such-program is not on this computer.")).toBeVisible();
  await expect(dialog.getByText("It runs on this computer with your account")).toBeVisible();
  await fill("Materials", connectorProgram(app.fixture.projectDir));
  await dialog.getByRole("textbox", { name: "Variables, if it needs them" }).fill("TOKEN=abcdefgh1234");
  await add();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("3 tools");
  await expect(page.locator("#connectors")).not.toContainText("abcdefgh");
  await page.getByRole("button", { name: "More for Materials" }).click();
  await page.getByRole("menuitem", { name: "Test" }).click();
  await expect(rows(page)).toContainText("Tested now: it works.");
  await page.getByRole("button", { name: "More for Materials" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(rows(page)).toHaveCount(0);
});

test("an address with an account opens its page in the browser, and is there when the person comes back", async ({ page, app, context }) => {
  const site = await serveConnector("account");
  try {
    const { dialog, fill, add } = await openAdd(page, app);
    await fill("Lab archive", site.address);
    await expect(dialog.getByLabel("Key, if it asks for one")).toBeVisible();
    // The page of the service says yes at once, and comes back to the application.
    const opened = context.waitForEvent("page");
    await add();
    await expect((await opened).getByText("go back to Kinquiria")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(rows(page)).toContainText("Lab archive");
    await expect(rows(page)).toContainText("3 tools");
  } finally {
    await site.close();
  }
});

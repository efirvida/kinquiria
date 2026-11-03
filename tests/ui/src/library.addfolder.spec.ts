import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createLibrary } from "../../../packages/library/dist/index.js";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openApp, test as base } from "./library-app.ts";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";

const test = base.extend<{ outside: string }>({
  outside: async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "wb-chosen-"));
    try { await use(dir); } finally { await rm(dir, { recursive: true, force: true }); }
  },
});

/** The HTTP stand-in answers only the native chooser; registration still goes to the real server. */
async function chooser(page: Page, answers: (string | null)[]) {
  await page.route("**/rpc", async (route) => {
    const request = route.request().postDataJSON();
    if (request.method !== "dialog.chooseFolder") return route.continue();
    await route.fulfill({ json: { id: request.id, ok: true, result: answers.shift() ?? null } });
  });
}

const dialogOf = (page: Page) => page.getByRole("dialog", { name: "Add an existing library", exact: true });

test("a chosen library outside the project is registered, then added to the path", async ({ page, app, outside }) => {
  const root = join(outside, "chosen-library");
  createLibrary({ root, id: "chosen-library", name: "Chosen library", ts: "2026-10-25T10:00:00.000Z" });
  const before = await app.call("library.libraries", {});
  await chooser(page, [root, null]);
  await openApp(page, app, "#/library/manage");
  const opener = page.getByRole("button", { name: "Add an existing folder…", exact: true });
  await opener.click();
  const dialog = dialogOf(page);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Choose folder…" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Add library", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Choose folder…" }).click();
  await expect(dialog.locator(".af-chosen")).toContainText(root);
  await expect(dialog.locator(".af-chosen b")).toHaveText("chosen-library");
  expect(await app.call("library.libraries", {})).toEqual(before);
  // Cancelling a second chooser keeps the selection, without registering it.
  await dialog.getByRole("button", { name: "Choose folder…" }).click();
  await expect(dialog.locator(".af-chosen")).toContainText(root);
  expect(await app.call("library.libraries", {})).toEqual(before);
  const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(violations).toEqual([]);
  await dialog.getByRole("button", { name: "Add library", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  const table = page.getByRole("table", { name: "Registered libraries" });
  await expect(table.getByRole("row", { name: /Chosen library/ })).toContainText(root);
  await expect(table.getByRole("row", { name: /Chosen library/ })).toContainText("not in this path");
  await page.getByRole("button", { name: "Add a library to the path", exact: true }).click();
  await page.getByRole("button", { name: "Add Chosen library to the path", exact: true }).click();
  await page.getByRole("button", { name: "Save path", exact: true }).click();
  await expect.poll(async () => ((await app.call("library.libraries", {})) as { path: { id: string }[] }).path.map((l) => l.id)).toEqual(["thesis", "lab-shared", "chosen-library"]);
});

test("a non-library shows the readable refusal and registers nothing; choosing again clears it", async ({ page, app }) => {
  const before = await app.call("library.libraries", {});
  await chooser(page, [app.fixture.projectDir, app.fixture.projectDir]);
  await openApp(page, app, "#/library/manage");
  await page.getByRole("button", { name: "Add an existing folder…", exact: true }).click();
  const dialog = dialogOf(page);
  await dialog.getByRole("button", { name: "Choose folder…" }).click();
  await dialog.getByRole("button", { name: "Add library", exact: true }).click();
  await expect(dialog.locator(".st.is-error")).toHaveText("This folder is not a library: an existing named library is required.");
  await expect(dialog.getByRole("button", { name: "Add library", exact: true })).toBeDisabled();
  expect(await app.call("library.libraries", {})).toEqual(before);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(violations).toEqual([]);
  await dialog.getByRole("button", { name: "Choose folder…" }).click();
  await expect(dialog.locator(".st.is-error")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await app.call("library.libraries", {})).toEqual(before);
});

test("New library still asks for a name and offers reading it in this project", async ({ page, app }) => {
  await openApp(page, app, "#/library/manage");
  await page.getByRole("button", { name: "New library…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New library", exact: true });
  await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toBeFocused();
  await expect(dialog.getByRole("checkbox", { name: "Read it in this project" })).toBeChecked();
  await expect(dialog.getByRole("button", { name: "Create library", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "New library…", exact: true })).toBeFocused();
});

test("Add folder visual evidence against the mockup", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({ colorScheme: info.project.name === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 } });
  try {
    await guardNetwork(context, server.origin, []);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library-manager.html?theme=${info.project.name}#folder`);
    await mockup.evaluate(() => document.fonts.ready);
    await openApp(page, app, "#/library/manage");
    await page.getByRole("button", { name: "Add an existing folder…", exact: true }).click();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("app-folder.png") });
    await mockup.screenshot({ path: info.outputPath("mockup-folder.png") });
    const appBox = await dialogOf(page).boundingBox();
    const mockBox = await mockup.locator("#add-folder").boundingBox();
    expect(appBox).toEqual(mockBox);
  } finally {
    await context.close();
    await server.close();
  }
});

test("cancelling the chooser or closing with the corner button changes nothing and restores focus", async ({ page, app }) => {
  const before = await app.call("library.libraries", {});
  await chooser(page, [null]);
  await openApp(page, app, "#/library/manage");
  const opener = page.getByRole("button", { name: "Add an existing folder…", exact: true });
  await opener.click();
  const dialog = dialogOf(page);
  await dialog.getByRole("button", { name: "Choose folder…" }).click();
  await expect(dialog.locator(".af-chosen")).toHaveText("No folder chosen.");
  await expect(dialog.getByRole("button", { name: "Add library", exact: true })).toBeDisabled();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await app.call("library.libraries", {})).toEqual(before);
});

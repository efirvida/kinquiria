import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fixturePdf } from "../../../packages/workbench-server/dist/fixture.js";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { startWithSources } from "./library-parity.ts";

/* Importing a folder of PDFs (folder-import.html): what the folder holds, how far the reading is, and one row per file. */

const files = (page: Page) => page.getByRole("grid", { name: "One row per file" });
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const folder = (page: Page) => page.getByRole("textbox", { name: "Folder", exact: true });
const start = (page: Page) => page.getByRole("button", { name: "Start import", exact: true });
async function begin(page: Page, app: LibraryApp, name: string): Promise<void> {
  await openApp(page, app, "#/library/import");
  await folder(page).fill(name);
  await page.keyboard.press("Enter");
  await start(page).click();
}

test("the page says what the folder holds before anything is read", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/library/import");
  await expect(start(page)).toBeDisabled();
  await folder(page).fill("papers");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^6 PDFs found, subfolders included\./)).toContainText("1 other file is not a PDF and stays out.");
  await expect(page.getByText(/^The network is off for this project: what the files say is kept/)).toBeVisible();
  await expect(start(page)).toBeEnabled();
  await folder(page).fill("nowhere");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("This folder is not there. Check the path, or choose it again.");
  await expect(start(page)).toBeDisabled();
  expect(seen.errors).toEqual([]);
});

test("the result has a row for every file, its groups filter it, and nothing enters a library by itself", async ({ page, app }) => {
  await begin(page, app, "papers");
  await expect(files(page)).toBeVisible({ timeout: 60_000 });
  await expect(files(page).getByRole("row")).toHaveCount(7);
  await expect(files(page).getByRole("row", { name: /broken\.pdf/ })).toContainText("Not read");
  await expect(files(page).getByRole("row", { name: /known\.pdf/ })).toContainText("Already in a library");
  await expect(page.getByRole("region", { name: "Result" })).toContainText("4 documents wait in Documents to review.");
  const show = page.getByRole("toolbar", { name: "Files" });
  await show.getByRole("button", { name: /^Not read/ }).click();
  await expect(files(page).getByRole("row")).toHaveCount(2);
  await expect(dock(page).getByRole("heading", { level: 2, name: "broken.pdf" })).toBeVisible();
  // What is in the file does not change by reading it again.
  await expect(dock(page)).toContainText("This file is not a PDF, though its name says so.");
  await expect(dock(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
  await show.getByRole("button", { name: /^All/ }).click();
  await expect(files(page).getByRole("row")).toHaveCount(7);
  // The arrows move through the files, and the dock follows.
  await files(page).getByRole("row", { selected: true }).focus();
  const first = await dock(page).getByRole("heading", { level: 2 }).textContent();
  await page.keyboard.press("ArrowDown");
  await expect(dock(page).getByRole("heading", { level: 2 })).not.toHaveText(first ?? "");
  const { documents } = (await app.call("imports.list", {})) as { documents: { state: string }[] };
  expect(documents.filter(({ state }) => state === "waiting")).toHaveLength(4);
  await page.getByRole("link", { name: "Go to Documents to review" }).click();
  await expect(page.getByRole("grid", { name: "Documents waiting for a library" }).getByRole("row")).toHaveCount(5);
});

test("Stop keeps what was read, Go on finishes it, and a reloaded window finds the import again", async ({ page, app }) => {
  // Enough files to be still reading them when a slow window gets to press Stop.
  await app.bigFolder("big", 240);
  await begin(page, app, "big");
  const progress = page.getByRole("region", { name: "Progress" });
  await expect(progress).toContainText(/File \d+ of 240/);
  await progress.getByRole("button", { name: "Stop" }).click();
  await expect(progress).toContainText(/Stopped after file \d+ of 240/, { timeout: 60_000 });
  await expect(progress).toContainText("nothing is added twice");
  await page.reload({ waitUntil: "load" });
  await expect(progress).toContainText(/Stopped after file \d+ of 240/);
  await progress.getByRole("button", { name: "Go on" }).click();
  await expect(files(page).getByRole("row")).toHaveCount(241, { timeout: 90_000 });
  const { documents } = (await app.call("imports.list", {})) as { documents: { source: string }[] };
  expect(new Set(documents.map(({ source }) => source)).size).toBe(documents.length);
});

test("the files read so far have their rows while the folder is read, and one of them can be told what it is", async ({ page, app }) => {
  await app.bigFolder("big", 600);
  await begin(page, app, "big");
  const progress = page.getByRole("region", { name: "Progress" });
  const result = page.getByRole("region", { name: "Result" });
  await expect(files(page).getByRole("row").nth(3)).toBeVisible({ timeout: 60_000 });
  await expect(progress.getByRole("button", { name: "Stop" })).toBeVisible();
  // Nothing is chosen while the list grows, and the sentence of the result is not said yet.
  await expect(dock(page)).toContainText("Select a file of the result to see it here.");
  await expect(result).not.toContainText("Every file has a row here.");
  await files(page).getByRole("row", { name: /copy-001\.pdf/ }).click();
  await dock(page).getByRole("textbox", { name: "DOI or title" }).fill("Fatigue of bonded joints");
  await dock(page).getByRole("button", { name: "Find", exact: true }).click();
  await expect(dock(page).getByRole("status")).toContainText("The title is kept as you typed it.", { timeout: 60_000 });
  await expect(progress.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(files(page).getByRole("row", { selected: true })).toContainText("copy-001.pdf");
  const before = await files(page).getByRole("row").count();
  await expect.poll(() => files(page).getByRole("row").count()).toBeGreaterThan(before);
  await progress.getByRole("button", { name: "Stop" }).click();
  await expect(progress).toContainText(/Stopped after file \d+ of 600/, { timeout: 60_000 });
  // What was read stays in view after Stop, and the reading did not undo what the person typed.
  await expect(files(page).getByRole("row", { name: /copy-001\.pdf/ })).toBeVisible();
  const { documents } = (await app.call("imports.list", {})) as { documents: { source: string; fields: { title?: string } }[] };
  expect(documents.find(({ source }) => source.endsWith("copy-001.pdf"))?.fields.title).toBe("Fatigue of bonded joints");
});

test("with the network off a DOI and a title are kept as typed, and half a DOI is refused", async ({ page, app }) => {
  await begin(page, app, "papers");
  await expect(files(page)).toBeVisible({ timeout: 60_000 });
  await files(page).getByRole("row", { name: /Incomplete/ }).first().click();
  const field = dock(page).getByRole("textbox", { name: "DOI or title" });
  const find = dock(page).getByRole("button", { name: "Find", exact: true });
  await field.fill("10.12");
  await find.click();
  await expect(dock(page).getByRole("alert")).toContainText("This is not a full DOI.");
  await field.fill("10.5555/typed.1");
  await find.click();
  await expect(dock(page).getByRole("status")).toContainText("The network is off for this project, so nothing was looked up.");
  const kept = async () => ((await app.call("imports.list", {})) as { documents: { fields: { doi?: string; title?: string }; typed: string[] }[] }).documents;
  expect((await kept()).filter(({ fields }) => fields.doi === "10.5555/typed.1")).toHaveLength(1);
  await field.fill("Fatigue of bonded joints");
  await find.click();
  await expect.poll(async () => (await kept()).filter(({ fields, typed }) => fields.title === "Fatigue of bonded joints" && typed.includes("title")).length).toBe(1);
});

test("with the network on, the DOI typed for a file brings what the sources know of it", async ({ page }) => {
  const app = await startWithSources("answer");
  try {
    await begin(page, app, "papers");
    await expect(files(page)).toBeVisible({ timeout: 60_000 });
    const row = files(page).getByRole("row", { name: /Incomplete/ }).first();
    const name = (await row.locator(".cell-title").textContent()) ?? "";
    await row.click();
    await dock(page).getByRole("textbox", { name: "DOI or title" }).fill("10.5555/typed.1");
    await dock(page).getByRole("button", { name: "Find", exact: true }).click();
    await expect(files(page).getByRole("row", { name })).toContainText("Ready");
    await expect(files(page).getByRole("row", { name })).toContainText(/Costa.* and Ribeiro/);
  } finally {
    await app.close();
  }
});

test("a file whose title several works have is settled by the person: one of them, or none", async ({ page }) => {
  const app = await startWithSources("nothing");
  try {
    const heading = "Cohesive-zone calibration for mixed-mode fatigue delamination in bonded joints";
    for (const name of ["one", "two"])
      await writeFile(join(app.fixture.projectDir, "papers", `which-${name}.pdf`), fixturePdf(`Text ${name}. The joints were tested until they failed in fatigue. `.repeat(4), heading));
    await begin(page, app, "papers");
    await expect(files(page)).toBeVisible({ timeout: 60_000 });
    const list = dock(page).getByRole("list", { name: "Works that could be this file" });
    await files(page).getByRole("row", { name: /which-one\.pdf.*2 works could be this file/ }).click();
    await list.getByRole("button", { name: "It is this one" }).first().click();
    await expect(dock(page).getByRole("status")).toHaveText(`Settled by you. ${heading}`);
    await expect(files(page).getByRole("row", { name: /which-one\.pdf.*Ready/ })).toBeVisible();
    await files(page).getByRole("row", { name: /which-two\.pdf.*2 works could be this file/ }).click();
    await dock(page).getByRole("button", { name: "Neither: keep it as a new work" }).click();
    await expect(dock(page).getByRole("status")).toHaveText("Settled by you. Kept as a new work.");
  } finally {
    await app.close();
  }
});

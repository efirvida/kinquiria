import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { cellsOf, seedAnalysis } from "./analysis-parity.ts";
import { farTree, place } from "./far-folder-parity.ts";
import { dialog, FAR_FOLDERS, main } from "./far-folder-steps.ts";
import { openEditor } from "./notebook-cells.ts";
import { openApp, test } from "./library-app.ts";

/** Analysis in a machine of Google Colab (ADR-0108, decision 21; analysis-folder.html#choose-colab), against the stand-in of its program. */
test.use({ environments: true, clock: "real" });
test.skip(!FAR_FOLDERS, "the stand-in is of Linux, with the server of SFTP");

test("a machine of Google is the folder of the analysis, from the first file to giving it back", async ({ page, app }) => {
  await seedAnalysis(app, "script");
  const google = join(app.cluster, "colab", "machines");
  const ours = () => readdirSync(google).filter((name) => name !== "mine");
  const here = join(app.fixture.projectDir, "data", "joint");
  mkdirSync(here, { recursive: true });
  writeFileSync(join(here, "coupons.csv"), "a,b\n1,2\n");
  writeFileSync(join(here, "count.py"), "print(len(open('data/joint/coupons.csv').readlines()), 'lines')\n");
  await app.call("computers.add", { service: "colab", name: "Google Colab", folder: "/content/kq", before: "" });
  await openApp(page, app, "#/notebook");

  const get = async (kind: string) => {
    const asked = dialog(page, "Work in a folder of another computer");
    await expect(asked.getByRole("combobox", { name: "Computer" })).toHaveValue("Google Colab");
    await asked.getByRole("combobox", { name: "Machine" }).selectOption(kind);
    await asked.getByRole("button", { name: "Get the machine" }).click();
    return asked;
  };
  await place(page, "A folder of another computer…");
  // What Google says no to is said, and another kind can be chosen.
  await expect((await get("A100")).getByRole("alert")).toContainText("rejected accelerator");
  await expect(await get("CPU")).toHaveCount(0);
  await expect(page.getByText("This folder is empty.")).toBeVisible();
  const [machine = ""] = ours();

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Copy from the project…" }).click();
  const copy = dialog(page, "Copy from the project");
  await copy.getByRole("combobox", { name: "File or folder of the project" }).fill("data/joint");
  await expect(copy.locator(`datalist option[value="data/joint"]`)).toBeAttached();
  await copy.getByRole("textbox", { name: "Folder of content" }).fill("data");
  await copy.getByRole("button", { name: "Copy" }).click();
  await expect(copy).toHaveCount(0);
  expect(readFileSync(join(google, machine, "content/data/joint/coupons.csv"), "utf8")).toBe("a,b\n1,2\n");
  await farTree(page, "joint").click();
  await farTree(page, "count.py").click();
  await main(page).getByRole("button", { name: "Run", exact: true }).click();
  await expect(main(page).getByRole("log", { name: "What it printed" })).toContainText("2 lines");

  // Google ends it: it is said, and another one takes its place.
  rmSync(join(google, machine), { recursive: true });
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("complementary", { name: "Analysis side panel" }).getByRole("alert").getByText("The machine of Google Colab ended, and its files with it.")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Get another machine…" }).click();
  await expect(await get("T4")).toHaveCount(0);
  await expect(page.getByText("This folder is empty.")).toBeVisible();
  const [next = ""] = ours();
  expect(next).not.toBe(machine);

  // What was written in a notebook and is not saved would go with the machine: it is asked first.
  const cells = { cells: [{ cell_type: "code", id: "a", metadata: {}, execution_count: null, outputs: [], source: ["x = 1"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 };
  writeFileSync(join(google, next, "content/try.ipynb"), JSON.stringify(cells));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await farTree(page, "try.ipynb").click();
  await openEditor(cellsOf(page).first());
  await page.keyboard.press("Control+End");
  await page.keyboard.type("23");
  await place(page, "Give the machine back…");
  const unsaved = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await expect(unsaved).toContainText("try.ipynb");
  await unsaved.getByRole("button", { name: "Don’t save" }).click();
  await dialog(page, "Give the machine back to Google?").getByRole("button", { name: "Give it back" }).click();
  await expect(page.getByRole("button", { name: "Where the analysis is" }).or(page.locator(".an-place").first())).toContainText("This project");
  expect(existsSync(join(google, next))).toBe(false);
});

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { choose, more, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { clamp, specimen } from "./mesh-fixture.ts";

/** A mesh in Files (files-media.html#mesh, #mesh-cut, #mesh-plain): turned, coloured by its numbers, cut, and saved as a picture. */
test.use({ agent: { version: 1, steps: [] } });

function seeded(app: LibraryApp): string {
  const data = join(app.fixture.projectDir, "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "specimen.vtu"), specimen());
  writeFileSync(join(data, "clamp.stl"), clamp());
  writeFileSync(join(data, "half.vtu"), specimen().slice(0, 4000));
  return data;
}
const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const drawn = (page: Page) => viewer(page).getByRole("img", { name: / in 3D/ });
const foot = (page: Page) => viewer(page).locator(".drawn-foot");
/** What is seen, once two looks are the same. */
async function seen(page: Page): Promise<string> {
  let before = "";
  for (;;) {
    const now = (await drawn(page).screenshot()).toString("base64");
    if (now === before) return now;
    before = now;
    await page.waitForTimeout(150);
  }
}

test("a mesh is turned, coloured by any of its numbers, and cut to see inside", async ({ page, app }) => {
  const errors = await watch(page, app.origin);
  seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/specimen.vtu");
  const [least, greatest] = ["Darkest", "Brightest"].map((name) => foot(page).getByRole("textbox", { name }));
  await expect(least!).toHaveValue("0.0243");
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock).toContainText("720 cells");
  await expect(dock).toContainText("120 × 25 × 13.99");
  await expect(dock).toContainText("Peel stress, MPa; Shear stress, MPa; U");
  const first = await seen(page);

  await foot(page).getByLabel("Colour").selectOption("Shear stress, MPa");
  await expect(least!).toHaveValue("-6");
  await expect(greatest!).toHaveValue("6");
  const shear = await seen(page);
  expect(shear).not.toBe(first);
  await foot(page).getByLabel("Colour").selectOption("U, size");
  await expect(least!).toHaveValue("0.0009");
  await expect(greatest!).toHaveValue("1");
  await foot(page).getByLabel("Colour").selectOption("None");
  await expect(foot(page).locator(".drawn-ramp")).toHaveCount(0);
  const bare = await seen(page);
  await foot(page).getByLabel("Colour").selectOption("Peel stress, MPa");
  expect(await seen(page)).toBe(first);
  expect(bare).not.toBe(first);
  // The same colours for the same numbers in two runs: the limits are written by hand, and one that goes past the other takes it along.
  const all = await greatest!.inputValue();
  await greatest!.fill("20");
  await greatest!.press("Enter");
  expect(await seen(page)).not.toBe(first);
  await expect(greatest!).toHaveValue("20");
  await least!.fill("101325");
  await least!.press("Enter");
  await expect(least!).toHaveValue("101325");
  await expect(greatest!).toHaveValue("101345");
  await more(page, "More for this file");
  await choose(page, "Scale: min–max");
  await expect(greatest!).toHaveValue(all);
  expect(await seen(page)).toBe(first);

  await drawn(page).focus();
  await page.keyboard.press("ArrowRight");
  expect(await seen(page)).not.toBe(first);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("+");
  expect(await seen(page)).not.toBe(first);
  await page.keyboard.press("Control+0");

  await foot(page).getByLabel("Cutting plane").selectOption("Across x");
  const where = foot(page).getByRole("slider", { name: "Where it is cut" });
  await expect(where).toHaveValue("60");
  const half = await seen(page);
  await where.focus();
  await page.keyboard.press("Home");
  expect(await seen(page)).not.toBe(half);
  await foot(page).getByLabel("Cutting plane").selectOption("None");
  await expect(where).toHaveCount(0);

  await more(page, "More for this file");
  await choose(page, "Look along z");
  expect(await seen(page)).not.toBe(first);
  const { violations } = await new AxeBuilder({ page }).include(".drawn").analyze();
  expect(violations).toEqual([]);
  expect(errors).toEqual({ errors: [], failed: [], forbidden: [] });
});

test("the view is saved as a picture beside the mesh, which opens", async ({ page, app }) => {
  const data = seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/specimen.vtu");
  await expect(foot(page).locator(".drawn-ramp")).toBeVisible();
  await seen(page);
  await more(page, "More for this file");
  await choose(page, "Save this view as a picture");
  await expect(viewer(page).getByRole("img", { name: "specimen.png" })).toBeVisible();
  expect(existsSync(join(data, "specimen.png"))).toBe(true);
  expect(readFileSync(join(data, "specimen.png")).length).toBeGreaterThan(5000);
});

test("a mesh with no numbers has no colours to choose, and one that is cut short says why it is not drawn", async ({ page, app }) => {
  seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/clamp.stl");
  await expect(drawn(page)).toBeVisible();
  await expect(foot(page).getByLabel("Colour")).toHaveCount(0);
  await openFiles(page, "data/half.vtu");
  await expect(viewer(page)).toContainText("The file ends before what it says it has.");
  await expect(drawn(page)).toHaveCount(0);
});

test("a mesh that is written as text opens as text, and one of bytes does not offer it", async ({ page, app }) => {
  seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/specimen.vtu");
  await more(page, "More for this file");
  await page.getByRole("menuitem", { name: "Open as" }).hover();
  await page.getByRole("menuitemradio", { name: "Text" }).click();
  await expect(viewer(page)).toContainText("VTKFile");
  await openFiles(page, "data/clamp.stl");
  await more(page, "More for this file");
  await page.getByRole("menuitem", { name: "Open as" }).hover();
  await expect(page.getByRole("menuitemradio", { name: "Mesh in 3D" })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Text" })).toHaveCount(0);
});

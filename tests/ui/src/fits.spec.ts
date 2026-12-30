import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { choose, more, openFiles } from "./files-parity.ts";
import { field, SIDE, STAR } from "./fits-fixture.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

/** A FITS file in Files (files-media.html#fits, #fits-table): a picture that is moved, brought near and lit, and a table. */
test.use({ agent: { version: 1, steps: [] } });

function seeded(app: LibraryApp): string {
  const data = join(app.fixture.projectDir, "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "m31-field.fits"), field());
  writeFileSync(join(data, "half.fits"), field().subarray(0, 2880 * 40));
  return data;
}
const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const sky = (page: Page) => viewer(page).getByRole("img", { name: "Part 1 of m31-field.fits" });
const foot = (page: Page) => viewer(page).locator(".drawn-foot");
const under = (page: Page) => viewer(page).locator(".drawn-under");
/** What is seen, once two looks are the same. */
async function seen(page: Page): Promise<string> {
  let before = "";
  for (;;) {
    const now = (await sky(page).screenshot()).toString("base64");
    if (now === before) return now;
    before = now;
    await page.waitForTimeout(200);
  }
}

test("the picture is lit, moved and brought near, and says what is under the pointer", async ({ page, app }) => {
  const errors = await watch(page, app.origin);
  const data = seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/m31-field.fits");
  await expect(foot(page).getByLabel("Darkest")).toBeVisible();
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock).toContainText("1,536 × 1,117");
  await expect(dock).toContainText("M 31 field");
  const first = await seen(page);

  // The star at the middle, from the whole picture: what is there, and where in the sky.
  const box = (await sky(page).boundingBox())!;
  const scale = Math.min(box.width / SIDE.width, box.height / SIDE.height);
  const at = (x: number, y: number): [number, number] => [
    box.x + box.width / 2 + (x - 0.5 - SIDE.width / 2) * scale,
    box.y + box.height / 2 - (y - 0.5 - SIDE.height / 2) * scale,
  ];
  await page.mouse.move(...at(STAR.x, STAR.y));
  await expect(under(page)).toContainText(/x 7(6[789]|7[01]), y 5(5[89]|6[012])/);
  await expect(under(page)).toContainText("00h42m44");
  await expect(under(page)).toContainText("+41°16′0");
  // Near, each number is itself.
  for (let n = 0; n < 12; n++) await page.mouse.wheel(0, -300);
  await expect(under(page)).toContainText(new RegExp(`y 5\\d\\d · ${STAR.value} ·`), { timeout: 10_000 });
  expect(await seen(page)).not.toBe(first);
  await sky(page).focus();
  const before = await under(page).textContent();
  await page.keyboard.press("ArrowRight");
  await expect(under(page)).not.toHaveText(before!);
  await page.mouse.move(0, 0);
  await viewer(page).getByRole("button", { name: "Fit to the window" }).click();
  await page.mouse.move(0, 0);
  expect(await seen(page)).toBe(first);
  await sky(page).focus();
  await page.keyboard.press("+");
  await page.keyboard.press("Control+0");
  expect(await seen(page)).toBe(first);

  // The second button changes the light, and moves nothing.
  const [darkest, brightest] = [foot(page).getByLabel("Darkest"), foot(page).getByLabel("Brightest")];
  const light = [await darkest.inputValue(), await brightest.inputValue()];
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(box.x + 260, box.y + 230, { steps: 4 });
  await page.mouse.up({ button: "right" });
  expect([await darkest.inputValue(), await brightest.inputValue()]).not.toEqual(light);
  await page.mouse.move(0, 0);
  await more(page, "More for this file");
  await choose(page, "Scale: 99.5 %");
  expect(await seen(page)).toBe(first);

  await foot(page).getByLabel("Scale").selectOption("Logarithm");
  expect(await seen(page)).not.toBe(first);
  await foot(page).getByLabel("Scale").selectOption("Linear");
  await foot(page).getByLabel("Colours").selectOption("Viridis");
  expect(await seen(page)).not.toBe(first);
  await foot(page).getByLabel("Colours").selectOption("Greys");
  const dark = foot(page).getByLabel("Darkest");
  const said = await dark.inputValue();
  await dark.fill("nothing");
  await dark.press("Enter");
  await expect(dark).toHaveValue(said);
  await dark.fill("150");
  await dark.press("Enter");
  expect(await seen(page)).not.toBe(first);
  await more(page, "More for this file");
  await choose(page, "Scale: 99.5 %");
  await expect(dark).toHaveValue(said);
  expect(await seen(page)).toBe(first);

  await more(page, "More for this file");
  await choose(page, "Save this view as a picture");
  await expect(viewer(page).getByRole("img", { name: "m31-field.png" })).toBeVisible();
  expect(existsSync(join(data, "m31-field.png"))).toBe(true);
  expect(errors).toEqual({ errors: [], failed: [], forbidden: [] });
});

test("the table of the file has its numbers whole, and its texts from the left", async ({ page, app }) => {
  seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/m31-field.fits");
  await viewer(page).getByRole("button", { name: "STARS" }).click();
  const table = viewer(page).getByRole("table");
  await expect(table.getByRole("row").nth(2)).toHaveText("2115292150460684697710.701120.0931star 1");
  await expect(table.getByRole("cell", { name: "star 1" })).not.toHaveClass(/\br\b/);
  await expect(table.getByRole("cell", { name: "0.0931" })).toHaveClass(/\br\b/);
  const audit = await new AxeBuilder({ page }).include("main").analyze();
  expect(audit.violations.map(({ id }) => id)).toEqual([]);
});

test("a file that is cut says so", async ({ page, app }) => {
  seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/half.fits");
  await expect(viewer(page)).toContainText("The file ends before what it says it has.");
});

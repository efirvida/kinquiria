import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { choose, more, openFiles } from "./files-parity.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { adhesin, binders } from "./molecule-fixture.ts";

/** A molecule in Files (files-media.html#molecule, #molecule-small): turned, shown and coloured in the ways of its programs. */
test.use({ agent: { version: 1, steps: [] } });

function seeded(app: LibraryApp): string {
  const data = join(app.fixture.projectDir, "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "adhesin.pdb"), adhesin());
  writeFileSync(join(data, "binders.sdf"), binders());
  writeFileSync(join(data, "powder.cif"), "data_powder\n_pd_meas_2theta_range_min 5.0\n");
  return data;
}
const viewer = (page: Page) => page.getByRole("main", { name: "File viewer" });
const drawn = (page: Page) => viewer(page).getByRole("img", { name: / in 3D/ });
const foot = (page: Page) => viewer(page).locator(".drawn-foot");
const under = (page: Page) => viewer(page).locator(".drawn-under");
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

test("a protein is seen as its chains, and shown and coloured in other ways", async ({ page, app }) => {
  const errors = await watch(page, app.origin);
  const data = seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/adhesin.pdb");
  await expect(foot(page).getByLabel("Shown as")).toHaveValue("cartoon");
  const dock = page.getByRole("complementary", { name: "Dock" });
  await expect(dock).toContainText("815 atoms");
  await expect(dock).toContainText("A, B");
  await expect(dock).toContainText("162");
  const looks = new Set([await seen(page)]);
  for (const look of ["Sticks", "Balls and sticks", "Spheres", "Lines"]) {
    await foot(page).getByLabel("Shown as").selectOption(look);
    looks.add(await seen(page));
  }
  await foot(page).getByLabel("Shown as").selectOption("Cartoon");
  for (const colour of ["Secondary structure", "Place in the chain", "B factor"]) {
    await foot(page).getByLabel("Colour").selectOption(colour);
    looks.add(await seen(page));
  }
  await expect(foot(page).locator(".tnum")).toHaveText("1240");
  expect(looks.size).toBe(8);

  const before = await seen(page);
  await drawn(page).focus();
  await page.keyboard.press("ArrowRight");
  const turned = await seen(page);
  expect(turned).not.toBe(before);
  await page.keyboard.press("+");
  expect(await seen(page)).not.toBe(turned);
  // The wheel brings near as in the other drawings, and the page of the program does not move with it.
  await page.keyboard.press("-");
  expect(await seen(page)).toBe(turned);

  await more(page, "More for this file");
  await choose(page, "Water");
  expect(await seen(page)).not.toBe(turned);
  await more(page, "More for this file");
  await choose(page, "Save this view as a picture");
  await expect(page.getByRole("tab", { name: /^adhesin.*\.png/ })).toHaveAttribute("aria-selected", "true");
  expect(existsSync(join(data, "adhesin.png"))).toBe(true);
  expect(errors.errors).toEqual([]);
  expect(errors.forbidden).toEqual([]);
});

test("the molecules of one file are gone through, and two atoms say how far they are", async ({ page, app }) => {
  const errors = await watch(page, app.origin);
  seeded(app);
  await openApp(page, app, "#/files");
  await openFiles(page, "data/binders.sdf");
  await expect(foot(page).getByLabel("Shown as")).toHaveValue("balls");
  await expect(foot(page).getByLabel("Colour").getByRole("option")).toHaveText(["Element"]);
  const first = await seen(page);
  // Along a line that crosses the ring, the atoms are found under the pointer.
  const box = (await drawn(page).boundingBox())!;
  const atoms: [number, string][] = [];
  for (let x = box.x + 20; x < box.x + box.width - 20 && atoms.length < 2; x += 12) {
    await page.mouse.move(x, box.y + box.height / 2);
    await page.waitForTimeout(90);
    const said = (await under(page).count()) === 0 ? "" : await under(page).innerText();
    if (/^C \d+$/.test(said) && atoms.every(([, one]) => one !== said)) atoms.push([x, said]);
  }
  expect(atoms.map(([, one]) => one).toSorted()).toEqual(["C 1", "C 4"]);
  await page.mouse.click(atoms[1]![0], box.y + box.height / 2);
  await page.mouse.move(box.x + 4, box.y + 4);
  await expect(under(page)).toHaveText(`${atoms[1]![1]} · press another atom to measure`);
  await page.mouse.move(atoms[0]![0], box.y + box.height / 2, { steps: 4 });
  await expect(under(page)).toHaveText(`${atoms[0]![1]} · 2.78 Å from ${atoms[1]![1]}`);
  // The second one is kept too, and Escape leaves both.
  await page.mouse.click(atoms[0]![0], box.y + box.height / 2);
  await page.mouse.move(box.x + 4, box.y + 4);
  await expect(under(page)).toHaveText(`${atoms[0]![1]} · 2.78 Å from ${atoms[1]![1]}`);
  await expect(page.locator(".stage-3d")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(under(page)).toHaveCount(0);

  await foot(page).getByLabel("Model, of 2").fill("2");
  await page.mouse.move(0, 0);
  expect(await seen(page)).not.toBe(first);
  await expect(under(page)).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).include("main").analyze();
  expect(violations).toEqual([]);

  await openFiles(page, "data/powder.cif");
  await expect(viewer(page)).toContainText("It has no atoms that can be read.");
  await viewer(page).getByRole("button", { name: "Open as text" }).click();
  await expect(viewer(page).locator(".monaco-editor")).toBeVisible();
  expect(errors.errors).toEqual([]);
});

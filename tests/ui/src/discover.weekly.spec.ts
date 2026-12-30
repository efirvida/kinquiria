import { expect, type Page } from "@playwright/test";
import { answer, found, only, search, sent, show, term, work } from "./discover-app.ts";
import { openApp, startLibraryApp, test } from "./library-app.ts";

/*
 * New works every week (ADR-0020 decisions 1, 5 and 6; ADR-0074 decision 7): the tick in Save, the run a week later, the
 * item in For you, the marks in the list, and a source that does not answer. OpenAlex is invented here, and so is the clock.
 */
async function start() {
  const world = { now: new Date(), works: [100, 101], down: false, journal: {} };
  const app = await startLibraryApp({
    now: () => world.now,
    savedWatch: { first: 50, every: 50 },
    discoverHttp: {
      async get(url) {
        if (url.includes("doi.org/")) return { status: 200, headers: {}, body: JSON.stringify({ responseCode: 1 }) };
        return world.down ? { status: 403, headers: {}, body: "" } : answer(world.works.map((id) => (id === 100 ? { ...work(id), ...world.journal } : work(id))));
      },
    },
  });
  const forward = (days: number) => {
    world.now = new Date(world.now.getTime() + days * 86_400_000);
  };
  return { app, world, forward };
}
const saveMenu = (page: Page) => page.getByRole("menu", { name: "Save this search" });
const weekly = (page: Page) => saveMenu(page).getByRole("checkbox", { name: "Look for new works every week" });
const forYou = (page: Page) => page.getByRole("dialog", { name: "For you" });
const bell = (page: Page) => page.getByRole("button", { name: /^For you/ });
const openSave = (page: Page) => page.getByRole("button", { name: "Save", exact: true }).click();
async function searchAndSave(page: Page) {
  await term(page, "mesh");
  await only(page, "OpenAlex");
  await search(page).click();
  await expect(found(page)).toHaveCount(2);
  await openSave(page);
  await expect(weekly(page)).toBeChecked();
  await saveMenu(page).getByRole("textbox", { name: "Name" }).fill("Mesh, weekly");
  await saveMenu(page).getByRole("button", { name: "Save search" }).click();
  await expect(page.getByText("Saved as Mesh, weekly.")).toBeVisible();
  await page.getByRole("button", { name: "New search" }).click();
}

test("a watched search runs again a week later, and For you leads to what is new", async ({ page }) => {
  const { app, world, forward } = await start();
  try {
    const calls = sent(page);
    await openApp(page, app, "#/discover/build");
    await searchAndSave(page);
    await expect(bell(page)).toHaveAccessibleName(/^For you/);

    world.works = [100, 101, 102];
    forward(7);
    await bell(page).click();
    const item = forYou(page).getByRole("listitem").filter({ hasText: "1 new work" });
    await expect(item).toContainText("Mesh, weekly", { timeout: 15_000 });
    await item.getByRole("link").click();

    await expect(page.getByRole("heading", { level: 1, name: "Mesh, weekly" })).toBeVisible();
    await expect(found(page)).toHaveCount(3);
    await expect(page.locator(".lit-head")).toContainText("1 new since");
    await expect(found(page).filter({ hasText: "Journey paper 102" }).getByText("New", { exact: true })).toBeVisible();
    await show(page, "New").click();
    await expect(found(page)).toHaveCount(1);
    // Nobody asked for it on the page: the application did, and nothing entered a library.
    expect(calls.filter(({ method }) => /^discover\.(saved\.run|import|accept)$/.test(method))).toHaveLength(0);

    // Once the list was opened and left, it is no news any more; the mark stays until the search runs again.
    await page.getByRole("button", { name: "New search" }).click();
    await bell(page).click();
    await expect(forYou(page).getByRole("listitem").filter({ hasText: "new work" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.evaluate(() => { window.location.hash = "#/discover/results/saved/S-0001"; });
    await expect(page.locator(".is-new")).toHaveCount(1);

    // Saving it again changes this one: the week can be taken away.
    await openSave(page);
    await expect(saveMenu(page)).toContainText("Last looked:");
    await weekly(page).uncheck();
    await saveMenu(page).getByRole("button", { name: "Save search" }).click();
    await expect.poll(async () => ((await app.call("discover.saved.list", {})) as { saved: { name: string; weekly?: boolean }[] }).saved.map(({ name, weekly }) => [name, weekly])).toEqual([["Mesh, weekly", false]]);
  } finally {
    await app.close();
  }
});

test("a work that a journal published since is said to have changed, with what was there before", async ({ page }) => {
  const { app, world, forward } = await start();
  try {
    await openApp(page, app, "#/discover/build");
    await searchAndSave(page);
    world.journal = { publication_year: 2025, primary_location: { source: { display_name: "Journal of Meshes" } } };
    forward(7);
    await bell(page).click();
    const item = forYou(page).getByRole("listitem").filter({ hasText: "1 work changed" });
    await expect(item).toContainText("Mesh, weekly", { timeout: 15_000 });
    // The side panel says the same, and a search that has a name is one row by that name.
    await expect(page.getByRole("group").filter({ hasText: "Saved searches" }).first()).toContainText("1 changed");
    await expect(page.locator("#lit-recent").getByRole("button")).toHaveCount(1);
    await expect(page.locator("#lit-recent")).toContainText("Mesh, weekly");
    await item.getByRole("link").click();

    await expect(page.locator(".lit-head")).toContainText("1 changed since");
    await show(page, "Changed").click();
    await expect(found(page)).toHaveCount(1);
    await found(page).first().click();
    const what = page.getByRole("region", { name: "What changed" });
    await expect(what).toContainText("Published inJournal of Meshes");
    await expect(what).toContainText("Year2025Before: 2024");
    await expect(what).toContainText("Said by OpenAlex since");

    // Seen, it is no news any more.
    await page.getByRole("button", { name: "New search" }).click();
    await bell(page).click();
    await expect(forYou(page).getByRole("listitem").filter({ hasText: "changed" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    const box = page.getByRole("dialog", { name: "Search and commands" });
    await box.getByRole("combobox").fill("mesh weekly");
    await box.getByRole("option").filter({ hasText: "Saved search" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Mesh, weekly" })).toBeVisible();
    // The step the search is for is whole in a narrow list.
    const add = page.getByRole("button", { name: /^Add \d+ relevant/ });
    const [button, bar] = [await add.boundingBox(), await page.locator(".lit-bar").boundingBox()];
    expect((button?.x ?? 0) + (button?.width ?? 1)).toBeLessThanOrEqual((bar?.x ?? 0) + (bar?.width ?? 0));
  } finally {
    await app.close();
  }
});

test("a source that does not answer is said, and is not nothing new", async ({ page }) => {
  const { app, world, forward } = await start();
  try {
    await openApp(page, app, "#/discover/build");
    await searchAndSave(page);
    world.down = true;
    forward(7);
    await bell(page).click();
    const item = forYou(page).getByRole("listitem").filter({ hasText: "Looking for new works was not complete" });
    await expect(item).toContainText("Mesh, weekly: some sources did not answer.", { timeout: 15_000 });
    await item.getByRole("link").click();
    // What it had is still there.
    await expect(found(page)).toHaveCount(2);
    await openSave(page);
    await expect(saveMenu(page)).toContainText("Some sources did not answer:");
    await page.keyboard.press("Escape");

    world.down = false;
    world.works = [100, 101, 102];
    forward(1);
    await expect(found(page)).toHaveCount(3, { timeout: 15_000 });
    await bell(page).click();
    await expect(item).toHaveCount(0);
  } finally {
    await app.close();
  }
});

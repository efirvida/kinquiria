import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/** The shell of ADR-0075: "For you", the search box, the side bar and the status bar; and the language (ADR-0076). */
const shots = process.env.SHELL_SHOTS;
const shoot = async (page: Page, name: string, theme: string) => {
  if (shots === undefined) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}-${theme}.png` });
};
const clean = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).include(".app").analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
};

test("the side bar has six places and Settings, icons only until the person asks for the names", async ({ page, app }, info) => {
  await openApp(page, app);
  const bar = page.getByRole("navigation", { name: "Activities" });
  await expect(bar.getByRole("link")).toHaveCount(7);
  for (const name of ["Agent", "Files", "Library", "Notes", "Analysis", "Claims", "Settings"])
    await expect(bar.getByRole("link", { name, exact: true })).toHaveAttribute("title", name);
  await expect(bar.getByText("Claims")).toBeHidden();
  await shoot(page, "library", info.project.name);
  await clean(page);
  await page.goto(`${app.origin}/index.html#/settings/appearance`);
  await page.getByRole("button", { name: "Icons and names" }).click();
  await expect(bar.getByText("Claims")).toBeVisible();
  await shoot(page, "names", info.project.name);
  await page.reload();
  await expect(bar.getByText("Claims")).toBeVisible();
  await page.getByRole("button", { name: "Icons", exact: true }).click();
  await expect(bar.getByText("Claims")).toBeHidden();
});

test("nothing is said of what is as it should be: no kernel, environment or sandbox in the status bar", async ({ page, app }) => {
  await openApp(page, app);
  const bar = page.getByRole("contentinfo", { name: "Status bar" });
  await expect(bar.getByRole("status")).toContainText("Connected");
  await expect(bar.getByRole("button")).toHaveCount(0);
});

test("For you opens from the bell, leads to the place, and closes with Escape", async ({ page, app }, info) => {
  await openApp(page, app);
  const bell = page.getByRole("button", { name: /^For you: \d+ waiting$/ });
  await bell.click();
  const list = page.getByRole("dialog", { name: "For you" });
  await expect(list).toBeVisible();
  await shoot(page, "foryou", info.project.name);
  await clean(page);
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(bell).toBeFocused();
  await bell.click();
  await list.getByRole("link", { name: "Notification settings" }).click();
  await expect(page).toHaveURL(/#\/settings\/notifications$/);
  await expect(list).toBeHidden();
});

test("the search box finds a reference and a file in a folder, runs a command, and gives the focus back", async ({ page, app }, info) => {
  await openApp(page, app);
  const search = page.getByRole("button", { name: /^Search everything/ });
  await search.click();
  const box = page.getByRole("dialog", { name: "Search and commands" });
  const input = box.getByRole("combobox");
  await expect(input).toBeFocused();
  await shoot(page, "palette", info.project.name);
  await clean(page);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(search).toBeFocused();
  await page.keyboard.press("Control+k");
  await input.fill("tex");
  await expect(box.getByRole("option").filter({ hasText: /\.tex/ }).first()).toBeVisible();
  await shoot(page, "palette-results", info.project.name);
  await input.fill(">claims");
  await expect(box.getByRole("option").first()).toHaveText(/^Go to Claims/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/ledger$/);
  await page.keyboard.press("Control+k");
  await input.fill("zzzz nothing");
  await expect(box.getByRole("status")).toContainText("Nothing in this project matches");
});

test("the interface speaks Spanish at once, keeps it over a reload, and goes back", async ({ page, app }, info) => {
  await openApp(page, app, "#/settings/appearance");
  await page.getByRole("combobox", { name: "Language of the interface" }).selectOption("es");
  const bar = page.getByRole("navigation", { name: "Actividades" });
  await expect(bar.getByRole("link", { name: "Afirmaciones" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.reload();
  await expect(bar.getByRole("link", { name: "Biblioteca" })).toBeVisible();
  await shoot(page, "spanish", info.project.name);
  // The keys have the names of a Spanish keyboard.
  await bar.getByRole("link", { name: "Biblioteca" }).click();
  await page.keyboard.press("F1");
  await page.getByRole("dialog").getByRole("searchbox").fill("supr");
  await expect(page.getByRole("dialog").locator(".help-keys kbd")).toHaveText(["Supr"]);
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).first().click();
  await page.evaluate(() => { location.hash = "#/settings/appearance"; });
  await page.getByRole("combobox", { name: "Idioma de la interfaz" }).selectOption("en");
  await expect(page.getByRole("navigation", { name: "Activities" })).toBeVisible();
});

test.describe("with a session that asks and one that works", () => {
  test.use({ agent: { each: [
    { version: 1, steps: [
      { action: "prompt", text: "*" },
      { action: "event", event: { type: "turn_start" } },
      { action: "dialog", request: { kind: "confirm", title: "May the agent download it?", message: "One file." }, answer: true },
      { action: "event", event: { type: "turn_end" } },
    ] },
    "works on",
  ] } });

  test("For you says since when, answers a permission in place, and counts the time of what runs", async ({ page, app }) => {
    for (const text of ["Find the data", "Read the papers"]) {
      const { sessionId } = await app.call("agent.session.create", { kind: "research" }) as { sessionId: string };
      await app.call("agent.prompt", { sessionId, text });
      if (text === "Find the data") await openApp(page, app);
    }
    await expect(page.getByRole("contentinfo", { name: "Status bar" }).getByRole("button", { name: /1 running/ })).toBeVisible();
    await page.getByRole("button", { name: /^For you: \d+ waiting$/ }).click();
    const list = page.getByRole("dialog", { name: "For you" });
    const asks = list.getByRole("listitem").filter({ hasText: "May the agent download it?" });
    await expect(asks.locator(".nt-time")).not.toBeEmpty();
    const works = list.getByRole("region", { name: /^Working/ }).getByRole("listitem");
    await expect(works).toContainText("Read the papers");
    await expect(works.locator(".nt-time")).toHaveText(/^\d+:\d\d$/);
    await asks.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(asks).toHaveCount(0);
  });
});

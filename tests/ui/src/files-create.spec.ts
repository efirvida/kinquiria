import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { choose, fileTab, treeRow } from "./files-parity.ts";
import { openApp, test } from "./library-app.ts";

const row = treeRow;
/** "New" in the head of the side panel, and one of its rows. */
const start = async (page: Page, what: "New file…" | "New folder…") => {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await choose(page, what);
};
const field = (page: Page) => page.locator(".fx-name input");

test("New file: the row opens under the chosen folder, Enter creates it and it opens in its viewer", async ({
  page,
  app,
}) => {
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "data"), { recursive: true });
  writeFileSync(join(dir, "data/coupons.csv"), "a,b\n1,2\n");
  await openApp(page, app, "#/files");
  await row(page, "data").click();
  await expect(row(page, "coupons.csv")).toBeVisible();

  await start(page, "New file…");
  const input = field(page);
  await expect(input).toBeFocused();
  await input.fill("notes.md");
  await input.press("Enter");

  await expect(row(page, "notes.md")).toBeVisible();
  await expect(fileTab(page, "notes.md")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(input).toHaveCount(0);
  expect(readFileSync(join(dir, "data/notes.md"), "utf8")).toBe("");
});

test("New file at the root, with an extension no viewer knows, opens as text", async ({
  page,
  app,
}) => {
  await openApp(page, app, "#/files");
  await start(page, "New file…");
  await field(page).fill("run.xyz");
  await page.keyboard.press("Enter");
  await expect(fileTab(page, "run.xyz")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("textbox", { name: "run.xyz", exact: true })).toBeAttached();
  expect(statSync(join(app.fixture.projectDir, "run.xyz")).isFile()).toBe(true);
});

test("New folder: nested names make every folder, which opens selected; Esc cancels", async ({
  page,
  app,
}) => {
  const dir = app.fixture.projectDir;
  await openApp(page, app, "#/files");
  await start(page, "New folder…");
  const input = field(page);
  await input.fill("analysis/figs");
  await input.press("Enter");
  expect(statSync(join(dir, "analysis/figs")).isDirectory()).toBe(true);
  await expect(row(page, "figs")).toBeFocused();
  await expect(row(page, "figs")).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, "analysis")).toHaveAttribute("aria-expanded", "true");

  // Esc cancels: nothing is created.
  await start(page, "New folder…");
  const again = field(page);
  await again.fill("never");
  await again.press("Escape");
  await expect(again).toHaveCount(0);
  expect(existsSync(join(dir, "analysis/figs/never"))).toBe(false);
});

test("an existing name, a name outside the project and .git are refused in words, and nothing is written", async ({
  page,
  app,
}) => {
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "data"), { recursive: true });
  writeFileSync(join(dir, "data/coupons.csv"), "keep\n");
  await openApp(page, app, "#/files");
  await row(page, "data").click();
  await start(page, "New file…");
  const input = field(page);
  await input.fill("coupons.csv");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "already exists in data/" })).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  expect(readFileSync(join(dir, "data/coupons.csv"), "utf8")).toBe("keep\n");

  // Typing again clears the reason; a refused name says why.
  for (const [typed, reason] of [
    ["../out.txt", "cannot contain"],
    ["/etc/x", "absolute path"],
    ["", "Write a name"],
  ] as const) {
    await input.fill(typed);
    await input.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: reason })).toBeVisible();
  }
  await input.press("Escape");

  await start(page, "New folder…");
  const folder = field(page);
  await folder.fill("a/.git");
  await folder.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: ".git" })).toBeVisible();
  expect(existsSync(join(dir, "data/a"))).toBe(false);
  expect(existsSync(join(dir, "out.txt"))).toBe(false);
});

test("the folder's context menu has New file… and New folder…", async ({ page, app }) => {
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "data"), { recursive: true });
  await openApp(page, app, "#/files");
  await row(page, "data").click({ button: "right" });
  await choose(page, "New folder…");
  const input = field(page);
  await input.fill("raw");
  await input.press("Enter");
  expect(statSync(join(dir, "data/raw")).isDirectory()).toBe(true);
  await expect(row(page, "raw")).toBeFocused();
});

test("New manuscript: a template under the name that is given, opened to be written; a name that is taken says so", async ({
  page,
  app,
}) => {
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "chapters-new"));
  await openApp(page, app, "#/files");
  await row(page, "chapters-new").click();
  const make = async (template: string) => {
    await page.getByRole("button", { name: "New", exact: true }).click();
    await choose(page, "New manuscript", template);
  };
  await make("Thesis…");
  await expect(page.getByRole("textbox", { name: "New manuscript in chapters-new/" })).toHaveValue("main.tex");
  await field(page).press("Enter");
  await expect(fileTab(page, "main.tex")).toHaveAttribute("aria-selected", "true");
  const text = readFileSync(join(dir, "chapters-new/main.tex"), "utf8");
  expect(text).toContain("\\documentclass[12pt,oneside]{report}");
  expect(text).toContain("\\chapter{Methods}");

  await make("Article…");
  await field(page).press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "already exists" })).toBeVisible();
  expect(readFileSync(join(dir, "chapters-new/main.tex"), "utf8")).toBe(text);
});

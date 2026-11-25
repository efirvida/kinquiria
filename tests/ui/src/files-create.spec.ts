import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

const tree = (page: Page) => page.getByRole("tree", { name: "Project files" });
const row = (page: Page, name: RegExp) => tree(page).getByRole("treeitem", { name });

test("New file: the row opens under the chosen folder, Enter creates it and it opens in its viewer", async ({
  page,
  app,
}) => {
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "data"), { recursive: true });
  writeFileSync(join(dir, "data/coupons.csv"), "a,b\n1,2\n");
  await openApp(page, app, "#/files");
  await row(page, /^data\//).click();
  await expect(row(page, /^coupons\.csv/)).toBeVisible();

  await page.getByRole("button", { name: "New file" }).click();
  const input = page.getByRole("textbox", { name: "New file name" });
  await expect(input).toBeFocused();
  await input.fill("notes.md");
  await input.press("Enter");

  await expect(row(page, /^notes\.md/)).toBeVisible();
  await expect(page.getByRole("tab", { name: /^notes\.md/ })).toHaveAttribute(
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
  await page.getByRole("button", { name: "New file" }).click();
  await page.getByRole("textbox", { name: "New file name" }).fill("run.xyz");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: /^run\.xyz/ })).toHaveAttribute(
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
  await page.getByRole("button", { name: "New folder" }).click();
  const input = page.getByRole("textbox", { name: "New folder name" });
  await input.fill("analysis/figs");
  await input.press("Enter");
  expect(statSync(join(dir, "analysis/figs")).isDirectory()).toBe(true);
  await expect(row(page, /^figs\//)).toHaveAttribute("aria-selected", "true");
  await expect(row(page, /^figs\//)).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, /^analysis\//)).toHaveAttribute("aria-expanded", "true");

  // Esc cancels: nothing is created.
  await page.getByRole("button", { name: "New folder" }).click();
  const again = page.getByRole("textbox", { name: "New folder name" });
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
  await row(page, /^data\//).click();
  await page.getByRole("button", { name: "New file" }).click();
  const input = page.getByRole("textbox", { name: "New file name" });
  await input.fill("coupons.csv");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "already exists in data/" })).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  expect(readFileSync(join(dir, "data/coupons.csv"), "utf8")).toBe("keep\n");

  // Typing again clears the reason; a refused name says why.
  for (const [typed, reason] of [
    ["../out.txt", "cannot contain"],
    ["/etc/x", "absolute path"],
    ["", "Type a name"],
  ] as const) {
    await input.fill(typed);
    await input.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: reason })).toBeVisible();
  }
  await input.press("Escape");

  await page.getByRole("button", { name: "New folder" }).click();
  const folder = page.getByRole("textbox", { name: "New folder name" });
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
  await row(page, /^data\//).click({ button: "right" });
  await page.getByRole("menuitem", { name: "New folder…" }).click();
  const input = page.getByRole("textbox", { name: "New folder name" });
  await input.fill("raw");
  await input.press("Enter");
  expect(statSync(join(dir, "data/raw")).isDirectory()).toBe(true);
  await expect(row(page, /^raw\//)).toHaveAttribute("aria-selected", "true");
});

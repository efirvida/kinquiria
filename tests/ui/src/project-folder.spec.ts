import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect as baseExpect, test } from "@playwright/test";
import { root } from "./fixtures.ts";
import { captureWindow, chooseNativeFolder, launchStartup, startupPage } from "./startup-electron.ts";

// A project is a folder with `.kinquiria/project.yaml` (ADR-0067 d.2). The real Electron app, real folders.
const expect = baseExpect.configure({ timeout: 30_000 });
const shots = join(root, "tests/ui/test-results/project-folder");

test("a new project is an empty folder with only .kinquiria; recent opens it; an old-layout folder is answered, not changed", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-project-folder-"));
  const theme = info.project.name;
  await mkdir(shots, { recursive: true });
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const registry = join(dir, "global", "libraries.json");
    await mkdir(join(dir, "projects"));
    app = await launchStartup(dir, registry);
    let page = await startupPage(app, theme);
    const welcome = page.getByRole("main", { name: "Welcome", exact: true });
    await expect(welcome).toBeVisible();
    await captureWindow(app, join(shots, `welcome-${theme}.png`));

    // Create: the folder holds `.kinquiria/project.yaml` and nothing else.
    await welcome.getByRole("link", { name: "New project…", exact: true }).click();
    await page.getByRole("textbox", { name: "Project name", exact: true }).fill("Fresh");
    await chooseNativeFolder(app, join(dir, "projects"));
    await page.getByRole("button", { name: "Choose folder…", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Parent folder" })).toHaveValue(join(dir, "projects"));
    await captureWindow(app, join(shots, `new-${theme}.png`));
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    await captureWindow(app, join(shots, `start-${theme}.png`));
    const fresh = join(dir, "projects", "Fresh");
    expect(await readdir(fresh)).toEqual([".kinquiria"]);
    expect(await readFile(join(fresh, ".kinquiria", "project.yaml"), "utf8")).toContain("title: Fresh");
    expect(await readdir(fresh)).not.toContain("project.yaml");

    // Recent: a new launch lists it, and opening it from the list gives the Start screen again.
    await app.close(); app = undefined;
    app = await launchStartup(dir, registry);
    page = await startupPage(app, theme);
    const recent = page.getByRole("list", { name: "Recent projects" }).getByRole("listitem").first();
    await expect(recent).toContainText("Fresh");
    await recent.getByRole("button").click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    expect(await readdir(fresh)).toEqual([".kinquiria"]);

    // An old-layout folder (project.yaml at the root, .workbench/) is not opened and not written: it is offered its migration
    // (project-migration.spec.ts drives the migration itself); cancelling leaves it as it was.
    const old = join(dir, "old");
    await mkdir(join(old, ".workbench"), { recursive: true });
    await writeFile(join(old, "project.yaml"), "schema: kinquiria.project/1\nproject:\n  title: Old\n");
    await writeFile(join(old, "paper.tex"), "x");
    const before = (await readdir(old)).sort();
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, old);
    await page.getByRole("dialog").getByRole("button", { name: "Open project…", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Migrate this project" })).toBeVisible();
    await captureWindow(app, join(shots, `old-layout-${theme}.png`));
    expect((await readdir(old)).sort()).toEqual(before);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    expect((await readdir(old)).sort()).toEqual(before);

    // A folder that is not a project is not made one by opening it.
    const plain = join(dir, "plain");
    await mkdir(plain);
    await writeFile(join(plain, "notes.txt"), "x");
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, plain);
    await page.getByRole("dialog").getByRole("button", { name: "Open project…", exact: true }).click();
    await expect(page.locator(".load-view")).toContainText("This folder is not a project");
    await captureWindow(app, join(shots, `not-a-project-${theme}.png`));
    expect(await readdir(plain)).toEqual(["notes.txt"]);
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

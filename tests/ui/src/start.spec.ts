import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFixtureProject } from "@kinquiria/workbench-server";
import { expect as baseExpect, test } from "@playwright/test";
import { chooseNativeFolder, launchStartup, startupPage } from "./startup-electron.ts";

const expect = baseExpect.configure({ timeout: 30_000 });

test("Start: Refresh file tree reads the project again, and a project that gained files leaves Start", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-start-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const fixture = await createFixtureProject(join(dir, "populated"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    await mkdir(join(dir, "projects"));
    app = await launchStartup(dir, fixture.registry);
    const page = await startupPage(app, info.project.name);
    await page.getByRole("main", { name: "Welcome", exact: true }).getByRole("link", { name: "New project…", exact: true }).click();
    await page.getByRole("textbox", { name: "Project name", exact: true }).fill("Refresh A");
    await chooseNativeFolder(app, join(dir, "projects"));
    await page.getByRole("button", { name: "Choose folder…", exact: true }).click();
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    const tree = page.getByRole("tree", { name: "Project files" });
    await expect(tree.getByText("empty", { exact: true })).toBeVisible();
    const refresh = page.getByRole("button", { name: "Refresh file tree", exact: true });
    await expect(refresh).not.toHaveAttribute("aria-disabled", "true");
    // Nothing changed: refreshing keeps the empty project on Start.
    await refresh.click();
    await expect(tree.getByText("empty", { exact: true })).toBeVisible();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    // A file arrives outside the app; the person refreshes and the project is no longer an empty one.
    await writeFile(join(dir, "projects", "Refresh A", "notes.md"), "# Notes\n");
    await refresh.click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/#\/library/);
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

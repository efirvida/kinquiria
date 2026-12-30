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
    await welcome.getByRole("button", { name: "New project…", exact: true }).click();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Fresh");
    await chooseNativeFolder(app, join(dir, "projects"));
    await page.getByRole("button", { name: "Change…", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Folder" })).toHaveAttribute("title", join(dir, "projects"));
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
    await expect(page.getByRole("dialog", { name: "Update this project" })).toBeVisible();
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
    const begin = page.getByRole("dialog", { name: "Start a project in this folder?" });
    await expect(begin).toBeVisible();
    await expect(begin.getByRole("list", { name: "Found in this folder" })).toHaveCount(0);
    expect(await readdir(plain)).toEqual(["notes.txt"]);
    await begin.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await readdir(plain)).toEqual(["notes.txt"]);

    // One with work becomes a project where it is: its document opens and its references wait for the person (ADR-0113).
    const work = join(dir, "thesis");
    await mkdir(work);
    const text = "\\documentclass{book}\n\\begin{document}\n\\chapter{One}\n\\cite{a}\n\\bibliography{mine}\n\\end{document}\n";
    await writeFile(join(work, "thesis.tex"), text);
    await writeFile(join(work, "mine.bib"), "@book{a,\n title = {A book}\n}\n@book{b,\n title = {B book}\n}\n");
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, work);
    await page.getByRole("dialog").getByRole("button", { name: "Open project…", exact: true }).click();
    const found = begin.getByRole("list", { name: "Found in this folder" });
    await expect(found.getByRole("listitem")).toHaveText([/thesis\.tex/, /mine\.bib.*2/]);
    await begin.getByRole("button", { name: "Start project", exact: true }).click();
    await expect(page.getByRole("tab", { name: "thesis.tex" })).toBeVisible();
    expect((await readdir(work)).sort()).toEqual([".kinquiria", "mine.bib", "thesis.tex"]);
    expect(await readFile(join(work, "thesis.tex"), "utf8")).toBe(text);
    await page.getByRole("link", { name: "Library", exact: true }).click();
    await expect(page.getByText("2 documents wait in Documents to review.")).toBeVisible();
    await page.getByRole("link", { name: "Review documents" }).click();
    await expect(page.getByText("B book")).toBeVisible();

    // Its references cannot be brought: a message says it, and the next project opens in its files, not in the document of this one.
    const lost = join(dir, "lost");
    await mkdir(lost);
    await writeFile(join(lost, "lost.bib"), "@book{a,\n title = {A book}\n}\n");
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, lost);
    await page.getByRole("dialog").getByRole("button", { name: "Open project…", exact: true }).click();
    await expect(begin).toBeVisible();
    await rm(join(lost, "lost.bib"));
    await begin.getByRole("button", { name: "Start project", exact: true }).click();
    await expect(page.locator(".toast")).toContainText("The references of lost.bib could not be brought");
    await captureWindow(app, join(shots, `lost-${theme}.png`));
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

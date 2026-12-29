import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFixtureProject, layoutPath, layoutRelative } from "@kinquiria/workbench-server";
import { expect as baseExpect, test, type Page } from "@playwright/test";

// Opening a project starts a server for it and prepares its data for real; that takes seconds, not milliseconds.
const expect = baseExpect.configure({ timeout: 30_000 });
import { packCopy } from "../../../packages/workbench-server/dist/review-file.js";
import { chooseNativeFolder, gatePreparation, launchStartup, preparationHeld, releasePreparation, startupPage } from "./startup-electron.ts";

async function switchProject(page: Page, name: string) {
  await page.getByTitle("Switch project", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.getByTitle("Switch project", { exact: true })).toContainText(name);
}
async function converse(page: Page, prompt: string) {
  await page.getByRole("link", { name: "Agent", exact: true }).click();
  await page.getByRole("button", { name: "Choose the kind of session", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Research session/ }).click();
  await page.getByRole("textbox", { name: "Ask the agent", exact: true }).fill(prompt);
  await page.getByRole("textbox", { name: "Ask the agent", exact: true }).press("Enter");
  await expect(page.getByRole("region", { name: "Conversation", exact: true })).toContainText("Recorded startup answer");
}

/** "Open project…" is on the open selector when it is showing, and on the Welcome screen otherwise. */
async function clickOpenFolder(page: import("@playwright/test").Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  const scope = (await dialog.count()) > 0 ? dialog : page.getByRole("main", { name: "Welcome", exact: true });
  await scope.getByRole("button", { name: "Open project…", exact: true }).click();
}

test("startup Electron: a page that is loaded again still answers, with the project that was open", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-reload-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const fixture = await createFixtureProject(join(dir, "populated"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    app = await launchStartup(dir, fixture.registry);
    const page = await startupPage(app, info.project.name);
    await chooseNativeFolder(app, fixture.projectDir);
    await clickOpenFolder(page);
    const project = page.getByTitle("Switch project", { exact: true });
    await expect(project).toBeVisible();
    const name = await project.innerText();
    await page.reload();
    await expect(project).toHaveText(name);
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("startup Electron: create, real preparation, populated open, relaunch selector and A/B/A sessions", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-startup-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const fixture = await createFixtureProject(join(dir, "populated"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    const script = join(dir, "agent.json");
    await writeFile(script, JSON.stringify({ version: 1, steps: [
      { action: "prompt", text: "*" }, { action: "event", event: { type: "turn_start" } },
      { action: "event", event: { type: "text", text: "Recorded startup answer" } },
      { action: "event", event: { type: "turn_end" } },
    ] }));
    await mkdir(join(dir, "projects"));
    app = await launchStartup(dir, fixture.registry, script);
    let page = await startupPage(app, info.project.name);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Launch shows the Welcome screen and opens nothing on its own.
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("main", { name: "Welcome", exact: true }).getByRole("button", { name: "New project…", exact: true }).click();
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("Give the project a name.");
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Startup A");
    await chooseNativeFolder(app, join(dir, "projects"));
    await page.getByRole("button", { name: "Change…", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Folder" })).toHaveAttribute("title", join(dir, "projects"));
    // Observe genuine progress and comments disclosure even if a tiny fixture completes in one frame.
    await page.evaluate(() => {
      (window as any).startupEvents = [];
      (window as any).workbench.subscribe((event: any) => {
        if (event.event === "project.preparing") (window as any).startupEvents.push(event.data);
      });
    });
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    const progress = await page.evaluate(() => (window as any).startupEvents);
    expect(progress).toEqual(expect.arrayContaining([
      expect.objectContaining({ stage: { stage: "libraries", status: "loaded" } }),
      expect.objectContaining({ stage: { stage: "saved-search-results", status: "loaded" } }),
      expect.objectContaining({ stage: { stage: "comments", status: "unavailable", reason: "Comments and annotations have no server read API." } }),
      expect.objectContaining({ stage: { stage: "keywords", status: "loaded" } }),
    ]));
    // Start: three examples, or those of one discipline; one press writes the question in the box.
    const examples = page.locator(".examples li:visible");
    await expect(examples).toHaveCount(3);
    await page.getByRole("combobox", { name: "Discipline of the examples" }).selectOption("Life sciences");
    await expect(examples).toHaveCount(1);
    await examples.getByRole("button").click();
    const question = page.getByRole("textbox", { name: "What do you want to find out?" });
    await expect(question).toHaveValue(/Which biomarkers/);
    await expect(question).toBeFocused();
    await expect(page.getByRole("navigation", { name: "Activities" })).toBeVisible();
    await converse(page, "Only project A knows this question.");
    const aDescriptor = join(dir, "projects", "Startup A", ".kinquiria", "project.yaml");
    const descriptor = await readFile(aDescriptor, "utf8");
    expect(descriptor).toContain("Startup A");
    expect(descriptor).not.toContain("Only project A");
    expect(descriptor).not.toContain("Recorded startup answer");
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, fixture.projectDir);
    await clickOpenFolder(page);
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.evaluate(() => { location.hash = "#/library"; });
    await expect(page.getByRole("grid", { name: /^References in/ }).getByRole("row")).toHaveCount(19);
    await converse(page, "Only project B knows this question.");
    await expect(page.getByRole("region", { name: "Conversation", exact: true })).not.toContainText("Only project A");
    await switchProject(page, "Startup A");
    // The Library of the project before is not where this one opens.
    await expect(page).not.toHaveURL(/#\/library/);
    await page.getByRole("link", { name: "Agent", exact: true }).click();
    await expect(page.getByRole("region", { name: "Conversation", exact: true })).toContainText("Only project A knows this question.");
    await expect(page.getByRole("region", { name: "Conversation", exact: true })).not.toContainText("Only project B");
    await app.close(); app = undefined;
    app = await launchStartup(dir, fixture.registry, script);
    page = await startupPage(app, info.project.name);
    // The last project is not reopened: Welcome lists the recent projects, last used first.
    await expect(page.getByRole("main", { name: "Welcome", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Recent projects" }).getByRole("listitem").first()).toContainText("Startup A");
    await page.getByRole("list", { name: "Recent projects" }).getByRole("listitem").first().getByRole("button").click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    // A real invalid descriptor must not replace last/active or damage its files.
    const bad = join(dir, "broken"); await mkdir(join(bad, ".kinquiria"), { recursive: true });
    await writeFile(join(bad, ".kinquiria", "project.yaml"), "version: 999\nname: Broken\n");
    const historyPath = join(fixture.registry, "..", "projects.json");
    const before = await readFile(historyPath, "utf8");
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, bad);
    await clickOpenFolder(page);
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
    // The failure reads on the compact card (project name, the reason, Cancel and Retry); Cancel keeps Startup A open (checked below).
    await expect(page.locator(".load-view")).toContainText("Its description, .kinquiria/project.yaml, has an error: needs schema");
    expect(await readFile(historyPath, "utf8")).toBe(before);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    expect(await readFile(aDescriptor, "utf8")).toBe(descriptor);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("startup Electron controlled preparation: in-flight cancel, failure and real retry preserve active/history", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-startup-gate-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const fixture = await createFixtureProject(join(dir, "fixture"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    const candidate = join(dir, "Candidate"); await mkdir(join(candidate, ".kinquiria"), { recursive: true });
    await writeFile(join(candidate, ".kinquiria", "project.yaml"), "schema: kinquiria.project/1\nproject:\n  id: candidate-0001\n  title: Candidate\n");
    app = await launchStartup(dir, fixture.registry);
    const page = await startupPage(app, info.project.name);
    await chooseNativeFolder(app, fixture.projectDir);
    await clickOpenFolder(page);
    const grid = page.getByRole("grid", { name: /^References in/ });
    await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 30_000 }); // real preparation of the fixture
    await page.evaluate(() => { location.hash = "#/library"; });
    await expect(grid.getByRole("row")).toHaveCount(19);
    const history = join(fixture.registry, "..", "projects.json");
    const before = await readFile(history, "utf8");
    await gatePreparation(app, dir);
    await page.getByTitle("Switch project", { exact: true }).click();
    await chooseNativeFolder(app, candidate);
    await clickOpenFolder(page);
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await preparationHeld(app);
    expect(await readFile(history, "utf8")).toBe(before);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(grid.getByRole("row")).toHaveCount(19);
    expect(await readFile(history, "utf8")).toBe(before);
    // The old workspace still serves real reads and responds to actual controls.
    await page.getByRole("treeitem", { name: /^Lab shared/ }).click();
    await expect(grid.getByRole("row")).toHaveCount(7);
    await page.getByTitle("Switch project", { exact: true }).click();
    await clickOpenFolder(page);
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await releasePreparation(app, "Controlled preparation failure for lifecycle probe.");
    await expect(page.getByRole("alert").filter({ hasText: "This project could not be opened" })).toBeVisible();
    await expect(page.locator(".load-view")).toContainText("Controlled preparation failure");
    await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
    expect(await readFile(history, "utf8")).toBe(before);
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(page.getByRole("progressbar", { name: /^Opening / })).toBeVisible();
    await releasePreparation(app); // This time the real request reaches the production server.
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(page.getByTitle("Switch project", { exact: true })).toContainText("Candidate");
    const after = JSON.parse(await readFile(history, "utf8"));
    expect(after.last).toEqual({ path: candidate, name: "Candidate" });
    expect(after.recent.map((p: { path: string }) => p.path)).toEqual([candidate, fixture.projectDir]);
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("startup Electron descriptor: library metadata and locations update, research content remains separate", { tag: "@real" }, async ({}, info) => {
  const dir = await mkdtemp(join(tmpdir(), "wb-startup-yaml-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const fixture = await createFixtureProject(join(dir, "fixture"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    app = await launchStartup(dir, fixture.registry);
    const page = await startupPage(app, info.project.name);
    await chooseNativeFolder(app, fixture.projectDir);
    await clickOpenFolder(page);
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await page.evaluate(() => { location.hash = "#/library/manage"; });
    const libraries = page.getByRole("listbox", { name: "Libraries, in order" });
    await libraries.getByRole("option", { name: /Thesis/ }).click();
    const yaml = join(fixture.projectDir, ".kinquiria", "project.yaml");
    const original = await readFile(yaml, "utf8");
    // This real file appears after activation; the next real library mutation must synchronize locations.
    await mkdir(layoutPath(fixture.projectDir, "notes"), { recursive: true });
    const research = "A research assertion that belongs only in its own note.";
    await writeFile(layoutPath(fixture.projectDir, "notes", "probe.md"), research);
    await page.keyboard.press("F2");
    await page.getByRole("dialog", { name: "Rename library" }).getByRole("textbox", { name: "Name" }).fill("Startup renamed library");
    await page.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(libraries).toContainText("Startup renamed library");
    // ADR-0025 decision 5: the descriptor keeps the person's authored library selection and names. The rename
    // changes the library's own manifest; the descriptor stays true to what the person wrote.
    const renamed = await readFile(yaml, "utf8");
    expect(JSON.parse(await readFile(join(fixture.thesisRoot, "library.json"), "utf8")).name).toBe("Startup renamed library");
    expect(renamed).toMatch(/name: Thesis/);
    expect(renamed).toMatch(new RegExp(`notes:\\s+path: ${layoutRelative("notes").replace(/\./g, "\\.")}`));
    expect(renamed).not.toContain(research);
    expect(await readFile(layoutPath(fixture.projectDir, "notes", "probe.md"), "utf8")).toBe(research);
    await page.getByRole("button", { name: "Add library", exact: true }).click();
    await page.getByRole("menuitem", { name: "New library…" }).click();
    const made = page.getByRole("dialog", { name: "New library" });
    await made.getByRole("textbox", { name: "Name" }).fill("Startup created library");
    await made.getByRole("button", { name: "Create" }).click();
    await expect(libraries).toContainText("Startup created library");
    expect(await readFile(yaml, "utf8")).toMatch(/name: Startup created library/);
    expect(await readFile(yaml, "utf8")).toMatch(/root:/);
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("the example opens from the first page, at what is in it, with its claims and its articles", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough: its pages are drawn in both themes by their own tests");
  const dir = await mkdtemp(join(tmpdir(), "wb-example-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    await mkdir(join(dir, "global"));
    app = await launchStartup(dir, join(dir, "global", "libraries.json"));
    const page = await startupPage(app, info.project.name);
    const button = page.getByRole("main", { name: "Welcome", exact: true }).getByRole("button", { name: "Open an example…", exact: true });
    await chooseNativeFolder(app, null);
    await button.click();
    await expect(button).toBeVisible();
    await chooseNativeFolder(app, dir);
    await button.click();
    await expect(page.getByRole("heading", { name: "Metabolic scaling: an example" })).toBeVisible();
    await page.evaluate(() => { window.location.hash = "#/ledger"; });
    await expect(page.getByText("There is no single scaling exponent of basal metabolic rate").first()).toBeVisible();
    await page.evaluate(() => { window.location.hash = "#/library"; });
    await expect(page.getByText("Sizing Up Allometric Scaling Theory").first()).toBeVisible();
    expect(await readFile(join(dir, "Metabolic scaling", "data", "anage-metabolism.csv"), "utf8")).toContain("body_mass_g");
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a copy somebody sent to review opens from the first page, on the manuscript it is about", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough: the page of the copy is drawn in both themes by its own tests");
  const dir = await mkdtemp(join(tmpdir(), "wb-review-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const file = join(dir, "blade-review.kqreview");
    await writeFile(file, packCopy({
      id: "K-00000000-0001", from: "M. Alvarez", at: "2026-10-25T12:00:00.000Z", ask: "Please look at the results first.", main: "paper/main.tex",
      files: [{ path: "paper/main.tex", bytes: Buffer.from("\\documentclass{article}\n\\begin{document}\nThe text.\n\\end{document}\n") }], comments: [],
    }));
    await mkdir(join(dir, "global"));
    app = await launchStartup(dir, join(dir, "global", "libraries.json"));
    const page = await startupPage(app, info.project.name);
    const welcome = page.getByRole("main", { name: "Welcome", exact: true });
    await chooseNativeFolder(app, null);
    await welcome.getByRole("button", { name: "Open a review copy…", exact: true }).click();
    await expect(welcome).toBeVisible();
    await chooseNativeFolder(app, file);
    await welcome.getByRole("button", { name: "Open a review copy…", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "A review copy of M. Alvarez" })).toContainText("“Please look at the results first.”");
    await expect(page.getByRole("textbox", { name: "main.tex source" })).toBeAttached();
    expect(await readFile(join(dir, "blade-review", "paper", "main.tex"), "utf8")).toContain("The text.");
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a deleted file is in the trash of the system, and a link takes nothing but itself", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough: the question is drawn in both themes by its own tests");
  test.skip(process.platform !== "linux", "the test reads the trash folder of Linux");
  const dir = await mkdtemp(join(tmpdir(), "wb-trash-"));
  let app: Awaited<ReturnType<typeof launchStartup>> | undefined;
  try {
    const fixture = await createFixtureProject(join(dir, "populated"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    const at = (name: string) => join(fixture.projectDir, name);
    await writeFile(at("spare.txt"), "words to get back");
    await writeFile(at("target.txt"), "it stays");
    await symlink(at("target.txt"), at("link.txt"));
    app = await launchStartup(dir, fixture.registry);
    const page = await startupPage(app, info.project.name);
    await chooseNativeFolder(app, fixture.projectDir);
    await clickOpenFolder(page);
    await expect(page.getByTitle("Switch project", { exact: true })).toBeVisible();
    // A project opens in its files.
    await page.getByRole("treeitem", { name: /^spare\.txt/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Delete/ }).click();
    const question = page.getByRole("alertdialog", { name: "Delete spare.txt?" });
    await expect(question).toContainText("goes to the trash of this computer");
    await question.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(question).toBeHidden();
    expect(existsSync(at("spare.txt"))).toBe(false);
    expect(await readFile(join(dir, "data", "Trash", "files", "spare.txt"), "utf8")).toBe("words to get back");
    await page.evaluate(async () => {
      const api = (window as unknown as { workbench: { request(method: string, params: unknown): Promise<unknown> } }).workbench;
      await api.request("files.delete", { path: "link.txt" }).catch(() => undefined);
    });
    expect(await readFile(at("target.txt"), "utf8")).toBe("it stays");
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

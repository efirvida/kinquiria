import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ElectronApplication, expect as baseExpect, type Page, test } from "@playwright/test";
import { chooseNativeFolder, connectModels, launchStartup, startupPage } from "./startup-electron.ts";

const expect = baseExpect.configure({ timeout: 30_000 });

/** A new project with nothing in it, open on Start. */
async function start(theme: string, run: (page: Page, app: ElectronApplication, dir: string, folder: string) => Promise<void>, script?: object) {
  const dir = await mkdtemp(join(tmpdir(), "wb-start-"));
  let app: ElectronApplication | undefined;
  try {
    await mkdir(join(dir, "projects"));
    await mkdir(join(dir, "global"));
    await connectModels(join(dir, "global"));
    if (script) await writeFile(join(dir, "agent.json"), JSON.stringify(script));
    app = await launchStartup(dir, join(dir, "global", "libraries.json"), script ? join(dir, "agent.json") : undefined);
    const page = await startupPage(app, theme);
    await page.getByRole("main", { name: "Welcome", exact: true }).getByRole("button", { name: "New project…", exact: true }).click();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("Refresh A");
    await chooseNativeFolder(app, join(dir, "projects"));
    await page.getByRole("button", { name: "Change…", exact: true }).click();
    // The folder of the project is made inside the one that was chosen.
    await expect(page.getByText("It will be the folder")).toContainText("projects/Refresh A");
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("main", { name: "Start", exact: true })).toBeVisible();
    await run(page, app, dir, join(dir, "projects", "Refresh A"));
  } finally {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  }
}
const screen = (page: Page) => page.getByRole("main", { name: "Start", exact: true });

test("Start: Refresh reads the project again, and a project that gained files leaves Start", { tag: "@real" }, async ({}, info) => {
  await start(info.project.name, async (page, _app, _dir, folder) => {
    const refresh = async () => {
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("menuitem", { name: "Refresh" }).click();
    };
    // Nothing changed: refreshing keeps the empty project on Start.
    await refresh();
    await page.waitForTimeout(500);
    await expect(screen(page)).toBeVisible();
    // Files leads there for as long as the project is empty.
    const activities = page.getByRole("navigation", { name: "Activities" });
    await activities.getByRole("link", { name: "Library", exact: true }).click();
    await expect(page.getByRole("heading", { name: "This library is empty" })).toBeVisible();
    await activities.getByRole("link", { name: "Files", exact: true }).click();
    await expect(screen(page)).toBeVisible();
    // A file arrives outside the app; the person refreshes and the project is no longer an empty one.
    await writeFile(join(folder, "notes.md"), "# Notes\n");
    // The application may see the file before the person asks: Start has gone then, and its menu with it.
    if ((await screen(page).count()) > 0)
      await Promise.race([refresh().catch(() => undefined), expect(screen(page)).toHaveCount(0)]);
    await expect(screen(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#\/files/);
  });
});

test("Start: the project gets another name, which the window and Settings show; Escape leaves it as it is", { tag: "@real" }, async ({}, info) => {
  await start(info.project.name, async (page, _app, _dir, folder) => {
    const rename = screen(page).getByRole("button", { name: "Rename project" });
    const name = screen(page).getByRole("textbox", { name: "Name of the project" });
    await rename.click();
    await expect(name).toBeFocused();
    await name.fill("Something else");
    await name.press("Escape");
    await expect(rename).toBeFocused();
    await expect(screen(page).getByRole("heading", { level: 1 })).toContainText("Refresh A");
    await rename.click();
    await name.fill("Fatigue of bonded joints");
    await name.press("Enter");
    await expect(screen(page).getByRole("heading", { level: 1 })).toContainText("Fatigue of bonded joints");
    await expect(page.getByRole("banner")).toContainText("Fatigue of bonded joints");
    // The folder keeps its name; the title is in the project's own file.
    expect(await readFile(join(folder, ".kinquiria", "project.yaml"), "utf8")).toContain("Fatigue of bonded joints");
    await page.evaluate(() => { location.hash = "#/settings/project"; });
    await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Fatigue of bonded joints");
  });
});

test("Start: files chosen or dropped are copied into the project, and New file asks for its name in Files", { tag: "@real" }, async ({}, info) => {
  await start(info.project.name, async (page, app, dir, folder) => {
    const zone = page.getByRole("group", { name: "Drop zone" });
    // What cannot be copied is named, and the page stays.
    await chooseNativeFolder(app, join(dir, "gone.pdf"));
    await zone.getByRole("button", { name: "Choose files…" }).click();
    await expect(zone.getByRole("alert")).toContainText("Not copied: gone.pdf.");
    // New file opens Files with the field for the name; Escape leaves it, and the project is still empty.
    await page.getByRole("button", { name: "New file", exact: true }).click();
    const name = page.getByRole("complementary", { name: "Files side panel" }).getByRole("textbox");
    await expect(name).toBeFocused();
    await name.press("Escape");
    await page.evaluate(() => { location.hash = "#/start"; });
    // A real file, dropped.
    await writeFile(join(dir, "sst.csv"), "month,sst\n1,20\n");
    await page.evaluate(() => { const input = document.createElement("input"); input.type = "file"; input.id = "from-test"; document.body.append(input); });
    await page.locator("#from-test").setInputFiles(join(dir, "sst.csv"));
    await zone.evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.items.add((document.getElementById("from-test") as HTMLInputElement).files![0]!);
      element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    await expect(page.getByRole("treeitem", { name: /sst\.csv/ })).toBeVisible();
    expect(await readFile(join(folder, "sst.csv"), "utf8")).toBe("month,sst\n1,20\n");
  });
});

test("Start: a question opens a session of the agent, with the model chosen for this project", { tag: "@real" }, async ({}, info) => {
  await start(info.project.name, async (page) => {
    const send = page.getByRole("button", { name: "Send message" });
    await expect(send).toBeDisabled();
    await expect(send).toHaveAttribute("title", "Write a question first");
    const model = page.getByRole("combobox", { name: "Model", exact: true });
    await model.selectOption({ label: "Haiku 5.5" });
    await expect(model).toHaveValue(/haiku/);
    await page.getByRole("textbox", { name: "What do you want to find out?" }).fill("What is known about sepsis?");
    await page.keyboard.press("Enter");
    const talk = page.getByRole("region", { name: "Conversation", exact: true });
    await expect(talk).toContainText("What is known about sepsis?");
    await expect(talk).toContainText("Recorded answer");
  }, { version: 1, steps: [
    { action: "prompt", text: "*" }, { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: "Recorded answer" } }, { action: "event", event: { type: "turn_end" } },
  ] });
});

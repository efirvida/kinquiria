import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { layoutRelative } from "@kinquiria/workbench-server";
import { type AgentScript, type LibraryApp, openApp, test } from "./library-app.ts";
import { remember } from "./settings-parity.ts";
import { FIT_FILE, noteText, offered, seedSuggestion, writeProjectFile } from "./suggestion-seed.ts";

type Steps = AgentScript["steps"];
const script = (...steps: Steps): AgentScript => ({ version: 1, steps });
const event = (value: object) => ({ action: "event", event: value }) as Steps[number];
const said = (text: string) => event({ type: "text", text });
const begin: Steps = [{ action: "prompt", text: "*" }, event({ type: "turn_start" })];
const end = event({ type: "turn_end" });

const convo = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
/** A conversation with its first message sent. */
async function start(page: Page, app: LibraryApp, text = "Go on"): Promise<void> {
  await openApp(page, app, "#/agent");
  const box = page.getByRole("textbox", { name: /^(Ask|Message) the agent$/ });
  await box.fill(text);
  await box.press("Enter");
}
const inProject = (app: LibraryApp, path: string) => join(app.fixture.projectDir, path);

test.describe("what the agent offers", () => {
  const QC = "import a\nrunout = cycles >= 1e7\nprint(1)\n";
  test.use({ agent: script(...begin, said("Three things for you."), ...offered("P-file"), ...offered("P-change"), ...offered("P-note"), end) });

  test("a file, a change and a note are accepted or rejected in the conversation, and stay decided", async ({ page, app }) => {
    seedSuggestion(app, "P-file", "analysis/sn_fit.py", { type: "create", content: FIT_FILE }, "The fit above.");
    seedSuggestion(app, "P-change", "analysis/qc.py", { type: "replace", quote: "1e7", prefix: "", suffix: "", replacement: "5e6" }, "As ASTM E739 does.", QC);
    const note = `${layoutRelative("notes")}/no-limit.md`;
    seedSuggestion(app, "P-note", note, { type: "create", content: noteText("No source gives a limit", "49 sources searched.", ["fatigue"]) });
    await start(page, app);

    const file = page.getByRole("region", { name: "Add analysis/sn_fit.py?" });
    // What is accepted can be read first.
    await file.getByText("What is in the file").click();
    await expect(file.getByText("def basquin_life")).toBeVisible();
    expect(existsSync(inProject(app, "analysis/sn_fit.py"))).toBe(false);
    await file.getByRole("button", { name: "Accept" }).click();
    await expect(convo(page).getByRole("status").filter({ hasText: "Added analysis/sn_fit.py" })).toBeVisible();
    expect(readFileSync(inProject(app, "analysis/sn_fit.py"), "utf8")).toBe(FIT_FILE);

    const change = page.getByRole("region", { name: "Change analysis/qc.py?" });
    await expect(change.getByRole("group", { name: "The change" })).toContainText("runout = cycles >= 1e7");
    await expect(change).toContainText("1 more line, unchanged, is not shown.");
    await change.getByRole("button", { name: "Reject" }).click();
    await expect(convo(page)).toContainText("Rejected. The file was not changed.");
    expect(readFileSync(inProject(app, "analysis/qc.py"), "utf8")).toBe(QC);

    await page.getByRole("region", { name: "No source gives a limit" }).getByRole("button", { name: "Accept" }).click();
    await expect(convo(page)).toContainText("Added to Notes: No source gives a limit");

    // Opened again, each is as it was left; the note is where it was said to go.
    await page.reload();
    await page.getByRole("option").filter({ hasText: "Go on" }).click();
    await expect(convo(page)).toContainText("Rejected. The file was not changed.");
    await expect(page.getByRole("button", { name: "Accept" })).toHaveCount(0);
    await convo(page).getByRole("link", { name: "No source gives a limit" }).click();
    await expect(page.getByRole("heading", { name: "No source gives a limit" }).first()).toBeVisible();
  });

  test("a file that changed meanwhile is not written over: the suggestion says it is out of date", async ({ page, app }) => {
    seedSuggestion(app, "P-change", "analysis/qc.py", { type: "replace", quote: "1e7", prefix: "", suffix: "", replacement: "5e6" }, "As ASTM E739 does.", QC);
    await start(page, app);
    const change = page.getByRole("region", { name: "Change analysis/qc.py?" });
    await expect(change.getByRole("button", { name: "Accept" })).toBeVisible();
    // The page has not heard of the change: the decision finds out.
    writeProjectFile(app, "analysis/qc.py", QC.replace("print(1)", "print(2)"));
    const accept = change.getByRole("button", { name: "Accept" });
    if (await accept.isVisible()) await accept.click().catch(() => undefined);
    await expect(change).toContainText("Out of date: the file changed after this suggestion");
    await expect(accept).toHaveCount(0);
    expect(readFileSync(inProject(app, "analysis/qc.py"), "utf8")).toContain("1e7");
  });
});

test.describe("what the agent may do the next time", () => {
  const run = { kind: "confirm", title: "Grant this sandboxed command?", message: "python fit.py", permission: { kind: "command", command: "python fit.py", seconds: 90, reads: ["a.csv"], writes: [], sites: [] } };
  const site = { kind: "confirm", title: "Reach data.example.org?", message: "", permission: { kind: "site", site: "data.example.org" } };
  const dialog = (request: object) => ({ action: "dialog", request, answer: true }) as Steps[number];
  test.use({ agent: script(...begin, dialog(run), dialog(run), dialog(site), said("Done."), end) });

  test("a command is allowed for the session and a site for the project; Settings lists the site and forgets it", async ({ page, app }) => {
    await start(page, app);
    const command = page.getByRole("group", { name: "May the agent run this calculation?" });
    await expect(command).toContainText("for 2 minutes at most. It reads a.csv. It changes none of your files. No network.");
    await expect(command.locator("pre")).toHaveText("python fit.py");
    await expect(command.getByRole("combobox", { name: "Next time" }).getByRole("option")).toHaveText(["Ask every time", "Allow this command in this session"]);
    await command.getByRole("combobox", { name: "Next time" }).selectOption("Allow this command in this session");
    await command.getByRole("button", { name: "Allow" }).click();
    // The same command goes through; the next question is another one.
    const reach = page.getByRole("group", { name: "May the agent connect to data.example.org?" });
    await reach.getByRole("combobox", { name: "Next time" }).selectOption("Always allow this site in this project");
    await reach.getByRole("button", { name: "Allow" }).click();
    await expect(convo(page)).toContainText("Done.");
    await openApp(page, app, "#/settings/permissions");
    await page.getByRole("button", { name: "Forget: connect to data.example.org in this project" }).click();
    await expect(page.getByText("Nothing is remembered. The application asks each time.")).toBeVisible();
  });
});

test.describe("what the agent remembers", () => {
  test.use({ agent: script(...begin, said("Done."), end) });
  const reminder = (page: Page, name: string) => page.getByRole("list", { name: "What the agent remembers" }).getByRole("listitem").filter({ hasText: name });

  test("the person reads it beside the conversation, makes a note of it, corrects it and deletes it in Settings", async ({ page, app }) => {
    remember(app, ["Prefers MPa and cycles", "Batch B2 was cured at 60 °C"]);
    await start(page, app);
    await expect(convo(page)).toContainText("Done.");
    await page.getByRole("button", { name: "About this session" }).click();
    const about = page.getByRole("dialog", { name: "About this session" });
    await about.getByText("What it remembers").click();
    await about.getByRole("button", { name: "Make a note: Prefers MPa and cycles" }).click();
    await expect(about.getByRole("link", { name: "Open the note" })).toBeVisible();
    await about.getByRole("link", { name: "Edit or forget in Settings" }).click();

    // The link opens the place itself.
    await expect(reminder(page, "Prefers MPa")).toBeVisible();
    await page.getByRole("button", { name: "More for Prefers MPa and cycles" }).click();
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    const edit = page.getByRole("dialog", { name: "Edit what the agent remembers" });
    await edit.getByRole("textbox", { name: "Reminder" }).fill("Prefers ksi");
    await edit.getByRole("textbox", { name: "In full" }).fill("Give every stress in ksi.");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toHaveCount(0);
    await expect(reminder(page, "Prefers ksi")).toContainText("Written by you");
    expect(app.memory.observations[0]).toMatchObject({ content: "Give every stress in ksi.", type: "person", topic_key: "" });

    await page.getByRole("searchbox", { name: "Search what the agent remembers" }).fill("batch");
    await expect(reminder(page, "Prefers ksi")).toHaveCount(0);
    await page.getByRole("button", { name: "More for Batch B2 was cured at 60 °C" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(page.getByText("Nothing it remembers has those words.")).toBeVisible();
    await page.getByRole("button", { name: "Delete all…" }).click();
    await page.getByRole("button", { name: "Delete 1 reminder" }).click();
    await expect(page.getByText("Nothing yet. The agent keeps here")).toBeVisible();
    expect(app.memory.observations).toEqual([]);
  });

  test("a memory that does not open is said in the session and in Settings, and is tried again", async ({ page, app }) => {
    remember(app, ["Prefers MPa and cycles"]);
    app.memory.running = false;
    await start(page, app);
    await expect(convo(page)).toContainText("Done.");
    await page.getByRole("button", { name: "About this session" }).click();
    await expect(page.getByRole("dialog", { name: "About this session" })).toContainText("It cannot remember right now.");
    await openApp(page, app, "#/settings/models/memory");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Tried now: it is still not available.")).toBeVisible();
    app.memory.running = true;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(reminder(page, "Prefers MPa")).toBeVisible();
  });
});

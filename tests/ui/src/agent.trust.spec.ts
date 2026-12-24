import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { layoutRelative } from "@kinquiria/workbench-server";
import { type AgentScript, type LibraryApp, openApp, test } from "./library-app.ts";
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

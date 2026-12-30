import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { layoutRelative } from "@kinquiria/workbench-server";
import { type AgentScript, type LibraryApp, openApp, test } from "./library-app.ts";
import { remember } from "./settings-parity.ts";
import { FIT_FILE, noteText, offered, PROPOSED, seedProposed, seedSuggestion, WORKS, writeProjectFile } from "./suggestion-seed.ts";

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

test.describe("works the agent proposes for what the library does not say", () => {
  test.use({ agent: script(...begin, said("Two works give a value and neither is in your library."), ...offered(PROPOSED), end) });

  test("the person leaves one out, and only the other is added", async ({ page, app }) => {
    seedProposed(app);
    const [first, second] = WORKS;
    const count = async () => ((await app.call("library.sources", { libraryId: "thesis" })) as { rows: { title: string }[] }).rows.filter(({ title }) => title === first.title || title === second.title).map(({ title }) => title);
    await start(page, app);
    const card = page.getByRole("region", { name: "Add 2 works to your library?" });
    await expect(card).toContainText(`${second.reason} The agent read only its title.`);
    await card.getByRole("checkbox", { name: new RegExp(second.title) }).uncheck();
    expect(await count()).toEqual([]);
    await card.getByRole("button", { name: "Accept" }).click();
    await expect(convo(page)).toContainText("Added 1 work to Thesis. Nothing cites it yet.");
    expect(await count()).toEqual([first.title]);
    // Opened again, it is as it was decided.
    await page.reload();
    await page.getByRole("option").filter({ hasText: "Go on" }).click();
    await expect(convo(page)).toContainText("Added 1 work to Thesis.");
  });

  test("with several libraries the person says which one the works go to", async ({ page, app }) => {
    seedProposed(app);
    await app.call("library.path.save", { resolution: ["thesis", "lab-shared"], policies: { "lab-shared": { read_only: false } } });
    await start(page, app);
    await page.getByRole("region", { name: "Add 2 works to your library?" }).getByRole("button", { name: "Accept" }).click();
    const dialog = page.getByRole("dialog", { name: "Add to a library" });
    await expect(dialog.getByRole("list", { name: "Works to add" }).getByRole("listitem")).toHaveText(WORKS.map(({ title }) => title));
    await dialog.getByRole("radio", { name: /lab.shared/i }).check();
    await dialog.getByRole("button", { name: "Add to library" }).click();
    await expect(convo(page)).toContainText(/Added 2 works to lab.shared\. Nothing cites them yet\./i);
  });

  test("rejected, nothing is added", async ({ page, app }) => {
    seedProposed(app);
    await start(page, app);
    await page.getByRole("region", { name: "Add 2 works to your library?" }).getByRole("button", { name: "Reject" }).click();
    await expect(convo(page)).toContainText("Rejected. Nothing was added.");
  });
});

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
  const analyses = { kind: "confirm", title: "Run the analyses again?", message: "", permission: { kind: "analyses", analyses: ["clean.py", "fit.py"] } };
  const dialog = (request: object) => ({ action: "dialog", request, answer: true }) as Steps[number];
  test.use({ agent: script(...begin, dialog(run), dialog(run), dialog(analyses), dialog(site), said("Done."), end) });

  test("a command is allowed for the session and a site for the project; Settings lists the site and forgets it", async ({ page, app }) => {
    await start(page, app);
    const command = page.getByRole("group", { name: "May the agent run this calculation?" });
    await expect(command).toContainText("for 2 minutes at most. It reads a.csv. It changes none of your files. No network.");
    await expect(command.locator("pre")).toHaveText("python fit.py");
    await expect(command.getByRole("combobox", { name: "Next time" }).getByRole("option")).toHaveText(["Ask every time", "Allow this command in this session"]);
    await command.getByRole("combobox", { name: "Next time" }).selectOption("Allow this command in this session");
    await command.getByRole("button", { name: "Allow" }).click();
    // The same command goes through; the next question is another one.
    const again = page.getByRole("group", { name: "May the agent run your analyses again?" });
    await expect(again).toContainText("It runs clean.py, fit.py from the beginning, in a copy of the project");
    await expect(again.getByRole("combobox", { name: "Next time" }).getByRole("option")).toHaveText(["Ask every time", "Allow it in this session"]);
    await again.getByRole("button", { name: "Allow" }).click();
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

  test("the person writes a reminder of their own, and sees which one does not hold any more and how one was", async ({ page, app }) => {
    remember(app, ["Batch B2 was cured at 60 °C", "Batch B2 was cured at 80 °C"]);
    app.memory.relations.push({ relation: "supersedes", source_id: "obs-1", target_id: "obs-2" });
    Object.assign(app.memory.observations[0] ?? {}, { history: [{ version: 1, title: "", content: "To be checked with the workshop.", created_at: "2026-10-22 09:00:00" }] });
    await openApp(page, app, "#/settings/models/memory");
    await expect(reminder(page, "80 °C")).toContainText("Replaced by “Batch B2 was cured at 60 °C”");
    await page.getByRole("button", { name: "More for Batch B2 was cured at 60 °C" }).click();
    await page.getByRole("menuitem", { name: "Edit…" }).click();
    await page.getByText("Earlier versions").click();
    await expect(page.getByText("To be checked with the workshop.")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: "Add a reminder…" }).click();
    const add = page.getByRole("dialog", { name: "Add a reminder" });
    await expect(add.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    await add.getByRole("textbox", { name: "Reminder" }).fill("Stresses are always in MPa");
    await add.getByRole("button", { name: "Add", exact: true }).click();
    await expect(add).toHaveCount(0);
    await expect(reminder(page, "Stresses are always in MPa")).toContainText("Written by you");
    expect(app.memory.observations[0]).toMatchObject({ type: "person", content: "Stresses are always in MPa" });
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

test.describe("the program of the memory", () => {
  test.use({ agent: script(...begin, said("Done."), end), engram: "good" });

  test("a session says that it does not remember, and the program is brought from Settings", async ({ page, app }) => {
    await start(page, app);
    await expect(convo(page)).toContainText("Done.");
    await page.getByRole("button", { name: "About this session" }).click();
    const about = page.getByRole("dialog", { name: "About this session" });
    await expect(about).toContainText("It does not remember earlier sessions. For that it needs a small program.");
    await about.getByRole("link", { name: "See it in Settings" }).click();
    await page.getByRole("button", { name: "Download Engram…" }).click();
    await page.getByRole("button", { name: "Download", exact: true }).click();
    // It is started at once: the list is the one of the program, with nothing yet.
    await expect(page.getByText("Nothing yet. The agent keeps here")).toBeVisible();
    expect(await app.call("agent.memory.list", {})).toMatchObject({ available: "yes", memories: [] });
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "About this session" }).click();
    await expect(page.getByRole("dialog", { name: "About this session" })).not.toContainText("It does not remember");
  });
});

test.describe("where an answer comes from", () => {
  const call = (id: string, name: string, input: object, details: object): Steps => [event({ type: "tool_start", id, name, input }), event({ type: "tool_end", id, name, result: { content: [{ type: "text", text: "Done." }], details }, isError: false })];
  test.use({
    agent: script(
      ...begin,
      ...call("t1", "workspace_read", { id: "C-004" }, { id: "C-004", kind: "claim", title: "The fit" }),
      ...call("t2", "workspace_read", { id: "n1" }, { id: "n1", kind: "note", title: "Loading spectra" }),
      ...call("t3", "discovery_search", { query: "fatigue" }, { coverage: [{ provider: "openalex" }] }),
      said("The fit is that of C-004.\n\nTwo works give a value.\n{{web: OpenAlex}}\n\nIt is often 20 to 30 %.\n{{web: Scopus}}\n{{not found: the fatigue limit}}\n{{not read: Haverkamp 2018}}"),
      end,
    ),
  });

  test("each statement that is not the project's says so, and what was read is told from what is cited", async ({ page, app }) => {
    await start(page, app);
    const answer = convo(page);
    await expect(answer).toContainText("From the web: OpenAlex");
    // Scopus was never asked: the statement is not lent an origin.
    await expect(answer).toContainText("It is often 20 to 30 %.General knowledge, not from a source");
    await expect(answer).toContainText("Not found in the project's sources: the fatigue limit");
    await expect(answer).toContainText("The agent did not read: Haverkamp 2018. What it says about this may be wrong.");
    await expect(answer).not.toContainText("{{");
    await page.reload();
    await page.getByRole("option").filter({ hasText: "Go on" }).click();
    await expect(answer).toContainText("From the web: OpenAlex");
    await page.getByRole("button", { name: "About this session" }).click();
    const about = page.getByRole("dialog", { name: "About this session" });
    await about.getByText("What it read").click();
    await expect(about.getByRole("listitem").filter({ hasText: "C-004" })).toContainText("claim, cited");
    await expect(about.getByRole("listitem").filter({ hasText: "Loading spectra" })).toContainText("note, not cited");
  });
});

test.describe("an answer that names sources of the library", () => {
  const call = (id: string, name: string, details: object): Steps => [event({ type: "tool_start", id, name, input: { libraryRoot: "libs/thesis" } }), event({ type: "tool_end", id, name, result: { content: [{ type: "text", text: "Done." }], details }, isError: false })];
  test.use({
    agent: script(
      ...begin,
      ...call("t1", "library_sources", { sources: [{ id: "S-0001" }, { id: "S-0002" }] }),
      ...call("t2", "library_read", { hits: [{ sourceId: "S-0001" }] }),
      said("Lovelace et al. 2019 measured it, and Hopper (2020) did not."),
      end,
    ),
  });

  test("the application says which one was not read, although the agent did not", async ({ page, app }) => {
    await start(page, app);
    await expect(convo(page)).toContainText("The agent did not read: Hopper 2020. What it says about this may be wrong.");
    await expect(convo(page).getByText("The agent did not read:")).toHaveCount(1);
    await expect(convo(page)).not.toContainText("read: Lovelace");
    // Its name opens the reference, which is where it can be read.
    await convo(page).getByRole("link", { name: "Hopper 2020" }).click();
    await expect(page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { level: 2 }).first()).toContainText("discontinuous Galerkin");
  });
});

test.describe("files that go with a message", () => {
  test.use({ agent: script(...begin, said("Read."), end) });

  test("one of the project and one of the computer are attached, taken out, sent, and stay with the message", async ({ page, app }) => {
    writeProjectFile(app, "data/table3.csv", "stress,cycles\n");
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Attach a file" }).click();
    await page.getByRole("menuitem", { name: "A file of this project…" }).click();
    const dialog = page.getByRole("dialog", { name: "Attach a file" });
    await dialog.getByRole("searchbox", { name: "Search the files of the project" }).fill("table3");
    await expect(dialog.getByRole("radio")).toHaveCount(1);
    await dialog.getByRole("button", { name: "Attach", exact: true }).click();
    const files = page.getByRole("list", { name: "Attached files" });
    await expect(files).toContainText("table3.csv");

    await page.getByRole("button", { name: "Attach a file" }).click();
    const choosing = page.waitForEvent("filechooser");
    await page.getByRole("menuitem", { name: "A file from this computer…" }).click();
    await (await choosing).setFiles([
      { name: "log.txt", mimeType: "text/plain", buffer: Buffer.from("a".repeat(200_000)) },
      { name: "coupons.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from([0x50, 0x4b, 0, 0xff]) },
      { name: "wrong.txt", mimeType: "text/plain", buffer: Buffer.from("x") },
    ]);
    // How much of each the agent gets is said before it is sent.
    await expect(files.getByRole("listitem").filter({ hasText: "log.txt" })).toContainText("only its beginning");
    await expect(files.getByRole("listitem").filter({ hasText: "coupons.xlsx" })).toContainText("not text: only its name");
    await page.getByRole("button", { name: "Take out wrong.txt" }).click();

    const box = page.getByRole("textbox", { name: "Ask the agent" });
    await box.fill("What is in these?");
    await box.press("Enter");
    await expect(convo(page)).toContainText("Read.");
    const sent = convo(page).getByRole("list", { name: "Attached files" }).getByRole("listitem");
    await expect(sent).toHaveText([/table3\.csv/, /log\.txt.*only its beginning/, /coupons\.xlsx.*only its name/]);
    // The next message starts without them.
    await expect(page.getByRole("list", { name: "Attached files" })).toHaveCount(1);
  });
});

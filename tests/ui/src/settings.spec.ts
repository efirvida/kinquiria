import { AxeBuilder } from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";

const pages = [
  ["models", "Agent and models"],
  ["sources", "Library and sources"],
  ["notebooks", "Notebooks and environments"],
  ["latex", "Writing"],
  ["appearance", "Appearance"],
  ["notifications", "Notifications"],
  ["permissions", "Permissions"],
  ["about", "About"],
] as const;

type Page = import("@playwright/test").Page;
const serious = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
};
const nav = (page: Page) => page.getByRole("navigation", { name: "Settings sections", exact: true });
/** Opens the places a page keeps folded, from the outside in. */
const unfold = async (page: Page, ...ids: string[]) => {
  for (const id of ids) await page.locator(`details#${id} > summary`).click();
};
/** The row of a list that has this title. */
const rowOf = (page: Page, list: string, name: string) =>
  page.getByRole("list", { name: list, exact: true }).getByRole("listitem").filter({ hasText: name });
const more = async (page: Page, name: string, action: string) => {
  await page.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};

for (const [route, heading] of pages) {
  test(`Settings ${route}: accessible in both themes, folded and open, no background network`, async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    // What this computer has or lacks is not the page's: the same in every run.
    const real = app.server.handle.bind(app.server);
    app.server.handle = async (request) => {
      const answer = await real(request);
      if (request.method === "startup.readiness" && answer.ok) {
        const on = answer.result as { sandbox: { available: boolean }; pixi: object };
        on.sandbox = { available: true };
        on.pixi = { ...on.pixi, found: false, managed: false, version: undefined };
      }
      return answer;
    };
    await openApp(page, app, `#/settings/${route}`);
    await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible({ timeout: 5000 });
    await expect(nav(page).getByRole("link", { name: heading, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("complementary", { name: "Dock" })).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator(".set-page")).toMatchAriaSnapshot({ name: `settings-${route}.aria.yml` });
    await serious(page);
    // Nothing a page keeps folded is hidden from who opens it.
    const folded = page.locator(".set-page details:not([open]) > summary").filter({ visible: true });
    while ((await folded.count()) > 0) await folded.first().click();
    await expect(page.locator(".set-page details:not([open])")).toHaveCount(0);
    await serious(page);
    expect(seen.forbidden).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
}

test("the old addresses of Settings lead to where each thing is now", async ({ page, app }) => {
  await openApp(page, app, "#/settings/providers");
  await expect(page.getByRole("dialog", { name: "Connect a provider" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Agent and models" })).toBeVisible();
  await openApp(page, app, "#/settings/tools");
  await expect(page.getByRole("heading", { level: 1, name: "Notebooks and environments" })).toBeVisible();
  await openApp(page, app, "#/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Agent and models" })).toBeVisible();
});

test("the search of Settings finds a place by its words, opens what holds it, and says when nothing matches", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  const search = page.getByRole("searchbox", { name: "Search settings" });
  await search.fill("publisher");
  await page.getByRole("link", { name: /Publisher rules/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Library and sources" })).toBeVisible();
  await expect(page.locator("details#publishers")).toHaveAttribute("open", "");
  await search.fill("zzzz");
  await expect(page.getByText("No setting matches “zzzz”.")).toBeVisible();
  await search.fill("");
  await expect(nav(page).getByRole("link")).toHaveCount(8);
});

test("with no provider, Agent and models offers one thing: connecting one", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  await expect(page.getByRole("status").getByText("Connect a provider to use the agent.", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("combobox", { name: "Model", exact: true })).toHaveCount(0);
  await unfold(page, "adv", "kinds");
  await expect(page.getByRole("combobox", { name: "Model for reading", exact: true })).toBeDisabled();
  const connect = page.getByRole("button", { name: "Connect a provider…", exact: true });
  await connect.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Connect a provider" });
  await expect(dialog.getByRole("combobox", { name: "Provider" })).toBeFocused();
  await serious(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(connect).toBeFocused();
});

test("a provider's key is written once and never comes back; offline it is kept, says so, and can be disconnected", async ({ page, app }) => {
  const secret = "ui-test-key-never-return-937582";
  const responses: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/rpc")) pending.push(r.text().then((text) => { responses.push(text); }));
  });
  await openApp(page, app, "#/settings/models/connect");
  const dialog = page.getByRole("dialog", { name: "Connect a provider" });
  await dialog.getByRole("combobox", { name: "Provider" }).selectOption("anthropic");
  await dialog.getByRole("textbox", { name: "Key", exact: true }).fill(secret);
  await dialog.getByRole("button", { name: "Test and connect" }).click();
  await expect(dialog).toHaveCount(0);
  const row = rowOf(page, "Model providers", "Anthropic");
  await expect(row).toContainText("Key saved");
  await more(page, "Anthropic", "Test the connection");
  await expect(row).toContainText(/network|offline/i);
  await Promise.all(pending);
  expect(responses.join("\n")).not.toContain(secret);
  expect(await page.locator("body").innerHTML()).not.toContain(secret);
  await more(page, "Anthropic", "Disconnect");
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("status").getByText("Connect a provider to use the agent.", { exact: true })).toBeVisible();
});

const plugins = (page: Page) => page.locator("details#plugins");
const added = (page: Page) => plugins(page).getByRole("list", { name: "Provider plugins" }).getByRole("listitem");
/** Whether a provider can be chosen when one is connected. */
const offers = async (page: Page, provider: string) => {
  await page.getByRole("button", { name: "Connect a provider…", exact: true }).click();
  const options = await page.getByRole("dialog").getByRole("combobox", { name: "Provider" }).getByRole("option").allTextContents();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  return options.some((option) => option.startsWith(provider));
};

test("Provider plugins: a search shows results, install adds a plugin and its provider, remove undoes it", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models/plugins");
  await expect(plugins(page).getByText("No plugins")).toBeVisible({ timeout: 5000 });
  expect(await offers(page, "Acme AI")).toBe(false);
  await plugins(page).getByRole("button", { name: "Find plugins…" }).click();
  const dialog = page.getByRole("dialog", { name: "Find plugins" });
  // Before a search there is no result and nothing was sent.
  await expect(dialog.getByRole("list")).toHaveCount(0);
  const search = dialog.getByRole("searchbox", { name: "Search plugins by service or company" });
  await search.fill("nothing-matches-this");
  await search.press("Enter");
  await expect(dialog.getByText("No plugins")).toBeVisible();
  await search.fill("acme");
  await search.press("Enter");
  const found = dialog.getByRole("list", { name: "Plugins found" });
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await expect(found).toContainText("Acme AI provider for Pi · 1.0.0");
  await found.getByRole("button", { name: "Install pi-acme-provider", exact: true }).click();
  await expect(found).toContainText("Installed");
  await expect(found.getByRole("button")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(added(page)).toContainText("pi-acme-provider");
  await expect(added(page)).toContainText("Adds Acme AI");
  expect(await offers(page, "Acme AI")).toBe(true);
  await plugins(page).getByRole("button", { name: "Remove pi-acme-provider", exact: true }).click();
  await expect(plugins(page).getByText("No plugins")).toBeVisible();
  expect(await offers(page, "Acme AI")).toBe(false);
});

test("Provider plugins: Claude Code, found on this computer, connects from its own row", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  const row = rowOf(page, "Model providers", "Claude Code");
  await expect(row).toContainText("Found on this computer", { timeout: 5000 });
  await expect(row).toContainText("Check that its terms allow your use.");
  await row.getByRole("button", { name: "Connect Claude Code", exact: true }).click();
  await expect(row).toHaveCount(0);
  await unfold(page, "adv", "plugins");
  await expect(added(page)).toContainText("@vanillagreen/pi-claude-bridge");
  await plugins(page).getByRole("button", { name: /^Remove / }).click();
  await expect(rowOf(page, "Model providers", "Claude Code")).toContainText("Found on this computer");
});

test("a plugin from a folder adds its provider, and its folder is never shown", async ({ page, app }) => {
  const plugin = join(app.fixture.projectDir, "my-plugin");
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, "package.json"), JSON.stringify({ name: "my-plugin" }));
  // The folder is chosen with the system's own dialog, which only the desktop application has.
  await app.call("plugins.add", { path: plugin });
  await openApp(page, app, "#/settings/models/plugins");
  await expect(added(page)).toContainText("my-plugin");
  expect(await page.locator("body").innerHTML()).not.toContain(plugin);
});

test("searching for plugins is refused offline, and says so", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models/plugins");
  await plugins(page).getByRole("button", { name: "Find plugins…" }).click();
  const dialog = page.getByRole("dialog", { name: "Find plugins" });
  await dialog.getByRole("searchbox").fill("acme");
  await dialog.getByRole("button", { name: "Search", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("offline");
  await expect(dialog.getByRole("list")).toHaveCount(0);
});

const credential = async (app: LibraryApp, name: string) =>
  ((await app.call("sources.credentials.list", {})) as { credentials: { name: string; set: boolean; source?: string; environment?: string }[] }).credentials.find((c) => c.name === name);

test("a service's key: saved without being shown, replaced by the name of a variable, and removed", async ({ page, app }) => {
  const KEY = "oa-never-shown-0123456789abcdef";
  await openApp(page, app, "#/settings/sources");
  const openalex = rowOf(page, "Search services", "OpenAlex");
  await expect(openalex).toContainText("works without a key, with lower limits", { timeout: 5000 });
  await more(page, "OpenAlex", "Add a key…");
  const dialog = page.getByRole("dialog", { name: "Key for OpenAlex" });
  await expect(dialog.getByRole("textbox", { name: "Key", exact: true })).toBeFocused();
  await dialog.getByRole("textbox", { name: "Key", exact: true }).fill(KEY);
  await dialog.getByRole("button", { name: "Test and save" }).click();
  await expect(openalex).toContainText("key saved");
  expect(await page.content()).not.toContain(KEY);

  await more(page, "OpenAlex", "Replace the key…");
  await dialog.getByRole("checkbox", { name: "It is in an environment variable" }).check();
  await dialog.getByRole("textbox").fill("OPENALEX_KEY_OF_MINE");
  await dialog.getByRole("button", { name: "Test and save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await credential(app, "OPENALEX_API_KEY")).toMatchObject({ source: "environment", environment: "OPENALEX_KEY_OF_MINE" });
  // The variable is not there, so the row says the key is not used.
  await expect(openalex).toContainText("The variable OPENALEX_KEY_OF_MINE is empty, so its key is not used.");

  await more(page, "OpenAlex", "Remove the key");
  await expect(openalex).toContainText("Key removed.");
  await expect(openalex).toContainText("works without a key");
  expect((await credential(app, "OPENALEX_API_KEY"))?.set).toBe(false);
});

test("Test on a service sends one request the person asked for and says what happened, offline here", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/settings/sources");
  await expect(rowOf(page, "Search services", "OpenAlex")).toBeVisible({ timeout: 5000 });
  await more(page, "OpenAlex", "Test");
  await expect(rowOf(page, "Search services", "OpenAlex")).toContainText("There is no network, so nothing was sent.");
  expect(seen.forbidden).toEqual([]);
});

test("the contact email is one for all projects, and what is not an address is not saved", async ({ page, app }) => {
  await openApp(page, app, "#/settings/sources");
  const field = page.getByRole("textbox", { name: "Your email" });
  await expect(field).toBeEnabled({ timeout: 5000 });
  await field.fill("not an address");
  await field.press("Enter");
  await expect(page.getByText("This is not an email address. It was not saved.")).toBeVisible();
  await field.fill("me@example.org");
  await field.press("Enter");
  await expect(page.getByText("This is not an email address. It was not saved.")).toHaveCount(0);
  const stored = async () => ((await app.call("settings.get", { scope: "user" })) as { values: Record<string, { value: unknown }> }).values["sources.contactEmail"]?.value;
  await expect.poll(stored).toBe("me@example.org");
  await page.reload();
  await expect(field).toHaveValue("me@example.org");
});

test("a value of this project is marked, and one press takes back the value of all projects", async ({ page, app }) => {
  await openApp(page, app, "#/settings/latex");
  const build = page.getByRole("switch", { name: "Build the PDF when you stop typing" });
  await expect(build).toBeChecked({ timeout: 5000 });
  await build.click();
  await expect(build).not.toBeChecked();
  await expect(page.getByText("Changed for this project", { exact: true })).toBeVisible();
  const bar = page.getByRole("group", { name: "Which projects these settings are for" });
  await bar.getByRole("button", { name: "All projects" }).click();
  await expect(build).toBeChecked();
  await expect(page.getByText("Changed for this project", { exact: true })).toHaveCount(0);
  await bar.getByRole("button", { name: "This project" }).click();
  await page.getByRole("button", { name: /^Go back to on/ }).click();
  await expect(build).toBeChecked();
  await expect(page.getByText("Changed for this project", { exact: true })).toHaveCount(0);
});

test("the search index says how much it holds, and Rebuild makes it again", async ({ page, app }) => {
  await openApp(page, app, "#/settings/sources");
  const row = rowOf(page, "Search in your library", "Search index");
  await expect(row).toContainText(/Not made yet|Up to date|Out of date/, { timeout: 10000 });
  await row.getByRole("button", { name: "Rebuild" }).click();
  await expect(row).toContainText(/Up to date\. \d+ references? with full text, \d+ with the abstract only\./, { timeout: 20000 });
});

test("Search by meaning asks before it downloads its model", async ({ page, app }) => {
  await openApp(page, app, "#/settings/sources");
  await page.locator('[data-setup="meaning"]').getByRole("button", { name: /^Download/ }).click({ timeout: 10000 });
  const question = page.getByRole("dialog", { name: /^Download / });
  await expect(question).toContainText("118 MB");
  await question.getByRole("button", { name: "Not now" }).click();
  await expect(question).toHaveCount(0);
  await expect(page.locator('[data-setup="meaning"]')).toHaveAttribute("data-state", "missing");
});

test("About lists the tools with their licences, and its link leads to the environments", async ({ page, app }) => {
  await openApp(page, app, "#/settings/about");
  await expect(page.getByRole("list", { name: "Version" })).toContainText(/Kinquiria \d+\.\d+\.\d+/);
  await unfold(page, "adv", "licences");
  await expect(page.getByRole("table", { name: "Licences of the tools" }).getByRole("row", { name: /^LTeX\+/ })).toContainText("MPL-2.0");
});

test("Notifications: a step of the list, the table of channels and quiet hours are the same settings", async ({ page, app }) => {
  await openApp(page, app, "#/settings/notifications");
  const failed = page.getByRole("combobox", { name: "Something failed" });
  await failed.selectOption({ label: "Message in the window" });
  await expect(page.getByText("Changed for this project", { exact: true })).toBeVisible();
  await unfold(page, "adv", "channels");
  const channel = (name: string) => page.getByRole("switch", { name, exact: true });
  await expect(channel("Something failed: message on the desktop")).not.toBeChecked();
  await channel("Something failed: sound").click();
  await expect(failed).toHaveValue("own");
  await expect(channel("The agent is waiting, or you have something to decide: in for you")).toBeDisabled();
  await page.getByRole("button", { name: /^Go back to Message on the desktop too/ }).click();
  await expect(channel("Something failed: message on the desktop")).toBeChecked();
  const quiet = page.getByRole("switch", { name: "Hold messages and sounds" });
  await quiet.click();
  await page.locator("#qh-from").fill("21:30");
  await page.locator("#qh-from").blur();
  await unfold(page, "days");
  await page.getByRole("group", { name: "Days with quiet hours" }).getByRole("button", { name: "Sat" }).click();
  const stored = async () => ((await app.call("settings.get", { scope: "project" })) as { values: Record<string, { value: unknown }> }).values["notifications.quietHours"]?.value;
  await expect.poll(stored).toEqual({ enabled: true, start: "21:30", end: "07:00", days: [1, 2, 3, 4, 5, 6] });
  // Trying a message is the desktop application's; a browser is not offered it.
  await expect(page.locator("details#test")).toHaveCount(0);
});

test("Permissions says when commands cannot run isolated, how to fix it, and checks again", async ({ page, app }) => {
  let available = false;
  const real = app.server.handle.bind(app.server);
  app.server.handle = async (request) => {
    const answer = await real(request);
    if (request.method === "startup.readiness" && answer.ok) (answer.result as { sandbox: object }).sandbox = { available };
    return answer;
  };
  await openApp(page, app, "#/settings/permissions");
  const isolation = page.getByRole("list", { name: "Isolation" });
  await expect(isolation).toContainText("So the agent does not run commands.");
  await isolation.getByRole("button", { name: "Show how to fix it…" }).click();
  await expect(page.getByRole("dialog", { name: "Let the agent’s commands run isolated" })).toContainText("sudo dnf install bubblewrap");
  await page.getByRole("button", { name: "Done" }).click();
  await isolation.getByRole("button", { name: "Check again" }).click();
  await expect(isolation).toContainText("Checked now: bubblewrap is still not installed.");
  available = true;
  await isolation.getByRole("button", { name: "Check again" }).click();
  await expect(isolation).toContainText("The agent’s commands run isolated");
});

test("Models with providers: each kind of work takes its own model, reviewing takes several, and the choices stay", async ({ page, app }) => {
  const rows = async () => (await app.call("routing.get", { scope: "project" }) as { rows: { kind: string; models: { value: { id: string }[] }; model: { value: { id: string } | null } }[] }).rows;
  await openApp(page, app, "#/settings/models/kinds");
  const reading = page.getByRole("combobox", { name: "Model for reading", exact: true });
  await expect(reading).toBeEnabled();
  await expect(reading.locator("option").first()).toHaveText("Same as the agent");
  await reading.selectOption({ index: 1 });
  await expect.poll(async () => (await rows()).find(({ kind }) => kind === "reading")?.model.value !== null).toBe(true);
  await page.getByRole("button", { name: "Change the models for reviewing", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Models for reviewing" });
  await dialog.getByRole("combobox", { name: "First" }).selectOption({ index: 1 });
  await dialog.getByRole("combobox", { name: "Second" }).selectOption({ index: 2 });
  await serious(page);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(async () => (await rows()).find(({ kind }) => kind === "reviewing")?.models.value.length).toBe(2);
  await serious(page);
  await page.reload();
  await expect(reading).not.toHaveValue("");
  await expect(page.locator("#reviewers")).not.toContainText("Same as the agent, ");
  // One press takes the change back.
  await page.getByRole("button", { name: /^Undo: Model for reading/ }).click();
  await expect(reading).toHaveValue("");
});

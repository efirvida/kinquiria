import { AxeBuilder } from "@axe-core/playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { answerWith } from "./answer.ts";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { changeByHand, projectFile, seedDisk, seedProject, seedUsage } from "./settings-parity.ts";

const pages = [
  ["models", "Agent and models"],
  ["project", "About the project"],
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
      if ((request as { method: string }).method === "startup.readiness" && answer.ok) {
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
  await expect(nav(page).getByRole("link")).toHaveCount(9);
});

test("with no provider, Agent and models offers one thing: connecting one", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  await expect(page.getByRole("status").getByText("Connect a provider to use the agent.", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("combobox", { name: "Model", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "The work it hands over" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Find more providers…", exact: true })).toBeVisible();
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

const providers = (page: Page) => page.getByRole("list", { name: "Model providers", exact: true });
/** Opens the search of plugins. */
const findMore = async (page: Page) => {
  await page.getByRole("button", { name: "Find more providers…", exact: true }).click();
  return page.getByRole("dialog", { name: "Find more providers" });
};
/** Whether a provider can be chosen when one is connected. */
const offers = async (page: Page, provider: string) => {
  await page.getByRole("button", { name: "Connect a provider…", exact: true }).click();
  const options = await page.getByRole("dialog").getByRole("combobox", { name: "Provider" }).getByRole("option").allTextContents();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  return options.some((option) => option.startsWith(provider));
};

test("Provider plugins: a search shows those that add models, one is installed and connected from its row, and removed", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  expect(await offers(page, "Acme AI")).toBe(false);
  const dialog = await findMore(page);
  // Before a search there is no result and nothing was sent.
  await expect(dialog.getByRole("list")).toHaveCount(0);
  const search = dialog.getByRole("searchbox", { name: "Search plugins by service or company" });
  await search.fill("nothing-matches-this");
  await search.press("Enter");
  await expect(dialog.getByText("No plugins")).toBeVisible();
  await search.fill("acme");
  await search.press("Enter");
  const found = dialog.getByRole("list", { name: "Plugins found" });
  await expect(found.getByRole("listitem")).toHaveCount(2);
  await expect(dialog.getByText("8 more were found that do not add models, and are not shown.")).toBeVisible();
  await expect(found).toContainText("Acme AI provider for Pi · 1.0.0");
  // One that cannot be installed says why, in its own row, and can be tried again.
  await found.getByRole("button", { name: "Install pi-example-gateway", exact: true }).click();
  await expect(found.getByRole("alert")).toHaveText("It was not installed: the registry has no package with this name.");
  await expect(found.getByRole("button", { name: "Try again: pi-example-gateway", exact: true })).toBeEnabled();
  await found.getByRole("button", { name: "Install pi-acme-provider", exact: true }).click();
  await expect(found.getByRole("listitem").filter({ hasText: "pi-acme-provider" })).toContainText("Installed");
  await serious(page);
  await dialog.getByRole("button", { name: "Done" }).click();
  // What it added is in the list of providers, one press from being connected.
  const row = rowOf(page, "Model providers", "pi-acme-provider");
  await expect(row).toContainText("This plugin adds Acme AI, which is not connected yet.");
  await row.getByRole("button", { name: "Connect Acme AI…", exact: true }).click();
  const connect = page.getByRole("dialog", { name: "Connect a provider" });
  await expect(connect.getByRole("combobox", { name: "Provider" }).locator("option:checked")).toHaveText("Acme AI");
  await connect.getByRole("button", { name: "Cancel" }).click();
  await row.getByRole("button", { name: "Remove pi-acme-provider", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(await offers(page, "Acme AI")).toBe(false);
});

test("Models with providers: a provider says which plugin brings it, and a plugin that does not load says why and can be tried again", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  await expect(rowOf(page, "Model providers", "Acme AI")).toContainText("Added by the plugin");
  const broken = rowOf(page, "Model providers", "old-provider");
  await expect(broken).toContainText("This plugin could not be loaded, so its providers are missing. Cannot find module “undici”");
  await broken.getByRole("button", { name: "Try again: old-provider", exact: true }).click();
  await expect(broken.getByRole("status")).toHaveText("Tried now: it is still the same.");
  await more(page, "Acme AI", "Remove the plugin");
  await expect(rowOf(page, "Model providers", "Acme AI")).toHaveCount(0);
});

test("Provider plugins: Claude Code, found on this computer, connects from its own row", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  const row = rowOf(page, "Model providers", "Claude Code");
  await expect(row).toContainText("Found on this computer", { timeout: 5000 });
  await expect(row).toContainText("Check that its terms allow your use.");
  await row.getByRole("button", { name: "Connect Claude Code", exact: true }).click();
  await expect(row).toHaveCount(0);
  const bridge = rowOf(page, "Model providers", "@vanillagreen/pi-claude-bridge");
  await bridge.getByRole("button", { name: /^Remove / }).click();
  await expect(rowOf(page, "Model providers", "Claude Code")).toContainText("Found on this computer");
});

test("a plugin from a folder adds its provider, and its folder is never shown", async ({ page, app }) => {
  const plugin = join(app.fixture.projectDir, "my-plugin");
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, "package.json"), JSON.stringify({ name: "my-plugin" }));
  // The folder is chosen with the system's own dialog, which only the desktop application has.
  await app.call("plugins.add", { path: plugin });
  await openApp(page, app, "#/settings/models");
  await expect(providers(page)).toContainText("my-plugin");
  expect(await page.locator("body").innerHTML()).not.toContain(plugin);
});

test("searching for plugins is refused offline, and says so", async ({ page, app }) => {
  // Its address opens it, and closing it leaves the page with its own.
  await openApp(page, app, "#/settings/models/plugins");
  const dialog = page.getByRole("dialog", { name: "Find more providers" });
  await dialog.getByRole("searchbox").fill("acme");
  await dialog.getByRole("button", { name: "Search", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("offline");
  await expect(dialog.getByRole("list")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/settings\/models$/);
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
  const best = question.getByRole("radio", { name: /^EmbeddingGemma 300m Recommended/ });
  await expect(best).toBeChecked();
  await expect(question).toContainText("about 218 MB");
  await question.getByRole("radio", { name: /^Multilingual E5 small/ }).check();
  await expect(question).toContainText("about 118 MB");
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

test("About says the licence of the search model itself, which is not the one of the other tools", async ({ page, app }) => {
  await openApp(page, app, "#/settings/about");
  await unfold(page, "adv", "licences");
  // None is on this computer: the one that is offered first is EmbeddingGemma, under the terms of Gemma.
  await expect(page.getByRole("table", { name: "Licences of the tools" }).getByRole("row", { name: /^Search model/ })).toContainText("Gemma Terms of Use");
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
  let problem = "missing";
  const real = app.server.handle.bind(app.server);
  app.server.handle = async (request) => {
    const answer = await real(request);
    if ((request as { method: string }).method === "startup.readiness" && answer.ok) (answer.result as { sandbox: object }).sandbox = available ? { available } : { available, problem };
    return answer;
  };
  await openApp(page, app, "#/settings/permissions");
  const isolation = page.getByRole("list", { name: "Isolation" });
  await expect(isolation).toContainText("So the agent does not run commands.");
  await isolation.getByRole("button", { name: "Show how to fix it…" }).click();
  await expect(page.getByRole("dialog", { name: "Let the agent’s commands run isolated" })).toContainText("sudo dnf install bubblewrap socat ripgrep");
  await page.getByRole("button", { name: "Done" }).click();
  await isolation.getByRole("button", { name: "Check again" }).click();
  await expect(isolation).toContainText("Checked now: bubblewrap is still not installed.");
  // Installed, and stopped by the system: another way out, which allows this program and no other.
  problem = "forbidden";
  await isolation.getByRole("button", { name: "Check again" }).click();
  await expect(isolation).toContainText("Checked now: the system still does not let bubblewrap work.");
  await isolation.getByRole("button", { name: "Show how to fix it…" }).click();
  await expect(page.getByRole("dialog", { name: "Let the agent’s commands run isolated" })).toContainText("sudo tee /etc/apparmor.d/bwrap");
  await page.getByRole("button", { name: "Done" }).click();
  available = true;
  await isolation.getByRole("button", { name: "Check again" }).click();
  await expect(isolation).toContainText("The agent’s commands run isolated");
});

test("Models with providers: each kind of work has the models it may use, and the choices stay", async ({ page, app }) => {
  const models = async (of: string) =>
    (await app.call("routing.get", { scope: "project" }) as { rows: { kind: string; models: { value: { id: string }[] } }[] }).rows
      .find(({ kind }) => kind === of)?.models.value.length;
  await openApp(page, app, "#/settings/models/kinds");
  const work = page.getByRole("region", { name: "The work it hands over" });
  const button = (of: string) => work.getByRole("button", { name: new RegExp(`^Models for ${of}: `) });
  await expect(button("any work")).toHaveText("Same as the agent");
  await expect(button("reading")).toHaveText("As any work");
  await expect(button("judging")).toHaveText("Same as the agent");

  await button("reading").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Models for reading" })).toBeVisible();
  const boxes = dialog.getByRole("checkbox");
  const all = await boxes.count();
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  // The search leaves the models of a provider by its name too, and forgets nothing that was marked.
  await dialog.getByRole("searchbox", { name: "Search the models" }).fill("openrouter");
  expect(await boxes.count()).toBeLessThan(all);
  await dialog.getByRole("searchbox", { name: "Search the models" }).fill("");
  await serious(page);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => models("reading")).toBe(2);
  await expect(button("reading")).toHaveText(/ and /);

  // Reviewing warns when they are of one family; one alone judges.
  await button("reviewing").click();
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(dialog.getByRole("status")).toHaveText("They are from the same family and may miss the same things.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => models("reviewing")).toBe(2);
  await button("judging").click();
  await expect(dialog.getByRole("radio", { name: "Same as the agent" })).toBeChecked();
  await dialog.getByRole("radio").nth(1).check();
  await dialog.getByRole("radio").nth(2).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => models("judging")).toBe(1);
  await serious(page);

  await page.reload();
  await expect(button("reading")).toHaveText(/ and /);
  // One press takes the change back.
  await work.getByRole("button", { name: /^Undo: Models for reading/ }).click();
  await expect(button("reading")).toHaveText("As any work");
});

test("Models with providers: what was used this month, by kind of work, and what has no known price", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  await expect(page.getByRole("heading", { name: "The agent" })).toBeVisible();
  // Nothing used: nothing drawn, and never a zero.
  await expect(page.locator("#usage")).toHaveCount(0);
  await seedUsage(app, [["conversation", 4_820_000, 18.4], ["reading", 12_000], ["reading", 8_000, 0.002]]);
  await page.reload();
  const usage = page.getByRole("region", { name: "Usage this month" });
  await expect(usage.getByText("4.84 M tokens · about $18.40")).toBeVisible();
  await usage.locator("summary").click();
  const table = usage.getByRole("table", { name: "Tokens and cost for each kind of work" });
  await expect(table.getByRole("row", { name: /^Reading/ })).toContainText("20 k< $0.01");
  await expect(usage).toContainText("a subscription is paid apart. 12 k tokens have no known price and are not in it.");
  await serious(page);
  await seedUsage(app, [["reading", 512]]);
  await page.reload();
  await expect(usage.getByText("512 tokens · cost unknown")).toBeVisible();
  await usage.locator("summary").click();
  await expect(table.getByRole("row", { name: /^Reading/ })).toContainText("unknown");
  await expect(usage).not.toContainText("$");
});

test("About: cleaning says what goes and that it can be downloaded again, and deletes only that", async ({ page, app }) => {
  await seedDisk(app, true);
  await openApp(page, app, "#/settings/about");
  const disk = page.getByRole("region", { name: "Disk" });
  await expect(disk).toContainText("9.2 GB used by the application");
  await expect(disk).toContainText("The pixi of this computer keeps its own downloads in another folder.");
  await expect(disk.getByRole("img")).toHaveAccessibleName("Environments 6.4 GB, tools 500 MB, downloads kept 2.3 GB");
  await disk.getByRole("button", { name: "Clean up 2.3 GB…" }).click();
  const question = page.getByRole("dialog", { name: "Clean up 2.3 GB?" });
  await expect(question).toContainText("1.9 GB of packages for environments and 400 MB of LaTeX packages");
  await expect(question).toContainText("What is needed again is downloaded again");
  await serious(page);
  const data = join(app.fixture.registry, "..");
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(existsSync(join(data, "downloads/packages/archives"))).toBe(true);
  await disk.getByRole("button", { name: "Clean up 2.3 GB…" }).click();
  await question.getByRole("button", { name: "Clean up", exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(disk).toContainText("6.9 GB used by the application");
  await expect(disk.getByRole("button")).toHaveCount(0);
  for (const gone of ["downloads/packages", "tools/tectonic/cache"]) expect(existsSync(join(data, gone))).toBe(false);
  for (const kept of ["environments/fatigue/packages", "tools/other/program"]) expect(existsSync(join(data, kept))).toBe(true);
});

test("the mirror for the packages: refused when it is not an address, tried on request, and used by all projects", async ({ page, app }) => {
  const seen: string[] = [];
  const mirror = createServer((request, response) => {
    seen.push(`${request.method} ${request.url}`);
    response.statusCode = request.url?.startsWith("/conda/") ? 200 : 404;
    response.end();
  });
  await new Promise<void>((resolve) => mirror.listen(0, "127.0.0.1", resolve));
  const at = `http://127.0.0.1:${(mirror.address() as { port: number }).port}`;
  try {
    await openApp(page, app, "#/settings/notebooks/mirror");
    const field = page.getByRole("textbox", { name: "Address of the mirror" });
    const box = page.locator("details#mirror");
    const test = box.getByRole("button", { name: "Test" });
    await expect(test).toBeDisabled();
    await expect(box).toContainText("not used");
    for (const bad of ["not an address", "https://me:secret@mirror.example.org"]) {
      await field.fill(bad);
      await field.press("Enter");
      await expect(box.getByRole("alert")).toContainText("It was not saved.");
    }
    await field.fill(`${at}/other`);
    await test.click();
    await expect(box.getByRole("alert")).toContainText("it does not have the packages of conda-forge");
    await field.fill(`${at}/conda`);
    await test.click();
    await expect(box.getByRole("status")).toContainText("It answers, and it has the packages of conda-forge.");
    expect(seen).toEqual(["HEAD /other/conda-forge/noarch/repodata.json", "HEAD /conda/conda-forge/noarch/repodata.json"]);
    await serious(page);
    const stored = async () => ((await app.call("settings.get", { scope: "user" })) as { values: Record<string, { value: unknown }> }).values["packages.mirror"]?.value;
    await expect.poll(stored).toBe(`${at}/conda`);
    await page.reload();
    await expect(field).toHaveValue(`${at}/conda`);
    await field.fill("");
    await field.press("Enter");
    await expect.poll(stored).toBe("");
  } finally {
    await new Promise((resolve) => mirror.close(resolve));
  }
});

test("About the project: what is written is saved in the file, and the rest of the file stays", async ({ page, app }) => {
  await seedProject(app);
  await openApp(page, app, "#/settings/project");
  const scope = page.getByRole("group", { name: "Which projects these settings are for" });
  await expect(scope.getByRole("button", { name: "This project" })).toHaveAttribute("aria-pressed", "true");
  await expect(scope.getByRole("button", { name: "All projects" })).toBeDisabled();
  const title = page.getByRole("textbox", { name: "Title" });
  await expect(title).toHaveValue("Fatigue of blades in glass fibre");
  await title.fill("");
  await title.press("Enter");
  await expect(page.getByRole("alert")).toContainText("A project needs a title. It was not saved.");
  await title.fill("Blade fatigue");
  await title.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const rules = page.getByRole("textbox", { name: "What it must always respect" });
  await rules.fill("SI units\nNever pool B2");
  const library = page.getByRole("textbox", { name: "Lab library" });
  await library.fill("Test methods");
  await library.press("Enter");
  await expect.poll(async () => await app.call("project.descriptor.get", {})).toMatchObject({
    title: "Blade fatigue", notes: "SI units\nNever pool B2", citationStyle: "Harvard",
    libraries: [{ text: "Papers of this project" }, { text: "Test methods" }],
  });
  await page.reload();
  await expect(rules).toHaveValue("SI units\nNever pool B2");
  await page.getByRole("link", { name: "Choose the libraries" }).click();
  await expect(page).toHaveURL(/#\/library\/manage$/);
});

test("About the project: a text changed by hand meanwhile is not overwritten; the person sees both and chooses", async ({ page, app }) => {
  await seedProject(app);
  await openApp(page, app, "#/settings/project");
  const about = page.getByRole("textbox", { name: "What it is about" });
  const onDisk = () => readFileSync(projectFile(app), "utf8");
  await about.fill("Mine, about two batches");
  await changeByHand(app, "from two batches", "from three batches");
  await about.blur();
  const question = page.getByRole("alert");
  await expect(question.getByRole("heading", { name: "This text was changed in the file while you were writing" })).toBeVisible();
  await expect(question.getByRole("group", { name: "What differs" })).toContainText("three");
  expect(onDisk()).toContain("from three batches");
  expect(onDisk()).not.toContain("Mine");
  await serious(page);
  await question.getByRole("button", { name: "Use the other one" }).click();
  await expect(about).toHaveValue(/from three batches/);
  await about.fill("Mine again");
  await changeByHand(app, "from three batches", "from four batches");
  await about.blur();
  await question.getByRole("button", { name: "Keep mine" }).click();
  await expect(question).toHaveCount(0);
  await expect.poll(onDisk).toContain("Mine again");
  // A change by hand in another place stays, and is seen on coming back to the window.
  await changeByHand(app, "Harvard", "Vancouver");
  await about.fill("Mine for the last time");
  await about.blur();
  await expect.poll(onDisk).toContain("Mine for the last time");
  expect(onDisk()).toContain("Vancouver");
  await unfold(page, "adv", "details");
  await expect(page.getByRole("textbox", { name: "Citation style" })).toHaveValue("Vancouver");
});

test("About the project: a file that cannot be read says why, is not written, and opens in Files", async ({ page, app }) => {
  await seedProject(app, "broken");
  await openApp(page, app, "#/settings/project");
  await expect(page.getByRole("alert")).toContainText("project.title is required");
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Open the file" }).click();
  await expect(page.getByRole("tab", { name: /project\.yaml/ })).toBeVisible();
});

test("About: whether there is a newer version is asked on request, and its page is offered", async ({ page, app }) => {
  const says: object[] = [{ state: "unanswered" }, { state: "latest" }, { state: "newer", version: "9.0.0", page: "https://github.com/efirvida/kinquiria/releases/tag/v9.0.0" }];
  let asked = 0;
  await answerWith(page, (method) => (method === "app.versions.look" ? says[asked++] : undefined));
  await openApp(page, app, "#/settings/about");
  const version = page.getByRole("region", { name: "Version" });
  await expect(version.getByRole("button", { name: "Check for updates" })).toBeVisible();
  expect(asked).toBe(0);
  await version.getByRole("button", { name: "Check for updates" }).press("Enter");
  await expect(version).toContainText("Could not look for updates: GitHub did not answer.");
  await version.getByRole("button", { name: "Try again" }).click();
  await expect(version).toContainText(/There is no newer version\. Checked at \d/);
  await version.getByRole("button", { name: "Check for updates" }).click();
  await expect(version).toContainText("9.0.0 is out");
  await expect(version.getByRole("link", { name: "Get it…" })).toHaveAttribute("href", /releases\/tag\/v9\.0\.0$/);
  await serious(page);
});

test("a newer version that an installed application found is in For you, and it can be told not to look", async ({ page, app }) => {
  const newest = { version: "9.0.0", page: "https://github.com/efirvida/kinquiria/releases/tag/v9.0.0", at: Date.UTC(2026, 9, 20, 9) };
  await answerWith(page, (method) => (method === "app.versions.newest" ? { newest } : undefined));
  await openApp(page, app, "#/files");
  const bell = page.getByRole("button", { name: /^For you: \d+ waiting$/ });
  const before = await bell.getAttribute("aria-label");
  await bell.click();
  const list = page.getByRole("dialog", { name: "For you" });
  // It is no decision that waits, so the bell does not count it.
  await expect(list.getByRole("region", { name: "Earlier" }).getByRole("link", { name: "Kinquiria 9.0.0 is out" })).toBeVisible();
  await expect(bell).toHaveAttribute("aria-label", before ?? "");
  await list.getByRole("link", { name: "Kinquiria 9.0.0 is out" }).click();
  const version = page.getByRole("region", { name: "Version" });
  await expect(version.getByRole("link", { name: "Get it…" })).toHaveAttribute("href", newest.page);
  const look = version.getByRole("switch", { name: "Look for a new version every day" });
  await expect(look).toBeChecked();
  await look.press("Space");
  await expect(look).not.toBeChecked();
  const { values } = (await app.call("settings.get", { scope: "user" })) as { values: Record<string, { value: unknown }> };
  expect(values["updates.look"]?.value).toBe(false);
  await serious(page);
});

test("About: the licences of what the application carries inside are read, found and saved", async ({ page, app }) => {
  await openApp(page, app, "#/settings/about");
  await page.locator("#adv > summary").click();
  await page.locator("#licences > summary").click();
  await page.getByRole("button", { name: "Licences of the components inside…" }).click();
  const list = page.getByRole("dialog", { name: "Licences of the components" });
  const words = list.getByRole("searchbox", { name: "Search components" });
  await expect(words).toBeFocused();
  // One of the window, one of the server and the one that opens the window.
  for (const name of ["katex", "sqlite-vec", "electron"]) {
    await words.fill(name);
    await expect(list.locator("summary").filter({ has: page.getByText(name, { exact: true }) })).toBeVisible();
  }
  await words.fill("katex");
  await list.locator("summary").first().click();
  await expect(list.locator("pre")).toContainText("Khan Academy");
  await serious(page);
  const saving = page.waitForEvent("download");
  await list.getByRole("button", { name: "Save as a file…" }).click();
  expect((await saving).suggestedFilename()).toBe("Kinquiria-licences.txt");
  await words.fill("nothing has this name");
  await expect(list).toContainText("No component has those words.");
});

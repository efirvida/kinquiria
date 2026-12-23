import { AxeBuilder } from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";

const pages = [
  ["models", "Models"],
  ["providers", "Connect a provider"],
  ["sources", "Data sources"],
  ["tools", "Tools and packages"],
  ["notifications", "Notifications"],
  ["appearance", "Appearance"],
] as const;

for (const [route, heading] of pages) {
  test(`Settings ${route}: accessible in both themes, no background network`, async ({ page, app }) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, `#/settings/${route}`);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("complementary", { name: "Dock" })).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    if (route === "providers") {
      // ADR-0013 decision 26: the select lists every provider of the catalog and opens on the first; the
      // snapshot is the mockup's seven options, in its order, with Anthropic selected.
      await page.locator("#settings-provider").selectOption("anthropic");
      await page.locator("#settings-provider").evaluate((select: HTMLSelectElement) => {
        const kept = ["anthropic", "openai", "google", "openrouter", "ollama", "lmstudio", "compatible"];
        const options = [...select.options];
        for (const option of options) option.remove();
        for (const value of kept) select.append(options.find((option) => option.value === value) as HTMLOptionElement);
        select.value = "anthropic";
      });
    }
    await expect(page.locator("body")).toMatchAriaSnapshot({ name: `settings-${route}.aria.yml` });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
    expect(seen.forbidden).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
}

const hash = (page: import("@playwright/test").Page, route: string) => page.evaluate((to) => { location.hash = to; }, route);

test("Settings with no provider disables routing and links to Providers by keyboard", async ({ page, app }) => {
  await openApp(page, app, "#/settings/models");
  await expect(page.getByRole("status").getByText("Connect a provider to use the agent", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("combobox", { name: "Model for conversation", exact: true })).toBeDisabled();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  const link = page.getByRole("link", { name: "Connect a provider…", exact: true }).first();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Connect a provider", exact: true })).toBeVisible();
});

test("Providers save a write-only key, offline actions say so, and disconnect", async ({ page, app }) => {
  const secret = "ui-test-key-never-return-937582";
  const responses: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/rpc")) pending.push(r.text().then((text) => { responses.push(text); }));
  });
  await openApp(page, app, "#/settings/providers");
  await page.locator("#settings-provider").selectOption("anthropic");
  await page.getByRole("textbox", { name: "API key", exact: true }).fill(secret, { timeout: 5000 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "API key", exact: true })).toHaveValue("");
  await hash(page, "#/settings/models");
  const row = page.getByRole("table", { name: "Providers" }).getByRole("row").filter({ hasText: "Anthropic" });
  await expect(row).toContainText("Connected");
  await row.getByRole("button", { name: "Test connection for Anthropic", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /offline/ })).toBeVisible();
  await row.getByRole("button", { name: "Refresh models for Anthropic", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /offline/ })).toBeVisible();
  await Promise.all(pending);
  expect(responses.join("\n")).not.toContain(secret);
  expect(await page.locator("body").innerHTML()).not.toContain(secret);
  expect(await page.locator("body").ariaSnapshot()).not.toContain(secret);
  await row.getByRole("button", { name: "Disconnect for Anthropic", exact: true }).click();
  await expect(row).toHaveCount(0);
});

const pluginsSection = (page: import("@playwright/test").Page) => page.getByRole("region", { name: "Provider plugins" });
const acmeOptions = (page: import("@playwright/test").Page) => page.locator("#settings-provider option", { hasText: "Acme AI" });

test("Provider plugins: a plugin is added from a folder, adds its providers, and is removed", async ({ page, app }) => {
  const plugin = join(app.fixture.projectDir, "my-plugin");
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, "package.json"), JSON.stringify({ name: "my-plugin" }));
  await openApp(page, app, "#/settings/providers");
  const section = pluginsSection(page);
  await expect(section.getByText("No plugins added.")).toBeVisible({ timeout: 5000 });
  await expect(acmeOptions(page)).toHaveCount(0);
  const path = section.getByRole("textbox", { name: "Plugin path" });
  await path.fill("relative/plugin");
  await section.getByRole("button", { name: "Add plugin", exact: true }).click();
  await expect(section.getByRole("alert")).toContainText("full path");
  await path.fill(plugin);
  await section.getByRole("button", { name: "Add plugin", exact: true }).click();
  const row = section.getByRole("list", { name: "Added plugins" }).getByRole("listitem");
  await expect(row).toContainText("my-plugin");
  await expect(row).toContainText("Adds Acme AI");
  await expect(row).toContainText("Loaded");
  // The row names the plugin and never shows where it is.
  expect(await page.locator("body").innerHTML()).not.toContain(plugin);
  await expect(acmeOptions(page)).toHaveCount(1);
  await section.getByRole("button", { name: "Remove plugin my-plugin", exact: true }).click();
  await expect(section.getByText("No plugins added.")).toBeVisible();
  await expect(acmeOptions(page)).toHaveCount(0);
});

test("Provider plugins: a search shows results, install adds a Loaded plugin and its provider, remove undoes it", async ({ page, app }) => {
  await openApp(page, app, "#/settings/providers");
  const section = pluginsSection(page);
  await expect(section.getByText("No plugins added.")).toBeVisible({ timeout: 5000 });
  // Before a search there is no result list and nothing was sent.
  await expect(section.getByRole("list", { name: "Search results" })).toHaveCount(0);
  await expect(section.getByText("No plugins found.")).toHaveCount(0);
  await section.getByRole("searchbox", { name: "Search the plugin registry" }).fill("nothing-matches-this");
  await section.getByRole("button", { name: "Search", exact: true }).click();
  await expect(section.getByText("No plugins found.")).toBeVisible();
  await section.getByRole("searchbox", { name: "Search the plugin registry" }).fill("acme");
  await section.getByRole("button", { name: "Search", exact: true }).click();
  const results = section.getByRole("list", { name: "Search results" });
  await expect(results.getByRole("listitem")).toHaveCount(1);
  await expect(results).toContainText("pi-acme-provider");
  await expect(results).toContainText("1.0.0 · Acme AI provider for Pi");
  await results.getByRole("button", { name: "Install pi-acme-provider", exact: true }).click();
  const row = section.getByRole("list", { name: "Added plugins" }).getByRole("listitem");
  await expect(row).toContainText("pi-acme-provider");
  await expect(row).toContainText("Loaded");
  await expect(row).toContainText("Adds Acme AI");
  // The search is read again: the result is now marked installed and offers no button.
  await expect(results).toContainText("Installed");
  await expect(results.getByRole("button")).toHaveCount(0);
  await expect(acmeOptions(page)).toHaveCount(1);
  await section.getByRole("button", { name: "Remove plugin pi-acme-provider", exact: true }).click();
  await expect(section.getByText("No plugins added.")).toBeVisible();
  await expect(acmeOptions(page)).toHaveCount(0);
  await expect(results.getByRole("button", { name: "Install pi-acme-provider", exact: true })).toBeVisible();
});

test("Provider plugins: the Claude Code plugin found on this machine is installed from its own Install", async ({ page, app }) => {
  await openApp(page, app, "#/settings/providers");
  const section = pluginsSection(page);
  const found = section.getByRole("list", { name: "Found on this machine" });
  await expect(found.getByRole("listitem")).toContainText("Claude Code", { timeout: 5000 });
  await expect(found).toContainText("Check that Anthropic's terms allow this for your use.");
  await expect(section.getByText("No plugins added.")).toBeVisible();
  await found.getByRole("button", { name: "Install the Claude Code plugin", exact: true }).click();
  const row = section.getByRole("list", { name: "Added plugins" }).getByRole("listitem");
  await expect(row).toContainText("@vanillagreen/pi-claude-bridge");
  await expect(row).toContainText("Loaded");
  // Once installed it is no longer offered.
  await expect(found).toHaveCount(0);
  await expect(section.getByText("Nothing found on this machine.")).toBeVisible();
  await expect(acmeOptions(page)).toHaveCount(1);
  await section.getByRole("button", { name: /^Remove plugin / }).click();
  await expect(section.getByText("No plugins added.")).toBeVisible();
  await expect(found.getByRole("listitem")).toContainText("Claude Code");
});

test("Searching the plugin registry is refused offline, and says so", async ({ page, app }) => {
  await openApp(page, app, "#/settings/providers");
  const section = pluginsSection(page);
  await expect(section.getByText("No plugins added.")).toBeVisible({ timeout: 5000 });
  await section.getByRole("searchbox", { name: "Search the plugin registry" }).fill("acme");
  await section.getByRole("button", { name: "Search", exact: true }).click();
  await expect(section.getByRole("alert")).toContainText("offline");
  await expect(section.getByRole("list", { name: "Search results" })).toHaveCount(0);
});

test("Source credentials are global, an environment variable stores only its name, and a key can be removed", async ({ page, app }) => {
  await openApp(page, app, "#/settings/sources");
  await expect(page.getByRole("heading", { name: "Literature connectors" })).toBeVisible({ timeout: 5000 });
  const scopus = page.getByRole("row", { name: /^Scopus/ });
  await scopus.getByRole("button", { name: "Set key…", exact: true }).click();
  const box = page.getByRole("row", { name: /^Key for Scopus/ });
  await box.getByRole("radio", { name: /^Read from environment variable/ }).check();
  await box.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => {
    const list = (await app.call("sources.credentials.list", {})) as { credentials: { name: string; source?: string; environment?: string }[] };
    const entry = list.credentials.find((c) => c.name === "SCOPUS_API_KEY");
    return `${entry?.source}:${entry?.environment}`;
  }).toBe("environment:SCOPUS_API_KEY");
  // Removing lives in the key box, next to Cancel, not in the row beside Replace.
  await expect(page.getByRole("row", { name: /^Scopus/ }).getByRole("button", { name: "Remove key" })).toHaveCount(0);
  await page.getByRole("row", { name: /^Scopus/ }).getByRole("button", { name: "Replace key…", exact: true }).click();
  await page.getByRole("row", { name: /^Key for Scopus/ }).getByRole("button", { name: "Remove key", exact: true }).click();
  await expect.poll(async () => {
    const list = (await app.call("sources.credentials.list", {})) as { credentials: { name: string; set: boolean }[] };
    return list.credentials.find((c) => c.name === "SCOPUS_API_KEY")?.set;
  }).toBe(false);
});

test("OpenAlex without a key says in words that it works unsigned, with a key says Key set, and never shows the key", async ({ page, app }) => {
  const KEY = "oa-never-shown-0123456789abcdef";
  await openApp(page, app, "#/settings/sources");
  await expect(page.getByRole("heading", { name: "Literature connectors" })).toBeVisible({ timeout: 5000 });
  const row = () => page.getByRole("row", { name: /^OpenAlex/ });
  // ADR-0066 s.6 and settings-sources.html: Key optional, Active, "works without a key".
  await expect(row()).toContainText("Key optional");
  await expect(row().locator(".st")).toHaveText("Active");
  await expect(row().getByText("works without a key", { exact: true })).toBeVisible();
  await expect(row().getByRole("button", { name: "Set key…", exact: true })).toBeVisible();
  // A key typed in the box: the state follows the fact, the words about working without one go, the key is not printed.
  await row().getByRole("button", { name: "Set key…", exact: true }).click();
  await page.getByRole("row", { name: /^Key for OpenAlex/ }).getByLabel("API key").fill(KEY);
  await page.getByRole("row", { name: /^Key for OpenAlex/ }).getByRole("button", { name: "Save", exact: true }).click();
  await expect(row().locator(".st")).toHaveText("Key set");
  await expect(row().getByText("works without a key")).toHaveCount(0);
  await expect(row().getByRole("button", { name: "Replace key…", exact: true })).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
  await page.evaluate(() => document.fonts.ready);
  // Removing it says it again.
  await row().getByRole("button", { name: "Replace key…", exact: true }).click();
  await page.getByRole("row", { name: /^Key for OpenAlex/ }).getByRole("button", { name: "Remove key", exact: true }).click();
  await expect(row().locator(".st")).toHaveText("Active");
  await expect(row().getByText("works without a key", { exact: true })).toBeVisible();
  const list = (await app.call("sources.credentials.list", {})) as { credentials: { name: string; set: boolean }[] };
  expect(list.credentials.find((c) => c.name === "OPENALEX_API_KEY")?.set).toBe(false);
  expect(JSON.stringify(list)).not.toContain(KEY);
});

test("a project override of a non-secret setting is marked, and removing it restores the default", async ({ page, app }) => {
  await openApp(page, app, "#/settings/tools");
  const toggle = page.getByRole("switch", { name: "Use PyPI", exact: true });
  await expect(toggle).toBeChecked({ timeout: 5000 });
  await toggle.click();
  const row = page.getByRole("listitem").filter({ has: toggle });
  await expect(row.getByText("overridden", { exact: true })).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await app.call("settings.set", { scope: "project", key: "packages.pypi", reset: true });
  await page.reload();
  await expect(page.getByRole("switch", { name: "Use PyPI", exact: true })).toBeChecked();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("switch", { name: "Use PyPI", exact: true }) }).getByText("overridden", { exact: true })).toHaveCount(0);
  await hash(page, "#/settings/notifications");
  await expect(page.getByRole("switch", { name: "Needs you, in app", exact: true })).toBeDisabled();
  await expect(page.getByText("Always on", { exact: true }).first()).toBeVisible();
});

test("Test on a connector sends one explicit request and says what happened, offline here", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/settings/sources");
  await expect(page.getByRole("heading", { name: "Literature connectors" })).toBeVisible({ timeout: 5000 });
  await page.getByRole("row", { name: /^OpenAlex/ }).getByRole("button", { name: "Test", exact: true }).click();
  await expect(page.getByText(/^OpenAlex: offline, nothing was sent/)).toBeVisible();
  expect(seen.forbidden).toEqual([]);
  // Springer Open Access fetches full texts by DOI and has no search connector to test.
  const springer = page.getByRole("row", { name: /^Springer Open Access/ }).getByRole("button", { name: "Test", exact: true });
  await expect(springer).toHaveAttribute("aria-disabled", "true");
});

test("Search index shows the coverage of the searched library and Rebuild derives it again", async ({ page, app }) => {
  await openApp(page, app, "#/settings/tools");
  const section = page.getByRole("region", { name: "Search index" });
  await expect(section.getByText("Lexical (SQLite FTS5)")).toBeVisible({ timeout: 10000 });
  await expect(section.getByRole("img", { name: /^Coverage of \d+ sources: \d+ full text, \d+ abstract only, \d+ not indexed$/ })).toBeVisible();
  await section.getByRole("button", { name: "Rebuild", exact: true }).click();
  await expect(section.getByText(/^Up to date · rebuilt \d{4}-\d\d-\d\d \d\d:\d\d$/)).toBeVisible({ timeout: 20000 });
});

test("Search by meaning asks for consent before it downloads the model", async ({ page, app }) => {
  await openApp(page, app, "#/settings/tools");
  const section = page.getByRole("region", { name: "Search index" });
  await expect(section.getByText("Search by meaning")).toBeVisible({ timeout: 10000 });
  await expect(section.getByText("Not installed")).toBeVisible();
  await expect(section.getByRole("complementary", { name: "Download consent" })).toHaveCount(0);
  await section.getByRole("button", { name: "Download…" }).click();
  const consent = section.getByRole("complementary", { name: "Download consent" });
  await expect(consent).toContainText("118 MB");
  await consent.getByRole("button", { name: "Cancel" }).click();
  await expect(consent).toHaveCount(0);
});

test("Settings tools: the environments link opens the Environments view", async ({ page, app }) => {
  await openApp(page, app, "#/settings/tools");
  const link = page.getByRole("link", { name: "environments", exact: true });
  await expect(link).toHaveAttribute("href", "#/environments");
  await expect(link).not.toHaveAttribute("aria-disabled", "true");
  await link.click();
  await expect(page).toHaveURL(/#\/environments$/);
  await expect(page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Environments", exact: true })).toHaveAttribute("aria-current", "page");
});

test("Models with providers: each kind of work takes its own model, reviewing takes several, and the choices stay", async ({ page, app }) => {
  const rows = async () => (await app.call("routing.get", { scope: "project" }) as { rows: { kind: string; models: { value: { id: string }[] }; model: { value: { id: string } | null } }[] }).rows;
  await openApp(page, app, "#/settings/models");
  const reading = page.getByRole("combobox", { name: "Model for reading", exact: true });
  await expect(reading).toBeEnabled();
  await expect(reading.locator("option").first()).toHaveText("Same as the agent");
  await reading.selectOption({ index: 1 });
  await expect.poll(async () => (await rows()).find(({ kind }) => kind === "reading")?.model.value !== null).toBe(true);
  await page.locator("#settings-reviewing summary").click();
  const reviewers = page.getByRole("group", { name: "Models for reviewing", exact: true }).getByRole("checkbox");
  for (const index of [0, 1]) {
    await reviewers.nth(index).click();
    await expect(reviewers.nth(index)).toBeChecked();
  }
  await expect.poll(async () => (await rows()).find(({ kind }) => kind === "reviewing")?.models.value.length).toBe(2);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  if (process.env.MODELS_SHOT) await page.screenshot({ path: `${process.env.MODELS_SHOT}/${test.info().project.name}.png`, fullPage: true });
  await page.reload();
  await expect(reading).not.toHaveValue("");
  await expect(page.locator("#settings-reviewing summary")).not.toContainText("Same as the agent");
});

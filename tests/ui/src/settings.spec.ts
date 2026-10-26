import { AxeBuilder } from "@axe-core/playwright";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";

const pages = [
  ["models", "Models"],
  ["providers", "Connect a provider"],
  ["sources", "Data sources"],
  ["tools", "Tools and packages"],
  ["notifications", "Notifications"],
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
  const row = page.getByRole("list", { name: "Providers" }).getByRole("listitem").filter({ hasText: "Anthropic" });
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

test("Provider plugins: a plugin is added by its full path, adds its providers, and is removed", async ({ page, app }) => {
  const plugin = app.fixture.projectDir;
  await openApp(page, app, "#/settings/providers");
  const section = page.getByRole("region", { name: "Provider plugins" });
  await expect(section.getByText("No plugins added.")).toBeVisible({ timeout: 5000 });
  await expect(page.locator("#settings-provider option", { hasText: "Acme AI" })).toHaveCount(0);
  await section.getByRole("textbox", { name: "Plugin path" }).fill("relative/plugin");
  await section.getByRole("button", { name: "Add plugin", exact: true }).click();
  await expect(section.getByRole("alert")).toContainText("could not be added");
  await section.getByRole("textbox", { name: "Plugin path" }).fill(plugin);
  await section.getByRole("button", { name: "Add plugin", exact: true }).click();
  const row = section.getByRole("list", { name: "Provider plugins" }).getByRole("listitem");
  await expect(row).toContainText(plugin);
  await expect(row).toContainText("Adds Acme AI");
  await expect(row).toContainText("Loaded");
  await expect(page.locator("#settings-provider option", { hasText: "Acme AI" })).toHaveCount(1);
  await section.getByRole("button", { name: `Remove plugin ${plugin}`, exact: true }).click();
  await expect(section.getByText("No plugins added.")).toBeVisible();
  await expect(page.locator("#settings-provider option", { hasText: "Acme AI" })).toHaveCount(0);
});

test("Provider plugins: a plugin found on this machine is offered and added by its own Add", async ({ page, app }) => {
  await openApp(page, app, "#/settings/providers");
  const section = page.getByRole("region", { name: "Provider plugins" });
  const found = section.getByRole("list", { name: "Found on this machine" });
  await expect(found.getByRole("listitem")).toContainText("Claude Code", { timeout: 5000 });
  await expect(found).toContainText("Check that Anthropic's terms allow this for your use.");
  await expect(section.getByText("No plugins added.")).toBeVisible();
  await found.getByRole("button", { name: "Add the Claude Code plugin", exact: true }).click();
  const row = section.getByRole("list", { name: "Provider plugins" }).getByRole("listitem");
  await expect(row).toContainText("pi-claude-bridge");
  await expect(row).toContainText("Loaded");
  await expect(page.locator("#settings-provider option", { hasText: "Acme AI" })).toHaveCount(1);
  await section.getByRole("button", { name: /^Remove plugin / }).click();
  await expect(section.getByText("No plugins added.")).toBeVisible();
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

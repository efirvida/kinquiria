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
    await expect(page.locator("body")).toMatchAriaSnapshot({ name: `settings-${route}.aria.yml` });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
    expect(seen.forbidden).toEqual([]);
    expect(seen.errors).toEqual([]);
  });
}

test("Settings no-provider state disables routing and links to Providers by keyboard", async ({ page, app }) => {
  await openApp(page, app, "#/settings");
  await expect(page.getByRole("status").getByText("Connect a provider to use the agent", { exact: true })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("combobox", { name: "Model for Conversation", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Code.*5 kinds/ })).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("body")).toMatchAriaSnapshot({ name: "settings-no-provider.aria.yml" });
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""))).toEqual([]);
  const link = page.getByRole("link", { name: "Connect a provider…", exact: true }).first();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Connect a provider", exact: true })).toBeVisible();
});

test("Providers save a write-only key, edit, explicit offline actions and disconnect", async ({ page, app }) => {
  const secret = "ui-test-key-never-return-937582";
  const responses: string[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/rpc")) pending.push(r.text().then((text) => { responses.push(text); }));
  });
  await openApp(page, app, "#/settings/providers");
  await page.getByLabel("API key", { exact: true }).fill(secret, { timeout: 5000 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("API key", { exact: true })).toHaveValue("");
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
  await expect(row).toContainText("Not connected");
});

test("Global source credentials have no scope selector, store only an environment name, clear", async ({ page, app }) => {
  await openApp(page, app, "#/settings/sources");
  await expect(page.getByRole("heading", { name: "Literature connectors" })).toBeVisible({ timeout: 5000 });
  const names = (await app.call("sources.credentials.list", {})) as { credentials: { name: string }[] };
  for (const { name } of names.credentials) await expect(page.getByRole("button", { name: `Set key for ${name}`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Set key for SCOPUS_API_KEY", exact: true }).click();
  const form = page.getByRole("group", { name: "Key for Scopus" });
  await expect(form.getByRole("group", { name: "Scope of these settings" })).toHaveCount(0);
  await form.getByLabel("Read it from an environment variable", { exact: true }).check();
  await form.getByLabel("Environment variable name", { exact: true }).fill("SCOPUS_UI_TEST");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("SCOPUS_UI_TEST", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear key for SCOPUS_API_KEY", exact: true }).click();
  await expect(page.getByRole("button", { name: "Set key for SCOPUS_API_KEY", exact: true })).toBeVisible();
});

test("project non-secret overrides mark the value and Reset restores the default", async ({ page, app }) => {
  await openApp(page, app, "#/settings/tools");
  const toggle = page.getByRole("switch", { name: "Use PyPI", exact: true });
  await expect(toggle).toBeChecked({ timeout: 5000 });
  await toggle.click();
  const row = page.locator(".set-row").filter({ has: toggle });
  await expect(row.getByText("overridden", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(toggle).toBeChecked();
  await expect(row.getByText("overridden", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Notifications", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Needs you, in app", exact: true })).toHaveCount(0);
  await expect(page.getByText("Always on", { exact: true })).toBeVisible();
});

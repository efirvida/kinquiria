import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkbenchServer, serveHttp } from "@kinquiria/workbench-server";
import { test as base, expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { guardNetwork } from "./network.ts";

const token = "test-token-not-a-secret";
const rendererDir = `${root}packages/workbench-app/dist/renderer`;

const test = base.extend<{}, { origin: string }>({
  origin: [async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "wb-shell-"));
    const projectDir = join(dir, "shell-fixture");
    await mkdir(projectDir);
    const server = createWorkbenchServer({ projectDir });
    const http = await serveHttp(server, { staticDir: rendererDir, token });
    try { await use(http.origin); } finally {
      await http.close();
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, { scope: "worker" }],
});

const open = async (page: import("@playwright/test").Page, origin: string, context: import("@playwright/test").BrowserContext, query = "") => {
  await guardNetwork(context, origin, []);
  await page.goto(`${origin}/index.html${query}#token=${token}`);
  await expect(page.getByRole("status")).toContainText("Connected");
};

test("the activity bar has the mockup's entries, and unbuilt ones have no address", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const bar = page.getByRole("navigation", { name: "Activities" });
  await expect(bar.getByRole("link")).toHaveText(["", "", "", "", "", "", "", ""]);
  await expect(bar.getByRole("link", { name: "Settings", exact: true })).toHaveAttribute("href", "#/settings");
  // Manuscripts left the rail (ADR-0060 U8) and Environments is a live link (24fe242); Ledger is the one unbuilt entry.
  const ledger = bar.getByRole("link", { name: "Ledger", exact: true });
  await expect(ledger).toHaveAttribute("aria-disabled", "true");
  await expect(ledger).toHaveAttribute("title", "Ledger: not yet available");
  await expect(bar.getByRole("link", { name: "Environments", exact: true })).toHaveAttribute("href", "#/environments");
  // Unbuilt entries keep the link role of the mockups but have no address to follow.
  await expect(bar.locator("a:not([href])")).toHaveCount(1);
});

test("the title bar shows the unavailable controls, disabled with their reason", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const bar = page.getByRole("banner");
  await expect(bar.getByRole("button", { name: /Search everything/ })).toHaveAttribute("aria-disabled", "true");
  await expect(bar.getByRole("link", { name: /shell-fixture/ })).toHaveAttribute("aria-disabled", "true");
  await expect(bar.getByRole("button", { name: "Notifications: 0 need you" })).toHaveAttribute("aria-disabled", "true");
});

test("the theme menu chooses, remembers over a reload, and ?theme still wins", async ({ page, context, origin }) => {
  await open(page, origin, context);
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["System", "Light", "Dark"]);
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Theme: Dark" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto(`${origin}/index.html?theme=light#token=${token}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.goto(`${origin}/index.html#token=${token}`);
  await page.getByRole("button", { name: /^Theme:/ }).click();
  await page.getByRole("menuitemradio", { name: "System" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
});

test("the status bar is a named footer of buttons with titles", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const bar = page.getByRole("contentinfo", { name: "Status bar" });
  for (const button of await bar.getByRole("button").all()) await expect(button).toHaveAttribute("title", /.+/);
  await expect(bar.getByRole("button", { name: "No kernel" })).toHaveAttribute("aria-disabled", "true");
  await expect(bar.getByRole("button", { name: "Sandbox: not reported" })).toHaveAttribute("aria-disabled", "true");
});

const widthOf = (page: import("@playwright/test").Page, selector: string) =>
  page.locator(selector).evaluate((element) => Math.round(element.getBoundingClientRect().width));

test("the side panel and the dock resize by keyboard within the identity limits, and reset", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const side = page.getByRole("separator", { name: /^Side panel width/ });
  const dock = page.getByRole("separator", { name: /^Dock width/ });
  await expect(side).toHaveAttribute("aria-valuenow", "264");
  await side.focus();
  await page.keyboard.press("ArrowRight");
  await expect(side).toHaveAttribute("aria-valuenow", "280");
  expect(await widthOf(page, ".sidepanel")).toBe(280);
  await page.keyboard.press("End");
  await expect(side).toHaveAttribute("aria-valuenow", "320");
  await page.keyboard.press("ArrowRight");
  await expect(side).toHaveAttribute("aria-valuenow", "320");
  await page.keyboard.press("Home");
  await expect(side).toHaveAttribute("aria-valuenow", "240");
  await dock.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(dock).toHaveAttribute("aria-valuenow", "496");
  expect(await widthOf(page, ".dock")).toBe(496);
  await dock.dblclick();
  await expect(dock).toHaveAttribute("aria-valuenow", "480");
});

test("a drag resizes a panel, Enter and Ctrl+B hide and show it, and the choice survives a reload", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const side = page.getByRole("separator", { name: /^Side panel width/ });
  const box = (await side.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 3 + 40, box.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(side).toHaveAttribute("aria-valuenow", "304");
  await side.focus();
  await page.keyboard.press("Enter");
  await expect(side).toHaveAttribute("aria-valuenow", "0");
  await expect(page.locator(".sidepanel")).toBeHidden();
  await page.keyboard.press("Control+b");
  await expect(side).toHaveAttribute("aria-valuenow", "304");
  await expect(page.locator(".sidepanel")).toBeVisible();
  await page.keyboard.press("Control+j");
  await expect(page.locator(".dock")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("separator", { name: /^Side panel width/ })).toHaveAttribute("aria-valuenow", "304");
  await expect(page.locator(".dock")).toBeHidden();
  await page.keyboard.press("Control+j");
  await expect(page.locator(".dock")).toBeVisible();
});

test("the open activity hides and shows the side panel like VS Code, and the dock has its own button and strip", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const library = page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Library", exact: true });
  await expect(page.getByRole("button", { name: "Hide side panel" })).toHaveCount(0);
  await library.click();
  await expect(page.locator(".sidepanel")).toBeHidden();
  await library.click();
  await expect(page.locator(".sidepanel")).toBeVisible();
  // Another activity shows a hidden side panel as it opens.
  await library.click();
  await expect(page.locator(".sidepanel")).toBeHidden();
  await page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Files", exact: true }).click();
  await expect(page.locator(".sidepanel")).toBeVisible();
  await page.getByRole("button", { name: "Hide dock" }).click();
  await expect(page.locator(".dock")).toBeHidden();
  // The collapsed dock is a rail with one icon per tab; an icon opens the dock on that tab.
  const rail = page.getByRole("complementary", { name: "Dock, collapsed" });
  await expect(rail.getByRole("button")).toHaveCount(await page.locator('.dock [role="tab"]').count());
  // Each icon is drawn: an empty <svg> is a button that cannot be seen.
  for (const button of await rail.getByRole("button").all()) await expect(button.locator("svg > *").first()).toBeAttached();
  await rail.getByRole("button", { name: /^Open the .* panel$/ }).last().click();
  await expect(page.locator(".dock")).toBeVisible();
  const tabs = page.locator('.dock [role="tab"]');
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => { location.hash = "#/agent"; });
  await expect(page.getByRole("button", { name: /dock$/ })).toHaveCount(0);
});

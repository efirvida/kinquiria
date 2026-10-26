import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkbenchServer, serveHttp } from "@gentle-science/workbench-server";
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

test("the activity bar has the mockup's entries, and unbuilt ones are not links", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const bar = page.getByRole("navigation", { name: "Activities" });
  await expect(bar.getByRole("link")).toHaveText(["", "", "", "", "", ""]);
  for (const name of ["Ledger", "Environments", "Settings"]) {
    const entry = bar.getByRole("button", { name });
    await expect(entry).toHaveAttribute("aria-disabled", "true");
    await expect(entry).toHaveAttribute("title", `${name}: not yet available`);
  }
  await expect(bar.locator("a:not([href])")).toHaveCount(0);
});

test("the title bar shows the unavailable controls, disabled with their reason", async ({ page, context, origin }) => {
  await open(page, origin, context);
  const bar = page.getByRole("banner");
  await expect(bar.getByRole("button", { name: /Search everything/ })).toHaveAttribute("aria-disabled", "true");
  await expect(bar.getByRole("button", { name: /shell-fixture/ })).toHaveAttribute("aria-disabled", "true");
  await expect(bar.getByRole("button", { name: "Notifications: not yet available" })).toHaveAttribute("aria-disabled", "true");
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

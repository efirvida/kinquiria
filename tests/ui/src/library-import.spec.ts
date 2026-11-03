import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";
import { type LibraryApp, openApp, test, token, watch } from "./library-app.ts";

const NEEDS_DESKTOP = "Importing a .bib file is not yet available here: it needs the desktop app";

/**
 * The desktop preload's bridge (packages/workbench-app/src/renderer/transport.ts): the same `request`
 * and `subscribe`, with the system's file chooser answering `picked`. The browser build has no chooser,
 * so this stands in for Electron only; every other method still reaches the real server over /rpc.
 */
async function desktop(page: Page, app: LibraryApp, picked: string | null) {
  await page.addInitScript(
    ({ token, picked }) => {
      sessionStorage.setItem("workbench.token", token);
      let counter = 0;
      const listeners = new Set<(event: unknown) => void>();
      let source: EventSource | undefined;
      (window as unknown as { workbench: unknown }).workbench = {
        async request(method: string, params: unknown) {
          if (method === "dialog.chooseFile") return picked;
          const response = await fetch("/rpc", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ id: `d${++counter}`, method, params }),
          });
          const message = await response.json();
          if (message.ok) return message.result;
          throw message.error;
        },
        subscribe(listener: (event: unknown) => void) {
          listeners.add(listener);
          if (!source) {
            source = new EventSource(`/events?token=${encodeURIComponent(token)}`);
            source.onmessage = (message: MessageEvent<string>) => {
              const event: unknown = JSON.parse(message.data);
              for (const each of [...listeners]) each(event);
            };
          }
          return () => {
            listeners.delete(listener);
          };
        },
      };
    },
    { token, picked },
  );
}

const menuItem = (page: Page) => page.getByRole("menuitem", { name: "Import a .bib file…", exact: true });

test("in the browser the .bib item is live, and a click refuses in words, never by method name", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  const rpcMethods: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc")) rpcMethods.push(request.postDataJSON().method);
  });
  await openApp(page, app, "#/library");
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  const item = menuItem(page);
  await expect(item).toBeEnabled();
  await page.screenshot({ path: info.outputPath("app-bib-menu.png") });
  await item.click();
  const refusal = page.getByRole("alert").filter({ hasText: NEEDS_DESKTOP });
  await expect(refusal).toHaveText(NEEDS_DESKTOP);
  await expect(page.locator("body")).not.toContainText("unknown method");
  await page.screenshot({ path: info.outputPath("app-bib-refusal.png") });
  expect(rpcMethods).not.toContain("dialog.chooseFile");
  expect(rpcMethods).not.toContain("library.importFile");
  expect(seen.forbidden).toEqual([]);
});

test("the .bib menu as the mockup draws it, beside the app", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext({
    colorScheme: info.project.name === "dark" ? "dark" : "light",
    viewport: { width: 1440, height: 900 },
  });
  try {
    await guardNetwork(context, server.origin, []);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library.html?theme=${info.project.name}`);
    await mockup.evaluate(() => document.fonts.ready);
    await mockup.getByRole("button", { name: "Add to the library", exact: true }).click();
    await mockup.screenshot({ path: info.outputPath("mockup-bib-menu.png") });
    await openApp(page, app, "#/library");
    await page.getByRole("button", { name: "Add to the library", exact: true }).click();
    await expect(menuItem(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("app-bib-menu-side.png") });
    const items = (scope: Page) => scope.getByRole("menu", { name: "Add to the library", exact: true }).getByRole("menuitem").allTextContents();
    expect(await items(page)).toEqual(await items(mockup));
  } finally {
    await context.close();
    await server.close();
  }
});

test("with the desktop chooser, a .bib import ends with its report in the folder import's words", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  const folder = join(app.fixture.projectDir, "refs");
  await mkdir(folder, { recursive: true });
  const file = join(folder, "desktop.bib");
  await writeFile(
    file,
    [
      "@article{desk2021, title = {The {\\TeX}book on {DNA}}, author = {Knuth, Donald}, year = 2021, doi = {10.1000/desk.2021}}",
      "@misc{nodoi2021, title = {Without an identifier}, year = 2021}",
      "",
    ].join("\n"),
  );
  const before = (await app.call("library.sources", { libraryId: "thesis" })) as { total: number };
  await desktop(page, app, file);
  await openApp(page, app, "#/library");
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  await expect(menuItem(page)).not.toHaveAttribute("aria-disabled", "true");
  await menuItem(page).click();
  const report = page.getByRole("status").filter({ hasText: "desktop.bib:" });
  await expect(report).toHaveText("desktop.bib: 2 entries, 1 identified, 0 already in Documents to review, 0 nothing read.");
  await page.screenshot({ path: info.outputPath("app-bib-report.png") });
  // S14: a .bib file adds nothing to a library; its entries wait in Documents to review.
  expect(((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total).toBe(before.total);
  await menuItem(page).click();
  await expect(page.getByRole("status").filter({ hasText: "desktop.bib:" })).toHaveText(
    "desktop.bib: 2 entries, 1 identified, 2 already in Documents to review, 0 nothing read.",
  );
  expect(((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total).toBe(before.total);
  expect(seen.forbidden).toEqual([]);
});

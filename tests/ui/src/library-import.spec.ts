import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test, token, watch } from "./library-app.ts";

const NEEDS_DESKTOP = "Choosing a file needs the desktop app";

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

async function importBib(page: Page) {
  await page.getByRole("button", { name: "Add to the library", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import a .bib file…", exact: true }).click();
}

test("in the browser the .bib item is live, and a click refuses in words, never by method name", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const rpcMethods: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/rpc")) rpcMethods.push(request.postDataJSON().method);
  });
  await openApp(page, app, "#/library");
  await importBib(page);
  const refusal = page.getByRole("alert").filter({ hasText: NEEDS_DESKTOP });
  await expect(refusal).toHaveText(NEEDS_DESKTOP);
  await expect(page.locator("body")).not.toContainText("unknown method");
  expect(rpcMethods).not.toContain("dialog.chooseFile");
  expect(rpcMethods).not.toContain("library.importFile");
  expect(seen.forbidden).toEqual([]);
});

test("with the desktop chooser, a .bib import ends with its report in Documents to review", async ({ page, app }) => {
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
  await importBib(page);
  // The report is on the page where the entries wait.
  await expect(page).toHaveURL(/#\/library\/imports$/);
  const report = page.locator("#imported");
  await expect(report).toContainText("desktop.bib: 2 entries added to this list.");
  await expect(page.getByRole("grid", { name: "Documents waiting for a library" }).getByRole("row", { name: /Without an identifier/ })).toBeVisible();
  // S14: a .bib file adds nothing to a library; its entries wait in Documents to review.
  expect(((await app.call("library.sources", { libraryId: "thesis" })) as { total: number }).total).toBe(before.total);
  await importBib(page);
  await expect(report).toContainText("0 entries added to this list. 2 were already here.");
  await report.getByRole("button", { name: "Dismiss" }).click();
  await expect(report).toHaveCount(0);
  expect(seen.forbidden).toEqual([]);
});

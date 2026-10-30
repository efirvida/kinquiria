import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { isResponse, validateParams, validateResult } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY } from "./host-only.ts";

interface Exchange { method: string; params: unknown; response: unknown }
const ALLOWED = /^(app\.info|tasks\.list|agent\.status|routing\.get|project\.(session|prepare)|vocabulary\.[a-zA-Z.]+|discover\.(parse|providers|concepts|runs|run|search|expansions|expansion|expand|saved\.list)|library\.(libraries|sources|source|importFile))$/;

test("Discover public protocol walk imports a dropped file, searches and expands offline", async ({ page, app }) => {
  copyFileSync(`${root}packages/workbench-server/src/fixtures/refs.bib`, join(app.fixture.projectDir, "refs.bib"));
  const seen = await watch(page, app.origin);
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON();
    pending.push(response.json().then((body) => { if (!HOST_ONLY.has(request.method)) exchanges.push({ method: request.method, params: request.params, response: body }); }, () => undefined));
  });
  await openApp(page, app, "#/discover/build");
  await page.getByRole("button", { name: "Add concept", exact: true }).click();
  await page.getByRole("textbox", { name: "Free term" }).fill("mesh");
  await page.getByRole("textbox", { name: "Free term" }).press("Enter");
  await page.getByRole("button", { name: "Run search", exact: true }).click();
  await expect(page.getByText("Offline: no network grant", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /^From sources/ }).click();
  await page.getByRole("group", { name: "Add sources", exact: true }).evaluate((element) => {
    const dataTransfer = new DataTransfer(); dataTransfer.setData("text/plain", "refs.bib");
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
  });
  await expect(page.locator(".report-head")).toContainText("refs.bib");
  await expect(page.locator(".report-line")).toContainText("4 entries · 2 admitted · 1 matched existing · 1 in conflict");
  await expect(page.locator(".report-prov summary")).toContainText("no provider coverage data");
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await expect(page.locator(".frontier")).toContainText("stopped: offline");
  await Promise.all(pending);
  const methods = new Set(exchanges.map((e) => e.method));
  for (const expected of ["app.info", "agent.status", "discover.parse", "discover.providers", "discover.concepts", "discover.runs", "discover.search", "discover.expand", "library.libraries", "library.importFile"]) expect(methods).toContain(expected);
  for (const { method, params, response } of exchanges) {
    expect(method).toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown };
    expect(body.ok, `${method}: ${JSON.stringify(response)}`).toBe(true);
    expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
  }
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
  expect(seen.failed).toEqual([]);
});

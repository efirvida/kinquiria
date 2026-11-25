import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { isResponse, validateParams, validateResult } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY } from "./host-only.ts";

interface Exchange { method: string; params: unknown; response: unknown }
const ALLOWED = /^(app\.info|settings\.get|tasks\.list|agent\.status|routing\.get|project\.(session|prepare)|vocabulary\.[a-zA-Z.]+|taxonomy\.(get|themes\.list)|imports\.list|keywords\.[a-zA-Z.]+|discover\.(parse|providers|concepts|runs|run|search|expansions|expansion|expand|saved\.list|citations)|library\.(libraries|sources|source|importFile|bibliometrics))$/;

test("Discover public protocol walk imports a dropped file, searches and expands offline", async ({ page, app }) => {
  copyFileSync(`${root}packages/workbench-server/src/fixtures/refs.bib`, join(app.fixture.projectDir, "refs.bib"));
  const seen = await watch(page, app.origin);
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON();
    pending.push(response.json().then((body) => {
      if (HOST_ONLY.has(request.method)) return;
      exchanges.push({ method: request.method, params: request.params, response: body });
      // The shell asks for its first reads in one project.prepare: each record is a read answered from the cache,
      // so it is checked as the exchange it stands for.
      if (request.method === "project.prepare" && body.ok)
        for (const record of body.result.records as { method: string; params: unknown; result: unknown }[])
          exchanges.push({ method: record.method, params: record.params, response: { ...body, result: record.result } });
    }, () => undefined));
  });
  await openApp(page, app, "#/discover/build");
  await page.getByRole("combobox", { name: "Add a term" }).fill("mesh");
  await page.getByRole("combobox", { name: "Add a term" }).press("Enter");
  await page.getByRole("button", { name: "Run search", exact: true }).click();
  await expect(page.getByText("Offline: no network grant", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /^From sources/ }).click();
  await page.getByRole("group", { name: "Add sources", exact: true }).evaluate((element) => {
    const dataTransfer = new DataTransfer(); dataTransfer.setData("text/plain", "refs.bib");
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
  });
  await expect(page.locator(".report-head")).toContainText("refs.bib");
  // S14: a bibliography file goes to the documents to review, so this call admits, matches and conflicts nothing.
  await expect(page.locator(".report-line")).toContainText("4 entries · 0 admitted · 0 matched existing · 0 in conflict");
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

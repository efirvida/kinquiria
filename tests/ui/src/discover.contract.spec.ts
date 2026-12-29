import { isResponse, validateParams, validateResult } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { search, startFrom, term } from "./discover-app.ts";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY, OF_THE_FRAME } from "./host-only.ts";

interface Exchange { method: string; params: unknown; response: unknown }
const ALLOWED = /^(app\.info|systematic\.list|reading\.list|notes\.tags\.list|settings\.get|tasks\.list|agent\.status|routing\.get|project\.(session|prepare)|vocabulary\.[a-zA-Z.]+|taxonomy\.(get|themes\.list)|imports\.list|keywords\.[a-zA-Z.]+|discover\.(concepts|parse|providers|runs|run|search|expansions|expansion|expand|saved\.list|citations)|library\.(people\.list|merge\.list|libraries|sources|source|importFile|bibliometrics))$/;

test("Discover public protocol walk searches with words and from the works of a library", async ({ page, app }) => {
  const seen = await watch(page, app.origin);
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON();
    pending.push(response.json().then((body) => {
      if (HOST_ONLY.has(request.method) || OF_THE_FRAME.has(request.method)) return;
      exchanges.push({ method: request.method, params: request.params, response: body });
      // The shell asks for its first reads in one project.prepare: each record is a read answered from the cache,
      // so it is checked as the exchange it stands for.
      if (request.method === "project.prepare" && body.ok)
        for (const record of body.result.records as { method: string; params: unknown; result: unknown }[])
          exchanges.push({ method: record.method, params: record.params, response: { ...body, result: record.result } });
    }, () => undefined));
  });
  await openApp(page, app, "#/discover/build");
  await term(page, "mesh");
  await expect(page.locator("#qb-say")).toHaveText("Every source chosen can run this search.");
  await search(page).click();
  await expect(page.getByRole("button", { name: "5 did not" })).toBeVisible();
  await page.getByRole("button", { name: "New search" }).click();
  await startFrom(page, "Works I have").click();
  await expect(page.getByText(/cannot be asked about/)).toBeVisible();
  await Promise.all(pending);
  const methods = new Set(exchanges.map((e) => e.method));
  for (const expected of ["app.info", "discover.parse", "discover.providers", "discover.runs", "discover.search", "discover.citations", "discover.expansions", "library.libraries", "library.bibliometrics"]) expect(methods).toContain(expected);
  for (const { method, params, response } of exchanges) {
    expect(method).toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown; error?: { code: string } };
    // Without an agent there are no sessions to list, and the server says so.
    if (method === "agent.sessions" && body.error?.code === "agent_unavailable") continue;
    expect(body.ok, `${method}: ${JSON.stringify(response)}`).toBe(true);
    expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
  }
  expect(seen.errors).toEqual([]);
  expect(seen.forbidden).toEqual([]);
  expect(seen.failed).toEqual([]);
});

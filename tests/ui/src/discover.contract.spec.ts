import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isResponse, validateParams, validateResult } from "@gentle-science/workbench-server";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, test, watch } from "./library-app.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** Every method the Discover view may use. It never starts a task, reads a file or drives the agent. */
const ALLOWED =
  /^(app\.info|tasks\.list|agent\.status|discover\.(parse|providers|search)|library\.(libraries|sources|importFile))$/;

test("every request the Discover view makes honours the protocol and stays offline", async ({
  page,
  app,
}) => {
  copyFileSync(
    `${root}packages/workbench-server/src/fixtures/refs.bib`,
    join(app.fixture.projectDir, "refs.bib"),
  );
  writeFileSync(app.credentialsPath, JSON.stringify({ IEEE_XPLORE_API_KEY: "not-a-real-key-0000" }), {
    mode: 0o600,
  });
  const seen = await watch(page, app.origin);
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON() as { method: string; params: unknown };
    pending.push(
      response.json().then(
        (body: unknown) => {
          exchanges.push({ method: request.method, params: request.params, response: body });
        },
        // A navigation discards the bodies of requests still in flight.
        () => undefined,
      ),
    );
  });

  // A walk of the view: every mode, a good and a bad query, a search, and an import.
  await openApp(page, app, "#/discover");
  await page.getByRole("tab", { name: /^Build the query/ }).click();
  const query = page.getByRole("textbox", { name: "Query" });
  await query.fill('mesh AND "unterminated');
  await expect(page.getByText(/Syntax error at position 10/)).toBeVisible();
  await query.fill("mesh AND wave");
  await expect(page.getByText("Query as each provider receives it")).toBeVisible();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Offline: no network grant")).toBeVisible();
  await page.getByRole("tab", { name: /^From sources/ }).click();
  await page.getByRole("textbox", { name: "File" }).fill("refs.bib");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("region", { name: "Import report" })).toBeVisible();
  await Promise.all(pending);

  const methods = new Set(exchanges.map((e) => e.method));
  for (const expected of [
    "app.info",
    "agent.status",
    "discover.parse",
    "discover.providers",
    "discover.search",
    "library.libraries",
    "library.importFile",
  ]) {
    expect(methods, `the walk used ${expected}`).toContain(expected);
  }
  const parses = exchanges.filter((e) => e.method === "discover.parse");
  const outcomes = parses.map((e) => (e.response as { result?: { ok?: boolean } }).result?.ok);
  expect(outcomes, "a syntax error is a result, not a protocol error").toContain(false);
  expect(outcomes).toContain(true);

  for (const { method, params, response } of exchanges) {
    expect(method, "inside the allowed methods").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown };
    expect(body.ok, `${method} ${JSON.stringify(params)} succeeded`).toBe(true);
    expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
  }

  // The key never reaches the page, and the search went nowhere.
  expect(JSON.stringify(exchanges)).not.toContain("not-a-real-key-0000");
  const search = exchanges.find((e) => e.method === "discover.search");
  expect((search?.response as { result?: { status?: string } }).result?.status).toBe("offline");
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.failed, "failed requests").toEqual([]);
});

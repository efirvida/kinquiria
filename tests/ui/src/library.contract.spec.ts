import { isResponse, validateParams, validateResult } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY } from "./host-only.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** Every method the Library view is allowed to use: library, import, tasks and app, plus the reads the shell prepares at start. */
const ALLOWED = /^((app|library|import|tasks|project|routing|vocabulary|keywords|taxonomy)\.|discover\.(saved\.list|runs|run|providers|expansions|expansion|concepts)$)/;

test("every request the Library view makes honours the protocol, and none names an agent", async ({
  page,
  app,
}) => {
  const seen = await watch(page, app.origin);
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON() as { method: string; params: unknown };
    pending.push(
      response.json().then((body: unknown) => {
        if (HOST_ONLY.has(request.method)) return;
        exchanges.push({ method: request.method, params: request.params, response: body });
        // The shell asks the server for its first reads in one project.prepare: each record is a read
        // answered from the cache, so it is checked as the exchange it stands for.
        const prepared = body as { ok: boolean; result?: { records: Exchange[] & { result: unknown }[] } };
        if (request.method === "project.prepare" && prepared.ok)
          for (const record of prepared.result?.records ?? [])
            exchanges.push({
              method: record.method,
              params: record.params,
              response: { ...(body as object), result: (record as unknown as { result: unknown }).result },
            });
      }),
    );
  });

  // A full walk of the four screens.
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  await grid.getByRole("row").nth(1).click();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Selected reference" })).toContainText("thesis:S");
  await page.getByRole("searchbox", { name: "Filter all libraries in the path" }).fill("mesh");
  await page
    .getByRole("complementary", { name: "Library side panel" })
    .getByRole("treeitem", { name: /Lab shared/ })
    .click();

  await page.getByRole("tab", { name: "Libraries" }).click();
  await expect(page.getByRole("heading", { name: "Registered libraries" })).toBeVisible();
  const path = page.getByRole("list", { name: "This project reads, in order" });
  await path.getByRole("button", { name: "Move Lab shared up" }).click();
  await page.getByRole("button", { name: "Save path" }).click();
  await expect(page.getByText("Path saved")).toBeVisible();
  await page.getByRole("button", { name: "Rename Thesis…" }).click();
  await page.getByRole("textbox", { name: "New name" }).fill("Thesis library");
  await page.getByRole("alertdialog").getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();

  await page.getByRole("tab", { name: "Same work" }).click();
  await expect(page.getByRole("heading", { name: "Same work in several libraries" })).toBeVisible();

  await page.getByRole("tab", { name: "Import" }).click();
  await page.getByRole("textbox", { name: "Folder" }).fill("papers");
  await expect(page.getByTestId("precount")).toContainText("6");
  await page.getByRole("switch", { name: "Look up DOIs online" }).click();
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("alert")).toContainText("network grant"); // an error response
  await page.getByRole("switch", { name: "Look up DOIs online" }).waitFor();
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("table", { name: "One row per file" })).toBeVisible({
    timeout: 60_000,
  });
  await Promise.all(pending);

  const methods = new Set(exchanges.map((e) => e.method));
  for (const expected of [
    "app.info",
    "library.libraries",
    "library.sources",
    "library.source",
    "library.path.save",
    "library.rename",
    "library.sameWork",
    "import.folder.preview",
    "import.folder.start",
    "tasks.list",
  ]) {
    expect(methods, `the walk used ${expected}`).toContain(expected);
  }
  expect(exchanges.length).toBeGreaterThan(10);

  for (const { method, params, response } of exchanges) {
    expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]); // unknown methods fail here
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown; error?: { code: string } };
    if (body.ok) expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
    else expect(body.error?.code, `error of ${method}`).toBe("network_not_granted");
  }

  // ADR-0013 decision 20: no agent, driver or model, in any request, and the server has none.
  expect([...methods].filter((m) => /agent|driver|model|pi\./i.test(m))).toEqual([]);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.failed, "failed requests").toEqual([]);
});

test("the Library view works fully with no agent: the server does not know any agent method", async ({
  page,
  app,
}) => {
  await openApp(page, app);
  await expect(page.getByRole("grid", { name: /^References in/ })).toBeVisible();
  expect(validateParams("agent.send", {})).toEqual(["unknown method: agent.send"]);
  await expect(page.getByRole("link", { name: "Library" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

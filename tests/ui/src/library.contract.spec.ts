import { isResponse, validateParams, validateResult } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY, OF_THE_FRAME } from "./host-only.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** Every method the Library view is allowed to use: library, import, tasks and app, plus the reads the shell does for every view (what For you lists). */
const ALLOWED = /^((app|library|import|imports|tasks|project|reading|routing|vocabulary|keywords|taxonomy)\.|discover\.(saved\.list|runs|run|providers|expansions|expansion|concepts)$|notes\.tags\.list|settings\.get$|(agent\.(status|sessions)|environments\.status|manuscript\.proposals|systematic\.list)$)/;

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
  await expect(page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { level: 2 })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search your references" }).fill("mesh");
  await page.getByRole("complementary", { name: "Library side panel" }).getByRole("treeitem", { name: /Lab shared/ }).click();

  await page.evaluate(() => { location.hash = "#/library/manage"; });
  const thesis = page.getByRole("listbox", { name: "Libraries, in order" }).getByRole("option", { name: /Thesis/ });
  await thesis.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.getByRole("listbox", { name: "Libraries, in order" }).getByRole("option").first()).toContainText("Lab shared");
  await thesis.click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Rename…/ }).click();
  const rename = page.getByRole("dialog").or(page.getByRole("alertdialog"));
  await rename.getByRole("textbox").fill("Thesis library");
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(rename).toBeHidden();

  await page.evaluate(() => { location.hash = "#/library/import"; });
  await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^6 PDFs found/)).toBeVisible();
  await page.getByRole("button", { name: "Start import" }).click();
  await expect(page.getByRole("grid", { name: "One row per file" })).toBeVisible({ timeout: 60_000 });
  await Promise.all(pending);

  const methods = new Set(exchanges.map((e) => e.method));
  for (const expected of [
    "app.info",
    "library.libraries",
    "library.sources",
    "library.source",
    "library.path.save",
    "library.rename",
    "import.folder.preview",
    "import.folder.start",
    "tasks.list",
  ]) {
    expect(methods, `the walk used ${expected}`).toContain(expected);
  }
  expect(exchanges.length).toBeGreaterThan(10);

  for (const { method, params, response } of exchanges) {
    if (!OF_THE_FRAME.has(method)) expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]); // unknown methods fail here
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown; error?: { code: string } };
    if (body.ok) expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
    else expect(body.error?.code, `error of ${method}`).toBe("network_not_granted");
  }

  // ADR-0013 decision 20: no agent, driver or model, in any request, and the server has none.
  expect([...methods].filter((m) => !/^agent\.(status|sessions)$/.test(m) && /agent|driver|model|pi\./i.test(m))).toEqual([]);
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

import { isResponse, validateParams, validateResult } from "@gentle-science/workbench-server";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** Every method the Library view is allowed to use: library, import, tasks and app only. */
const ALLOWED = /^((app|library|import|tasks)\.|discover\.(saved\.list|runs|providers)$|keywords\.recognise$)/;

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
        exchanges.push({ method: request.method, params: request.params, response: body });
      }),
    );
  });

  // A full walk of the four screens.
  await openApp(page, app);
  const grid = page.getByRole("grid", { name: /^References in/ });
  await grid.getByRole("row").nth(1).click();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Selected reference" })).toContainText("thesis:S");
  await page.getByRole("searchbox", { name: "Filter this library" }).fill("mesh");
  await page
    .getByRole("complementary", { name: "Library side panel" })
    .getByRole("button", { name: /Lab shared/ })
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

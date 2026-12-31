import { isResponse, validateParams, validateResult } from "@kinquiria/workbench-server";
import { expect } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY, OF_THE_FRAME } from "./host-only.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** Every method the Files view is allowed to use: files and app only, and whether a text has versions. */
const ALLOWED = /^(app|files|tasks|project|routing|vocabulary)\.|^(settings\.get|history\.list)$/;

test("every request the Files view makes honours the protocol, and none names an agent", async ({
  page,
  app,
}) => {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = app.fixture.projectDir;
  mkdirSync(join(dir, "data"), { recursive: true });
  mkdirSync(join(dir, "figures"), { recursive: true });
  writeFileSync(join(dir, "data/t.csv"), "a,b\n1,x\n2,\n");
  writeFileSync(join(dir, "data/t.txt"), "text\n");
  writeFileSync(join(dir, "data/t.bin"), Buffer.from([0, 1, 0]));
  writeFileSync(join(dir, "figures/t.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');

  const seen = await watch(page, app.origin);
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON() as { method: string; params: unknown };
    pending.push(
      response.json().then((body: unknown) => {
        if (!HOST_ONLY.has(request.method)) exchanges.push({ method: request.method, params: request.params, response: body });
      }),
    );
  });

  // A walk of the view: expand, open each kind, change a file, close a tab.
  await openApp(page, app, "#/files");
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.getByRole("treeitem", { name: /^data( |$)/ }).click();
  for (const name of ["t.csv", "t.txt", "t.bin"]) {
    await tree.getByRole("treeitem", { name: new RegExp(`^${name.replace(".", "\\.")}`) }).click();
    await expect(page.getByRole("tab", { name: new RegExp(`^${name}`), selected: true })).toBeVisible();
  }
  await tree.getByRole("treeitem", { name: /^figures( |$)/ }).click();
  await tree.getByRole("treeitem", { name: /^t\.svg/ }).click();
  await expect(page.getByRole("img", { name: "t.svg" })).toBeVisible();
  writeFileSync(join(dir, "data/later.txt"), "later\n");
  await expect(tree.getByRole("treeitem", { name: /^later\.txt/ })).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.press("Control+w");
  await Promise.all(pending);

  const methods = new Set(exchanges.map((e) => e.method));
  for (const expected of ["app.info", "files.tree", "files.read2"]) {
    expect(methods, `the walk used ${expected}`).toContain(expected);
  }
  // The host reads every file through the document service (ADR-0060 R2) and tells it by `format`.
  const reads = exchanges.filter((e) => e.method === "files.read2");
  const formats = new Set(
    reads.map((e) => (e.response as { result?: { format?: string } }).result?.format),
  );
  for (const format of ["csv", "text", "binary", "image"]) expect(formats, format).toContain(format);

  for (const { method, params, response } of exchanges) {
    if (!OF_THE_FRAME.has(method)) expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown; error?: { code: string } };
    expect(body.ok, `${method} ${JSON.stringify(params)} succeeded`).toBe(true);
    expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
  }

  // ADR-0013 decision 20: no agent, driver or model, in any request.
  expect([...methods].filter((m) => !OF_THE_FRAME.has(m) && /agent|driver|model|pi\./i.test(m))).toEqual([]);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.failed, "failed requests").toEqual([]);
});

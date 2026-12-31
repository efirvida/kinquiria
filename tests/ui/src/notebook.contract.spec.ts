import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  isResponse,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, openApp, test, watch } from "./library-app.ts";
import { menu } from "./analysis-parity.ts";
import { HOST_ONLY, OF_THE_FRAME } from "./host-only.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** What the bell reads of the agent on every screen. The notebook itself asks the agent nothing until the person does. */
const SHELL_READS = new Set(["agent.status", "agent.sessions"]);

/** Every method the Notebook view is allowed to use, with those the bell reads. */
const ALLOWED = /^(agent|app|computers|console|environments|folders|jobs|notebook|notes|scripts|tasks|project|routing|vocabulary)\.|^(settings\.get|manuscript\.proposals|imports\.list)$/;

/** Record every /rpc exchange, and the server-sent events the page receives. */
async function record(page: Page) {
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
  await page.addInitScript(() => {
    const Native = window.EventSource;
    const seen: string[] = [];
    (window as unknown as { __sse: string[] }).__sse = seen;
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        this.addEventListener("message", (event) => seen.push((event as MessageEvent<string>).data));
      }
    };
  });
  return {
    exchanges,
    settle: () => Promise.all(pending),
    async events(): Promise<WorkbenchEvent[]> {
      const raw = await page.evaluate(
        () => (window as unknown as { __sse?: string[] }).__sse ?? [],
      );
      return raw.map((text) => JSON.parse(text) as WorkbenchEvent);
    },
  };
}

const conforms = (exchanges: Exchange[]) => {
  for (const { method, params, response } of exchanges) {
    if (!OF_THE_FRAME.has(method)) expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown };
    if (body.ok) expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
  }
};

/** The mockup names a cell by its run, not its place: the nth region of the notebook. */
const cellRegion = (page: Page, n: number) =>
  page.getByRole("region", { name: /^(Code|Text|Plain text) cell/ }).nth(n - 1);

test("every request and event of a walk through the Notebook view with no kernel honours the protocol", async ({
  page,
  app,
}) => {
  const seen = await watch(page, app.origin);
  const log = await record(page);
  await openApp(page, app, "#/notebook");
  await expect(cellRegion(page, 2)).toBeVisible();
  await cellRegion(page, 2).getByRole("button", { name: "Run cell" }).first().click();
  await expect(cellRegion(page, 2).getByRole("status")).toContainText("This cell did not run");
  await log.settle();

  const methods = new Set(log.exchanges.map((exchange) => exchange.method));
  for (const expected of ["notebook.list", "notebook.read", "notebook.run"])
    expect(methods, `the walk used ${expected}`).toContain(expected);
  conforms(log.exchanges);
  const run = log.exchanges.find((exchange) => exchange.method === "notebook.run");
  expect((run?.response as { result: unknown }).result).toEqual({
    status: "kernel_unavailable",
    reason: expect.stringContaining("no managed environment"),
  });
  // A refused run is not a failure and writes nothing: no save, no error.
  expect(methods.has("notebook.save")).toBe(false);
  expect([...methods].filter((m) => !SHELL_READS.has(m) && /agent|driver|model|pi\./i.test(m))).toEqual([]);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.failed, "failed requests").toEqual([]);
});

test.describe("with a fake kernel", () => {
  test.use({ kernel: fakeKernel });

  test("every request and event of a run, a cancel, a save and a conflict honours the protocol", async ({
    page,
    app,
  }) => {
    const path = join(app.fixture.projectDir, app.fixture.notebook);
    const notebook = JSON.parse(readFileSync(path, "utf8")) as { cells: object[] };
    notebook.cells.push({
      cell_type: "code",
      execution_count: null,
      id: "slow",
      metadata: {},
      outputs: [],
      source: ["WAIT"],
    });
    writeFileSync(path, `${JSON.stringify(notebook, null, 1)}\n`);

    const seen = await watch(page, app.origin);
    const log = await record(page);
    await openApp(page, app, "#/notebook");
    await expect(cellRegion(page, 4)).toBeVisible();

    await cellRegion(page, 2).getByRole("button", { name: "Run cell" }).first().click();
    await expect(cellRegion(page, 2).getByLabel("Output of cell 2")).toContainText("reading coupons");
    await cellRegion(page, 4).getByRole("button", { name: "Run cell" }).first().click();
    await expect(cellRegion(page, 4).getByLabel("Output of cell 4")).toContainText(
      "waiting",
    );
    await page.getByRole("button", { name: "Interrupt kernel" }).click();
    await expect(cellRegion(page, 4)).not.toHaveAccessibleName(/running/);

    // Save the outputs; then an outside write and a second save, which conflicts; keep mine.
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.locator(".mod-dot")).toHaveCount(0);
    await menu(page, "More", "Clear all outputs");
    const theirs = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    theirs["x-theirs"] = true;
    // In one step, as an editor does: half a file is no notebook, and the application may be reading it.
    const whole = join(app.fixture.projectDir, "..", "theirs.ipynb");
    writeFileSync(whole, `${JSON.stringify(theirs, null, 1)}\n`);
    renameSync(whole, path);
    await page.keyboard.press("ControlOrMeta+s");
    const card = page.getByRole("alert").filter({ hasText: "The file changed outside the application" });
    await card.getByRole("button", { name: "Keep mine (overwrite)" }).click();
    await expect(card).toHaveCount(0);
    await log.settle();

    const methods = new Set(log.exchanges.map((exchange) => exchange.method));
    for (const expected of [
      "notebook.list",
      "notebook.read",
      "notebook.run",
      "notebook.cancel",
      "notebook.save",
    ])
      expect(methods, `the walk used ${expected}`).toContain(expected);
    conforms(log.exchanges);
    for (const { method, response } of log.exchanges) {
      if ((response as { ok: boolean }).ok) continue;
      // The one refusal this walk provokes: a conflict, which names the current revision as data.
      expect(method).toBe("notebook.save");
      const error = (response as { error: { code: string; data?: unknown } }).error;
      expect(error.code).toBe("conflict");
      expect(error.data).toEqual({ revision: expect.stringMatching(/^sha256:/) });
    }
    const saves = log.exchanges.filter((exchange) => exchange.method === "notebook.save");
    // Each run saves its outputs when it ends (ADR-0051) and Keep mine overwrites: how many saves go through
    // depends on whether Ctrl+S found something unsaved, so the walk pins only that some did and one conflicted.
    expect(
      saves.filter((exchange) => (exchange.response as { ok: boolean }).ok).length,
    ).toBeGreaterThanOrEqual(3);
    expect(saves.filter((exchange) => !(exchange.response as { ok: boolean }).ok)).toHaveLength(1);

    const events = await log.events();
    for (const name of ["notebook.output", "notebook.run.done", "notebook.changed"])
      expect(
        events.some((event) => event.event === name),
        `the page received ${name}`,
      ).toBe(true);
    for (const event of events) expect(validateEvent(event), event.event).toEqual([]);
    const statuses = events
      .filter((event) => event.event === "notebook.run.done")
      .map((event) => (event.data as { status: string }).status);
    expect(statuses.sort()).toEqual(["cancelled", "ok"]);

    expect([...methods].filter((m) => !SHELL_READS.has(m) && /agent|driver|model|pi\./i.test(m))).toEqual([]);
    expect(seen.errors, "console and uncaught errors").toEqual([]);
    expect(seen.forbidden, "requests outside the static server").toEqual([]);
    expect(seen.failed, "failed requests").toEqual([]);
  });
});

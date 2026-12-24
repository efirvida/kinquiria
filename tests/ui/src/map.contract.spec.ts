import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  isResponse,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY, OF_THE_FRAME } from "./host-only.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

/** Every method the Map view is allowed to use: its own, the claims and files a card can be, the Library lookup a wikilink opens, and what the dock's Agent tab reads to say whether the agent can answer. */
const ALLOWED = /^(app|map|notes|files|library|tasks|project|routing|vocabulary|keywords|taxonomy|ledger|imports)\.|^settings\.get$|^agent\.(status|sessions)$|^manuscript\.proposals$|^environments\.status$/;
const FILE = "maps/fatigue.canvas";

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

test("every request and event of a walk through the Map view honours the protocol", async ({
  page,
  app,
}) => {
  const path = join(app.fixture.projectDir, FILE);
  const seen = await watch(page, app.origin);
  const log = await record(page);
  await openApp(page, app, "#/map");
  const claim = page.locator('.react-flow__node[data-id="claimText"]');
  await expect(claim).toContainText("Mean life drops under block spectra.");

  // Edit and save; an outside write and a second save, which conflicts; keep mine, which does not.
  await claim.dblclick();
  await claim.getByRole("textbox", { name: "Text of the card" }).fill("first");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText(/^Not saved/)).toHaveCount(0);
  await claim.dblclick();
  await claim.getByRole("textbox", { name: "Text of the card" }).fill("second");
  await page.keyboard.press("Escape");
  writeFileSync(path, readFileSync(path, "utf8").replace('"first"', '"theirs"'));
  await page.keyboard.press("ControlOrMeta+s");
  const card = page.getByRole("alert").filter({ hasText: "This map changed outside the app" });
  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect(card).toHaveCount(0);

  // A new map, then back to the first one.
  await page.getByRole("button", { name: "New note or map" }).click();
  await page.getByRole("menuitem", { name: "New map…" }).click();
  const dialog = page.getByRole("dialog", { name: "New map" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("ideas");
  await dialog.getByRole("button", { name: "Make map" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "ideas" })).toBeVisible();
  await log.settle();

  const methods = new Set(log.exchanges.map((exchange) => exchange.method));
  for (const expected of ["map.list", "map.read", "map.save", "map.create"])
    expect(methods, `the walk used ${expected}`).toContain(expected);

  for (const { method, params, response } of log.exchanges) {
    if (!OF_THE_FRAME.has(method)) expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown; error?: { code: string; data?: unknown } };
    if (body.ok) expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
    else {
      // The one refusal this walk provokes: a conflict, which names the current revision as data.
      expect(method).toBe("map.save");
      expect(body.error?.code).toBe("conflict");
      expect(body.error?.data).toEqual({ revision: expect.stringMatching(/^sha256:/) });
    }
  }
  const saves = log.exchanges.filter((exchange) => exchange.method === "map.save");
  expect(saves.filter((exchange) => (exchange.response as { ok: boolean }).ok)).toHaveLength(2);
  expect(saves.filter((exchange) => !(exchange.response as { ok: boolean }).ok)).toHaveLength(1);

  const events = await log.events();
  expect(events.some((event) => event.event === "map.changed")).toBe(true);
  for (const event of events) expect(validateEvent(event), event.event).toEqual([]);

  // ADR-0013 decision 20: no driver or model in any request, and nothing is asked of the agent.
  expect([...methods].filter((m) => /driver|model|pi\.|agent\.(?!status|sessions)/i.test(m))).toEqual([]);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.failed, "failed requests").toEqual([]);
});

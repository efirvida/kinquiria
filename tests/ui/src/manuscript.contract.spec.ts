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

/**
 * Every method the manuscript viewer is allowed to use: app, files and manuscript (and no agent), and
 * `reader.open`, by which its PDF pane opens the built PDF with the Reader's pages.
 */
const ALLOWED = /^(app|files|manuscript|tasks|project|routing|vocabulary)\.|^settings\.get$|^reader\.open$/;
const FILE = "manuscript/main.tex";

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

test("every request and event of a walk through the manuscript viewer honours the protocol", async ({
  page,
  app,
}) => {
  const path = join(app.fixture.projectDir, FILE);
  const seen = await watch(page, app.origin);
  const log = await record(page);
  await openApp(page, app, "#/manuscript");
  const source = page.getByRole("textbox", { name: "main.tex source" });
  const unsaved = page.getByRole("tablist", { name: "Open files" }).locator(".mod-dot");
  await source.waitFor({ state: "attached" });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Fatigue life of bonded joints");

  // Type and save; an outside write and a second save, which conflicts; keep mine, which does not.
  await source.focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("% mine");
  await page.keyboard.press("Control+s");
  await expect(unsaved).toHaveCount(0);
  await page.keyboard.type(" again");
  writeFileSync(path, `${readFileSync(path, "utf8")}% theirs\n`);
  await page.keyboard.press("Control+s");
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await card.getByRole("button", { name: "Keep mine" }).click();
  await expect(card).toHaveCount(0);

  // Reject the stale proposal and accept the other, then build.
  const dock = page.getByRole("complementary", { name: "Dock" });
  const cards = dock.getByRole("article", { name: "Agent proposal" });
  await expect(cards).toHaveCount(2);
  await cards.first().getByRole("button", { name: "Reject" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Reject proposal" })
    .click();
  await expect(cards).toHaveCount(1);
  await dock.getByRole("tab", { name: "Build" }).click();
  // No LaTeX is on the server's PATH, so the dock offers the Settings link instead of Build PDF; the head's Build asks the server.
  await page.getByRole("button", { name: "Build", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "PDF preview" }).getByRole("heading", { name: "No PDF yet" }),
  ).toBeVisible();
  await log.settle();

  const methods = new Set(log.exchanges.map((exchange) => exchange.method));
  // The viewer reads and saves through the document service (`files.read2`, `files.write`), and `manuscript.list` names the
  // main manuscript for the redirect; proposals, decisions and builds stay the manuscript's.
  for (const expected of [
    "manuscript.list",
    "files.read2",
    "files.write",
    "manuscript.proposals",
    "manuscript.decide",
    "manuscript.build",
    "manuscript.definitions",
  ])
    expect(methods, `the walk used ${expected}`).toContain(expected);

  for (const { method, params, response } of log.exchanges) {
    if (!OF_THE_FRAME.has(method)) expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown; error?: { code: string; data?: unknown } };
    if (body.ok) expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
    else {
      // The pane asks for the PDF beside the .tex and is refused while there is none: that is how it knows.
      if (method === "reader.open") {
        expect(body.error?.code).toBe("not_found");
        continue;
      }
      // The one refusal this walk provokes: a conflict, which names the current revision as data.
      expect(method).toBe("files.write");
      expect(body.error?.code).toBe("conflict");
      expect(body.error?.data).toEqual({ revision: expect.stringMatching(/^sha256:/) });
    }
  }
  const saves = log.exchanges.filter((exchange) => exchange.method === "files.write");
  expect(saves.filter((exchange) => (exchange.response as { ok: boolean }).ok)).toHaveLength(2);
  expect(saves.filter((exchange) => !(exchange.response as { ok: boolean }).ok)).toHaveLength(1);

  // The decisions carry the person's confirmation, and nothing else decides.
  const decisions = log.exchanges.filter((exchange) => exchange.method === "manuscript.decide");
  expect(decisions).toHaveLength(1);
  expect(decisions[0]?.params).toMatchObject({ decision: "reject", confirmed: true });

  const events = await log.events();
  expect(events.some((event) => event.event === "manuscript.changed")).toBe(true);
  for (const event of events) expect(validateEvent(event), event.event).toEqual([]);

  // ADR-0013 decision 20: no agent, driver or model, in any request.
  expect([...methods].filter((m) => !OF_THE_FRAME.has(m) && /agent|driver|model|pi\./i.test(m))).toEqual([]);
  expect(seen.errors, "console and uncaught errors").toEqual([]);
  expect(seen.forbidden, "requests outside the static server").toEqual([]);
  expect(seen.failed, "failed requests").toEqual([]);
});

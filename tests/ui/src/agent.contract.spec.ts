import { readFileSync } from "node:fs";
import {
  isResponse,
  validateEvent,
  validateParams,
  validateResult,
  type WorkbenchEvent,
} from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";
import { type AgentScript, openApp, test, watch } from "./library-app.ts";
import { HOST_ONLY, OF_THE_FRAME } from "./host-only.ts";

interface Exchange {
  method: string;
  params: unknown;
  response: unknown;
}

const demo = JSON.parse(
  readFileSync(`${root}packages/workbench-server/src/fixtures/agent-demo.json`, "utf8"),
) as AgentScript;
const stoppable: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: "start" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "tool_start", id: "t", name: "library_retrieve", input: { query: "wake" } } },
    { action: "dialog", request: { kind: "confirm", title: "Go on", message: "Continue?" } },
    { action: "abort" },
  ],
};

/** The Agent view reads its own families and the models one can choose; the shell reads the lists of "For you". Never the files. */
const ALLOWED = /^(app|agent|tasks|project|routing|vocabulary)\.|^(settings\.get|providers\.list|environments\.status|imports\.list|manuscript\.proposals|manuscript\.list|ledger\.(claims|waiting)|problems\.list|systematic\.list|reviews\.list|library\.retractions\.list|discover\.saved\.list)$/;

/** Record every /rpc exchange, and the server-sent events the page receives. */
async function record(page: Page) {
  const exchanges: Exchange[] = [];
  const pending: Promise<void>[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/rpc")) return;
    const request = response.request().postDataJSON() as { method: string; params: unknown };
    pending.push(
      response.json().then(
        (body: unknown) => {
          if (!HOST_ONLY.has(request.method)) exchanges.push({ method: request.method, params: request.params, response: body });
        },
        // A reload discards the bodies of requests still in flight; they cannot be read.
        () => undefined,
      ),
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
    async settle() {
      await Promise.all(pending);
    },
    async events(): Promise<WorkbenchEvent[]> {
      const raw = await page.evaluate(
        () => (window as unknown as { __sse?: string[] }).__sse ?? [],
      );
      return raw.map((text) => JSON.parse(text) as WorkbenchEvent);
    },
  };
}

function expectHonoured(exchanges: Exchange[]): void {
  for (const { method, params, response } of exchanges) {
    if (!OF_THE_FRAME.has(method)) expect(method, "inside the allowed families").toMatch(ALLOWED);
    expect(validateParams(method, params), `params of ${method}`).toEqual([]);
    expect(isResponse(response), `envelope of ${method}`).toBe(true);
    const body = response as { ok: boolean; result?: unknown };
    expect(body.ok, `${method} ${JSON.stringify(params)} succeeded`).toBe(true);
    expect(validateResult(method, body.result), `result of ${method}`).toEqual([]);
  }
}

test.describe("with a scripted agent", () => {
  test.use({ agent: demo });

  test("every request and event of a full run honours the protocol, and the script is never contradicted", async ({
    page,
    app,
  }) => {
    const seen = await watch(page, app.origin);
    const log = await record(page);
    await openApp(page, app, "#/agent");
    const box = page.getByRole("textbox", { name: "Ask the agent" });
    await box.fill("What does the thesis library say about mesh refinement?");
    await box.press("Enter");
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(page.getByRole("region", { name: "Conversation", exact: true })).toContainText("improves accuracy.");
    // A reload starts a new event stream, so keep what this page received first.
    const before = await log.events();
    // The body of a request still in flight when the page is left never ends to arrive.
    await log.settle();
    // A reload asks for the transcript again.
    await page.reload({ waitUntil: "load" });
    await expect(page.getByRole("region", { name: "Conversation", exact: true })).toContainText("improves accuracy.");
    await log.settle();

    const methods = new Set(log.exchanges.map((e) => e.method));
    for (const expected of [
      "app.info",
      "agent.status",
      "agent.sessions",
      "agent.session.create",
      "agent.prompt",
      "agent.transcript",
      "agent.dialog.answer",
    ])
      expect(methods, `the walk used ${expected}`).toContain(expected);
    expectHonoured(log.exchanges);

    // The scripted driver fails on anything it does not expect: the run ended idle, with no error.
    const sessions = log.exchanges.filter((e) => e.method === "agent.sessions").at(-1);
    const rows = (sessions?.response as { result: { sessions: { state: string }[] } }).result
      .sessions;
    expect(rows.map((row) => row.state)).toEqual(["idle"]);

    const events = [...before, ...(await log.events())];
    const names = new Set(events.map((event) => event.event));
    for (const expected of ["agent.item", "agent.dialog", "agent.state"])
      expect(names, `received ${expected}`).toContain(expected);
    for (const event of events) expect(validateEvent(event), event.event).toEqual([]);

    expect(seen.errors, "console and uncaught errors").toEqual([]);
    expect(seen.forbidden, "requests outside the static server").toEqual([]);
    // The reload closes the event stream on purpose; nothing else may fail.
    expect(
      seen.failed.filter((failure) => !/\/events\?.*ERR_ABORTED/.test(failure)),
      "failed requests",
    ).toEqual([]);
  });
});

test.describe("with a run that is stopped", () => {
  test.use({ agent: stoppable });

  test("Cancel sends agent.abort with the session and nothing else", async ({ page, app }) => {
    const log = await record(page);
    await openApp(page, app, "#/agent");
    const box = page.getByRole("textbox", { name: "Ask the agent" });
    await box.fill("start");
    await box.press("Enter");
    await page.getByRole("button", { name: /^Cancel/ }).click();
    await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
    await log.settle();
    expectHonoured(log.exchanges);
    const aborts = log.exchanges.filter((e) => e.method === "agent.abort");
    expect(aborts).toHaveLength(1);
    expect(Object.keys(aborts[0]?.params as object)).toEqual(["sessionId"]);
  });
});

test.describe("with no agent", () => {
  test("only app.info, agent.status, the lists that \"For you\" and the page of a new session read and the person's appearance (settings.get) are asked, and all are valid", async ({ page, app }) => {
    const log = await record(page);
    await openApp(page, app, "#/agent");
    await expect(page.getByText("The agent needs a model.")).toBeVisible();
    // The last of them can be asked a moment after the page is seen.
    await expect.poll(() => log.exchanges.map((e) => e.method)).toContain("notes.tags.list");
    await log.settle();
    expect([...new Set(log.exchanges.map((e) => e.method))].sort()).toEqual([
      // Those of a program that works from its own window need no model here (ADR-0083).
      "agent.sessions",
      "agent.status",
      "app.info",
      "app.versions.newest",
      "environments.status",
      "environments.suggestions",
      "imports.list",
      // The suggestions that wait, which "For you" counts.
      "keywords.infer.list",
      "ledger.waiting",
      "library.people.list",
      "library.retractions.list",
      "manuscript.proposals",
      "notes.tags.list",
      "problems.list",
      // The saved searches come with the project's metadata, which every page shares.
      "project.prepare",
      // The models one could choose from.
      "providers.list",
      "reviews.list",
      "routing.get",
      "settings.get",
      "systematic.list",
      "tasks.list",
      "taxonomy.themes.list",
      "vocabulary.proposals.list",
      "work.ended",
    ]);
    expectHonoured(log.exchanges);
  });
});

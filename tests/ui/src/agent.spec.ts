import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import {
  type AgentScript,
  APP_ROUTE,
  openApp,
  rendererDir,
  test,
  type Watch,
  watch,
} from "./library-app.ts";

const demo = JSON.parse(
  readFileSync(`${root}packages/workbench-server/src/fixtures/agent-demo.json`, "utf8"),
) as AgentScript;
const PROMPT = "What does the thesis library say about mesh refinement?";
const FINAL = "Done: both sources agree that refinement near the wake improves accuracy.";

/** A run that waits for the person and is then stopped. */
const stoppable: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: "start" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: "Checking first. " } },
    { action: "dialog", request: { kind: "confirm", title: "Go on", message: "Continue?" } },
    { action: "abort" },
  ],
};

/** Names of internal agents and postures never reach the screen, the accessible names or a payload. */
const FORBIDDEN = /gentle|\bpi\b|subagent|posture|scout|worker|verifier|critic|judge|writer/i;

const convo = (page: Page) => page.getByRole("log", { name: "Conversation" });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message the agent" });
const sessionState = (page: Page) => page.locator(".s-meta");

async function newSession(page: Page, kind: "Research" | "Code" = "Research"): Promise<void> {
  await page.getByRole("button", { name: "Choose the kind of session" }).click();
  await page.getByRole("menuitem", { name: `${kind} session`, exact: kind === "Research" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /session$/i })).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

/** A session that has asked its question and waits for the person. */
async function openDialog(page: Page): Promise<Locator> {
  await newSession(page);
  await send(page, PROMPT);
  const card = convo(page).getByRole("group", { name: "Add papers" });
  await expect(card).toBeVisible();
  return card;
}

/** Everything the page receives from the server: RPC responses and server-sent events. */
async function recordPayloads(page: Page): Promise<() => Promise<string[]>> {
  const rpc: string[] = [];
  page.on("response", (response) => {
    if (response.url().endsWith("/rpc"))
      void response.text().then((text) => rpc.push(text), () => undefined);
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
  return async () => [
    ...rpc,
    ...(await page.evaluate(() => (window as unknown as { __sse?: string[] }).__sse ?? [])),
  ];
}

/** The checks every Agent screen must pass, in both themes. */
async function checkScreen(page: Page, seen: Watch, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await test.step(`${name}: committed accessible tree`, async () => {
    await expect.soft(page.locator("body")).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
  });
  await test.step(`${name}: zero serious or critical axe violations`, async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const significant = violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
    await info.attach(`axe-${name}`, {
      body: JSON.stringify(significant, null, 2),
      contentType: "application/json",
    });
    expect
      .soft(
        significant.map((v) => ({
          rule: v.id,
          impact: v.impact,
          elements: v.nodes.map((n) => n.target),
        })),
      )
      .toEqual([]);
  });
  await test.step(`${name}: every local link and asset resolves`, async () => {
    const refs = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a[href], link[href], script[src], img[src]")]
        .map((e) => e.getAttribute("href") ?? e.getAttribute("src") ?? "")
        .filter((ref) => !ref.startsWith("data:")),
    );
    expect.soft(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      if (ref.startsWith("#")) {
        expect.soft(ref, "a hash link goes to a known route").toMatch(APP_ROUTE);
        continue;
      }
      const response = await page.context().request.get(new URL(ref, page.url()).href);
      expect.soft(response.status(), ref).toBe(200);
    }
  });
  await test.step(`${name}: no visible text names the working title or an internal agent`, async () => {
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    expect.soft(text).not.toMatch(FORBIDDEN);
  });
  expect.soft(seen.forbidden, "requests outside the static server").toEqual([]);
  expect.soft(seen.failed, "failed requests").toEqual([]);
  expect.soft(seen.errors, "console and uncaught errors").toEqual([]);
}

test.describe("with a scripted agent", () => {
  // The times the transcript draws are local; a fixed zone makes the committed accessible tree the same everywhere.
  test.use({ agent: demo, timezoneId: "UTC" });

  test("a finished run with tool and work rows passes every check", async ({ page, app }, info) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    await card.getByRole("button", { name: "Confirm" }).click();
    await expect(convo(page)).toContainText(FINAL);
    await expect(sessionState(page).getByText("Idle", { exact: true })).toBeVisible();
    await checkScreen(page, seen, info, "agent-run");
  });

  test("the open confirmation dialog passes every check", async ({ page, app }, info) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/agent");
    await openDialog(page);
    await expect(sessionState(page).getByText("Needs you", { exact: true })).toBeVisible();
    await checkScreen(page, seen, info, "agent-dialog");
  });

  test("Agent is the first activity and the conversation fills the main area", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    const links = page.getByRole("navigation", { name: "Activities" }).getByRole("link");
    await expect(links.first()).toHaveAccessibleName("Agent");
    await expect(links.first()).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("complementary", { name: "Agent side panel" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Dock" })).toHaveCount(0);
  });

  test("New session asks for the kind, and sessions are grouped by kind", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await expect(page.getByRole("menuitem")).toHaveText([/^Research session$/, /^Grounded research session$/, /^Code session…$/]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await newSession(page, "Code");
    const code = page.getByRole("listbox", { name: "Code sessions" });
    await expect(code.getByRole("option")).toHaveCount(1);
    await expect(page.getByRole("listbox", { name: "Research sessions" }).getByRole("option")).toHaveCount(0);
    // The kind is a neutral badge in words, never a colour.
    const badge = page.getByText("Code session", { exact: true }).first();
    await expect(badge).toBeVisible();
    await newSession(page, "Research");
    await expect(page.getByRole("listbox", { name: "Research sessions" }).getByRole("option")).toHaveCount(1);
  });

  test("Enter sends, Shift+Enter makes a new line, and the items stream in order", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    await newSession(page);
    await composer(page).fill("one");
    await composer(page).press("Shift+Enter");
    await composer(page).pressSequentially("two");
    await expect(composer(page)).toHaveValue("one\ntwo");
    await expect(convo(page).getByText("one")).toHaveCount(0);

    await send(page, PROMPT);
    // agent.html groups a whole turn under one head: the person's message, one agent block, the dialog.
    const items = convo(page).locator(".col > *");
    await expect(items).toHaveCount(3);
    await expect(items).toContainText([
      PROMPT,
      "Let me look in the thesis library.",
      "Add papers",
    ]);
    const turn = convo(page).locator(".msg-agent");
    await expect(turn).toHaveCount(1);
    await expect(turn.locator(".msg-head")).toHaveCount(1);
    await expect(turn).toContainText("library_retrieve · 3 passages from 2 sources");
    // The mockups draw a finished task as its name and how long it took; "background" belongs to a running one.
    await expect(turn).toContainText(/Literature search\s*0:00/);
    await expect(composer(page)).toHaveValue("");

    const tool = convo(page).locator("details.trace:not(.is-subagent)");
    await expect(convo(page).locator("details.trace.is-subagent")).toHaveCount(1);
    await expect(tool).toHaveCount(1);
    await expect(tool).not.toHaveAttribute("open", "");
    await expect(tool).toContainText("Done");
    await tool.locator("summary").click();
    await expect(tool).toHaveAttribute("open", "");

    await convo(page).getByRole("button", { name: "Confirm" }).click();
    // The dialog is gone and the final text has taken its place.
    await expect(items).toHaveCount(2);
    await expect(items.last()).toContainText(FINAL);
    await expect(convo(page).getByRole("group", { name: "Add papers" })).toHaveCount(0);
    await expect(sessionState(page).getByText("Idle", { exact: true })).toBeVisible();
  });

  test("the trace is a polite live log; agent content is indigo and the person's is teal", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    const log = convo(page);
    await expect(log).toHaveAttribute("aria-live", "polite");
    await expect(log).toHaveAttribute("role", "log");
    const colour = (target: Locator) => target.evaluate((e) => getComputedStyle(e).color);
    const background = (target: Locator) =>
      target.evaluate((e) => getComputedStyle(e).backgroundColor);
    const token = (name: string, property: "color" | "backgroundColor") =>
      page.evaluate(
        ([variable, prop]) => {
          const probe = document.createElement("div");
          probe.style.setProperty(prop === "color" ? "color" : "background-color", `var(${variable})`);
          document.body.append(probe);
          const value = getComputedStyle(probe)[prop as "color"];
          probe.remove();
          return value;
        },
        [name, property] as const,
      );
    const agentColour = await token("--agent", "color");
    const primary = await token("--primary", "color");
    await expect.poll(() => colour(log.locator(".msg-agent .msg-head").first())).toBe(agentColour);
    expect(await colour(log.locator(".msg-user .msg-head .i"))).toBe(primary);
    // Background work is a trace row with the agent's indigo bar, its text in ink.
    expect(
      await log.locator(".trace.is-subagent").evaluate((e) => getComputedStyle(e).borderLeftColor),
    ).toBe(agentColour);
    expect(await background(card.getByRole("button", { name: "Confirm" }))).toBe(
      await token("--primary", "backgroundColor"),
    );
    const badge = page.locator(".kind-badge");
    expect(await colour(badge)).not.toBe(agentColour);
    expect(await colour(badge)).not.toBe(primary);
  });

  test("a reload in the middle of a dialog restores the conversation and the dialog", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    await openDialog(page);
    await page.reload({ waitUntil: "load" });
    await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor();
    const card = convo(page).getByRole("group", { name: "Add papers" });
    await expect(card).toBeVisible();
    await expect(convo(page)).toContainText(PROMPT);
    await expect(convo(page)).toContainText("library_retrieve · 3 passages from 2 sources");
    await expect(sessionState(page).getByText("Needs you", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Confirm" }).click();
    await expect(convo(page)).toContainText(FINAL);
  });

  test("a wrong answer shows the error state", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    await card.getByRole("button", { name: "Cancel" }).click();
    await expect(sessionState(page).getByText("Error", { exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Script mismatch");
    await expect(convo(page).getByRole("group", { name: "Add papers" })).toHaveCount(0);
  });

  test("no visible text and no received payload names an internal agent", async ({
    page,
    app,
  }) => {
    const payloads = await recordPayloads(page);
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    await card.getByRole("button", { name: "Confirm" }).click();
    await expect(convo(page)).toContainText(FINAL);
    await page.locator("details.trace:not(.is-subagent) summary").click();
    const text = await page.evaluate(() => document.body.innerText);
    expect(text).not.toMatch(FORBIDDEN);
    const names = await page.evaluate(() =>
      [...document.querySelectorAll("[aria-label], [title]")].map(
        (e) => `${e.getAttribute("aria-label")} ${e.getAttribute("title")}`,
      ),
    );
    expect(names.join("\n")).not.toMatch(FORBIDDEN);
    const received = await payloads();
    expect(received.length).toBeGreaterThan(5);
    expect(received.join("\n")).not.toMatch(FORBIDDEN);
  });

  test("the renderer CSS, with the Agent styles, holds the static colours and tokens rules", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    const hrefs = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
    const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
    // pdf.js sets this one on the page itself while it draws the text layer; it is not a design token.
    defined.add("--total-scale-factor");
    let built = "";
    for (const href of hrefs) {
      const css = await (await page.context().request.get(href)).text();
      expect(checkCss(css, defined), `built ${href}`).toEqual([]);
      built += css;
    }
    expect(built, "the mockup's Agent rules are part of the built CSS").toContain(".kind-badge");
    const sources = (
      await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true })
    )
      .filter((file) => file.endsWith(".css"))
      .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
    for (const file of sources) {
      expect(checkCss(await readFile(file, "utf8"), defined), file).toEqual([]);
    }
    expect(rendererDir).toContain("dist/renderer");
  });
});

test.describe("with a run that waits and is then stopped", () => {
  test.use({ agent: stoppable });

  test("Stop ends the run and closes the dialog", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await newSession(page);
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
    await send(page, "start");
    await expect(convo(page).getByRole("group", { name: "Go on" })).toBeVisible();
    await expect(sessionState(page).getByText("Needs you", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(sessionState(page).getByText("Idle", { exact: true })).toBeVisible();
    await expect(convo(page).getByRole("group", { name: "Go on" })).toHaveCount(0);
    await expect(convo(page)).toContainText("Checking first.");
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  });
});

test.describe("with no agent", () => {
  test("the unavailable state passes every check, and the rest of the app works", async ({
    page,
    app,
  }, info) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/agent");
    await expect(page.getByRole("heading", { name: "Agent unavailable" })).toBeVisible();
    const reason = page.locator("#agent-reason");
    await expect(reason).toHaveText(/\S/);
    const connect = page.getByText("Connect a provider to use the agent");
    await expect(connect).toBeVisible();
    await expect(page.getByRole("link", { name: "Connect a provider to use the agent", exact: true })).toHaveAttribute("href", "#/settings/providers");
    const box = composer(page);
    await expect(box).toBeDisabled();
    const why = (await reason.textContent()) ?? "";
    await expect(box).toHaveAccessibleDescription(why);
    await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
    await checkScreen(page, seen, info, "agent-unavailable");

    await page.getByRole("link", { name: "Library" }).click();
    await expect(page.getByRole("grid", { name: /^References in/ })).toBeVisible();
  });
});

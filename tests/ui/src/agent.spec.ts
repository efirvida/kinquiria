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
    { action: "event", event: { type: "tool_start", id: "t", name: "library_retrieve", input: { query: "wake" } } },
    { action: "dialog", request: { kind: "confirm", title: "Go on", message: "Continue?" } },
    { action: "abort" },
  ],
};

/** Names of internal agents and postures never reach the screen, the accessible names or a payload. */
const FORBIDDEN = /gentle|\bpi\b|subagent|posture|scout|worker|verifier|critic|judge|writer/i;

const convo = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message the agent" });
const row = (page: Page) => page.getByRole("complementary", { name: "Agent side panel" }).getByRole("option");
/** Nothing runs and nothing waits: the message box takes the next message. */
const settled = (page: Page) => expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();

async function newSession(page: Page): Promise<void> {
  await page.getByRole("button", { name: "New session", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What do you want to find out?" })).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
  const box = page.getByRole("textbox", { name: /^(Ask|Message) the agent$/ });
  await box.fill(text);
  await box.press("Enter");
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
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(convo(page)).toContainText(FINAL);
    await settled(page);
    await checkScreen(page, seen, info, "agent-run");
  });

  test("the open confirmation dialog passes every check", async ({ page, app }, info) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/agent");
    await openDialog(page);
    await expect(row(page)).toContainText("Waiting for you");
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

  test("New session opens a page to begin from; the menu beside it offers only the person's sources, and a review", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    // With no session yet the page is the one of a new session, and the list says what it will hold.
    await expect(page.getByRole("heading", { level: 1, name: "What do you want to find out?" })).toBeVisible();
    await expect(page.getByText("Your conversations with the agent are listed here.")).toBeVisible();
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Research session", "Only from my sources", "Have something reviewed…"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    // An example fills the box and sends nothing.
    const box = page.getByRole("textbox", { name: "Ask the agent" });
    await page.getByRole("button", { name: /^Collect the reported/ }).click();
    await expect(box).toHaveValue("Collect the reported conductivities of sulfide electrolytes in a table.");
    await expect(box).toBeFocused();
    await expect(row(page)).toHaveCount(0);
    await page.getByRole("link", { name: /^Write a section/ }).click();
    await expect(box).toHaveValue(/^Draft a section from my claims and notes/);
    for (const [name, hash] of [["Add your references", "library"], ["Search the literature", "discover"], ["Analyse data", "notebook"]])
      await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("href", `#/${hash}`);
    await send(page, PROMPT);
    await expect(page.getByRole("heading", { level: 1, name: PROMPT })).toBeVisible();
    await expect(page.getByRole("listbox", { name: "Research sessions" }).getByRole("option")).toHaveCount(1);
  });

  test("a session is renamed and deleted from its options, and F2 renames it", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await settled(page);
    await composer(page).press("F2");
    const rename = page.getByRole("dialog", { name: "Rename the session" });
    await expect(rename.getByRole("textbox", { name: "Name" })).toHaveValue(PROMPT);
    await rename.getByRole("textbox", { name: "Name" }).fill("Mesh refinement");
    await rename.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Mesh refinement" })).toBeVisible();
    await expect(row(page)).toContainText("Mesh refinement");
    await page.getByRole("button", { name: "Session options" }).click();
    await page.getByRole("menuitem", { name: "Delete…" }).click();
    await page.getByRole("alertdialog", { name: "Delete this session?" }).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(row(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "What do you want to find out?" })).toBeVisible();
  });

  test("Enter sends, Shift+Enter makes a new line, and the items stream in order", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    await newSession(page);
    const first = page.getByRole("textbox", { name: "Ask the agent" });
    await first.fill("one");
    await first.press("Shift+Enter");
    await first.pressSequentially("two");
    await expect(first).toHaveValue("one\ntwo");
    await expect(row(page)).toHaveCount(0);

    await send(page, PROMPT);
    // agent.html groups a whole turn under one head: the person's message, one agent block, the dialog.
    // The offer to search by meaning comes when the computer has said what it has, and is tried on its own.
    const items = convo(page).locator(".col > :not(.ag-offer)");
    await expect(items).toHaveCount(3);
    await expect(items).toContainText([
      PROMPT,
      "Let me look in the thesis library.",
      "Add papers",
    ]);
    const turn = convo(page).locator(".msg-agent");
    await expect(turn).toHaveCount(1);
    await expect(turn.locator(".msg-head")).toHaveCount(1);
    await expect(turn).toContainText("Looked in your library");
    // A finished task is what it did and how long it took.
    await expect(turn).toContainText(/Searched the literature\s*0:00/);
    await expect(composer(page)).toHaveValue("");

    const tool = convo(page).locator("details.trace", { hasText: "Looked in your library" });
    await expect(tool).toHaveCount(1);
    await expect(tool).not.toHaveAttribute("open", "");
    await expect(tool).toContainText("1 step");
    await tool.locator("summary").click();
    await expect(tool).toHaveAttribute("open", "");
    await expect(tool).toContainText("Looked in your library: mesh refinement");

    await convo(page).getByRole("button", { name: "Allow", exact: true }).click();
    // The dialog is gone; what was allowed is said where it was, and the answer goes on.
    await expect(convo(page)).toContainText(FINAL);
    await expect(convo(page)).toContainText("Allowed: Add papers");
    await expect(convo(page).getByRole("group", { name: "Add papers" })).toHaveCount(0);
    await settled(page);
  });

  test("what the agent writes is announced politely; its content is indigo", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    const log = convo(page);
    await expect(log).toHaveAttribute("aria-live", "polite");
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
    await expect.poll(() => colour(log.locator(".msg-agent .msg-head").first())).toBe(agentColour);
    expect(await background(card.getByRole("button", { name: "Allow", exact: true }))).toBe(
      await token("--primary", "backgroundColor"),
    );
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
    await expect(convo(page)).toContainText("Looked in your library");
    await expect(row(page)).toContainText("Waiting for you");
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(convo(page)).toContainText(FINAL);
  });

  test("a wrong answer shows the error state", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    const card = await openDialog(page);
    await card.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(row(page)).toContainText("It stopped with an error");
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
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(convo(page)).toContainText(FINAL);
    await page.locator("details.trace summary").first().click();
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
    // The name of a provider is its own ("Cloudflare Workers AI").
    expect(received.join("\n").replace(/cloudflare[ -]workers[ -]ai/gi, "")).not.toMatch(FORBIDDEN);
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
    expect(built, "the mockup's Agent rules are part of the built CSS").toContain(".ag-ways");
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

  test("Cancel, beside what runs, ends the run and closes the dialog", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await newSession(page);
    await send(page, "start");
    await expect(convo(page).getByRole("group", { name: "Go on" })).toBeVisible();
    await expect(row(page)).toContainText("Waiting for you");
    await convo(page).getByRole("button", { name: /^Cancel/ }).click();
    await settled(page);
    await expect(convo(page).getByRole("group", { name: "Go on" })).toHaveCount(0);
    await expect(convo(page)).toContainText("Checking first.");
    await expect(convo(page).getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
  });

  test("a second question never shows the conversation before it while its own is on the way", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await newSession(page);
    await send(page, "start");
    await convo(page).getByRole("button", { name: /^Cancel/ }).click();
    await settled(page);

    await newSession(page);
    // The list of sessions takes its time, as it does while the agent starts.
    await page.route("**/rpc", async (route) => {
      if ((route.request().postDataJSON() as { method: string }).method === "agent.sessions")
        await new Promise((done) => setTimeout(done, 700));
      await route.fallback();
    });
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __titles: string[] }).__titles = seen;
      new MutationObserver(() => {
        const title = document.querySelector(".s-title")?.textContent;
        if (title != null && seen.at(-1) !== title) seen.push(title);
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await send(page, "The second question");
    await expect(page.getByRole("heading", { level: 1, name: "The second question" })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __titles: string[] }).__titles)).toEqual(["The second question"]);
  });
});

test.describe("with no agent", () => {
  test("the unavailable state passes every check, and the rest of the app works", async ({
    page,
    app,
  }, info) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/agent");
    // The page of a new session, and one line in the place of the box: what the agent needs, and where it is set up.
    await expect(page.getByRole("heading", { level: 1, name: "What do you want to find out?" })).toBeVisible();
    const needs = page.getByRole("status").filter({ hasText: "The agent needs a model." });
    await expect(needs).toContainText("Everything below works without one.");
    await expect(needs.getByRole("link", { name: "Set up a model" })).toHaveAttribute("href", "#/settings/models");
    await expect(page.getByRole("textbox", { name: /the agent$/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New session" })).toHaveCount(0);
    await checkScreen(page, seen, info, "agent-unavailable");

    await page.getByRole("link", { name: "Library" }).click();
    await expect(page.getByRole("grid", { name: /^References in/ })).toBeVisible();
  });
});

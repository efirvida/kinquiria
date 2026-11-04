import { expect } from "@playwright/test";
import { recordRun, judge } from "../../../packages/harness/dist/index.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";
import { openApp, test } from "./library-app.ts";

const script = {
  version: 1,
  steps: [
    { action: "prompt", text: "*" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "text", text: "Found 64 unique results." } },
    { action: "event", event: { type: "turn_end" } },
    { action: "prompt", text: "Continue" },
    { action: "event", event: { type: "turn_start" } },
    { action: "event", event: { type: "turn_end" } },
  ],
} as never;

test.describe("literature searches in the Agent view", () => {
  test.use({ agent: script });

  test("a search started from Discover is listed apart from the person's own sessions", async ({ page, app }) => {
    // A research session of the person's own.
    await app.call("agent.session.create", { kind: "research" });

    // A search started from Discover.
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("Which fatigue models are validated?");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();

    await openApp(page, app, "#/agent");
    const literature = page.getByRole("listbox", { name: "Literature searches", exact: true });
    await expect(literature.getByRole("option")).toHaveCount(1);
    await expect(literature).toContainText("Which fatigue models are validated?");
    await expect(literature).not.toContainText("Research question:");
    // It is not among the research sessions, which keep only the person's own.
    const research = page.getByRole("listbox", { name: "Research sessions", exact: true });
    await expect(research.getByRole("option")).toHaveCount(1);
    await expect(research).not.toContainText("Which fatigue models");

    // Opening it shows its badge, where it came from and the way back to Discover.
    await literature.getByRole("option").click();
    const session = page.getByRole("region", { name: "Literature search", exact: true });
    await expect(session.locator(".kind-badge")).toHaveText("Literature search");
    await expect(session.getByRole("heading", { level: 1 })).toHaveText("Which fatigue models are validated?");
    await expect(session.locator(".convo")).not.toContainText("absolute project directory");
    await expect(session).toContainText("Started from Discover");
    await expect(session).toContainText("nothing is imported until you choose");
    await expect(session.getByText("Found 64 unique results.")).toBeVisible();
    await session.getByRole("button", { name: "Open in Discover" }).click();
    await expect(page).toHaveURL(/#\/discover/);
  });

  test("linked run counts refresh as screening judgments arrive", async ({ page, app, browser }, info) => {
    const { sessionId } = await app.call("discover.ask", { question: "Which fatigue models are validated for bonded joints?" }) as { sessionId: string };
    await openApp(page, app, "#/agent");
    const row = page.getByRole("listbox", { name: "Literature searches", exact: true }).getByRole("option");
    await expect(row.locator(".sess-sub")).toHaveText("Idle");
    const parsed = ingestProviderJson(JSON.stringify({ results: Array.from({ length: 64 }, (_, i) => ({ id: `https://openalex.org/W${i + 1}`, doi: `https://doi.org/10.5555/session.${i}`, title: `Paper ${i}`, authorships: [] })) }), { provider: "openalex" });
    const works = parsed.entries.map(entry => ({ ...entry.fields, provider: "openalex", entry, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash }));
    const run = recordRun(app.fixture.projectDir, { ts: new Date().toISOString(), origin: "agent", sessionId, queries: [0, 1, 2].map(() => ({ query: "fatigue", providers: ["openalex"], coverage: [], works })) });
    // The running agent's state event refreshes externally recorded runs.
    await app.call("agent.prompt", { sessionId, text: "Continue" });
    await expect(row.locator(".sess-sub")).toHaveText("3 queries · 64 found · 0 screened");
    for (const key of run.keys.slice(0, 30)) judge(app.fixture.projectDir, key, { by: "agent", verdict: "unclear", ts: new Date().toISOString() });
    // A person's judgment emits discover.changed without changing the session state.
    await app.call("discover.judge", { keys: [run.keys[30]], verdict: "relevant" });
    await expect(row.locator(".sess-sub")).toHaveText("3 queries · 64 found · 31 screened");
    await expect(row.locator(".sess-run")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await row.click();
    await page.screenshot({ path: info.outputPath("agent-literature-app.png") });
    const server = await startServer();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: info.project.name === "dark" ? "dark" : "light" });
    try {
      await guardNetwork(context, server.origin, []);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/agent.html?theme=${info.project.name}#literature`);
      await mockup.evaluate(() => document.fonts.ready);
      await mockup.screenshot({ path: info.outputPath("agent-literature-mockup.png") });
    } finally {
      await context.close();
      await server.close();
    }
  });

  test("the New session menu offers research, grounded research and code, and no literature search", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    const menu = page.getByRole("menu", { name: "New session" });
    await expect(menu.getByRole("menuitem")).toHaveCount(3);
    await expect(menu).not.toContainText("Literature");
  });
});

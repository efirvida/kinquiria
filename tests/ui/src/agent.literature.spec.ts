import { expect } from "@playwright/test";
import { recordRun } from "../../../packages/harness/dist/index.js";
import { ingestProviderJson } from "../../../packages/library/dist/index.js";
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
    { action: "event", event: { type: "text", text: "Nothing more was found." } },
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
    await page.getByRole("textbox", { name: "Your question", exact: true }).fill("Which fatigue models are validated?");
    await page.locator("#go").click();
    // The page is left below: by then the search has begun, and Discover has opened it.
    await expect(page.getByRole("heading", { level: 1, name: "Which fatigue models are validated?" })).toBeVisible();
    await expect.poll(async () => ((await app.call("agent.sessions", {})) as { sessions: unknown[] }).sessions.length).toBe(2);

    await openApp(page, app, "#/agent");
    const literature = page.getByRole("listbox", { name: "Literature searches", exact: true });
    await expect(literature.getByRole("option")).toHaveCount(1);
    await expect(literature).toContainText("Which fatigue models are validated?");
    await expect(literature).not.toContainText("Research question:");
    // It is not among the research sessions, which keep only the person's own.
    const research = page.getByRole("listbox", { name: "Research sessions", exact: true });
    await expect(research.getByRole("option")).toHaveCount(1);
    await expect(research).not.toContainText("Which fatigue models");

    // Opening it says what it is, with the way back to Discover.
    await literature.getByRole("option").click();
    const session = page.getByRole("region", { name: "Literature search", exact: true });
    await expect(session.locator(".s-sub")).toHaveText("Literature search");
    await expect(session.getByRole("heading", { level: 1 })).toHaveText("Which fatigue models are validated?");
    await expect(session.locator(".convo")).not.toContainText("absolute project directory");
    await expect(session.getByText("Found 64 unique results.")).toBeVisible();
  });

  test("what the search found is counted, and the same search again is asked first", async ({ page, app }) => {
    const { sessionId } = await app.call("discover.ask", { question: "Which fatigue models are validated for bonded joints?" }) as { sessionId: string };
    await openApp(page, app, "#/agent");
    const row = page.getByRole("listbox", { name: "Literature searches", exact: true }).getByRole("option");
    await expect(row).toBeVisible();
    await expect(row).not.toContainText("found");
    const parsed = ingestProviderJson(JSON.stringify({ results: Array.from({ length: 64 }, (_, i) => ({ id: `https://openalex.org/W${i + 1}`, doi: `https://doi.org/10.5555/session.${i}`, title: `Paper ${i}`, authorships: [] })) }), { provider: "openalex" });
    const works = parsed.entries.map(entry => ({ ...entry.fields, provider: "openalex", entry, format: parsed.format, adapterVersion: parsed.adapterVersion, payloadHash: parsed.payloadHash }));
    const run = recordRun(app.fixture.projectDir, { ts: new Date().toISOString(), origin: "agent", sessionId, queries: [0, 1, 2].map(() => ({ query: "fatigue", providers: ["openalex"], coverage: [], works })) });
    // The running agent's state event refreshes externally recorded runs.
    await app.call("agent.prompt", { sessionId, text: "Continue" });
    await expect(row.locator(".sess-sub")).toHaveText("64 found");
    await expect(row.locator(".sess-run")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await row.click();
    const session = page.getByRole("region", { name: "Literature search", exact: true });
    await expect(session.getByRole("link", { name: "Decide in Discover" })).toHaveAttribute("href", "#/discover");
    // The same search again is asked first: it says what it found, and that it costs a run of the model.
    await session.getByRole("button", { name: "Search again" }).click();
    const card = session.getByRole("group", { name: "Run the same search again?" });
    await expect(card).toContainText("found 64 works");
    await card.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(session).toContainText("Not repeated.");
    await expect(row).toHaveCount(1);
    await session.getByRole("button", { name: "Search again" }).click();
    await card.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(row).toHaveCount(2);
  });

  test("the New session menu offers research, with all sources or only the person's, and a review, and no literature search", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    const menu = page.getByRole("menu", { name: "New session" });
    await expect(menu.getByRole("menuitem")).toHaveCount(3);
    await expect(menu).not.toContainText("Literature");
  });
});

import { expect } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

const markdown = [
  "## Result",
  "",
  "I found **64** results and *9* look relevant:",
  "",
  "1. first",
  "2. second",
  "",
  "- a bullet with `code`",
  "",
  "| Model | Valid |",
  "| --- | --- |",
  "| CZM | yes |",
  "",
  "```",
  "AND OR NOT",
  "```",
  "",
  "See [the paper](https://doi.org/10.1000/x) and [bad](javascript:alert(1)).",
  "",
  "<img src=x onerror=alert(1)> <script>window.__pwned = 1</script>",
].join("\n");

test.describe("the agent's messages are rendered as Markdown", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "event", event: { type: "text", text: markdown } },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as never,
  });

  test("headings, emphasis, lists, tables, code and safe links; raw HTML stays text", async ({ page, app }) => {
    const { sessionId } = (await app.call("agent.session.create", { kind: "research" })) as { sessionId: string };
    await app.call("agent.prompt", { sessionId, text: "go" });
    await openApp(page, app, "#/agent");
    await page.getByRole("option", { name: /^go/ }).click();
    const body = page.locator(".msg-agent .md");
    await expect(body.getByRole("heading", { name: "Result", level: 2 })).toBeVisible();
    await expect(body.locator("strong")).toHaveText("64");
    await expect(body.locator("em")).toHaveText("9");
    await expect(body.getByRole("listitem")).toHaveCount(3);
    await expect(body.locator("ol")).toHaveCount(1);
    await expect(body.getByRole("table")).toBeVisible();
    await expect(body.getByRole("cell", { name: "CZM" })).toBeVisible();
    await expect(body.locator("pre code")).toHaveText("AND OR NOT");
    // A web link opens outside the app; a javascript: link is not a link at all.
    const link = body.getByRole("link", { name: "the paper" });
    await expect(link).toHaveAttribute("href", "https://doi.org/10.1000/x");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(body.getByRole("link", { name: "bad" })).toHaveCount(0);
    await expect(body).toContainText("bad");
    // Raw HTML is shown as text and never runs.
    await expect(body.locator("img, script")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });

  test("the Discover dock renders it the same way", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    await page.getByRole("textbox", { name: "Your research question", exact: true }).fill("q");
    await page.getByRole("button", { name: "Search with the agent", exact: true }).click();
    const dock = page.getByRole("complementary", { name: "Dock", exact: true });
    await dock.getByRole("tab", { name: "Agent", exact: true }).click();
    await expect(dock.locator(".msg-agent .md").getByRole("heading", { name: "Result" })).toBeVisible();
  });
});

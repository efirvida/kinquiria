import { expect } from "@playwright/test";
import { type AgentScript, openApp, test } from "./library-app.ts";

const answer = (...texts: string[]): AgentScript =>
  ({
    version: 1,
    steps: texts.flatMap((text) => [
      { action: "prompt", text: "*" },
      { action: "event", event: { type: "turn_start" } },
      { action: "event", event: { type: "text", text } },
      { action: "event", event: { type: "turn_end" } },
    ]),
  }) as AgentScript;

test.use({ agent: { each: [answer("It is 35 GPa.", "It is 4 GPa."), answer("Along the fibre it is 38 GPa.")] } });

// ADR-0107: a message written again goes on in a new conversation, and the first stays as it is.
test("a message is written again and the conversation goes on apart", async ({ page, app }) => {
  const { sessionId } = (await app.call("agent.session.create", { kind: "research" })) as { sessionId: string };
  await openApp(page, app, "#/agent");
  await page.getByRole("option", { name: /New research session/ }).click();
  const box = page.getByRole("textbox", { name: "Message the agent" });
  for (const [question, said] of [["The modulus of glass laminates?", "It is 35 GPa."], ["And across?", "It is 4 GPa."]] as const) {
    await box.fill(question);
    await box.press("Enter");
    await expect(page.getByText(said)).toBeVisible();
  }
  const talk = page.getByRole("region", { name: "Conversation" });
  const pens = talk.getByRole("button", { name: "Write this message again" });
  await expect(pens).toHaveCount(2);

  // Escape leaves it as it was, and the keyboard goes back to the button.
  await pens.nth(1).focus();
  await page.keyboard.press("Enter");
  const again = talk.getByRole("textbox", { name: "Write the message again" });
  await expect(again).toHaveValue("And across?");
  await expect(again).toBeFocused();
  await again.press("Escape");
  await expect(again).toHaveCount(0);
  await expect(pens.nth(1)).toBeFocused();

  await pens.nth(1).click();
  await again.fill("And along the fibre?");
  await again.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "And along the fibre?" })).toBeVisible();
  await expect(talk.getByText("Along the fibre it is 38 GPa.")).toBeVisible();
  await expect(talk.getByText("It is 35 GPa.")).toBeVisible();
  await expect(talk.getByText("It is 4 GPa.")).toHaveCount(0);

  await talk.getByText("From here it goes on apart from").getByRole("button", { name: "The modulus of glass laminates?" }).click();
  await expect(talk.getByText("It is 4 GPa.")).toBeVisible();
  const { items } = (await app.call("agent.transcript", { sessionId })) as { items: unknown[] };
  expect(items).toHaveLength(4);
});

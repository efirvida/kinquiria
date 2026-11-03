import { expect, type Page } from "@playwright/test";
import type { AgentScript } from "./library-app.ts";

/** The prompt that names the session: the app titles a session by its first message, and agent.html's code session is "Basquin S–N fit". */
export const AGENT_PARITY_TITLE = "Basquin S–N fit";

/** Test data: the scripted agent answers the one prompt of the parity session. */
export const agentParityScript: AgentScript = {
  version: 1,
  steps: [
    { action: "prompt", text: AGENT_PARITY_TITLE },
    { action: "event", event: { type: "turn_start" } },
    {
      action: "event",
      event: { type: "text", text: "The fit follows Basquin's relation, with the parameters from the sources." },
    },
    { action: "event", event: { type: "turn_end" } },
  ],
};

/** What a person does to reach agent.html's state: a code session from the kind menu, and its first message. */
export async function openAgentParity(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Choose the kind of session", exact: true }).click();
  await page.getByRole("menuitem", { name: "Code session…", exact: true }).click();
  const box = page.getByRole("textbox", { name: "Message the agent", exact: true });
  await expect(box).toBeVisible();
  await box.fill(AGENT_PARITY_TITLE);
  await box.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: AGENT_PARITY_TITLE, exact: true })).toBeVisible();
}

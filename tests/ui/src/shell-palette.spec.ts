import { mkdirSync, renameSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { openApp, test } from "./library-app.ts";

/** The search box: what it could not read is named with its reason, and what was typed can be asked to the agent. */
const shots = process.env.PARITY_SHOTS;
const shoot = async (page: Page, name: string, theme: string) => {
  if (shots === undefined) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}-${theme}.png` });
};
const clean = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).include(".palette").analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
};
const search = async (page: Page, text: string) => {
  await page.keyboard.press("Control+k");
  const box = page.getByRole("dialog", { name: "Search and commands" });
  await box.getByRole("combobox").fill(text);
  return box;
};

test("a library whose folder is gone is named with its reason, and what was read is still found", async ({ page, app }, info) => {
  renameSync(app.fixture.labRoot, `${app.fixture.labRoot}-moved`);
  await openApp(page, app);
  const box = await search(page, "tex");
  await expect(box.locator(".palette-missed")).toHaveText(/^The library “.+” was not searched\. Its folder was not found\.$/);
  await expect(box.getByRole("option").filter({ hasText: /\.tex/ }).first()).toBeVisible();
  // Nothing was looked for yet, or only commands are: there is nothing to say.
  await box.getByRole("combobox").fill(">go");
  await expect(box.locator(".palette-missed")).toHaveCount(0);
  await box.getByRole("combobox").fill("tex");
  await expect(box.locator(".palette-missed")).toBeVisible();
  // Without a model there is no question to ask.
  await expect(box.getByRole("option", { name: /Ask the agent/ })).toHaveCount(0);
  await shoot(page, "palette-missed-app", info.project.name);
  await clean(page);
});

test("the claims and the notes are found, and a project is begun or changed from the commands", async ({ page, app }) => {
  await app.call("notes.create", { title: "Cohesive zones, to think over" });
  await openApp(page, app);
  const box = await search(page, "cohesive");
  await box.getByRole("option", { name: /Cohesive zones, to think over/ }).click();
  await expect(page).toHaveURL(/#\/notes\?note=/);
  const { claims } = (await app.call("ledger.claims", {})) as { claims: { id: string; text: string }[] };
  const [claim] = claims;
  if (claim !== undefined) {
    const again = await search(page, claim.id);
    await again.getByRole("option", { name: new RegExp(claim.id) }).first().click();
    await expect(page).toHaveURL(/#\/ledger/);
  }
  const commands = await search(page, ">project");
  await expect(commands.getByRole("option", { name: /^New project…/ })).toBeVisible();
  await expect(commands.getByRole("option", { name: /^Open project…/ })).toBeVisible();
});

test.describe("with an agent", () => {
  test.use({ agent: { version: 1, steps: [] } });

  test("what was typed is asked to the agent: a new session with the question in its box", async ({ page, app }, info) => {
    await openApp(page, app);
    const asked = "Does block order matter in GFRP?";
    const box = await search(page, asked);
    const row = box.getByRole("option", { name: /^Ask the agent/ });
    await expect(row).toContainText(`Ask the agent: “${asked}”`);
    // It is not a match: the box still says that nothing was found.
    await expect(box.getByRole("status")).toContainText("Nothing in this project matches");
    await shoot(page, "palette-ask-app", info.project.name);
    await clean(page);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/agent$/);
    const message = page.getByRole("main").getByRole("textbox").first();
    await expect(message).toHaveValue(asked);
    // Nothing was sent: the person reads it, chooses the model and sends it.
    expect(((await app.call("agent.sessions", {})) as { sessions: unknown[] }).sessions).toEqual([]);
    // From the Agent page itself another question takes its place.
    const again = await search(page, "Second question");
    await again.getByRole("option", { name: /^Ask the agent/ }).click();
    await expect(message).toHaveValue("Second question");
    // It is offered only for a question: not for an empty box, not for a command.
    const empty = await search(page, "");
    await expect(empty.getByRole("option", { name: /Ask the agent/ })).toHaveCount(0);
    await empty.getByRole("combobox").fill(">go");
    await expect(empty.getByRole("option", { name: /Ask the agent/ })).toHaveCount(0);
  });

  test("when the agent cannot be used and the files cannot be read, each one says why", async ({ page, app }) => {
    await page.route("**/rpc", async (route) => {
      const { id, method } = route.request().postDataJSON();
      if (method === "files.find") return route.fulfill({ json: { id, ok: false, error: { code: "rejected", message: "The folder cannot be read." } } });
      if (method !== "agent.status") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      body.result = { ...body.result, setUp: true, available: false, cause: "checking" };
      await route.fulfill({ response, json: body });
    });
    await openApp(page, app);
    const box = await search(page, "fatigue");
    const why = "The provider is being asked whether the model works.";
    const row = box.getByRole("option", { name: /^Ask the agent/ });
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await expect(row).toContainText(why);
    await expect(box.locator(".palette-missed p")).toHaveText(["Files were not searched. The folder cannot be read.", `Sessions with the agent were not searched. ${why}`]);
    await row.click({ force: true });
    await page.keyboard.press("Enter");
    await expect(page).not.toHaveURL(/#\/agent/);
    await expect(box).toBeVisible();
  });
});

test("when everything was read there is nothing to say about it", async ({ page, app }) => {
  await openApp(page, app);
  const box = await search(page, "tex");
  await expect(box.getByRole("option").filter({ hasText: /\.tex/ }).first()).toBeVisible();
  await expect(box.locator(".palette-missed")).toHaveCount(0);
});

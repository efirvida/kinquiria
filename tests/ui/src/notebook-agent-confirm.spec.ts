import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  type AgentScript,
  openApp,
  test,
  watch,
} from "./library-app.ts";

/**
 * The agent's confirmation to run or edit a notebook cell (ADR-0052), as the approved mockup draws it
 * (docs/design/mockups/notebook-agent-confirm.html). The scripted agent raises the dialog with the `remember`
 * offer a notebook tool raises, and expects the exact answer the card produces. That the remembered answer then
 * spares the next matching call is proved against the real store in the server's notebook-permissions test.
 */
const OFFER_RUN = {
  kind: "run",
  notebook: "analysis/fatigue-sn-fit.ipynb",
  cell: "cell 4",
  after: [
    "# Bootstrap the 95 % interval of b: 1000 resamples of the 46 valid coupons",
    "x, y = logN.to_numpy(), logS.to_numpy()",
    "idx = np.random.default_rng(7).integers(0, len(x), (1000, len(x)))",
    "slopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]",
    "np.percentile(slopes, [2.5, 97.5]).round(3)",
  ].join("\n"),
} as const;
const OFFER_EDIT = {
  kind: "edit",
  notebook: "analysis/fatigue-sn-fit.ipynb",
  cell: "cell 4",
  before: [
    "# Bootstrap the 95 % interval of b: 1000 resamples of the 46 valid coupons",
    "x, y = logN.to_numpy(), logS.to_numpy()",
    "idx = np.random.default_rng(7).integers(0, len(x), (1000, len(x)))",
  ].join("\n"),
  after: [
    "# Bootstrap the 95 % interval of b: 2000 resamples of the 46 valid coupons",
    "x, y = logN.to_numpy(), logS.to_numpy()",
    "idx = np.random.default_rng(7).integers(0, len(x), (2000, len(x)))",
  ].join("\n"),
} as const;

const scriptFor = (
  offer: typeof OFFER_RUN | typeof OFFER_EDIT,
  answer: unknown,
  after: string,
): AgentScript =>
  ({
    version: 1,
    steps: [
      { action: "prompt", text: "*" },
      { action: "event", event: { type: "turn_start" } },
      {
        action: "dialog",
        request: {
          kind: "confirm",
          title: `${offer.kind === "run" ? "Run" : "Edit"} cell 4 of ${offer.notebook}?`,
          message: offer.after,
          remember: offer,
        },
        answer,
      },
      { action: "event", event: { type: "text", text: after } },
      { action: "event", event: { type: "turn_end" } },
    ],
  }) as AgentScript;

const convo = (page: Page) => page.getByRole("log", { name: "Conversation" });

async function ask(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Choose the kind of session" }).click();
  await page.getByRole("menuitem", { name: "Code session" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /session$/i })).toBeVisible();
  const composer = page.getByRole("textbox", { name: "Message the agent" });
  await composer.fill("Run the bootstrap");
  await composer.press("Enter");
}

/** Every answer the page posts to the server. */
function answers(page: Page): unknown[] {
  const posted: unknown[] = [];
  page.on("request", (request) => {
    if (!request.url().endsWith("/rpc") || request.method() !== "POST") return;
    try {
      const body = JSON.parse(request.postData() ?? "{}") as {
        method?: string;
        params?: { answer?: unknown };
      };
      if (body.method === "agent.dialog.answer") posted.push(body.params?.answer);
    } catch {
      /* not JSON */
    }
  });
  return posted;
}

async function checks(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await expect.soft(page.locator("body")).toMatchAriaSnapshot({ name: `${name}.aria.yml` });
  const { violations } = await new AxeBuilder({ page }).analyze();
  const significant = violations.filter((v) => ["serious", "critical"].includes(v.impact ?? ""));
  await info.attach(`axe-${name}`, {
    body: JSON.stringify(significant, null, 2),
    contentType: "application/json",
  });
  expect
    .soft(significant.map((v) => ({ rule: v.id, elements: v.nodes.map((n) => n.target) })))
    .toEqual([]);
}

// The times the transcript draws are local; a fixed zone makes the committed accessible trees the same everywhere.
test.use({ timezoneId: "UTC" });

const radios = (card: Locator) => card.getByRole("radiogroup").getByRole("radio");

test.describe("the run confirmation", () => {
  test.use({ agent: scriptFor(OFFER_RUN, { approved: true, remember: { scope: "notebook" } }, "Ran it.") });

  test("shows the cell's code, enables the scopes only when the box is ticked, and answers with the scope", async ({
    page,
    app,
  }, info) => {
    const seen = await watch(page, app.origin);
    const posted = answers(page);
    await openApp(page, app, "#/agent");
    await ask(page);

    const card = convo(page).getByRole("group", { name: /Run the agent’s cell in/ });
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading", { level: 3 })).toHaveText(
      "Run the agent’s cell in analysis/fatigue-sn-fit.ipynb?",
    );
    await expect(card.getByText("Needs your confirmation.", { exact: false })).toBeVisible();
    const code = card.getByRole("group", {
      name: "The code this confirmation asks to run: cell 4, five lines",
    });
    await expect(code).toContainText("slopes = [np.polyfit(x[i], y[i], 1)[0] for i in idx]");
    await expect(code.locator(".ctx")).toHaveCount(5);

    // Nothing is remembered unless the box is ticked: the scopes wait for it.
    const box = card.getByRole("checkbox", { name: "Don’t ask again" });
    await expect(box).not.toBeChecked();
    await expect(radios(card)).toHaveCount(3);
    for (const radio of await radios(card).all()) await expect(radio).toBeDisabled();
    await expect(convo(page).getByText("Edits and runs are remembered separately", { exact: false })).toBeVisible();
    await expect(card.getByRole("button", { name: "Deny" })).toBeEnabled();
    await expect(card.getByRole("button", { name: "Allow run" })).toBeEnabled();
    await checks(page, info, "notebook-agent-confirm-run");

    await box.check();
    for (const radio of await radios(card).all()) await expect(radio).toBeEnabled();
    await expect(card.getByRole("radio", { name: "This notebook" })).toBeChecked();

    await card.getByRole("button", { name: "Allow run" }).click();
    await expect(convo(page)).toContainText("Ran it.");
    await expect(card).toHaveCount(0);
    expect(posted).toEqual([{ approved: true, remember: { scope: "notebook" } }]);
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });
});

test.describe("the run confirmation, allowed once", () => {
  test.use({ agent: scriptFor(OFFER_RUN, { approved: true }, "Ran it once.") });

  test("without the box ticked the answer carries no scope", async ({ page, app }) => {
    const posted = answers(page);
    await openApp(page, app, "#/agent");
    await ask(page);
    const card = convo(page).getByRole("group", { name: /Run the agent’s cell in/ });
    // A scope chosen and then the box left unticked is still nothing remembered.
    await card.getByRole("button", { name: "Allow run" }).click();
    await expect(convo(page)).toContainText("Ran it once.");
    expect(posted).toEqual([{ approved: true }]);
  });
});

test.describe("denying a run", () => {
  test.use({ agent: scriptFor(OFFER_RUN, { approved: false }, "Nothing ran.") });

  test("answers a denial even with the box ticked, and nothing is remembered", async ({ page, app }) => {
    const posted = answers(page);
    await openApp(page, app, "#/agent");
    await ask(page);
    const card = convo(page).getByRole("group", { name: /Run the agent’s cell in/ });
    await card.getByRole("checkbox", { name: "Don’t ask again" }).check();
    await card.getByRole("radio", { name: "Everywhere" }).check();
    await card.getByRole("button", { name: "Deny" }).click();
    await expect(convo(page)).toContainText("Nothing ran.");
    expect(posted).toEqual([{ approved: false }]);
  });
});

test.describe("the edit confirmation", () => {
  test.use({ agent: scriptFor(OFFER_EDIT, { approved: true, remember: { scope: "project" } }, "Edited it.") });

  test("shows the change as a diff and answers with the chosen scope", async ({ page, app }, info) => {
    const seen = await watch(page, app.origin);
    const posted = answers(page);
    await openApp(page, app, "#/agent");
    await ask(page);

    const card = convo(page).getByRole("group", { name: /Change cell 4 of/ });
    await expect(card).toBeVisible();
    await expect(card.getByRole("heading", { level: 3 })).toHaveText(
      "Change cell 4 of analysis/fatigue-sn-fit.ipynb?",
    );
    const diff = card.getByRole("group", {
      name: "The change this confirmation asks for: two lines replaced in cell 4",
    });
    await expect(diff.locator("del")).toHaveText(["1000", "1000"]);
    await expect(diff.locator("ins")).toHaveText(["2000", "2000"]);
    await expect(diff.locator(".gutter")).toHaveText(["-", "+", "-", "+"]);
    await expect(card.getByRole("button", { name: "Allow edit" })).toBeVisible();
    await expect(card.getByRole("radiogroup", { name: "Where editing cells is remembered" })).toBeVisible();
    for (const radio of await radios(card).all()) await expect(radio).toBeDisabled();
    await checks(page, info, "notebook-agent-confirm-edit");

    await card.getByRole("checkbox", { name: "Don’t ask again" }).check();
    await card.getByRole("radio", { name: "This project" }).check();
    await card.getByRole("button", { name: "Allow edit" }).click();
    await expect(convo(page)).toContainText("Edited it.");
    expect(posted).toEqual([{ approved: true, remember: { scope: "project" } }]);
    expect(seen.errors, "console and uncaught errors").toEqual([]);
  });
});

const OFFER_ADD = {
  kind: "edit",
  notebook: "analysis/fatigue-sn-fit.ipynb",
  cell: "cell 5",
  before: "",
  after: ["fit = np.polyfit(logN, logS, 1)", "print(fit)"].join("\n"),
} as const;

test.describe("the confirmation to add a cell", () => {
  test.use({ agent: scriptFor(OFFER_ADD, { approved: true }, "Added it.") });

  test("shows the new cell as additions only and answers like any edit", async ({ page, app }) => {
    const posted = answers(page);
    await openApp(page, app, "#/agent");
    await ask(page);
    const card = convo(page).getByRole("group", { name: /Change cell 5 of/ });
    await expect(card).toBeVisible();
    const diff = card.getByRole("group", {
      name: "The change this confirmation asks for: no lines removed, two lines added in cell 5",
    });
    await expect(diff.locator(".gutter")).toHaveText(["+", "+"]);
    await expect(diff.locator("del")).toHaveCount(0);
    await expect(diff).toContainText("fit = np.polyfit(logN, logS, 1)");
    await card.getByRole("button", { name: "Allow edit" }).click();
    await expect(convo(page)).toContainText("Added it.");
    expect(posted).toEqual([{ approved: true }]);
  });
});

test.describe("every other confirmation", () => {
  test.use({
    agent: {
      version: 1,
      steps: [
        { action: "prompt", text: "*" },
        { action: "event", event: { type: "turn_start" } },
        { action: "dialog", request: { kind: "confirm", title: "Go on", message: "Continue?" }, answer: true },
        { action: "event", event: { type: "turn_end" } },
      ],
    } as AgentScript,
  });

  test("keeps the plain card, with no remember controls", async ({ page, app }) => {
    await openApp(page, app, "#/agent");
    await ask(page);
    const card = convo(page).getByRole("group", { name: "Go on" });
    await expect(card.getByRole("button", { name: "Confirm" })).toBeVisible();
    await expect(card.getByRole("checkbox")).toHaveCount(0);
    await expect(card.getByRole("radio")).toHaveCount(0);
    await card.getByRole("button", { name: "Confirm" }).click();
    await expect(card).toHaveCount(0);
  });
});

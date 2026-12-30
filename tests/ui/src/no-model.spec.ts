import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page } from "@playwright/test";
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { seedFilesProject } from "./files-parity.ts";
import { type LibraryApp, openApp, seedDiscover, startLibraryApp, test, watch } from "./library-app.ts";
import { seedNotebookParity } from "./notebook-parity.ts";
import { seedNotes } from "./notes-parity.ts";
import { seedPanelCounts } from "./keyword-parity.ts";

/**
 * The agent is optional (ADR-0075, amendment of 2026-12-24). With no model ever set up nothing that needs one is drawn, and the
 * places of the agent say what they need, with the way to Settings › Models. With a model that cannot be used now everything is
 * drawn, unavailable, with its reason.
 */
const MODELS = "#/settings/models";
const NEEDS = "The agent needs a model.";
const dock = (page: Page) => page.getByRole("complementary", { name: "Dock" });
const needs = (page: Page) => page.getByRole("status").filter({ hasText: NEEDS });

/** Every page a person works in, and what is right-clicked or chosen there. */
const PAGES: readonly { name: string; route: string; ready: (page: Page) => ReturnType<Page["locator"]>; row?: string }[] = [
  { name: "library", route: "#/library", ready: (page) => page.getByRole("grid", { name: /^References in/ }), row: "main [role=grid] tbody tr" },
  { name: "bibliometrics", route: "#/library/bibliometrics", ready: (page) => page.getByRole("main") },
  { name: "keywords", route: "#/library/keywords", ready: (page) => page.getByRole("searchbox").first(), row: "main tbody tr" },
  { name: "review queue", route: "#/library/review-queue", ready: (page) => page.getByRole("main") },
  { name: "themes", route: "#/library/taxonomy", ready: (page) => page.getByRole("main") },
  { name: "keyword map", route: "#/library/vocabulary-map", ready: (page) => page.getByRole("main") },
  { name: "works I have", route: "#/discover/works", ready: (page) => page.getByRole("group", { name: "Start from" }) },
  { name: "build a search", route: "#/discover/build", ready: (page) => page.getByRole("group", { name: "Start from" }) },
  { name: "results", route: "#/discover/results", ready: (page) => page.getByRole("button", { name: "More", exact: true }), row: "main tbody tr" },
  { name: "claims", route: "#/ledger", ready: (page) => page.getByRole("table", { name: "Claims", exact: true }), row: "main tbody tr" },
  { name: "notes", route: "#/notes", ready: (page) => page.getByRole("main").getByRole("grid"), row: "main tbody tr" },
  { name: "map", route: "#/map", ready: (page) => page.locator(".react-flow__node").first(), row: ".react-flow__node" },
  { name: "files", route: "#/files", ready: (page) => page.getByRole("tree", { name: "Project files" }), row: "[role=tree] [role=treeitem]:last-child" },
  { name: "notebook", route: "#/notebook", ready: (page) => page.getByRole("main", { name: /^Notebook/ }), row: "main section[aria-label^='Code cell'], main [role=region][aria-label^='Code cell']" },
  { name: "environments", route: "#/environments", ready: (page) => page.getByRole("main") },
];

/** The names of the controls on screen that need the agent, by their icon or by their words. Its own doors (the activity bar, the tab of a dock) are not. */
const agentControls = (page: Page) =>
  page.evaluate(() => {
    const words = /ask the agent|\bagent\b.*…$|^suggest (keywords|missing|themes|again)|have (it|something) reviewed|with a model|review again|new session/i;
    return [...document.querySelectorAll<HTMLElement>("button, a, [role^=menuitem]")]
      .filter((node) => node.getClientRects().length > 0 && node.getAttribute("role") !== "tab" && node.closest(".activity-bar, nav[aria-label=Views], .toasts") === null)
      .filter((node) => node.querySelector('use[href$="#i-sparkle"]') !== null || words.test((node.getAttribute("aria-label") ?? node.textContent ?? "").trim()))
      .map((node) => (node.getAttribute("aria-label") ?? node.textContent ?? "").trim());
  });

/** Menus say nothing twice: no separator first, last or beside another. */
const badSeparators = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[role=menu]")].flatMap((menu) => {
      const rows = [...menu.children].filter((row) => row.getClientRects().length > 0).map((row) => row.matches("[role=separator]"));
      return rows.some((is, i) => is && (i === 0 || i === rows.length - 1 || rows[i + 1])) || rows.length === 0 ? [menu.getAttribute("aria-label") ?? "menu"] : [];
    }),
  );

/** Opens a page, every menu of its bar and its dock, and the menu of its first row; what needs the agent in all of them. */
async function walk(page: Page, app: LibraryApp, one: (typeof PAGES)[number]): Promise<string[]> {
  await openApp(page, app, one.route);
  await expect(one.ready(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  const seen: string[] = [];
  const look = async (where: string) => {
    for (const control of await agentControls(page)) seen.push(`${one.name}, ${where}: ${control}`);
    expect(await badSeparators(page), `${one.name}, ${where}`).toEqual([]);
  };
  await look("page");
  const row = one.row === undefined ? undefined : page.locator(one.row).first();
  if (row !== undefined) {
    await row.click({ timeout: 10_000 });
    await look("chosen");
    await row.click({ button: "right" });
    if (await page.getByRole("menu").first().isVisible()) await look("context menu");
    await page.keyboard.press("Escape");
  }
  const openers = page.locator("main [aria-haspopup=menu], aside [aria-haspopup=menu]").filter({ visible: true });
  for (let i = 0; i < Math.min(await openers.count(), 14); i++) {
    const opener = openers.nth(i);
    if (!(await opener.isEnabled())) continue;
    const name = (await opener.getAttribute("aria-label")) ?? (await opener.innerText());
    await opener.click();
    if (await page.getByRole("menu").first().isVisible()) await look(`menu ${name}`);
    await page.keyboard.press("Escape");
  }
  return seen;
}

async function seed(app: LibraryApp): Promise<void> {
  await seedLedger(app.fixture.thesisRoot);
  await seedPanelCounts(app);
  await seedFilesProject(app);
  await seedNotebookParity(app);
  await seedNotes(app);
  seedDiscover(app);
}

test("with no model set up, no page and no menu draws what needs the agent", async ({ page, app }) => {
  test.setTimeout(240_000);
  await seed(app);
  const checks = await watch(page, app.origin);
  const drawn: string[] = [];
  for (const one of PAGES) drawn.push(...(await walk(page, app, one)));
  expect(drawn).toEqual([]);
  expect(checks.errors).toEqual([]);

  // The palette goes to the agent's page and to Settings; it asks the agent nothing.
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search and commands" }).fill("agent");
  await expect(page.getByRole("option", { name: /ask the agent/i })).toHaveCount(0);
});

test.describe("with an agent", () => {
  test.use({ agent: { version: 1, steps: [] } });
  test("the same walk finds what needs the agent in every place that has some", async ({ page, app }) => {
    test.setTimeout(240_000);
    await seed(app);
    const found = new Map<string, string[]>();
    for (const one of PAGES) found.set(one.name, await walk(page, app, one));
    for (const name of ["library", "keywords", "themes", "results", "claims", "notes", "map", "files", "notebook"])
      expect(found.get(name), name).not.toEqual([]);
    await expect(needs(page)).toHaveCount(0);
  });
});

test("the places of the agent say that it needs a model, and lead to Settings › Models", async ({ page, app }) => {
  test.setTimeout(120_000);
  await seed(app);
  const said = async () => {
    await expect(needs(page)).toHaveCount(1);
    await expect(needs(page).getByRole("link", { name: "Set up a model" })).toHaveAttribute("href", MODELS);
  };
  await openApp(page, app, "#/agent");
  await said();
  await expect(page.getByRole("textbox", { name: /the agent$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New session" })).toHaveCount(0);

  await openApp(page, app, "#/discover");
  await said();
  await expect(needs(page)).toContainText("You can begin from works you have, or build a search yourself.");
  await expect(page.getByRole("textbox", { name: "Your question" })).toHaveCount(0);
  await page.getByRole("button", { name: "Works I have" }).click();
  await expect(needs(page)).toHaveCount(0);

  for (const route of ["#/ledger", "#/files", "#/notebook", "#/map", "#/notes"]) {
    await openApp(page, app, route);
    await dock(page).getByRole("tab", { name: "Agent" }).click();
    await said();
  }
  await needs(page).getByRole("link", { name: "Set up a model" }).click();
  await expect(page).toHaveURL(new RegExp(`${MODELS}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Agent and models" })).toBeVisible();
});

test("a model set up in Settings brings the controls without a restart; one that stops answering leaves them, with the reason; one that is not chosen says where", async ({ page }) => {
  test.setTimeout(120_000);
  // The network of this application reaches the stand-in below, on this computer.
  const app = await startLibraryApp({ pluginsOnline: true });
  await seedLedger(app.fixture.thesisRoot);
  let works = true;
  const server = createServer((_request, response) => {
    response.statusCode = works ? 200 : 500;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ models: [{ name: "talk", model: "talk" }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await openApp(page, app, "#/agent");
    await expect(needs(page)).toHaveCount(1);

    // Connected, and no model chosen: everything is drawn, and what is refused says where a model is chosen.
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    await app.call("providers.connect", { id: "ollama", authMethod: "local", baseUrl });
    await expect(needs(page)).toHaveCount(0);
    const box = page.getByRole("textbox", { name: "Ask the agent" });
    await expect(box).toBeEnabled();
    await page.getByRole("button", { name: "Choose the kind of session" }).click();
    await page.getByRole("menuitem", { name: "Have something reviewed…" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Choose a model for the agent" });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("link", { name: "Settings › Agent and models" })).toHaveAttribute("href", MODELS);
    await expect(page.getByRole("link", { name: "Settings › Agent and models" }).first()).toBeVisible();

    // Chosen, and then it stops answering.
    await app.call("routing.set", { scope: "user", kind: "conversation", model: { provider: "ollama", id: "talk", family: "talk" } });
    works = false;
    await app.call("providers.test", { id: "ollama" });
    await expect(box).toBeDisabled();
    await expect(box).toHaveAccessibleDescription(/\S/);
    await expect(needs(page)).toHaveCount(0);
    await openApp(page, app, "#/ledger");
    await page.getByRole("table", { name: "Claims", exact: true }).locator("tbody tr").first().click();
    await page.getByRole("button", { name: "Check", exact: true }).click();
    const review = page.getByRole("menuitem", { name: /Have it reviewed/ });
    await expect(review).toHaveAttribute("aria-disabled", "true");
    await expect(review).toHaveAttribute("title", /\S/);
    await page.keyboard.press("Escape");

    works = true;
    await app.call("providers.test", { id: "ollama" });
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(review).not.toHaveAttribute("aria-disabled", "true");
  } finally {
    await app.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

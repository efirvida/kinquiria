import { copyFileSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import {
  type AgentScript,
  APP_ROUTE,
  type LibraryApp,
  openApp,
  rendererDir,
  test,
  type Watch,
  watch,
} from "./library-app.ts";

const REFS = `${root}packages/workbench-server/src/fixtures/refs.bib`;
const FAKE_KEY = "not-a-real-key-0000";
/** Names of internal agents and postures never reach the screen. */
const FORBIDDEN = /gentle|\bpi\b|subagent|posture|scout|worker|verifier|critic|judge|writer/i;

const script: AgentScript = { version: 1, steps: [] };

/** The `.bib` the server fixtures already have, copied into the project the way a person would. */
function seed(app: LibraryApp): void {
  copyFileSync(REFS, join(app.fixture.projectDir, "refs.bib"));
}

const modes = (page: Page) => page.getByRole("tablist", { name: "How to search" });
const mode = (page: Page, name: RegExp) => modes(page).getByRole("tab", { name });
const query = (page: Page) => page.getByRole("textbox", { name: "Query" });
const summary = (page: Page) => page.getByRole("status", { name: "Summary" });

async function openMode(page: Page, name: RegExp): Promise<void> {
  await mode(page, name).click();
  await expect(mode(page, name)).toHaveAttribute("aria-selected", "true");
}

async function build(page: Page, text: string): Promise<void> {
  await openMode(page, /^Build the query/);
  await query(page).fill(text);
}

/** The checks every Discover screen must pass, in both themes. */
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

test("the manual builder with a parse error passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover");
  await build(page, 'mesh AND "unterminated');
  await expect(page.getByText(/Syntax error at position 10/)).toBeVisible();
  await checkScreen(page, seen, info, "discover-build-error");
});

test("the offline search result passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover");
  await build(page, "mesh AND wave");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Offline: no network grant")).toBeVisible();
  await checkScreen(page, seen, info, "discover-offline");
});

test("the import report passes every check", async ({ page, app }, info) => {
  seed(app);
  const seen = await watch(page, app.origin);
  await openApp(page, app, "#/discover");
  await openMode(page, /^From sources/);
  await page.getByRole("textbox", { name: "File" }).fill("refs.bib");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("region", { name: "Import report" })).toBeVisible();
  await checkScreen(page, seen, info, "discover-import");
});

test("the renderer CSS, with the Discover styles, holds the static colours and tokens rules", async ({
  page,
  app,
}) => {
  await openApp(page, app, "#/discover");
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
  let built = "";
  for (const href of hrefs) {
    const css = await (await page.context().request.get(href)).text();
    expect(checkCss(css, new Set()), `built ${href}`).toEqual([]);
    built += css;
  }
  expect(built, "the mockup's Discover rules are part of the built CSS").toContain(".modes");
  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), defined), file).toEqual([]);
  }
  expect(rendererDir).toContain("dist/renderer");
});

test("Discover is its own section of the Library side panel and the Library stays current", async ({
  page,
  app,
}) => {
  await openApp(page, app, "#/discover");
  const link = page
    .getByRole("complementary", { name: "Library side panel" })
    .getByRole("navigation", { name: "Discover" })
    .getByRole("link", { name: "Search literature" });
  await expect(link).toHaveAttribute("href", "#/discover");
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Library" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("main", { name: "Discover" })).toBeVisible();
  await page.goto(`${app.origin}/index.html#/library`);
  await expect(page.getByRole("main", { name: "Library" })).toBeVisible();
  await link.click();
  await expect(page.getByRole("main", { name: "Discover" })).toBeVisible();
});

test("the mode tabs move with the arrow keys and show one panel at a time", async ({
  page,
  app,
}) => {
  await openApp(page, app, "#/discover");
  await expect(modes(page).getByRole("tab")).toHaveCount(3);
  await expect(mode(page, /^Ask the agent/)).toHaveAttribute("aria-selected", "true");
  await mode(page, /^Ask the agent/).focus();
  await page.keyboard.press("ArrowRight");
  await expect(mode(page, /^From sources/)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(mode(page, /^Build the query/)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel", { name: /^Build the query/ })).toBeVisible();
  await expect(page.getByRole("tabpanel")).toHaveCount(2);
});

test.describe("Ask the agent", () => {
  test("is unavailable with no driver, says why, and links only to the Providers settings", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    const panel = page.getByRole("tabpanel", { name: /^Ask the agent/ });
    await expect(panel.getByRole("heading", { name: "Agent unavailable" })).toBeVisible();
    await expect(panel).toContainText("No agent is connected.");
    await expect(panel.getByRole("link")).toHaveCount(1);
    await expect(panel.getByRole("link")).toHaveAttribute("href", "#/settings/providers");
    await expect(page.getByText("Starts a session in the Agent view")).toHaveCount(0);
  });

  test.describe("with a scripted agent", () => {
    test.use({ agent: script });

    test("says it starts a session in the Agent view and links there", async ({ page, app }) => {
      await openApp(page, app, "#/discover");
      const panel = page.getByRole("tabpanel", { name: /^Ask the agent/ });
      await expect(panel.getByText("Starts a session in the Agent view")).toBeVisible();
      const link = panel.getByRole("link", { name: /Agent view/ });
      await expect(link).toHaveAttribute("href", "#/agent");
      await expect(panel.getByRole("heading", { name: "Agent unavailable" })).toHaveCount(0);
      await link.click();
      await expect(page.getByRole("complementary", { name: "Agent side panel" })).toBeVisible();
    });
  });
});

test.describe("Build the query", () => {
  test("parses while typing, shows the error with its position, and recovers", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/discover");
    await build(page, "mesh AND wave");
    const formatted = page.getByText("Query as each provider receives it");
    await expect(formatted).toBeVisible();
    await formatted.click();
    await expect(page.getByRole("list", { name: "Query per provider" })).toContainText(
      "(mesh AND wave)",
    );
    await expect(query(page)).not.toHaveAttribute("aria-invalid", "true");

    await query(page).fill('mesh AND "unterminated');
    await expect(page.getByText(/Syntax error at position 10: unterminated quote/)).toBeVisible();
    await expect(query(page)).toHaveAttribute("aria-invalid", "true");
    await expect(query(page)).toHaveAccessibleDescription(/position 10/);
    await expect(page.getByRole("button", { name: "Search", exact: true })).toBeDisabled();

    await query(page).fill("mesh AND wave");
    await expect(page.getByText(/Syntax error/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Search", exact: true })).toBeEnabled();
  });

  test("names a provider that cannot express the query instead of approximating it", async ({
    page,
    app,
  }) => {
    await openApp(page, app, "#/discover");
    await build(page, "mesh OR wave");
    await page.getByText("Query as each provider receives it").click();
    const list = page.getByRole("list", { name: "Query per provider" });
    await expect(list).toContainText("(mesh OR wave)");
    await expect(list.getByText(/cannot express/i).first()).toBeVisible();
  });

  test("shows each provider's key state as an icon and words, and never a key", async ({
    page,
    app,
  }) => {
    writeFileSync(app.credentialsPath, JSON.stringify({ IEEE_XPLORE_API_KEY: FAKE_KEY }), {
      mode: 0o600,
    });
    await openApp(page, app, "#/discover");
    await openMode(page, /^Build the query/);
    const providers = page.getByRole("group", { name: "Providers" });
    const { providers: known } = (await app.call("discover.providers", {})) as {
      providers: { keyState: string }[];
    };
    const count = (state: string) => known.filter((each) => each.keyState === state).length;
    expect(count("set"), "the credentials file sets at least one key").toBeGreaterThan(0);
    await expect(providers.getByText("No key needed")).toHaveCount(count("not_needed"));
    await expect(providers.getByText("Key set")).toHaveCount(count("set"));
    await expect(providers.getByText("Key missing")).toHaveCount(count("missing"));
    // The words sit next to an icon, not in a colour.
    for (const tag of await providers.locator(".tag").all()) {
      await expect(tag.locator("svg")).toHaveCount(1);
    }
    expect(await page.content()).not.toContain(FAKE_KEY);
    expect(await page.evaluate(() => document.body.innerText)).not.toContain(FAKE_KEY);
  });

  test("offline, the result says so and lists each provider's status; nothing leaves the loopback server", async ({
    page,
    app,
  }) => {
    const seen = await watch(page, app.origin);
    await openApp(page, app, "#/discover");
    await build(page, "mesh AND wave");
    await expect(summary(page)).toContainText("Not searched yet");
    await page.getByRole("button", { name: "Search", exact: true }).click();

    const results = page.getByRole("region", { name: "Search results" });
    await expect(results.getByText("Offline: no network grant")).toBeVisible();
    const statuses = results.getByRole("list", { name: "Provider status" });
    await expect(statuses.getByRole("listitem")).toHaveCount(8);
    await expect(statuses.getByText("Offline", { exact: true })).toHaveCount(5);
    await expect(statuses.getByText("Inactive: no key", { exact: true })).toHaveCount(3);
    // It is not an empty list that looks like "no results".
    await expect(results.getByText(/no results/i)).toHaveCount(0);
    await expect(results.getByRole("table")).toHaveCount(0);
    await expect(summary(page)).toContainText("0 found");
    await expect(summary(page)).toContainText("0 of 8 providers answered");
    expect(seen.forbidden, "requests outside the loopback server").toEqual([]);
    expect(seen.failed, "failed requests").toEqual([]);
  });

  test("the summary line stays on one line, idle and after a search", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    await build(page, "mesh AND wave");
    const height = async () => (await summary(page).boundingBox())?.height ?? Number.NaN;
    expect(await height()).toBeLessThan(30);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(summary(page)).toContainText("0 found");
    expect(await height()).toBeLessThan(30);
  });

  test("a provider can be left out of the search", async ({ page, app }) => {
    await openApp(page, app, "#/discover");
    await build(page, "mesh");
    await page.getByRole("group", { name: "Providers" }).getByRole("checkbox").first().uncheck();
    await expect(summary(page)).toContainText("7 of 8 providers selected");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      page.getByRole("list", { name: "Provider status" }).getByRole("listitem"),
    ).toHaveCount(7);
  });
});

test.describe("From sources", () => {
  const path = (page: Page) => page.getByRole("textbox", { name: "File" });
  const importButton = (page: Page) => page.getByRole("button", { name: "Import", exact: true });
  const report = (page: Page) => page.getByRole("region", { name: "Import report" });
  const open = async (page: Page, app: LibraryApp) => {
    seed(app);
    await openApp(page, app, "#/discover");
    await openMode(page, /^From sources/);
  };

  test("an import reports counts and entries, and the new sources appear in the Library", async ({
    page,
    app,
  }) => {
    await open(page, app);
    await expect(importButton(page)).toBeDisabled();
    await path(page).fill("refs.bib");
    await importButton(page).click();

    await expect(report(page)).toBeVisible();
    await expect(report(page).locator("summary")).toHaveText([
      /^2 admitted$/,
      /^1 matched existing$/,
      /^1 degraded: metadata only$/,
      /^1 in conflict$/,
    ]);
    await expect(summary(page)).toContainText("2 of 4 admitted");
    await expect(summary(page)).toContainText("1 of 3 degraded");
    const admitted = report(page).locator("details").first();
    await admitted.locator("summary").click();
    await expect(admitted.getByRole("listitem")).toHaveCount(2);
    await expect(admitted).toContainText("Wave propagation on adaptive grids");
    await expect(report(page).getByText("no-identifier-match")).toBeHidden();
    await report(page).locator("details").last().locator("summary").click();
    await expect(report(page).getByText("no-identifier-match")).toBeVisible();

    await report(page).getByRole("link", { name: /Library/ }).click();
    await expect(page.getByRole("main", { name: "Library" })).toBeVisible();
    await expect(
      page.getByRole("grid").getByText("Wave propagation on adaptive grids"),
    ).toBeVisible();
    await expect(page.getByRole("grid").getByText("Mesh quality metrics revisited")).toBeVisible();
  });

  test("offers writable libraries only", async ({ page, app }) => {
    await open(page, app);
    const options = page.getByRole("combobox", { name: "Destination library" }).getByRole("option");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toHaveText("Thesis");
    await expect(page.getByText("Read-only and missing libraries are not offered.")).toBeVisible();
    // The server agrees: the read-only library refuses the same import.
    await expect(
      app.call("library.importFile", { path: "refs.bib", libraryId: "lab-shared" }),
    ).rejects.toThrow(/read.only/i);
  });

  test("a file the server refuses shows its message and no report", async ({ page, app }) => {
    await open(page, app);
    await path(page).fill("missing.bib");
    await importButton(page).click();
    await expect(page.getByRole("alert")).toContainText(/not found|missing/i);
    await expect(report(page)).toHaveCount(0);
  });

  test("expansion by citations is stated as needing a network grant, in visible text", async ({
    page,
    app,
  }) => {
    await open(page, app);
    await expect(page.getByText("Expand by citations — needs a network grant")).toBeVisible();
    await expect(page.getByRole("button", { name: /expand/i })).toHaveCount(0);
  });

  test("Choose file… is offered in Electron only", async ({ page, app }) => {
    await open(page, app);
    await expect(page.getByRole("button", { name: "Choose file…" })).toHaveCount(0);
  });
});

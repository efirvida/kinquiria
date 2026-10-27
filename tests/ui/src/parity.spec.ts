import "./startup-parity.ts";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { root } from "./fixtures.ts";
import { openApp, test, watch } from "./library-app.ts";
import { applyAllowlist, compare, inventory, validateAllowlist, type Difference, type HonestUnavailable } from "./parity-lib.ts";
import { guardNetwork } from "./network.ts";
import { startServer } from "./server.ts";

/**
 * The mockups draw a few icons with two geometries under one name (for example `i-download`). The
 * app has one drawing per name, so every geometry any mockup uses for a name must resolve to that name.
 */
function allMockupSymbols(): Record<string, string> {
  const ignored = new Set(["style", "class", "fill", "stroke", "stroke-width", "data-parity-id"]);
  const known: Record<string, string> = {};
  const dir = join(root, "docs/design/mockups");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".html"))) {
    for (const symbol of readFileSync(join(dir, file), "utf8").matchAll(/<symbol id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)) {
      const shapes = [...symbol[2]!.matchAll(/<(path|rect|circle|ellipse|line|polyline|polygon)\b([^>]*?)\/?>/g)].map((shape) => {
        const attributes = [...shape[2]!.matchAll(/([\w-]+)="([^"]*)"/g)]
          .filter((attribute) => !ignored.has(attribute[1]!))
          .map((attribute) => `${attribute[1]}=${attribute[2]}`)
          .sort();
        return `${shape[1]}:${attributes.join(";")}`;
      });
      known[shapes.join("|")] ??= symbol[1]!;
    }
  }
  return known;
}

/** The only screen map. not-built entries are reported, never silently skipped tests. */
const screens = [
  { screen: "library", mockup: "library.html", route: "#/library" },
  { screen: "library manager", mockup: "library-manager.html", route: "#/library/manage" },
  { screen: "folder import", mockup: "folder-import.html", route: "#/library/import" },
  { screen: "files", mockup: "files.html", route: "#/files" },
  { screen: "agent", mockup: "agent.html", route: "#/agent" },
  { screen: "discover", mockup: "discover.html", route: "#/discover" },
  { screen: "manuscript", mockup: "manuscript.html", route: "#/manuscript" },
  { screen: "map", mockup: "map.html", route: "#/map" },
  { screen: "notebook", mockup: "notebook.html", route: "#/notebook" },
  ...["models", "providers", "sources", "tools", "notifications"].map((name) => ({ screen: `Settings ${name}`, mockup: `settings-${name}.html`, route: `#/settings/${name}` })),
  ...["library-chart", "ledger", "environments", "reader", "taxonomy", "keywords", "keyword-map", "keyword-review", "notifications", "manuscript-comment"].map((name) => ({ screen: name, mockup: `${name}.html`, status: "not-built" as const })),
];
const output = join(root, "tests/ui/test-results");
interface Result { screen: string; theme: string; status: string; missing: number; extra: number; unavailable: number; honestUnavailable: HonestUnavailable[]; differences: Difference[]; error?: string }

function report(): void {
  mkdirSync(output, { recursive: true });
  const results: Result[] = readdirSync(output, { recursive: true }).filter((file) => String(file).endsWith("parity-result.json")).map((file) => JSON.parse(readFileSync(join(output, String(file)), "utf8")));
  for (const pair of screens) if ("status" in pair) results.push({ screen: pair.screen, theme: "both", status: pair.status, missing: 0, extra: 0, unavailable: 0, honestUnavailable: [], differences: [] });
  results.sort((a, b) => a.screen.localeCompare(b.screen) || a.theme.localeCompare(b.theme));
  const lines = ["# Mockup structural parity", "", "Unbuilt screens are informational; built screens with drift fail normally. Counts include state, icon and ordering differences. This is not visual parity evidence.", "", "| Screen | Theme | Status | Missing | Extra | Unavailable (honest) |", "| --- | --- | --- | ---: | ---: | ---: |", ...results.map((r) => `| ${r.screen} | ${r.theme} | ${r.status} | ${r.missing} | ${r.extra} | ${r.unavailable} |`)];
  for (const result of results) {
    lines.push("", `## ${result.screen} (${result.theme})`, "", "| Kind | Item |", "| --- | --- |");
    for (const diff of result.differences) lines.push(`| ${diff.kind} | ${diff.item.replaceAll("|", "\\|").replaceAll("\n", " ")} |`);
    lines.push("", `### unavailable (honest) — ${result.unavailable}`, "", "| Item | Reason |", "| --- | --- |");
    for (const entry of result.honestUnavailable) lines.push(`| ${entry.item.replaceAll("|", "\\|").replaceAll("\n", " ")} | ${entry.reason.replaceAll("|", "\\|").replaceAll("\n", " ")} |`);
    if (result.error) lines.push("", `Error: ${result.error}`);
  }
  writeFileSync(join(output, "parity-report.json"), `${JSON.stringify({ screens: results }, null, 2)}\n`);
  writeFileSync(join(output, "parity-report.md"), `${lines.join("\n")}\n`);
  console.table(results.map(({ screen, theme, status, missing, extra, unavailable }) => ({ screen, theme, status, missing, extra, unavailable })));
}

test.afterAll(() => report());
// Reuse the existing offline scripted driver so Agent is compared as an open
// session, not an unrelated no-provider empty state.
test.use({ agent: JSON.parse(readFileSync(join(root, "packages/workbench-server/src/fixtures/agent-demo.json"), "utf8")) });

for (const pair of screens) {
  if (!("route" in pair)) continue;
  test(`parity ${pair.screen}`, async ({ page, app, browser }, info) => {
    const result: Result = { screen: pair.screen, theme: info.project.name, status: "error", missing: 0, extra: 0, unavailable: 0, honestUnavailable: [], differences: [] };
    const server = await startServer();
    const context = await browser.newContext({ colorScheme: info.project.name === "dark" ? "dark" : "light", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    try {
      const allowlist = validateAllowlist(JSON.parse(readFileSync(join(root, "tests/ui/parity-allowlist.json"), "utf8")));
      expect(allowlist.filter((entry) => !screens.some((s) => s.screen === entry.screen && "route" in s)), "allowances for unknown or unbuilt screens are stale").toEqual([]);
      const blocked: string[] = [];
      await guardNetwork(context, server.origin, blocked);
      const mockup = await context.newPage();
      await mockup.goto(`${server.origin}/mockups/${pair.mockup}?theme=${info.project.name}`, { waitUntil: "networkidle" });
      await mockup.evaluate(() => document.fonts.ready);
      const seen = await watch(page, app.origin);
      await page.addInitScript((theme) => { localStorage.setItem("gs-theme", theme); }, info.project.name);
      await page.emulateMedia({ colorScheme: info.project.name === "dark" ? "dark" : "light" });
      await openApp(page, app, pair.route);
      await page.evaluate((theme) => document.documentElement.setAttribute("data-theme", theme), info.project.name);
      if (pair.screen === "library") {
        const grid = page.getByRole("grid", { name: /^References in/ });
        await expect(grid.getByRole("row")).toHaveCount(19);
        await grid.getByRole("row").nth(1).click();
        await expect(page.getByRole("region", { name: "Selected reference" }).getByRole("heading", { level: 2 })).toBeVisible();
      } else if (pair.screen === "folder import") {
        await page.getByRole("textbox", { name: "Folder", exact: true }).fill("papers");
        await page.getByRole("button", { name: "Start import", exact: true }).click();
        await expect(page.getByRole("table", { name: "One row per file" })).toBeVisible();
      } else if (pair.screen === "files") {
        const tree = page.getByRole("tree", { name: "Project files" });
        await tree.getByRole("treeitem", { name: /^data\// }).click();
        await tree.getByRole("treeitem", { name: /^coupons\.csv/ }).click();
        await expect(page.getByRole("heading", { name: /coupons\.csv/ })).toBeVisible();
      } else if (pair.screen === "manuscript") {
        await expect(page.getByRole("textbox", { name: "LaTeX source of main.tex" })).toBeVisible();
      } else if (pair.screen === "map") {
        await expect(page.locator(".react-flow__node")).toHaveCount(4);
      } else if (pair.screen === "notebook") {
        await expect(page.locator(".cell").first()).toBeVisible();
      } else if (pair.screen.startsWith("Settings")) {
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        // The mockup shows the Scopus key box open: that is a state, reached by pressing "Set key…".
        // The mockup shows the results of a search: a state, reached by searching.
        if (pair.screen === "Settings providers") {
          await page.getByRole("searchbox", { name: "Search the plugin registry" }).fill("pi-");
          await page.getByRole("button", { name: "Search", exact: true }).click();
          await expect(page.getByRole("list", { name: "Search results" })).toBeVisible();
        }
        if (pair.screen === "Settings sources")
          await page.getByRole("row", { name: /Scopus/ }).getByRole("button", { name: "Set key…" }).click();
      } else if (pair.screen === "library manager") {
        await expect(page.getByRole("heading", { name: "Registered libraries" })).toBeVisible();
      } else if (pair.screen === "discover") {
        await expect(page.getByRole("tab", { name: /Ask the agent/ })).toBeVisible();
      } else if (pair.screen === "agent") {
        await page.getByRole("button", { name: "New session", exact: true }).click();
        await page.getByRole("menuitem", { name: "Code session", exact: true }).click();
        await expect(page.getByRole("textbox", { name: "Message the agent", exact: true })).toBeVisible();
      }
      await page.evaluate(() => document.fonts.ready);
      const infoResult = await app.call("app.info", {}) as { projectName: string };
      const mock = await inventory(mockup, infoResult.projectName);
      const actual = await inventory(page, infoResult.projectName, { ...allMockupSymbols(), ...mock.symbols });
      const differences = compare(mock.items, actual.items, result.honestUnavailable);
      result.unavailable = result.honestUnavailable.length;
      const checked = applyAllowlist(pair.screen, differences, allowlist);
      result.differences = checked.remaining;
      result.missing = checked.remaining.filter((d) => d.kind === "missing").length;
      result.extra = checked.remaining.filter((d) => d.kind === "extra").length;
      result.status = result.missing + result.extra ? "drift" : "match";
      await info.attach("parity-inventory", { body: JSON.stringify({ mock: mock.items, app: actual.items, differences, honestUnavailable: result.honestUnavailable, stale: checked.stale }, null, 2), contentType: "application/json" });
      expect.soft(checked.stale, "stale parity allowances").toEqual([]);
      expect.soft(blocked, "mockup remote requests").toEqual([]);
      expect.soft(seen.forbidden, "app remote requests").toEqual([]);
      expect(checked.remaining.map((d) => `${d.kind}: ${d.item}`), `Structural drift: ${pair.screen} (${info.project.name})`).toEqual([]);
    } catch (error) {
      if (result.status === "error") result.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      mkdirSync(info.outputDir, { recursive: true });
      writeFileSync(info.outputPath("parity-result.json"), JSON.stringify(result));
      await context.close();
      await server.close();
    }
  });
}

// Mutations affect only disposable browser DOMs: no mockup, app source or baseline
// is ever rewritten. A zero-diff comparison must become a real missing/extra item.
test("parity detector mutations and data boundaries", async ({ page }) => {
  await page.setContent('<header><button aria-label="Keep">Keep</button><button aria-label="Remove">Remove</button></header><main aria-label="Workspace"><h1>Records 24</h1><table><thead><tr><th scope="col">Title</th></tr></thead><tbody><tr><td><button>Demo A</button></td></tr></tbody></table><ul aria-label="Records"><li><button>Demo B</button></li></ul></main>');
  const baseline = (await inventory(page, "Fixture")).items;
  expect(compare(baseline, baseline)).toEqual([]);
  expect(baseline.some((i) => i.role === "columnheader" && i.name === "Title")).toBe(true);
  expect(baseline.some((i) => i.name.startsWith("Demo"))).toBe(false);
  expect(baseline.some((i) => i.role === "list")).toBe(true);
  await page.setContent('<main aria-label="Settings"><ul aria-label="Package sources"><li><button role="switch" aria-checked="true">Use PyPI</button></li></ul><table aria-label="Tools and packages"><tbody><tr><td><button>Install TeX</button></td></tr></tbody></table></main>');
  const settings = (await inventory(page, "Fixture")).items;
  expect(settings.some((i) => i.name === "Use PyPI")).toBe(true);
  expect(settings.some((i) => i.name === "Install TeX")).toBe(true);
  await page.setContent('<header><button aria-label="Keep">Keep</button><button aria-label="Remove">Remove</button></header><main aria-label="Workspace"><h1>Records 24</h1><table><thead><tr><th scope="col">Title</th></tr></thead><tbody><tr><td><button>Different demo</button></td></tr></tbody></table><ul aria-label="Records"><li><button>Different demo</button></li></ul></main>');
  expect(compare(baseline, (await inventory(page, "Fixture")).items)).toEqual([]);
  await page.evaluate(() => { const button = document.createElement("button"); button.textContent = "Fake parity probe"; document.querySelector("header")!.append(button); });
  const mutated = (await inventory(page, "Fixture")).items;
  expect(compare(mutated, baseline)).toContainEqual(expect.objectContaining({ kind: "missing", item: expect.stringContaining('button "Fake parity probe"') }));
  expect(compare(baseline, mutated)).toContainEqual(expect.objectContaining({ kind: "extra", item: expect.stringContaining('button "Fake parity probe"') }));
  await page.getByRole("button", { name: "Remove", exact: true }).evaluate((el) => el.remove());
  expect(compare(baseline, (await inventory(page, "Fixture")).items)).toContainEqual(expect.objectContaining({ kind: "missing", item: expect.stringContaining('button "Remove"') }));
  expect(() => validateAllowlist([{ screen: "library", kind: "extra", item: "probe", adr: "", reason: "probe" }])).toThrow();
  expect(() => validateAllowlist([{ screen: "library", kind: "extra", item: "probe", adr: "docs/decisions/0013-desktop-workbench.md#nonexistent-heading", reason: "probe" }])).toThrow();
  expect(() => validateAllowlist([{ screen: "library", kind: "extra", item: "probe", adr: "docs/decisions/9999-no-such-decision.md#context", reason: "probe" }])).toThrow();
  const entry = { screen: "library", kind: "extra" as const, item: "probe", adr: "docs/decisions/0013-desktop-workbench.md#decision-18", reason: "Test only" };
  expect(validateAllowlist([entry])).toEqual([entry]);
  expect(applyAllowlist("library", [], [entry]).stale).toEqual([entry]);
  expect(applyAllowlist("library", [{ kind: "extra", item: "probe" }], [entry]).remaining).toEqual([]);
});

test("parity detector treats a count or version badge on an unavailable row as data", async ({ page }) => {
  await page.setContent('<nav aria-label="Vocabulary"><a href="#">Keywords 318</a><a href="#">Taxonomy v3</a></nav>');
  const mock = (await inventory(page, "Fixture")).items;
  await page.setContent('<nav aria-label="Vocabulary"><a href="#" aria-disabled="true" title="Keywords: not yet available">Keywords</a><a href="#" aria-disabled="true" title="Taxonomy: not yet available">Taxonomy</a></nav>');
  const unavailable: { item: string; reason: string }[] = [];
  expect(compare(mock, (await inventory(page, "Fixture")).items, unavailable)).toEqual([]);
  expect(unavailable).toHaveLength(2);
  // An enabled row that lost its badge, or a renamed one, is still a difference.
  await page.setContent('<nav aria-label="Vocabulary"><a href="#">Keywords</a><a href="#">Taxonomy</a></nav>');
  expect(compare(mock, (await inventory(page, "Fixture")).items)).not.toEqual([]);
  await page.setContent('<nav aria-label="Vocabulary"><a href="#" aria-disabled="true" title="Not yet available">Keyword map</a><a href="#" aria-disabled="true" title="Not yet available">Taxonomy</a></nav>');
  expect(compare(mock, (await inventory(page, "Fixture")).items)).not.toEqual([]);
});

test("parity detector honest unavailable controls", async ({ page }) => {
  await page.setContent('<main aria-label="Settings"><button>Send a test notification</button></main>');
  const mock = (await inventory(page, "Fixture")).items;
  for (const markup of [
    '<button aria-disabled="true" title="Not yet available: notification service is missing">Send a test notification</button>',
    '<button disabled aria-describedby="reason">Send a test notification</button><p id="reason">Not available: notification service is missing</p>',
    '<button disabled aria-description="Not yet available: notification service is missing">Send a test notification</button>',
  ]) {
    await page.setContent(`<main aria-label="Settings">${markup}</main>`);
    const unavailable: { item: string; reason: string }[] = [];
    expect(compare(mock, (await inventory(page, "Fixture")).items, unavailable)).toEqual([]);
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0]).toEqual({
      item: expect.stringContaining('button "Send a test notification"'),
      reason: expect.stringMatching(/not (yet )?available/i),
    });
  }
  for (const markup of [
    '<button aria-disabled="true">Send a test notification</button>',
    '<button disabled title="Waiting for service">Send a test notification</button>',
    '<button aria-disabled="true" title="Not yet available">Renamed notification</button>',
    '<button role="link" aria-disabled="true" title="Not yet available">Send a test notification</button>',
    '<button disabled title="Not yet available"><svg><circle cx="5" cy="5" r="2"/></svg>Send a test notification</button>',
    '<button disabled aria-expanded="true" title="Not yet available">Send a test notification</button>',
  ]) {
    await page.setContent(`<main aria-label="Settings">${markup}</main>`);
    const unavailable: { item: string; reason: string }[] = [];
    const differences = compare(mock, (await inventory(page, "Fixture")).items, unavailable);
    expect(differences.map((d) => d.kind)).toEqual(["missing", "extra"]);
    expect(unavailable).toEqual([]);
  }
  // The exception must not erase ordering drift among otherwise matching controls.
  await page.setContent('<main><button>First</button><button>Second</button></main>');
  const ordered = (await inventory(page, "Fixture")).items;
  await page.setContent('<main><button>Second</button><button disabled title="Not available">First</button></main>');
  const unavailable: { item: string; reason: string }[] = [];
  expect(compare(ordered, (await inventory(page, "Fixture")).items, unavailable).map((d) => d.item)).toEqual([
    expect.stringContaining("ordering in"), expect.stringContaining("ordering in"),
  ]);
  expect(unavailable).toHaveLength(1);
});

test("parity detector on real mockup and app DOM mutations", async ({ page, app, browser }, info) => {
  const server = await startServer();
  const context = await browser.newContext();
  try {
    const blocked: string[] = [];
    await guardNetwork(context, server.origin, blocked);
    const mockup = await context.newPage();
    await mockup.goto(`${server.origin}/mockups/library.html?theme=${info.project.name}`, { waitUntil: "networkidle" });
    const original = (await inventory(mockup, "Fixture")).items;
    await mockup.evaluate(() => {
      const probe = document.createElement("button");
      probe.id = "parity-mutation-probe";
      probe.textContent = "Fake parity probe";
      document.querySelector("header")!.append(probe);
    });
    const changed = (await inventory(mockup, "Fixture")).items;
    const missing = compare(changed, original);
    expect(missing).toContainEqual(expect.objectContaining({ kind: "missing", item: expect.stringContaining('button "Fake parity probe"') }));
    expect(() => expect(missing).toEqual([])).toThrow();
    await mockup.locator("#parity-mutation-probe").evaluate((el) => el.remove());
    expect(compare(original, (await inventory(mockup, "Fixture")).items)).toEqual([]);
    await watch(page, app.origin);
    await openApp(page, app);
    const before = (await inventory(page, "Fixture")).items;
    // Hide and restore an actual app control, without editing the other worker's UI.
    const button = page.locator("header button").first();
    const previous = await button.getAttribute("style");
    try {
      await button.evaluate((el) => { el.style.display = "none"; });
      const removed = compare(before, (await inventory(page, "Fixture")).items);
      expect(removed.some((d) => d.kind === "missing" && d.item.startsWith("button "))).toBe(true);
      expect(() => expect(removed).toEqual([])).toThrow();
    } finally {
      await button.evaluate((el, style) => { if (style === null) el.removeAttribute("style"); else el.setAttribute("style", style); }, previous);
    }
    expect(compare(before, (await inventory(page, "Fixture")).items)).toEqual([]);
    expect(blocked).toEqual([]);
  } finally {
    await context.close();
    await server.close();
  }
});

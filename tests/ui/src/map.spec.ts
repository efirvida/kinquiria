import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { createFixtureProject, layoutRelative } from "@kinquiria/workbench-server";
import {
  _electron as electron,
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import { APP_ROUTE, type LibraryApp, openApp, test, type Watch, watch } from "./library-app.ts";

const MAP = "maps/fatigue.canvas";

interface DiskCanvas {
  nodes: Record<string, unknown>[];
  edges: Record<string, unknown>[];
  [extra: string]: unknown;
}

const disk = (app: LibraryApp, path = MAP): DiskCanvas =>
  JSON.parse(readFileSync(join(app.fixture.projectDir, path), "utf8")) as DiskCanvas;
const writeDisk = (app: LibraryApp, canvas: object, path = MAP) =>
  writeFileSync(join(app.fixture.projectDir, path), `${JSON.stringify(canvas, null, "\t")}\n`);
const nodeOf = (canvas: DiskCanvas, id: string) => canvas.nodes.find((node) => node.id === id);

/** Keys no part of the app knows, at the top level, on a node and on an edge: the file outlives the app. */
function withUnknownKeys(app: LibraryApp) {
  const canvas = disk(app);
  canvas["x-app"] = { theme: "keep", n: [1, 2] };
  const node = nodeOf(canvas, "claimText");
  if (node) node["x-tag"] = ["a", { b: 1 }];
  const edge = canvas.edges.find((candidate) => candidate.id === "e2");
  if (edge) edge["x-weight"] = 3;
  writeDisk(app, canvas);
  return canvas;
}

const canvasOf = (page: Page) => page.locator(".map-canvas");
const flowNode = (page: Page, id: string): Locator => page.locator(`.react-flow__node[data-id="${id}"]`);
/** The mockup has no Save button: a person saves with Ctrl+S (⌘S on a Mac). */
const saveWithKeys = (page: Page) => page.keyboard.press("ControlOrMeta+s");
const unsaved = (page: Page) => page.getByRole("img", { name: "Unsaved changes" });

async function openMap(page: Page, app: LibraryApp) {
  await openApp(page, app, "#/map");
  await expect(flowNode(page, "claimText")).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
}

/** The checks every Map screen must pass, in both themes. */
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
    const refs = await page.evaluate(() => {
      const urls = [
        ...document.querySelectorAll<HTMLAnchorElement>("a[href]"),
        ...document.querySelectorAll<HTMLLinkElement>("link[href]"),
      ].map((e) => e.getAttribute("href") ?? "");
      const sources = [...document.querySelectorAll<HTMLElement>("script[src], img[src]")]
        .map((e) => e.getAttribute("src") ?? "")
        .filter((src) => !src.startsWith("data:"));
      return [...urls, ...sources];
    });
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
    expect.soft(text).not.toMatch(/gentle|\bpi\b|subagent|posture/i);
  });
  expect.soft(seen.forbidden, "requests outside the static server").toEqual([]);
  expect.soft(seen.failed, "failed requests").toEqual([]);
  expect.soft(seen.errors, "console and uncaught errors").toEqual([]);
}

test("map chrome follows the split canvas and notes design", async ({ page, app }) => {
  await openMap(page, app);
  await expect(page.locator(".workbench")).toHaveClass(/no-dock/);
  await expect(page.getByRole("complementary", { name: "Dock", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tree", { name: "Maps", exact: true }).getByRole("treeitem", { selected: true })).toHaveText("fatigue");
  await expect(page.getByRole("tablist", { name: "Open maps" })).toBeVisible();
  // A note opens from the Notes tree into the right pane, in reading mode; "All notes" is a view that is not built, and is drawn unavailable.
  await page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: /reading-okonkwo/ }).click();
  await expect(page.getByRole("tablist", { name: "Open notes" }).getByRole("tab", { name: /^reading-okonkwo\.md/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Reading notes: Okonkwo 2019" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reading", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Editing", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: /^Backlinks/ })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("tree", { name: "All project notes" }).getByRole("treeitem", { name: /All notes/ })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("img", { name: "Close reading-okonkwo.md" }).click();
  await expect(page.getByRole("tab", { name: /^reading-okonkwo\.md/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Add reference from the library" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Add claim from the ledger" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Hide minimap" })).toBeVisible();
  await page.getByRole("button", { name: "Hide minimap" }).click();
  await expect(page.getByRole("button", { name: "Show minimap" })).toBeVisible();
  await expect(page.getByRole("button", { name: /JSON Canvas ·/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^1 maps · \d+ notes$/ })).toBeVisible();
});

test("context menus copy and paste, group, label and reverse without writing before Save", async ({ page, app }) => {
  await openMap(page, app);
  const before = disk(app);
  await flowNode(page, "claimText").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Change kind", exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("menuitem", { name: "Copy", exact: true }).click();
  await page.locator(".react-flow__pane").click({ button: "right", position: { x: 20, y: 740 } });
  await page.getByRole("menuitem", { name: "Paste", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await flowNode(page, "claimText").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Group", exact: true }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(6);
  const edge = page.locator('.react-flow__edge[data-id="e2"]');
  await edge.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Label…", exact: true }).click();
  const label = page.getByRole("textbox", { name: "Connection label" });
  await label.fill("supports");
  await label.press("Enter");
  await expect(edge).toHaveAttribute("aria-label", /supports$/);
  await edge.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reverse", exact: true }).click();
  await expect(edge).toHaveAttribute("aria-label", new RegExp(`^Connection from ${layoutRelative("notes", "test-plan-b3").replace(/[.\/]/g, "\\$&")}`));
  expect(disk(app)).toEqual(before);
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  const after = disk(app);
  expect(after.nodes).toHaveLength(6);
  expect(after.edges.find((item) => item.id === "e2")).toMatchObject({ fromNode: "gone", toNode: "claimText", label: "supports" });
});

test("canvas shortcuts place a group, connect two nodes and cancel a tool", async ({ page, app }) => {
  await openMap(page, app);
  const before = disk(app);
  await canvasOf(page).focus();
  await page.keyboard.press("n");
  await expect(page.getByRole("button", { name: "Add text note", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(disk(app)).toEqual(before);
  await page.getByRole("button", { name: "Add group", exact: true }).click();
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 740 } });
  await expect(page.locator(".react-flow__node-group")).toHaveCount(2);
  await canvasOf(page).focus();
  await page.keyboard.press("c");
  await flowNode(page, "gone").click();
  await flowNode(page, "claimText").click();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app).nodes.filter((node) => node.type === "group")).toHaveLength(2);
  expect(disk(app).edges.some((edge) => edge.fromNode === "gone" && edge.toNode === "claimText")).toBe(true);
});

test("a node resizes through its handles and saves its size", async ({ page, app }) => {
  await openMap(page, app);
  const before = nodeOf(disk(app), "gone");
  const node = flowNode(page, "gone");
  await node.click();
  const handle = node.locator(".react-flow__resize-control.bottom.right.handle");
  const box = await handle.boundingBox();
  if (!box) throw new Error("resize handle is not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 35, box.y + 25, { steps: 5 });
  await page.mouse.up();
  await expect(unsaved(page)).toBeVisible();
  expect(nodeOf(disk(app), "gone")).toEqual(before);
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  const after = nodeOf(disk(app), "gone");
  expect(after?.width as number).toBeGreaterThan(before?.width as number);
  expect(after?.height as number).toBeGreaterThan(before?.height as number);
  expect(after?.file).toEqual(before?.file);
});

test("unavailable actions do not edit and the context menu returns keyboard focus", async ({ page, app }) => {
  await openMap(page, app);
  const before = disk(app);
  const node = flowNode(page, "claimText");
  await node.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Edit", exact: true })).toBeFocused();
  await page.getByRole("menuitem", { name: "Change kind", exact: true }).click({ force: true });
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(node).toBeFocused();
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app)).toEqual(before);
});

test("the map passes every check", async ({ page, app }, info) => {
  const seen = await watch(page, app.origin);
  await openMap(page, app);
  await checkScreen(page, seen, info, "map-view");
});

test("our CSS holds the static colours and tokens rules; xyflow's own stylesheet is unchanged and every variable it reads is ours", async ({
  page,
  app,
}) => {
  const seen = await watch(page, app.origin);
  await openMap(page, app);
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
  const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] as string));
  defined.add("--total-scale-factor"); // set by pdf.js on the page container at run time, read by the reader chrome
  const vendorFile = `${root}packages/workbench-app/node_modules/@xyflow/react/dist/base.css`;
  const vendor = await readFile(vendorFile, "utf8");

  let ours = "";
  let vendored = 0;
  for (const href of hrefs) {
    const css = await (await page.context().request.get(href)).text();
    // The vendor's stylesheet is its own file, loaded with the map view and never edited: it keeps its
    // own colours, which are not ours to patch (ARCHITECTURE P11). Everything else is held to the rules.
    if (css.includes(vendor.trim())) {
      vendored++;
      continue;
    }
    expect(checkCss(css, defined), `built ${href}`).toEqual([]);
    ours += css;
  }
  expect(vendored, "xyflow's base.css is served, byte for byte").toBe(1);
  expect(ours, "the Map rules are part of our built CSS").toContain(".map-canvas");
  expect(ours, "xyflow's rules are not mixed into ours").not.toContain(".react-flow__renderer");

  const sources = (await readdir(`${root}packages/workbench-app/src/renderer`, { recursive: true }))
    .filter((file) => file.endsWith(".css"))
    .map((file) => `${root}packages/workbench-app/src/renderer/${file}`);
  for (const file of sources) {
    expect(checkCss(await readFile(file, "utf8"), defined), file).toEqual([]);
  }

  // Every --xy-* variable the vendor CSS reads first (not its own "-default" fallbacks) is set by us,
  // from tokens, so that xyflow's own colours never render.
  const read = new Set(
    [...vendor.matchAll(/var\(\s*(--xy-[\w-]+)/g)]
      .map((match) => match[1] as string)
      .filter((name) => !name.endsWith("-default")),
  );
  expect(read.size, "the vendor CSS reads --xy-* variables").toBeGreaterThan(20);
  const mine = await readFile(
    `${root}packages/workbench-app/src/renderer/styles/map.css`,
    "utf8",
  );
  const set = new Map(
    [...mine.matchAll(/(--xy-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1] as string, m[2] as string]),
  );
  expect([...read].filter((name) => !set.has(name)), "variables xyflow reads that we do not set").toEqual(
    [],
  );
  for (const [name, value] of set) {
    // A value is a token or a plain number or border shape built from tokens: never a literal colour.
    expect(checkCss(`.x{border:${value}}`, defined), name).toEqual([]);
  }

  // The strict CSP (style-src 'self') refuses an injected <style>; nothing may add one.
  expect(await page.locator("style").count(), "no <style> element on the page").toBe(0);
  expect(seen.errors, "console and uncaught errors (CSP violations are reported there)").toEqual(
    [],
  );
});

test("the nodes read as the file says: text with wikilinks, a note embed, a missing file, a group, labelled edges", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const claim = flowNode(page, "claimText");
  await expect(claim).toContainText("Mean life drops under block spectra.");
  // A resolved wikilink is a link; one the server could not check says so in words.
  await expect(claim.getByRole("link", { name: "thesis:S-0001" })).toBeVisible();
  await expect(claim.getByText("C-004")).toBeVisible();
  await expect(claim.getByText("unchecked", { exact: false })).toBeVisible();
  await expect(claim.locator(".wikilink.is-unchecked")).toHaveCount(1);

  const note = flowNode(page, "note1");
  await expect(note).toContainText("Reading notes: Okonkwo 2019");
  await expect(note).toContainText("Stiffness loss accelerated");
  await expect(note).toContainText("thesis:S-0001#p3");
  await expect(note.getByText("Open in reader — not yet available")).toBeVisible();

  const gone = flowNode(page, "gone");
  await expect(gone).toContainText(`Missing: ${layoutRelative("notes", "test-plan-b3.md")}`);
  await expect(gone.locator("svg.i").first()).toBeVisible();

  await expect(flowNode(page, "area")).toContainText("Block loading");
  await expect(canvasOf(page).getByText("needs a test")).toBeVisible();
  expect(await page.locator(".react-flow__edge").count()).toBe(3);
});

test("colour 4 is the series token and also says so in words", async ({ page, app }) => {
  await openMap(page, app);
  const claim = flowNode(page, "claimText");
  await expect(claim.getByText("Colour 4")).toBeVisible();
  const [actual, expected] = await Promise.all([
    claim.locator(".map-node").evaluate((element) => getComputedStyle(element).borderLeftColor),
    page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--series-4)";
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    }),
  ]);
  expect(actual).toBe(expected);
});

test("every node is focusable, in Tab order", async ({ page, app }) => {
  await openMap(page, app);
  const tabindexes = await page
    .locator(".react-flow__node")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("tabindex")));
  expect(tabindexes).toEqual(["0", "0", "0", "0"]);
  const labels = await page
    .locator(".react-flow__node")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  for (const label of labels) expect(label, "every node has a name").toBeTruthy();
  await flowNode(page, "area").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".react-flow__node:focus")).toHaveCount(1);
});

test("editing a text node and saving writes the file and keeps every unknown key", async ({
  page,
  app,
}) => {
  const before = withUnknownKeys(app);
  await openMap(page, app);
  await expect(unsaved(page)).toHaveCount(0);
  const claim = flowNode(page, "claimText");
  await claim.dblclick();
  const editor = claim.getByRole("textbox", { name: "Edit text" });
  await editor.fill("Mean life drops under block spectra, see [[ref:thesis:S-0001]].");
  await editor.press("Escape");
  await expect(unsaved(page)).toBeVisible();
  await expect(unsaved(page)).toBeVisible();
  expect(nodeOf(disk(app), "claimText")?.text, "nothing is written before Save").toBe(
    nodeOf(before, "claimText")?.text,
  );

  await page.keyboard.press("Control+s");
  await expect(unsaved(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);

  const after = disk(app);
  expect(nodeOf(after, "claimText")).toEqual({
    ...nodeOf(before, "claimText"),
    text: "Mean life drops under block spectra, see [[ref:thesis:S-0001]].",
  });
  expect(after["x-app"], "a top-level unknown key").toEqual({ theme: "keep", n: [1, 2] });
  expect(after.edges.find((edge) => edge.id === "e2")?.["x-weight"], "an edge's unknown key").toBe(3);
  expect(after.edges, "edges are otherwise untouched").toEqual(before.edges);
  expect(after.nodes.filter((node) => node.id !== "claimText")).toEqual(
    before.nodes.filter((node) => node.id !== "claimText"),
  );
});

test("moving a node by keyboard marks the map unsaved and saves whole numbers", async ({
  page,
  app,
}) => {
  const before = nodeOf(disk(app), "gone");
  await openMap(page, app);
  const gone = flowNode(page, "gone");
  await gone.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(unsaved(page)).toBeVisible();
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  const after = nodeOf(disk(app), "gone");
  expect(Number.isInteger(after?.x) && Number.isInteger(after?.y)).toBe(true);
  expect(after?.x as number).toBeGreaterThan(before?.x as number);
  expect(after?.y as number).toBeGreaterThan(before?.y as number);
  expect(after?.width).toBe(before?.width);
});

test("moving a node back to where it was clears the unsaved mark", async ({ page, app }) => {
  await openMap(page, app);
  const gone = flowNode(page, "gone");
  await gone.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(unsaved(page)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(unsaved(page)).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
});

test("adding a text node and connecting it to another by dragging adds a node and an edge", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  await page.getByRole("button", { name: "Add text note", exact: true }).click();
  await page.locator(".react-flow__pane").click({ position: { x: 20, y: 740 } });
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(unsaved(page)).toBeVisible();

  const ids = await page
    .locator(".react-flow__node")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-id") ?? ""));
  const added = ids.find((id) => !["area", "claimText", "note1", "gone"].includes(id)) ?? "";
  expect(added).not.toBe("");

  const from = page.locator(`.react-flow__handle[data-nodeid="${added}"][data-handleid="right"]`);
  const to = page.locator('.react-flow__handle[data-nodeid="gone"][data-handleid="left"]');
  const start = await from.boundingBox();
  const end = await to.boundingBox();
  if (!start || !end) throw new Error("handles are not on screen");
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);

  await page.keyboard.press("Control+s");
  await expect(unsaved(page)).toHaveCount(0);
  const after = disk(app);
  expect(after.nodes).toHaveLength(5);
  expect(after.edges).toHaveLength(4);
  const node = nodeOf(after, added);
  expect(node).toMatchObject({ type: "text", text: "" });
  expect(Number.isInteger(node?.x) && Number.isInteger(node?.y)).toBe(true);
  expect(after.edges.find((edge) => edge.fromNode === added)).toMatchObject({
    toNode: "gone",
    fromSide: "right",
    toSide: "left",
  });
});

test("Delete removes the selected node and the edges that touched it, and Save writes that", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const gone = flowNode(page, "gone");
  await gone.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(gone).toHaveCount(0);
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(unsaved(page)).toBeVisible();
  expect(disk(app).nodes, "nothing is written before Save").toHaveLength(4);

  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  const after = disk(app);
  expect(after.nodes.map((node) => node.id)).toEqual(["area", "claimText", "note1"]);
  expect(after.edges.map((edge) => edge.id)).toEqual(["e1"]);
});

test("an outside write and then a save shows the conflict card; Keep mine overwrites", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const claim = flowNode(page, "claimText");
  await claim.dblclick();
  await claim.getByRole("textbox", { name: "Edit text" }).fill("mine");
  await page.keyboard.press("Escape");
  const theirs = disk(app);
  theirs.nodes.push({ id: "theirs", type: "text", text: "theirs", x: 0, y: 500, width: 100, height: 50 });
  writeDisk(app, theirs);
  await saveWithKeys(page);
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await expect(card).toBeVisible();
  expect(nodeOf(disk(app), "claimText")?.text, "nothing is overwritten before the choice").not.toBe(
    "mine",
  );
  await expect(card.getByRole("button", { name: "Reload theirs" })).toBeVisible();

  await card.getByRole("button", { name: "Keep mine (overwrite)" }).click();
  await expect(card).toHaveCount(0);
  await expect(unsaved(page)).toHaveCount(0);
  expect(nodeOf(disk(app), "claimText")?.text).toBe("mine");
  expect(nodeOf(disk(app), "theirs"), "keeping mine drops their node").toBeUndefined();
});

test("an outside write and then a save shows the conflict card; Reload theirs replaces the map", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const claim = flowNode(page, "claimText");
  await claim.dblclick();
  await claim.getByRole("textbox", { name: "Edit text" }).fill("mine");
  await page.keyboard.press("Escape");
  const theirs = disk(app);
  theirs.nodes.push({ id: "theirs", type: "text", text: "from outside", x: 0, y: 500, width: 100, height: 50 });
  writeDisk(app, theirs);
  await saveWithKeys(page);
  const card = page.getByRole("alert").filter({ hasText: "The file changed outside the app" });
  await card.getByRole("button", { name: "Reload theirs" }).click();
  await expect(card).toHaveCount(0);
  await expect(flowNode(page, "theirs")).toContainText("from outside");
  await expect(flowNode(page, "claimText")).not.toContainText("mine");
  await expect(unsaved(page)).toHaveCount(0);
});

test("an outside write while nothing is unsaved reloads the map on its own", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const theirs = disk(app);
  theirs.nodes.push({ id: "late", type: "text", text: "arrived later", x: 0, y: 500, width: 100, height: 50 });
  writeDisk(app, theirs);
  await expect(flowNode(page, "late")).toContainText("arrived later", { timeout: 10_000 });
  await expect(page.getByRole("alert").filter({ hasText: "changed outside" })).toHaveCount(0);
});

test("a wikilink to a library reference opens that reference in the Library", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  await flowNode(page, "claimText").getByRole("link", { name: "thesis:S-0001" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  // The dock shows the reference: its region is named after the title, as in library.html.
  await expect(page.getByRole("complementary", { name: "Dock" })).toContainText(
    "Adaptive mesh refinement for wave propagation",
  );
});

test("New map… creates an empty canvas file and opens it", async ({ page, app }) => {
  await openMap(page, app);
  await page.getByRole("button", { name: "New map or note" }).click();
  const dialog = page.getByRole("dialog", { name: "New map or note" });
  await dialog.getByRole("group", { name: "What to make" }).getByRole("button", { name: "Map" }).click();
  await dialog.getByRole("textbox", { name: "Map name" }).fill("ideas");
  await dialog.getByRole("button", { name: "Create map" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => existsSync(join(app.fixture.projectDir, "maps/ideas.canvas"))).toBe(true);
  expect(disk(app, "maps/ideas.canvas")).toMatchObject({ nodes: [], edges: [] });
  await expect(page.getByRole("tree", { name: "Maps", exact: true }).getByRole("treeitem", { name: "ideas" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await expect(page.getByText("This map is empty")).toBeVisible();
});

test("a map the agent could propose to is not offered: there is no agent proposal UI here", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  await expect(page.getByText(/Agent proposes/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Accept|Reject/ })).toHaveCount(0);
});

test("the Maps and notes entry of the activity bar is the current page on #/map", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const link = page.getByRole("link", { name: "Maps and notes" });
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(link).toHaveAttribute("href", "#/map");
  await expect(page.getByRole("link", { name: "Library" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("in the real app the map view loads over file:// with its own stylesheet and no error", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; the loading is not theme-specific");
  const appDir = `${root}packages/workbench-app`;
  const executablePath: string = createRequire(`${appDir}/package.json`)("electron");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-map-"));
  const fixture = await createFixtureProject(join(dir, "fixture"), {
    now: () => new Date("2026-10-25T10:00:00.000Z"),
  });
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/(API_KEY|_TOKEN|SECRET|^ANTHROPIC|^OPENAI|^GEMINI)/i.test(key),
    ),
  ) as Record<string, string>;
  const electronApp = await electron.launch({
    executablePath,
    args: [appDir, "--project", fixture.projectDir, ...headless],
    env: {
      ...env,
      WORKBENCH_TEST: "1",
      WORKBENCH_REGISTRY: fixture.registry,
      XDG_CONFIG_HOME: join(dir, "config"),
      ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
    },
    timeout: 60_000,
  });
  try {
    const page = await electronApp.firstWindow();
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900),
    );
    await page.evaluate(() => {
      location.hash = "#/map";
    });
    await expect(page.locator(".react-flow__node")).toHaveCount(4, { timeout: 30_000 });
    // xyflow's stylesheet arrived with the view: a handle is positioned by its rules.
    await expect(page.locator(".react-flow__renderer").first()).toHaveCSS("position", "absolute");
    expect(errors, "console errors").toEqual([]);
  } finally {
    await electronApp.close();
    await rm(dir, { recursive: true, force: true });
  }
});

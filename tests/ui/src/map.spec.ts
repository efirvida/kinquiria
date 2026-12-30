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
import { seedLedger } from "../../../packages/workbench-server/dist/ledger-test-fixture.js";
import { noteText, seedSuggestion } from "./suggestion-seed.ts";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import { APP_ROUTE, type LibraryApp, openApp, test, type Watch, watch } from "./library-app.ts";
import { opened } from "./startup-electron.ts";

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

const canvasOf = (page: Page) => page.locator(".react-flow.cv");
const flowNode = (page: Page, id: string): Locator => page.locator(`.react-flow__node[data-id="${id}"]`);
const sideMaps = (page: Page) => page.getByRole("tree", { name: "Maps", exact: true });
const tool = (page: Page, name: string) => page.getByRole("toolbar", { name: "Map" }).getByRole("button", { name, exact: true });
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
/** Chooses a row of the Add menu. */
async function addCard(page: Page, name: string) {
  await tool(page, "Add").click();
  await item(page, name).click();
}
const details = (page: Page) => page.getByRole("region", { name: "Details" });
/** The map has no Save button: a person saves with Ctrl+S (⌘S on a Mac). */
const saveWithKeys = (page: Page) => page.keyboard.press("ControlOrMeta+s");
const unsaved = (page: Page) => page.getByText(/^Not saved/);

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

test("the map has its bar, its canvas and the dock, and what is selected is told in Details", async ({ page, app }) => {
  await openMap(page, app);
  await expect(sideMaps(page).getByRole("treeitem", { selected: true })).toHaveText("fatigue");
  await expect(page.getByRole("heading", { level: 1, name: "fatigue" })).toBeVisible();
  await expect(details(page)).toContainText("Select a card or a line to see what it is and what it is connected to.");
  // A text card: its words, Edit, and what it is joined to, folded until it is asked for.
  await flowNode(page, "claimText").locator(".nd-head").click();
  await expect(details(page).locator(".chip")).toHaveText("Text");
  await details(page).getByText("Connected to").click();
  await details(page).getByRole("button", { name: "test-plan-b3.md" }).click();
  await expect(flowNode(page, "gone")).toHaveClass(/selected/);
  await expect(details(page).locator(".chip")).toHaveText("Missing file");
  // A line: the two cards it joins and its words.
  await page.locator(".edge-label", { hasText: "needs a test" }).click();
  await expect(details(page).locator(".chip")).toHaveText("Line");
  await expect(details(page)).toContainText("needs a test");
  // The small map opens and closes.
  await page.getByRole("button", { name: "Show the small map" }).click();
  await expect(page.locator(".react-flow__minimap")).toBeVisible();
  await page.getByRole("button", { name: "Hide the small map" }).click();
  await expect(page.locator(".react-flow__minimap")).toHaveCount(0);
});

test("a note is chosen in the side panel: its card is selected; one that has no card can be added", async ({ page, app }) => {
  await app.call("notes.create", { title: "Not on the map" });
  await openMap(page, app);
  const notes = page.getByRole("tree", { name: "Notes", exact: true });
  await notes.getByRole("treeitem", { name: /Reading notes: Okonkwo 2019/ }).click();
  await expect(flowNode(page, "note1")).toHaveClass(/selected/);
  await expect(details(page).getByRole("heading", { level: 2, name: "Reading notes: Okonkwo 2019" })).toBeVisible();
  await notes.getByRole("treeitem", { name: /Not on the map/ }).click();
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(0);
  await details(page).getByRole("button", { name: "Add to this map" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(details(page).getByRole("button", { name: "Add to this map" })).toHaveCount(0);
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app).nodes.at(-1)).toMatchObject({ type: "file", file: layoutRelative("notes", "not-on-the-map.md") });
});

test("a note is dragged from the side panel to the place where it is left; a second time it is only shown", async ({ page, app }) => {
  await app.call("notes.create", { title: "Not on the map" });
  await openMap(page, app);
  const row = page.getByRole("tree", { name: "Notes", exact: true }).getByRole("treeitem", { name: /Not on the map/ });
  const box = await canvasOf(page).boundingBox();
  if (box === null) throw new Error("the canvas has no place on the screen");
  const at = { x: Math.round(box.width * 0.7), y: Math.round(box.height * 0.85) };
  await row.dragTo(canvasOf(page), { targetPosition: at });
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  const card = await page.locator(".react-flow__node").last().boundingBox();
  if (card === null) throw new Error("the card is not drawn");
  // Its middle is where the pointer left it.
  expect(Math.abs(card.x + card.width / 2 - box.x - at.x)).toBeLessThan(4);
  expect(Math.abs(card.y + card.height / 2 - box.y - at.y)).toBeLessThan(4);
  await row.dragTo(canvasOf(page), { targetPosition: { x: at.x - 60, y: at.y - 40 } });
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await expect(details(page).getByRole("heading", { level: 2, name: "Not on the map" })).toBeVisible();
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app).nodes.at(-1)).toMatchObject({ type: "file", file: layoutRelative("notes", "not-on-the-map.md") });
});

test("a reference, a claim and a file are chosen from the project and become cards", async ({ page, app }) => {
  await seedLedger(app.fixture.thesisRoot);
  await openMap(page, app);
  const pick = async (row: string, search: string, choice: RegExp) => {
    await addCard(page, row);
    await page.getByRole("dialog").getByRole("searchbox").fill(search);
    await page.getByRole("radio", { name: choice }).check();
    await page.getByRole("button", { name: "Add to the map" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await pick("A reference…", "Adaptive mesh", /^Lovelace 2020/);
  await expect(details(page).locator(".chip")).toHaveText("Reference");
  await pick("A claim…", "C-004", /^C-004/);
  await expect(details(page).getByRole("link", { name: "Open in Claims" })).toBeVisible();
  await pick("An image or a file…", "coupons.csv", /coupons\.csv/);
  await expect(details(page).locator(".chip")).toHaveText("File");
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app).nodes.slice(-3).map(({ type, text, file }) => ({ type, text, file }))).toEqual([
    { type: "text", text: "[[ref:lab-shared:S-0001]]", file: undefined },
    { type: "text", text: "[[C-004]]", file: undefined },
    { type: "file", text: undefined, file: "data/coupons.csv" },
  ]);
});

test("context menus copy and paste, group, label and reverse without writing before Save", async ({ page, app }) => {
  await openMap(page, app);
  const before = disk(app);
  await flowNode(page, "claimText").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Copy/ }).click();
  await page.locator(".react-flow__pane").click({ button: "right", position: { x: 20, y: 740 } });
  await page.getByRole("menuitem", { name: /^Paste/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  await flowNode(page, "claimText").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Group/ }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(6);
  const edge = page.locator('.react-flow__edge[data-id="e2"]');
  const words = page.locator('.edge-label-at[data-edge="e2"] .edge-label');
  await words.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Label…", exact: true }).click();
  const label = page.getByRole("textbox", { name: "Words of the line" });
  await label.fill("supports");
  await label.press("Enter");
  await expect(edge).toHaveAttribute("aria-label", /supports$/);
  await words.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reverse", exact: true }).click();
  await expect(edge).toHaveAttribute("aria-label", /^Line from test-plan-b3/);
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
  await expect(canvasOf(page)).toHaveAttribute("data-tool", "text");
  await page.keyboard.press("Escape");
  await expect(canvasOf(page)).toHaveAttribute("data-tool", "select");
  expect(disk(app)).toEqual(before);
  await addCard(page, "Group");
  await expect(page.locator(".react-flow__node-group")).toHaveCount(2);
  await canvasOf(page).focus();
  await page.keyboard.press("c");
  await expect(tool(page, "Connect")).toHaveAttribute("aria-pressed", "true");
  await flowNode(page, "gone").focus();
  await page.keyboard.press("Space");
  await flowNode(page, "claimText").focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await expect(tool(page, "Connect")).toHaveAttribute("aria-pressed", "false");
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

test("the menu of a card opens with the keys and gives the focus back", async ({ page, app }) => {
  await openMap(page, app);
  const before = disk(app);
  const node = flowNode(page, "claimText");
  await node.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(node).toBeFocused();
  await expect(unsaved(page)).toHaveCount(0);
  expect(disk(app)).toEqual(before);
});

test("a text card becomes a note of the project, and keeps its place and its lines", async ({ page, app }) => {
  await openMap(page, app);
  await flowNode(page, "claimText").locator(".nd-head").click({ button: "right" });
  await item(page, "Change kind").hover();
  await page.getByRole("menuitem", { name: "Note", exact: true }).click();
  await expect(flowNode(page, "claimText").locator(".nd-head")).toContainText("Your note");
  await saveWithKeys(page);
  await expect(unsaved(page)).toHaveCount(0);
  const made = nodeOf(disk(app), "claimText");
  expect(made).toMatchObject({ type: "file", x: 0, y: 0, width: 300, height: 120, color: "4" });
  expect(readFileSync(join(app.fixture.projectDir, made?.file as string), "utf8")).toContain("Mean life drops under block spectra.");
  expect(disk(app).edges).toHaveLength(3);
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
    // own colours, which are not ours to patch. Everything else is held to the rules.
    if (css.includes(vendor.trim())) {
      vendored++;
      continue;
    }
    expect(checkCss(css, defined), `built ${href}`).toEqual([]);
    ours += css;
  }
  expect(vendored, "xyflow's base.css is served, byte for byte").toBe(1);
  expect(ours, "the Map rules are part of our built CSS").toContain(".edge-label-at");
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

test("the cards read as the file says: text with links, a note on a passage, a missing file, a group, lines with words", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const claim = flowNode(page, "claimText");
  await expect(claim).toContainText("Mean life drops under block spectra.");
  await expect(claim.getByRole("link", { name: "thesis:S-0001" })).toBeVisible();
  await expect(claim).toContainText("C-004");

  const note = flowNode(page, "note1");
  await expect(note).toContainText("Reading notes: Okonkwo 2019");
  await expect(note).toContainText("Stiffness loss accelerated");

  const gone = flowNode(page, "gone");
  await expect(gone.locator(".nd-head")).toContainText("Missing file");
  await expect(gone).toContainText(layoutRelative("notes", "test-plan-b3.md"));

  await expect(flowNode(page, "area")).toContainText("Block loading");
  await expect(canvasOf(page).getByText("needs a test")).toBeVisible();
  expect(await page.locator(".react-flow__edge").count()).toBe(3);
});

test("colour 4 is the series token and also says so in words", async ({ page, app }) => {
  await openMap(page, app);
  const claim = flowNode(page, "claimText");
  await expect(claim.getByText("Colour 4")).toBeVisible();
  const [actual, expected] = await Promise.all([
    claim.locator(".nd").evaluate((element) => getComputedStyle(element).borderLeftColor),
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
  const editor = claim.getByRole("textbox", { name: "Text of the card" });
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
  await canvasOf(page).focus();
  await page.keyboard.press("n");
  await page.locator(".react-flow__pane").click({ position: { x: 120, y: 680 } });
  // It opens to be written at once; left empty, it stays.
  await expect(page.getByRole("textbox", { name: "Text of the card" })).toBeFocused();
  await page.keyboard.press("Escape");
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
  await claim.getByRole("textbox", { name: "Text of the card" }).fill("mine");
  await page.keyboard.press("Escape");
  const theirs = disk(app);
  theirs.nodes.push({ id: "theirs", type: "text", text: "theirs", x: 0, y: 500, width: 100, height: 50 });
  writeDisk(app, theirs);
  await saveWithKeys(page);
  const card = page.getByRole("alert").filter({ hasText: "This map changed outside the app" });
  await expect(card).toBeVisible();
  expect(nodeOf(disk(app), "claimText")?.text, "nothing is overwritten before the choice").not.toBe(
    "mine",
  );
  await expect(card.getByRole("button", { name: "Use the other one" })).toBeVisible();

  await card.getByRole("button", { name: "Keep mine" }).click();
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
  await claim.getByRole("textbox", { name: "Text of the card" }).fill("mine");
  await page.keyboard.press("Escape");
  const theirs = disk(app);
  theirs.nodes.push({ id: "theirs", type: "text", text: "from outside", x: 0, y: 500, width: 100, height: 50 });
  writeDisk(app, theirs);
  await saveWithKeys(page);
  const card = page.getByRole("alert").filter({ hasText: "This map changed outside the app" });
  await card.getByRole("button", { name: "Use the other one" }).click();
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

test("a new map is an empty canvas file that opens; it is renamed and deleted from its menu", async ({ page, app }) => {
  await openMap(page, app);
  await page.getByRole("button", { name: "New note or map" }).click();
  await item(page, "New map…").click();
  const dialog = page.getByRole("dialog", { name: "New map" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("ideas");
  await dialog.getByRole("button", { name: "Make map" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => existsSync(join(app.fixture.projectDir, "maps/ideas.canvas"))).toBe(true);
  expect(disk(app, "maps/ideas.canvas")).toMatchObject({ nodes: [], edges: [] });
  await expect(sideMaps(page).getByRole("treeitem", { name: "ideas" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);
  await expect(page.getByText("Add a note, a reference, a claim or a figure with Add")).toBeVisible();

  await tool(page, "More").click();
  await item(page, "Rename map…").click();
  await page.getByRole("dialog", { name: "Rename map" }).getByRole("textbox", { name: "Name" }).fill("plan");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "plan" })).toBeVisible();
  await expect(sideMaps(page).getByRole("treeitem", { name: "plan" })).toHaveAttribute("aria-selected", "true");
  expect(existsSync(join(app.fixture.projectDir, "maps/ideas.canvas"))).toBe(false);

  await tool(page, "More").click();
  await item(page, "Delete map…").click();
  await page.getByRole("dialog", { name: "Delete this map?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/#\/notes/);
  await expect(sideMaps(page).getByRole("treeitem")).toHaveText(["fatigue"]);
  expect(existsSync(join(app.fixture.projectDir, "maps/plan.canvas"))).toBe(false);
});

test("another map opens at once; with unsaved cards the app asks first", async ({ page, app }) => {
  writeDisk(app, { nodes: [{ id: "b", type: "text", text: "Second", x: 0, y: 0, width: 200, height: 80 }], edges: [] }, "maps/second.canvas");
  await openMap(page, app);
  await flowNode(page, "gone").focus();
  await page.keyboard.press("ArrowRight");
  await expect(unsaved(page)).toBeVisible();
  await sideMaps(page).getByRole("treeitem", { name: "second" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toHaveAccessibleName("Save changes to fatigue.canvas?");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "fatigue" })).toBeVisible();
  await expect(unsaved(page)).toBeVisible();
  await sideMaps(page).getByRole("treeitem", { name: "second" }).click();
  await ask.getByRole("button", { name: "Save", exact: true }).click();
  await expect(flowNode(page, "b")).toContainText("Second");
  expect(nodeOf(disk(app), "gone")?.x).toBe(410);
});

test("a card the agent suggests is drawn on the map and is not in its file; accepted it becomes a card, rejected it goes", async ({ page, app }) => {
  const suggest = (id: string, title: string, to: string) =>
    seedSuggestion(app, id, layoutRelative("notes", `${id.toLowerCase()}.md`), { type: "create", content: noteText(title, "Cycle-block tests keep the sequence.", []) }, "It answers the question of this map.", undefined, { map: MAP, to, label: "answers", reference: "thesis:S-0001", page: 3 });
  suggest("P-yes", "Counting drops the order", "claimText");
  suggest("P-no", "Not useful", "claimText");
  const before = disk(app);
  await openApp(page, app, "#/map");
  const yes = page.getByRole("article", { name: "Suggested by the agent: Counting drops the order" });
  const no = page.getByRole("article", { name: "Suggested by the agent: Not useful" });
  await expect(yes).toBeVisible();
  await expect(no).toBeVisible();

  // With the keys: Space shows it in Details; Delete and Ctrl+C are not for it, and the map stays as saved.
  await yes.focus();
  await page.keyboard.press("Space");
  const offer = details(page).getByRole("region", { name: "Suggested card" });
  await expect(offer).toContainText("It answers the question of this map.");
  await expect(offer.getByRole("link", { name: /· p\. 3$/ })).toHaveAttribute("href", /page=3/);
  await page.keyboard.press("Delete");
  await expect(yes).toBeVisible();
  await expect(unsaved(page)).toHaveCount(0);

  // It is refused from the menu of the card.
  await no.click({ button: "right", position: { x: 20, y: 12 } });
  await item(page, "Reject").click();
  await expect(no).toHaveCount(0);
  expect(disk(app)).toEqual(before);

  // What the person did to the map and had not saved is saved with it.
  await flowNode(page, "claimText").focus();
  await page.keyboard.press("ArrowRight");
  await expect(unsaved(page)).toBeVisible();
  await expect(offer).toHaveCount(0);
  await yes.click({ position: { x: 20, y: 12 } });
  await offer.getByRole("button", { name: "Accept" }).click();
  await expect(yes).toHaveCount(0);
  const card = page.getByRole("article", { name: "Note: Counting drops the order" });
  await expect(card.locator(".nd-agent-tag")).toHaveText("agent");
  await expect(unsaved(page)).toHaveCount(0);
  const after = disk(app);
  const made = after.nodes.find(({ file }) => String(file).includes("p-yes"));
  expect(after.edges.find(({ fromNode }) => fromNode === made?.id)).toMatchObject({ toNode: "claimText", label: "answers" });
  expect(nodeOf(after, "claimText")?.x).toBe(Number(nodeOf(before, "claimText")?.x) + 10);
});

test("the Notes entry of the activity bar is the current page on #/map", async ({
  page,
  app,
}) => {
  await openMap(page, app);
  const link = page.getByRole("navigation", { name: "Activities" }).getByRole("link", { name: "Notes" });
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(link).toHaveAttribute("href", "#/notes");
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
    await opened(page);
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

/**
 * A slow machine can measure the cards in the moment between a paint and its effects. The order is made here: they are not
 * measured until their names arrive, and then at once; when the names were there before them, a second later.
 */
async function measureLate(page: Page) {
  await page.addInitScript(() => {
    const Real = window.ResizeObserver;
    const waiting = new Map<Element, () => void>();
    const measure = () => {
      const now = [...waiting.values()];
      waiting.clear();
      for (const tell of now) tell();
    };
    const isCard = (one: Node | null) => one instanceof Element && one.closest(".react-flow__node") !== null;
    window.ResizeObserver = class extends Real {
      readonly told: ResizeObserverCallback;
      constructor(told: ResizeObserverCallback) {
        super((entries, observer) => {
          const rest = entries.filter(({ target }) => !waiting.has(target));
          if (rest.length > 0) told(rest, observer);
        });
        this.told = told;
      }
      override observe(card: Element, options?: ResizeObserverOptions) {
        if (card.classList.contains("react-flow__node")) {
          waiting.set(card, () => this.told([{ target: card } as ResizeObserverEntry], this));
          setTimeout(measure, 1000);
        }
        super.observe(card, options);
      }
    };
    new MutationObserver((seen) => {
      if (seen.some(({ target }) => isCard(target))) measure();
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

test("map: its lines are drawn whenever its cards are measured", async ({ page, app }) => {
  await measureLate(page);
  await openMap(page, app);
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
});

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readdir } from "node:fs/promises";
import { createWorkbenchServer, serveHttp } from "@kinquiria/workbench-server";
import { type Page, expect, test as base } from "@playwright/test";
import { root } from "./fixtures.ts";
import { startServer } from "./server.ts";

// A desktop application, not a web page: only text a person reads or edits is selectable, never the controls.
// The audit runs on EVERY mockup and on EVERY view of the app.
const token = "test-token-not-a-secret";
const rendererDir = `${root}packages/workbench-app/dist/renderer`;

const test = base.extend<{}, { mockups: string; app: string }>({
  mockups: [
    async ({}, use) => {
      const server = await startServer();
      try {
        await use(server.origin);
      } finally {
        await server.close();
      }
    },
    { scope: "worker" },
  ],
  app: [
    async ({}, use) => {
      const dir = await mkdtemp(join(tmpdir(), "wb-selection-"));
      const projectDir = join(dir, "selection-fixture");
      await mkdir(projectDir);
      const server = createWorkbenchServer({ projectDir, registry: join(dir, "home", "libraries.json") });
      const http = await serveHttp(server, { staticDir: rendererDir, token });
      try {
        await use(http.origin);
      } finally {
        await http.close();
        await server.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
    { scope: "worker" },
  ],
});

/** Everything that is a control or chrome must compute to user-select none; reading text and fields to text. */
async function audit(
  page: Page,
): Promise<{ selectable: string[]; notSelectable: string[]; fieldsAndReading: number; noPointer: string[]; disabledCursor: string[] }> {
  return page.evaluate(() => {
    const CONTROLS =
      "button, [role=button], [role=tab], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=treeitem], [role=option], [role=switch], [role=checkbox], [role=radio], select, summary, .btn, .tab, .titlebar, .statusbar, .activitybar, .tabbar, nav, .sidepanel > h2, .toolbar";
    const READING =
      "input[type=text], input[type=search], input:not([type]), textarea, [contenteditable]:not([contenteditable=false]), .cm-content, .pdf-page:not(.is-hand), .msg-body, .md, .abstract, .quote, .out-text, .codeblock, pre, .map-notes";
    const name = (el: Element) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? `.${el.className.split(" ").join(".")}` : ""}`;
    const visible = (el: Element) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const selectable = [...document.querySelectorAll(CONTROLS)]
      .filter(visible)
      .filter((el) => getComputedStyle(el).userSelect !== "none" && getComputedStyle(el).webkitUserSelect !== "none")
      .map(name);
    const reading = [...document.querySelectorAll(READING)].filter(visible);
    const notSelectable = reading.filter((el) => getComputedStyle(el).userSelect === "none").map(name);
    const CLICKABLE =
      "button:not(:disabled):not([aria-disabled=true]), a[href]:not([aria-disabled=true]), [role=tab]:not([aria-disabled=true]), [role=menuitem]:not([aria-disabled=true]), [role=menuitemradio]:not([aria-disabled=true]), [role=treeitem]:not([aria-disabled=true]):not(.is-reserved), [role=option]:not([aria-disabled=true]), [role=switch]:not([aria-disabled=true]):not(:disabled), summary, select:not(:disabled), label[for]:not(:has(input:disabled)), input[type=checkbox]:not(:disabled), input[type=radio]:not(:disabled), tbody tr[aria-selected]:not([aria-disabled=true]), .literature-main .table-scroll tbody tr";
    const DISABLED =
      "button:disabled, button[aria-disabled=true], a[aria-disabled=true], [role=tab][aria-disabled=true], [role=menuitem][aria-disabled=true], [role=treeitem][aria-disabled=true], [role=switch]:disabled, select:disabled, input:disabled";
    const disabledCursor = [...document.querySelectorAll(DISABLED)]
      .filter(visible)
      .filter((el) => !["default", "text", "auto"].includes(getComputedStyle(el).cursor))
      .map((el) => `${name(el)} (${getComputedStyle(el).cursor})`);
    const noPointer = [...document.querySelectorAll(CLICKABLE)]
      .filter(visible)
      .filter((el) => getComputedStyle(el).cursor !== "pointer")
      .map(name);
    return {
      disabledCursor: [...new Set(disabledCursor)],
      noPointer: [...new Set(noPointer)],
      selectable: [...new Set(selectable)],
      notSelectable: [...new Set(notSelectable)],
      fieldsAndReading: reading.length,
    };
  });
}

const mockupPages = (await readdir(`${root}docs/design/mockups`)).filter((f) => f.endsWith(".html")).sort();

for (const file of mockupPages) {
  test(`mockup ${file}: no control or chrome is selectable; fields and reading text are`, async ({ page, mockups }) => {
    await page.goto(`${mockups}/mockups/${file}`);
    const result = await audit(page);
    expect(result.selectable, "controls/chrome that can be selected").toEqual([]);
    expect(result.notSelectable, "fields/reading text that cannot be selected").toEqual([]);
    expect(result.noPointer, "clickable controls without the pointer cursor").toEqual([]);
    expect(result.disabledCursor, "disabled controls must not change the cursor").toEqual([]);
  });
}

const routes = ["agent", "files", "manuscript", "library", "map", "notebook", "settings/models", "settings/sources", "settings/notebooks", "settings/latex", "settings/appearance", "settings/notifications", "settings/permissions", "settings/about"];
for (const route of routes) {
  test(`app #/${route}: no control or chrome is selectable; fields and reading text are`, async ({ page, app }) => {
    await page.goto(`${app}/index.html#token=${token}`);
    await expect(page.getByRole("status")).toContainText("Connected");
    await page.evaluate((r) => {
      location.hash = `#/${r}`;
    }, route);
    await page.waitForTimeout(600);
    const result = await audit(page);
    expect(result.selectable, "controls/chrome that can be selected").toEqual([]);
    expect(result.notSelectable, "fields/reading text that cannot be selected").toEqual([]);
    expect(result.noPointer, "clickable controls without the pointer cursor").toEqual([]);
    expect(result.disabledCursor, "disabled controls must not change the cursor").toEqual([]);
  });
}

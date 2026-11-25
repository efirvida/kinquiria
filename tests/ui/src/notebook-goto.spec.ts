import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Kernel, type NbOutput } from "@kinquiria/workbench-server";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, test, watch } from "./library-app.ts";
import { openEditor } from "./notebook-cells.ts";

/**
 * Go to line (ADR-0043): a failed cell's button puts the cursor at the start of the line its
 * traceback names and selects that line. The kernel here raises on the line holding `RAISE`, and
 * names it as the real kernel does: `File "<cell>", line N`.
 */
const raising: Kernel = {
  language: "python",
  async *run(source) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    const line = source.split("\n").findIndex((text) => text.includes("RAISE")) + 1;
    const error: NbOutput = {
      output_type: "error",
      ename: "ValueError",
      evalue: "boom",
      traceback: [
        "Traceback (most recent call last):",
        `  File "<cell>", line ${line}, in <module>`,
        "ValueError: boom",
      ],
    };
    yield error;
  },
};

const CELL = /^(Code|Markdown|Raw) cell/;
const SOURCE = ["a = 1", "b = 2", "RAISE = c", "d = 4", "e = 5"];

function seed(app: LibraryApp) {
  writeFileSync(
    join(app.fixture.projectDir, app.fixture.notebook),
    `${JSON.stringify(
      {
        nbformat: 4,
        nbformat_minor: 5,
        metadata: {},
        cells: [
          { cell_type: "code", id: "c1", metadata: {}, execution_count: null, outputs: [], source: [SOURCE.join("\n")] },
        ],
      },
      null,
      1,
    )}\n`,
  );
}

async function failed(page: Page, app: LibraryApp, theme: string) {
  seed(app);
  await page.addInitScript((value) => localStorage.setItem("gs-theme", value), theme);
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light" });
  await watch(page, app.origin);
  await openApp(page, app, "#/notebook");
  const cell = page.getByRole("region", { name: CELL });
  await expect(cell).toHaveCount(1);
  await cell.getByRole("button", { name: "Run cell" }).first().click();
  const output = cell.getByRole("group", { name: "Output of cell 1" });
  await expect(output.locator(".out-text.is-error")).toContainText("at cell line 3");
  return { cell, go: output.getByRole("button", { name: "Go to line 3" }) };
}

/** The text of the line the editor has selected: Monaco draws a selection as boxes, so the line is the one under the first box. */
const selected = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector(".src-host .selected-text")?.getBoundingClientRect();
    if (!box) return "";
    for (const line of document.querySelectorAll(".src-host .view-line")) {
      const at = line.getBoundingClientRect();
      if (Math.abs(at.top - box.top) < 3) return (line.textContent ?? "").replace(/\u00a0/g, " ").trim();
    }
    return "";
  });

test.describe("with a kernel that names the line", () => {
  test.use({ kernel: raising });

  test("Go to line N selects that line in the cell's editor, by mouse", async ({ page, app }, info) => {
    const { cell, go } = await failed(page, app, info.project.name);
    await expect(go).not.toHaveAttribute("aria-disabled", "true");
    await page.screenshot({ path: `/tmp/gl/before-${info.project.name}.png`, fullPage: true });
    await go.click();
    const editor = cell.getByRole("textbox", { name: "Python source" });
    await expect(editor).toBeFocused();
    await expect.poll(() => selected(page)).toBe("RAISE = c");
    await expect(cell.locator(".cursor").first()).toBeAttached();
    await page.screenshot({ path: `/tmp/gl/after-${info.project.name}.png`, fullPage: true });
  });

  test("Go to line N works from the keyboard", async ({ page, app }, info) => {
    const { cell, go } = await failed(page, app, info.project.name);
    await go.focus();
    await page.keyboard.press("Enter");
    await expect(cell.getByRole("textbox", { name: "Python source" })).toBeFocused();
    await expect.poll(() => selected(page)).toBe("RAISE = c");
  });

  test("after the cell is edited so that the line is gone, the control says why", async ({ page, app }, info) => {
    const { cell, go } = await failed(page, app, info.project.name);
    const editor = await openEditor(cell);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("x = 1");
    await expect(go).toHaveAttribute("aria-disabled", "true");
    await expect(go).toHaveAttribute("title", "Not available: the cell was edited since this run");
    // A click on it does nothing: the editor keeps its text and the selection stays where the person put it.
    await go.click({ force: true });
    await expect.poll(() => selected(page)).toBe("");
  });
});

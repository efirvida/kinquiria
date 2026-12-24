import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { fakeKernel, type LibraryApp, openApp, test } from "./library-app.ts";

/**
 * What a running cell shows as it runs (ADR-0064 decision 4, notebook-output.html): coloured text, `input()` and
 * `getpass()` answered in the cell, output that is cleared or rewritten, Markdown, LaTeX and SVG outputs.
 */
const ESC = "\u001b";
const kernel = {
  ...fakeKernel,
  async *run(source: string, signal: AbortSignal, hooks?: import("@kinquiria/workbench-server/notebook").RunHooks) {
    const stream = (text: string) => ({ output_type: "stream" as const, name: "stdout" as const, text });
    const shown = (data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      ({ output_type: "display_data" as const, metadata: {}, data, ...extra }) as never;
    if (source.includes("ASK")) {
      const initials = await hooks?.input?.("Operator initials: ", false);
      yield stream(`hello ${initials}\n`);
      const secret = await hooks?.input?.("Token: ", true);
      yield stream(`token of ${secret?.length} characters\n`);
      return;
    }
    if (source.includes("ANSI")) {
      yield stream(`${ESC}[32mB1${ESC}[0m fitted ${ESC}[1;31mB4${ESC}[0m missing\n`);
      yield { output_type: "error", ename: "ValueError", evalue: "bad", traceback: [`${ESC}[0;32m  at step ${ESC}[1m2${ESC}[0m`, `${ESC}[0;31mValueError${ESC}[0m: bad`] };
      return;
    }
    if (source.includes("BAR")) {
      yield stream("10%\r");
      yield stream("50%\r");
      yield stream("100%\ndone\n");
      yield shown({ "text/plain": "0 of 2" }, { display_id: "p" });
      yield shown({ "text/plain": "2 of 2" }, { display_id: "p", update: true });
      return;
    }
    if (source.includes("CLEAR")) {
      yield stream("first\n");
      hooks?.clear?.(false);
      yield stream("second\n");
      return;
    }
    if (source.includes("KINDS")) {
      yield shown({ "image/gif": "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "text/plain": "<a picture>" });
      yield shown({ "application/json": { batch: "B1", cycles: [12000] }, "text/plain": "<IPython.core.display.JSON object>" });
      return;
    }
    if (source.includes("RICH")) {
      yield shown({ "text/markdown": "**Basquin:** $S = A N^b$ with *b* = -0.088" });
      yield shown({ "text/latex": "$$S = A N^b$$" });
      yield shown({ "image/svg+xml": '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><script>window.__ran = 1</script></svg>' });
      return;
    }
    yield* fakeKernel.run(source, signal, hooks);
  },
};
test.use({ kernel });

const CELL = /^(Code|Text|Plain text) cell/;
const cell = (page: Page, n: number) => page.getByRole("region", { name: CELL }).nth(n - 1);
const file = (app: LibraryApp) => join(app.fixture.projectDir, app.fixture.notebook);
const seed = (app: LibraryApp, source: string) => {
  const current = JSON.parse(readFileSync(file(app), "utf8"));
  mkdirSync(app.fixture.projectDir, { recursive: true });
  writeFileSync(
    file(app),
    `${JSON.stringify({ ...current, nbformat: 4, nbformat_minor: 5, cells: [{ cell_type: "code", id: "c", metadata: {}, execution_count: null, source: [source], outputs: [] }] }, null, 1)}\n`,
  );
};
const run = async (page: Page, app: LibraryApp, source: string) => {
  seed(app, source);
  await openApp(page, app, "#/notebook");
  await expect(page.getByRole("region", { name: CELL })).toHaveCount(1);
  await cell(page, 1).getByRole("button", { name: "Run cell" }).first().click();
};

test("a cell that asks input() shows a field, takes the answer and goes on; getpass hides what is typed", async ({ page, app }) => {
  await run(page, app, "ASK");
  const form = cell(page, 1).getByRole("form", { name: "Input requested by cell 1" });
  await expect(form).toBeVisible();
  await expect(form.getByText("Operator initials:")).toBeVisible();
  await expect(form.getByLabel("Operator initials:")).toBeFocused();
  await form.getByLabel("Operator initials:").fill("EF");
  await form.getByRole("button", { name: "Send" }).click();
  await expect(cell(page, 1).getByText("hello EF")).toBeVisible();
  const secret = cell(page, 1).getByRole("form", { name: "Input requested by cell 1" }).getByLabel("Token:");
  await expect(secret).toHaveAttribute("type", "password");
  await secret.fill("s3cret");
  await secret.press("Enter");
  await expect(cell(page, 1).getByText("token of 6 characters")).toBeVisible();
  await expect(cell(page, 1).getByRole("form")).toHaveCount(0);
});

test("colour from the kernel is drawn from the palette, in a stream and in an error, and no escape reaches the text", async ({ page, app }) => {
  await run(page, app, "ANSI");
  const out = cell(page, 1).getByLabel("Output of cell 1");
  await expect(out.locator(".ansi-fg-2", { hasText: "B1" })).toBeVisible();
  await expect(out.locator(".ansi-fg-1.ansi-bold", { hasText: "B4" })).toBeVisible();
  // The whole trace of an error is under Details.
  await out.locator("summary").click();
  await expect(out.locator(".ansi-bold", { hasText: "2" }).first()).toBeVisible();
  expect(await out.innerText()).not.toContain("[32m");
});

test("a progress bar is one line and a display updated in place is one output", async ({ page, app }) => {
  await run(page, app, "BAR");
  const out = cell(page, 1).getByLabel("Output of cell 1");
  await expect(out).toContainText("2 of 2");
  await expect(out).not.toContainText("0 of 2");
  await expect(out).toContainText("100%");
  await expect(out).not.toContainText("10%");
});

test("clear_output removes what the cell had shown", async ({ page, app }) => {
  await run(page, app, "CLEAR");
  const out = cell(page, 1).getByLabel("Output of cell 1");
  await expect(out).toContainText("second");
  await expect(out).not.toContainText("first");
});

test("a picture that is not a PNG is drawn, and data shown as data is read as such", async ({ page, app }) => {
  await run(page, app, "KINDS");
  const out = cell(page, 1).getByLabel("Output of cell 1");
  await expect(out.getByRole("img", { name: "<a picture>" })).toHaveAttribute("src", /^data:image\/gif;base64,/);
  await expect(out).toContainText('"batch": "B1"');
  await expect(out).not.toContainText("JSON object");
});

test("Markdown is drawn, LaTeX is drawn as MathML, and an SVG is an image whose script never runs", async ({ page, app }) => {
  const csp: string[] = [];
  page.on("console", (m) => csp.push(m.text()));
  await run(page, app, "RICH");
  const out = cell(page, 1).getByLabel("Output of cell 1");
  await expect(out.locator("strong", { hasText: "Basquin:" })).toBeVisible();
  await expect(out.locator("math")).toHaveCount(2);
  await expect(out.locator("math").first()).toContainText("S=ANb");
  await expect(out.locator('math[display="block"]')).toBeVisible();
  await expect(out.locator("code.math")).toHaveCount(0);
  expect(await out.locator("[style]").count()).toBe(0);
  expect(await out.locator("script").count()).toBe(0);
  expect(csp.filter((m) => /content security policy/i.test(m))).toEqual([]);
  await expect(out.locator('img[src^="data:image/svg+xml"]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
});

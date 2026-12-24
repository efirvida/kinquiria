import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkbenchServer, serveHttp } from "@kinquiria/workbench-server";
import { AxeBuilder } from "@axe-core/playwright";
import { test as base, expect } from "@playwright/test";
import { checkCss } from "./checks.ts";
import { root } from "./fixtures.ts";
import { guardNetwork } from "./network.ts";

const token = "test-token-not-a-secret";
const projectName = "ledger-fixture";
const rendererDir = `${root}packages/workbench-app/dist/renderer`;

const test = base.extend<{}, { origin: string }>({
  origin: [async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), "wb-app-"));
    const projectDir = join(dir, projectName);
    await mkdir(projectDir);
    const server = createWorkbenchServer({ projectDir, registry: join(dir, "home", "libraries.json") });
    const http = await serveHttp(server, { staticDir: rendererDir, token });
    try { await use(http.origin); } finally {
      await http.close();
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, { scope: "worker" }],
});

test("the status screen connects over HTTP and passes every check", async ({ page, context, origin }, info) => {
  const errors: string[] = [];
  const forbidden: string[] = [];
  const failed: string[] = [];
  await guardNetwork(context, origin, forbidden);
  context.on("weberror", (error) => errors.push(error.error().message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("requestfailed", (request) => failed.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on("response", (response) => { if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`); });

  // The event stream never lets the network go idle, so wait for the connection instead.
  await page.goto(`${origin}/index.html#token=${token}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole("status")).toHaveText(`Connected · protocol 1 · ${projectName}`);

  await test.step("the theme follows prefers-color-scheme", async () => {
    const [scheme, background, paper] = await page.evaluate(() => [
      matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
      getComputedStyle(document.body).backgroundColor,
      (() => {
        const probe = document.createElement("div");
        probe.style.backgroundColor = "var(--paper)";
        document.body.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      })(),
    ]);
    expect(scheme).toBe(info.project.name);
    expect(background).toBe(paper);
  });
  await test.step("committed accessible tree", async () => {
    await expect.soft(page.locator("body")).toMatchAriaSnapshot({ name: "app-shell.aria.yml" });
  });
  await test.step("zero serious or critical axe violations", async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const significant = violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""));
    await info.attach("axe", { body: JSON.stringify(significant, null, 2), contentType: "application/json" });
    expect.soft(significant.map((v) => ({ rule: v.id, impact: v.impact, elements: v.nodes.map((n) => n.target) }))).toEqual([]);
  });
  await test.step("no visible text names the working title", async () => {
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    expect.soft(text).not.toMatch(/gentle/i);
    expect.soft(text).toContain("Kinquiria");
  });
  await test.step("strict CSP, no inline styles or scripts", async () => {
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect.soft(csp).toContain("default-src 'self'");
    expect.soft(csp).toContain("connect-src 'self'");
    // Only style-src allows inline styles (Monaco writes <style> elements and style attributes, ADR-0060); scripts stay strict.
    const directive = (name: string) => (csp ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `));
    expect.soft(directive("script-src")).toBe("script-src 'self'");
    expect.soft(directive("worker-src")).toBe("worker-src 'self'");
    expect.soft(directive("style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect.soft(csp).not.toMatch(/unsafe-eval/);
    expect.soft((csp ?? "").replace("style-src 'self' 'unsafe-inline'", "")).not.toMatch(/unsafe-inline/);
    const inline = await page.evaluate(() => ({
      scripts: [...document.scripts].filter((s) => !s.src).length,
      styles: document.querySelectorAll("style").length,
    }));
    expect.soft(inline).toEqual({ scripts: 0, styles: 0 });
    // Widths, levels and the mark's display are set by React through the CSSOM, which the CSP allows; the served markup carries no style attribute.
    const markup = await (await context.request.get(`${origin}/index.html`)).text();
    expect.soft(markup).not.toMatch(/\sstyle\s*=/);
  });
  await test.step("static colours and tokens in the renderer CSS", async () => {
    const hrefs = await page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href));
    expect.soft(hrefs.length).toBeGreaterThan(0);
    // The CSS is split into chunks (a view's own sheet only uses the tokens): the tokens must be defined in at least one sheet, and every sheet is checked.
    const tokens = await readFile(`${root}docs/design/tokens.css`, "utf8");
    const defined = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));
    let definesTokens = false;
    for (const href of hrefs) {
      const css = await (await context.request.get(href)).text();
      definesTokens ||= css.includes("--paper");
      expect.soft(checkCss(css, defined), href).toEqual([]);
    }
    expect.soft(definesTokens, "a stylesheet defines --paper").toBe(true);
    const source = await readFile(`${root}packages/workbench-app/src/renderer/app.css`, "utf8");
    expect.soft(checkCss(source, defined), "app.css").toEqual([]);
  });
  expect.soft(forbidden, "requests outside the static server").toEqual([]);
  expect.soft(failed, "failed requests").toEqual([]);
  expect.soft(errors, "console and uncaught errors").toEqual([]);
});

test("?theme overrides the system scheme", async ({ page, context, origin }, info) => {
  await guardNetwork(context, origin, []);
  const other = info.project.name === "light" ? "dark" : "light";
  await page.goto(`${origin}/index.html?theme=${other}#token=${token}`);
  await expect(page.locator("html")).toHaveAttribute("data-theme", other);
  await expect(page.getByRole("status")).toContainText("Connected");
});

test("a wrong token reads Not connected with the reason", async ({ page, context, origin }) => {
  await guardNetwork(context, origin, []);
  await page.goto(`${origin}/index.html#token=wrong`);
  // The refusal stops the start: the welcome screen and its chooser carry the reason; no workbench, no status bar.
  await expect(page.getByRole("alert")).toHaveText(/\S+/);
  await expect(page.getByRole("main", { name: "Welcome" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
});

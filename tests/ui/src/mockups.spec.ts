import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { test as base, expect } from "@playwright/test";
import { checkCss, references } from "./checks.ts";
import { root } from "./fixtures.ts";
import { startServer } from "./server.ts";
import { guardNetwork } from "./network.ts";

const test = base.extend<{}, { origin: string }>({
  origin: [async ({}, use) => {
    const server = await startServer();
    try { await use(server.origin); } finally { await server.close(); }
  }, { scope: "worker" }],
});
const directory = `${root}docs/design/mockups`;
const pages = (await readdir(directory)).filter((file) => file.endsWith(".html")).sort();

for (const file of pages) {
  test(file, async ({ page, context, origin }, info) => {
    const errors: string[] = [];
    const forbidden: string[] = [];
    const failed: string[] = [];
    await guardNetwork(context, origin, forbidden);
    context.on("weberror", (error) => errors.push(error.error().message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    page.on("requestfailed", (request) => failed.push(`${request.url()}: ${request.failure()?.errorText}`));
    page.on("response", (response) => { if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`); });
    await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
    await page.addInitScript(() => {
      let state = 188;
      Math.random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
    });
    await page.goto(`${origin}/mockups/${file}?theme=${info.project.name}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    if (file === "manuscript.html") await expect.soft(page.locator(".cm-editor"), errors.join("\n")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", info.project.name);

    await test.step("committed accessible tree", async () => {
      await expect.soft(page.locator("body")).toMatchAriaSnapshot({ name: `${file}.aria.yml` });
    });
    await test.step("zero serious or critical axe violations", async () => {
      const { violations } = await new AxeBuilder({ page })
        // A dimmed graph node (opacity .45) is the graph's own de-emphasis state, not content to read at full contrast (ADR-0013 decision 15).
        .exclude(".gv-card.is-dim")
        .analyze();
      const significant = violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""));
      await info.attach("axe", { body: JSON.stringify(significant, null, 2), contentType: "application/json" });
      expect.soft(significant.map((v) => ({ rule: v.id, impact: v.impact, elements: v.nodes.map((n) => n.target) }))).toEqual([]);
    });
    await test.step("every local link, asset and icon resolves", async () => {
      const { links, ids } = await page.evaluate(() => ({
        links: [...new Set([...document.querySelectorAll("[href], [src]")].map((element) => element.getAttribute("href") ?? element.getAttribute("src")!))],
        ids: [...document.querySelectorAll("[id]")].map((element) => element.id),
      }));
      const scripts = await Promise.all([...(await readFile(`${directory}/${file}`, "utf8")).matchAll(/<script\b[^>]*src=["']([^"':]+\.js)["']/g)].map((m) => readFile(resolve(directory, m[1]!), "utf8")));
      const unresolved: string[] = [];
      const checked = new Set<string>();
      for (const link of links) {
        const url = new URL(link, page.url());
        if (url.origin !== origin) continue; // External navigation links are not followed.
        if (url.pathname === new URL(page.url()).pathname && url.hash) {
          const name = decodeURIComponent(url.hash.slice(1));
          // An element of the page, or a state its own scripts name (#conflict, #note=…).
          if (!ids.includes(name) && !scripts.some((script) => new RegExp(`["'\`#]${name.split("=")[0]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(script))) unresolved.push(link);
        } else {
          // Fetch a shared asset or target page once, not once per icon/link instance.
          url.hash = "";
          if (checked.has(url.href)) continue;
          checked.add(url.href);
          const response = await context.request.get(url.href, { maxRedirects: 0 });
          if (!response.ok()) unresolved.push(link);
          // Cross-page fragments may be JS router states (e.g. #research), not DOM ids.
        }
      }
      expect.soft([...new Set(unresolved)]).toEqual([]);
    });
    await test.step("static colours, tokens and CSS assets", async () => {
      const html = await readFile(`${directory}/${file}`, "utf8");
      const sources = new Map<string, string>();
      const visit = async (path: string): Promise<void> => {
        if (sources.has(path)) return;
        const css = await readFile(path, "utf8");
        sources.set(path, css);
        for (const match of css.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) await visit(resolve(path, "..", match[1]!));
      };
      for (const match of html.matchAll(/<link\b[^>]*href=["']([^"']+\.css)["'][^>]*>/g)) {
        if (!match[1]!.startsWith("http")) await visit(resolve(directory, match[1]!));
      }
      const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|\bstyle=["']([^"']*)["']/g)].map((m) => m[1] ?? `a { ${m[2]} }`).join("\n");
      sources.set(`${file}:inline`, inline);
      const defined = new Set([...sources.values()].flatMap((css) => [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!)));
      // Layout custom properties can also be initialized by the page's own scripts.
      for (const match of html.matchAll(/<script\b[^>]*src=["']([^"']+)["']/g)) {
        if (match[1]!.startsWith("http")) continue;
        const script = await readFile(resolve(directory, match[1]!), "utf8");
        for (const property of script.matchAll(/\.setProperty\(["'](--[\w-]+)["']/g)) defined.add(property[1]!);
      }
      const findings: string[] = [];
      for (const [path, css] of sources) {
        findings.push(...checkCss(css, defined).map((message) => `${path.replace(root, "")}: ${message}`));
        for (const ref of references(css)) {
          if (/^(?:data:|https?:|#)/.test(ref)) continue;
          const url = new URL(ref, `${origin}/${path.replace(`${root}docs/design/`, "")}`);
          if (!(await context.request.get(url.href, { maxRedirects: 0 })).ok()) findings.push(`${path.replace(root, "")}: missing asset ${ref}`);
        }
      }
      expect.soft(findings).toEqual([]);
    });
    expect.soft(forbidden, "requests outside the static server").toEqual([]);
    expect.soft(failed, "failed requests").toEqual([]);
    expect.soft(errors, "console and uncaught errors").toEqual([]);
  });
}

test("network guard rejects an unexpected remote request without sending it", async ({ page, context, origin }) => {
  const blocked: string[] = [];
  await guardNetwork(context, origin, blocked);
  await page.goto(`${origin}/mockups/index.html`);
  const result = await page.evaluate(async () => {
    try { await fetch("https://unexpected.invalid/probe"); return "escaped"; } catch { return "blocked"; }
  });
  expect(result).toBe("blocked");
  expect(blocked).toEqual(["https://unexpected.invalid/probe"]);
});

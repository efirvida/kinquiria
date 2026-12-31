import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFixtureProject } from "@kinquiria/workbench-server";
import { _electron as electron, expect, test } from "@playwright/test";
import { drawsFigure } from "./draws-figure.ts";
import { root } from "./fixtures.ts";
import { startedByAnother } from "./started-by-another.ts";

/**
 * The packaged app (T2.3): the same journey as `electron.spec.ts`, but the executable is the one electron-builder
 * produced, not the repository's Electron with the app directory as an argument.
 *
 * Skipped unless the binary exists. Build it with `pnpm --filter @kinquiria/workbench-app package:linux:dir` (or take the
 * unpacked AppImage: `Kinquiria-0.1.0-x86_64.AppImage --appimage-extract`), then either leave it at the default path or
 * name it: `KINQUIRIA_PACKAGED=/path/to/kinquiria pnpm --filter @kinquiria/ui-tests exec playwright test src/packaged.spec.ts`.
 * The packaged app has to run from where it is: nothing here points back into the repository's `dist/` or `node_modules`.
 */
const packaged =
  process.env.KINQUIRIA_PACKAGED ?? `${root}packages/workbench-app/release/linux-unpacked/kinquiria`;
const READER_PDF = `${root}tests/ui/fixtures/reader/okonkwo-2019.pdf`;

function isolatedEnvironment(dir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^ANTHROPIC|^OPENAI|^GEMINI|^WORKBENCH_|^KINQUIRIA_)/i.test(key)) continue;
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return {
    ...env,
    HOME: join(dir, "home"),
    XDG_CONFIG_HOME: join(dir, "config"),
    XDG_CACHE_HOME: join(dir, "cache"),
    XDG_DATA_HOME: join(dir, "data"),
    KINQUIRIA_HOME: join(dir, "global"),
  };
}

test.describe("packaged app", { tag: "@real" }, () => {
  test.skip(
    !existsSync(packaged),
    `no packaged binary at ${packaged}; build one with package:linux:dir or set KINQUIRIA_PACKAGED`,
  );

  test("another program starts it to work with a project, and no window opens (ADR-0083)", async ({}, info) => {
    test.skip(info.project.name === "dark", "one launch is enough; the package is not theme-specific");
    const dir = await mkdtemp(join(tmpdir(), "wb-packaged-mcp-"));
    const fixture = await createFixtureProject(join(dir, "fixture"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
    const other = startedByAnother(packaged, ["mcp", fixture.projectDir, ...headless], { ...isolatedEnvironment(dir), WORKBENCH_REGISTRY: fixture.registry });
    try {
      expect((await other.ask("tools/list")).result?.tools, "the person has let nobody in").toEqual([]);
      expect(other.other, "nothing but the protocol is written").toEqual([]);
    } finally {
      expect(await other.close()).toBe(0);
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  test("starts from the package, opens a project, and shows the Library, a text file, a PDF, a notebook and IBM Plex", async ({}, info) => {
    test.skip(info.project.name === "dark", "one launch is enough; the package is not theme-specific");
    test.setTimeout(180_000);
    const dir = await mkdtemp(join(tmpdir(), "wb-packaged-"));
    const fixture = await createFixtureProject(join(dir, "fixture"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
    mkdirSync(join(fixture.projectDir, "papers"), { recursive: true });
    copyFileSync(READER_PDF, join(fixture.projectDir, "papers", "okonkwo-2019.pdf"));
    mkdirSync(join(fixture.projectDir, "scripts"), { recursive: true });
    writeFileSync(join(fixture.projectDir, "scripts", "hello.py"), 'print("from the packaged app")\n');

    const app = await electron.launch({
      executablePath: packaged,
      args: ["--project", fixture.projectDir, "--enable-logging=stderr", ...(process.platform === "linux" ? ["--ozone-platform=headless"] : [])],
      env: { ...isolatedEnvironment(dir), WORKBENCH_TEST: "1", WORKBENCH_REGISTRY: fixture.registry, npm_config_registry: "http://127.0.0.1:9/", ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
      timeout: 90_000,
    });
    // The utility process inherits main's stdio, so one stream holds both.
    let stderr = "";
    app.process().stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    try {
      // Listeners and the init script go on the context, before the first window is read, so the page's first messages count.
      await app.context().addInitScript(() => {
        const seen: string[] = ((window as unknown as { __csp?: string[] }).__csp = []);
        document.addEventListener("securitypolicyviolation", (event) => seen.push(`${event.violatedDirective} ${event.blockedURI}`));
      });
      const page = await app.firstWindow();
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const foreign: string[] = [];
      page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
      page.on("pageerror", (error) => pageErrors.push(String(error)));
      page.on("request", (request) => { if (!/^(file|kq-file|data|blob):/.test(request.url())) foreign.push(request.url()); });
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900));

      await test.step("the renderer connects to the utility process", async () => {
        await expect(page.getByRole("status")).toContainText("Connected · protocol 1", { timeout: 60_000 });
        const mainPid = await app.evaluate(() => process.pid);
        const { serverPid } = await page.evaluate(() =>
          (window as unknown as { workbench: { request(m: string, p: object): Promise<{ serverPid: number }> } }).workbench.request("app.info", {}));
        expect(serverPid).not.toBe(mainPid);
        const resources = await app.evaluate(() => process.resourcesPath);
        info.annotations.push({ type: "resources", description: resources });
        expect(await app.evaluate(({ app: electronApp }) => electronApp.isPackaged)).toBe(true);
      });

      await test.step("the Library table lists the fixture's references", async () => {
        await page.evaluate(() => { location.hash = "#/library"; });
        const grid = page.getByRole("grid", { name: /^References in/ });
        await expect(grid.getByRole("row")).toHaveCount(19, { timeout: 30_000 });
        await expect(grid).toContainText("Reproducible runs");
      });

      await test.step("a figure is drawn, in the process of Electron", () => drawsFigure(page, fixture.projectDir));

      await test.step("a text file opens in Monaco", async () => {
        await page.evaluate(() => { location.hash = "#/files"; });
        const tree = page.getByRole("tree", { name: "Project files" });
        const open = async (name: string) => tree.getByRole("treeitem", { name: new RegExp(`^${name.replace(/[.]/g, "\\.")}`) });
        const folder = await open("scripts");
        await folder.click();
        await (await open("hello.py")).click();
        await expect(page.getByRole("main", { name: "File viewer" }).getByRole("tab", { name: "hello.py", selected: true })).toBeVisible();
        await expect(page.locator(".monaco-editor .view-lines")).toContainText("from the packaged app", { timeout: 30_000 });
      });

      await test.step("a PDF opens in the Reader (pdf.js and its worker)", async () => {
        await page.evaluate(() => { location.hash = `#/reader?path=${encodeURIComponent("papers/okonkwo-2019.pdf")}`; });
        await expect(page.getByRole("main").getByRole("article", { name: "Page 1 of okonkwo-2019" })).toBeVisible({ timeout: 30_000 });
        await expect(page.locator(".rd-slot[data-page='1'] canvas, .rd-slot[data-page='1'] .textLayer").first()).toBeVisible();
      });

      await test.step("a notebook opens", async () => {
        await page.evaluate(() => { location.hash = "#/notebook"; });
        // With no environment (the isolated home has none, and nothing may be fetched) the first-use screen comes first.
        const firstUse = page.getByRole("button", { name: "Not now" });
        await expect(firstUse).toBeVisible({ timeout: 30_000 });
        info.annotations.push({ type: "notebook, no environment", description: (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 500) });
        await firstUse.click();
        await expect(page.getByRole("region", { name: /^(Code|Text|Plain text) cell/ })).toHaveCount(3, { timeout: 30_000 });
      });

      await test.step("the npm that installs provider plugins comes in the package", async () => {
        // There is nobody at that address: the one that says so is npm.
        const said = await page.evaluate(() =>
          (window as unknown as { workbench: { request(m: string, p: object): Promise<unknown> } }).workbench.request("plugins.install", { name: "pi-nothing" }).then(() => "installed", (refusal) => JSON.stringify(refusal)));
        expect(said).toContain("the registry did not answer");
      });

      const fonts = await test.step("IBM Plex is loaded from the package", async () => {
        const loaded = await page.evaluate(async () => {
          await Promise.all(
            ['400 14px "IBM Plex Sans"', '600 14px "IBM Plex Sans"', '400 14px "IBM Plex Mono"', '400 14px "IBM Plex Serif"'].map((font) => document.fonts.load(font, "Aa")),
          );
          return [...document.fonts].filter((face) => face.status === "loaded").map((face) => `${face.family} ${face.weight} ${face.style}`);
        });
        expect(loaded.join("|")).toContain("IBM Plex Sans 400");
        expect(loaded.join("|")).toContain("IBM Plex Mono 400");
        expect(loaded.join("|")).toContain("IBM Plex Serif 400");
        return loaded;
      });
      info.annotations.push({ type: "document.fonts loaded", description: fonts.join(", ") });

      const cspViolations = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
      info.annotations.push({ type: "stderr (main and utility)", description: stderr.trim().slice(0, 4000) || "(empty)" });
      for (const note of info.annotations) console.log(`[${note.type}] ${note.description}`);
      expect(foreign, "requests to anything but file:, kq-file:, data:, blob:").toEqual([]);
      expect(pageErrors, "page errors").toEqual([]);
      expect(cspViolations, "CSP violations").toEqual([]);
      expect(consoleErrors, "console errors").toEqual([]);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

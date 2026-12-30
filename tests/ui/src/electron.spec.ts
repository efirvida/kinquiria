import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createFixtureProject } from "@kinquiria/workbench-server";
import { _electron as electron, expect, test } from "@playwright/test";
import { makeProjectFolder, root } from "./fixtures.ts";
import { opened } from "./startup-electron.ts";

const appDir = `${root}packages/workbench-app`;
const executablePath: string = createRequire(`${appDir}/package.json`)("electron");
const projectName = "electron-fixture";

function isolatedEnvironment(dir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^ANTHROPIC|^OPENAI|^GEMINI|^WORKBENCH_|^KINQUIRIA_HOME)/i.test(key)) continue;
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return { ...env, HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "config"),
    XDG_CACHE_HOME: join(dir, "cache"), XDG_DATA_HOME: join(dir, "data"),
    KINQUIRIA_HOME: join(dir, "global") };
}

type Bridge = {
  request(method: string, params: object): Promise<{ serverPid: number; projectName: string }>;
  subscribe(listener: (event: { event: string; data: unknown }) => void): () => void;
};

test("the built app connects renderer → preload → MessagePort → utility process", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; the process architecture is not theme-specific");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-"));
  const projectDir = join(dir, projectName);
  makeProjectFolder(projectDir);
  // Linux: Ozone's headless platform needs no display server (Electron 45 supports it; with only
  // show:false the launch exits when no display is reachable). WORKBENCH_TEST=1 also keeps the window hidden.
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const app = await electron.launch({
    executablePath,
    args: [appDir, "--project", projectDir, ...headless],
    env: { ...isolatedEnvironment(dir), WORKBENCH_TEST: "1", WORKBENCH_REGISTRY: join(dir, "global", "libraries.json"), ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await expect(page.getByTitle("Switch project", { exact: true })).toHaveText(projectName, { timeout: 30_000 });

    await test.step("the server runs in another process owned by main", async () => {
      const mainPid = await app.evaluate(() => process.pid);
      const events = await page.evaluate(async () => {
        const received: unknown[] = [];
        const stop = (window as unknown as { workbench: Bridge }).workbench.subscribe((event) => received.push(event));
        await (window as unknown as { workbench: Bridge }).workbench.request("app.ping", {});
        await new Promise((done) => setTimeout(done, 200));
        stop();
        return received;
      });
      expect(events).toEqual([{ event: "app.pinged", data: { at: expect.stringMatching(/^\d{4}-/) } }]);
      const { serverPid, projectName: name } = await page.evaluate(() =>
        (window as unknown as { workbench: Bridge }).workbench.request("app.info", {}));
      expect(name).toBe(projectName);
      expect(serverPid).not.toBe(mainPid);
      if (process.platform === "linux") {
        const stat = await readFile(`/proc/${serverPid}/stat`, "utf8");
        const parent = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
        expect(parent).toBe(mainPid);
      }
    });

    await test.step("the renderer has no Node API and one narrow bridge", async () => {
      const globals = await page.evaluate(() => ({
        require: typeof require, process: typeof process, module: typeof module,
        keys: Object.keys((window as unknown as { workbench: object }).workbench),
        electron: typeof (window as unknown as { electron?: unknown }).electron,
      }));
      expect(globals).toEqual({ require: "undefined", process: "undefined", module: "undefined", keys: ["request", "subscribe"], electron: "undefined" });
    });

    await test.step("window hardening, read from main", async () => {
      const prefs = await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]!;
        // Undocumented in Electron's typings, but present at runtime in 45.
        const contents = window.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> };
        return { ...contents.getLastWebPreferences(), visible: window.isVisible() } as Record<string, unknown>;
      });
      expect(prefs).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false, visible: false });
      expect(prefs.webSecurity).not.toBe(false);
    });
    expect(errors, "console errors").toEqual([]);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("the real app shows the fixture's references in the Library table, read through the utility process", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; the process architecture is not theme-specific");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-library-"));
  const fixture = await createFixtureProject(join(dir, "fixture"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
  // No model is configured: no provider key in the environment and an empty config home.
  const env = isolatedEnvironment(dir);
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const app = await electron.launch({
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
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    // A hidden headless window is 1 x 1 px; give it a real size so that clicks land.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900));
    await opened(page);
    await page.evaluate(() => { location.hash = "#/library"; });
    const grid = page.getByRole("grid", { name: /^References in/ });
    await expect(grid.getByRole("row")).toHaveCount(19, { timeout: 30_000 }); // header + 12 + 6
    await expect(grid).toContainText("Reduced order models for parametric flows");
    await page.getByRole("treeitem", { name: /^Lab shared/ }).click();
    await expect(grid.getByRole("row")).toHaveCount(7);
    await grid.getByRole("row").nth(1).click();
    await expect(page.getByRole("complementary", { name: "Dock", exact: true }).getByRole("heading", { level: 2 })).toBeVisible();
    await test.step("Choose folder… is offered, and asks main through the preload", async () => {
      await page.evaluate(() => { location.hash = "#/library/import"; });
      await expect(page.getByRole("button", { name: "Choose folder…" })).toBeVisible();
      // What says "Import a folder…" in a menu asks for the folder at once.
      await app.evaluate(({ dialog }) => {
        const asked = globalThis as unknown as { folders: number };
        asked.folders = 0;
        dialog.showOpenDialog = (async () => {
          asked.folders++;
          return { canceled: true, filePaths: [] };
        }) as never;
      });
      await page.getByRole("button", { name: "Add to the library" }).click();
      await page.getByRole("menuitem", { name: "Import a folder of PDFs…" }).click();
      const folders = () => app.evaluate(() => (globalThis as unknown as { folders: number }).folders);
      await expect.poll(folders).toBe(1);
      await expect(page.getByText("No folder chosen")).toBeVisible();
      // The bridge still has exactly two keys; the dialog travels as a request named dialog.chooseFolder.
      expect(await page.evaluate(() => Object.keys((window as unknown as { workbench: object }).workbench))).toEqual(["request", "subscribe"]);
    });
    expect(errors, "console errors").toEqual([]);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("with WORKBENCH_AGENT_SCRIPT set, one prompt round trip runs through the utility process", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; the process architecture is not theme-specific");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-agent-"));
  const fixture = await createFixtureProject(join(dir, "fixture"), { now: () => new Date("2026-10-25T10:00:00.000Z") });
  const env = isolatedEnvironment(dir);
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const app = await electron.launch({
    executablePath,
    args: [appDir, "--project", fixture.projectDir, ...headless],
    env: {
      ...env,
      WORKBENCH_TEST: "1",
      WORKBENCH_REGISTRY: fixture.registry,
      WORKBENCH_AGENT_SCRIPT: `${root}packages/workbench-server/src/fixtures/agent-demo.json`,
      XDG_CONFIG_HOME: join(dir, "config"),
      ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
    },
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900));
    await opened(page);
    await page.evaluate(() => { location.hash = "#/agent"; });
    await page.getByRole("button", { name: "Choose the kind of session" }).click({ timeout: 30_000 });
    await page.getByRole("menuitem", { name: "Research session", exact: true }).click();
    const box = page.getByRole("textbox", { name: "Ask the agent" });
    await box.fill("What does the thesis library say about mesh refinement?");
    await box.press("Enter");
    const log = page.getByRole("region", { name: "Conversation", exact: true });
    await expect(log).toContainText("Looked in your library");
    await log.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(log).toContainText("improves accuracy.");
    await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
    expect(errors, "console errors").toEqual([]);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("files and folders dropped by the system on the tree are copied into the folder under them", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough; what is copied is not theme-specific");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-drop-"));
  const projectDir = join(dir, projectName);
  makeProjectFolder(projectDir);
  await mkdir(join(projectDir, "data"));
  await writeFile(join(projectDir, "data", "a.csv"), "mine\n");
  await mkdir(join(dir, "run", "deep"), { recursive: true });
  await writeFile(join(dir, "run", "deep", "b.csv"), "2\n");
  await writeFile(join(dir, "a.csv"), "1\n");
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const app = await electron.launch({
    executablePath,
    args: [appDir, "--project", projectDir, ...headless],
    env: { ...isolatedEnvironment(dir), WORKBENCH_TEST: "1", WORKBENCH_REGISTRY: join(dir, "global", "libraries.json"), ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
    timeout: 60_000,
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTitle("Switch project", { exact: true })).toHaveText(projectName, { timeout: 30_000 });
    // A hidden headless window is 1 x 1 px.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1440, 900));
    await opened(page);
    const folder = page.getByRole("tree", { name: "Project files" }).locator('[data-path="data"]');
    const box = await folder.boundingBox();
    if (box === null) throw new Error("the folder is not drawn");
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // The drag that the system begins: it brings paths, which the page never sees.
    const system = await page.context().newCDPSession(page);
    const data = { items: [], files: [join(dir, "a.csv"), join(dir, "run")], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"] as const) await system.send("Input.dispatchDragEvent", { type, ...at, data });
    await expect(page.getByRole("contentinfo")).toContainText("2 items copied to data/.");
    expect(await readFile(join(projectDir, "data", "a-2.csv"), "utf8")).toBe("1\n");
    expect(await readFile(join(projectDir, "data", "a.csv"), "utf8")).toBe("mine\n");
    expect(await readFile(join(projectDir, "data", "run", "deep", "b.csv"), "utf8")).toBe("2\n");
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

/** The application as another program starts it: `kinquiria mcp <folder>`, spoken to over its input and output. */
function startedByAnother(projectDir: string, env: Record<string, string>, headless: string[]) {
  const child = spawn(executablePath, [appDir, "mcp", projectDir, ...headless], { env, stdio: ["pipe", "pipe", "ignore"] });
  const answers = new Map<number, (answer: { result?: { tools?: { name: string }[]; content?: { text: string }[] } }) => void>();
  const other: string[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const { id, ...answer } = JSON.parse(line);
      answers.get(id)?.(answer);
    } catch {
      other.push(line);
    }
  });
  let last = 0;
  const ask = (method: string, params: object = {}) =>
    new Promise<{ result?: { tools?: { name: string }[]; content?: { text: string }[] } }>((done) => {
      answers.set(++last, done);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: last, method, params })}\n`);
    });
  const ended = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
  return { ask, other, async close() { child.stdin.end(); return ended; } };
}

test("another program works with the project through the real app, closed and open", { tag: "@real" }, async ({}, info) => {
  test.skip(info.project.name === "dark", "one launch is enough");
  const dir = await mkdtemp(join(tmpdir(), "wb-electron-mcp-"));
  const fixture = await createFixtureProject(dir, { now: () => new Date() });
  const headless = process.platform === "linux" ? ["--ozone-platform=headless"] : [];
  const env = { ...isolatedEnvironment(dir), WORKBENCH_TEST: "1", WORKBENCH_REGISTRY: fixture.registry, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" };
  const open = () => electron.launch({ executablePath, args: [appDir, "--project", fixture.projectDir, ...headless], env, timeout: 60_000 });
  const claims = { name: "ledger_claims", arguments: {} };
  try {
    const before = startedByAnother(fixture.projectDir, env, headless);
    expect((await before.ask("tools/list")).result?.tools, "the person has let nobody in").toEqual([]);

    const app = await open();
    const page = await app.firstWindow();
    await expect(page.getByTitle("Switch project", { exact: true })).toHaveText("project", { timeout: 30_000 });
    const request = (method: string, params: object) =>
      page.evaluate(([method, params]) => (window as unknown as { workbench: Bridge }).workbench.request(method as string, params as object), [method, params] as const);
    await request("agent.outside.set", { does: "suggests", hidden: [] });
    const { command } = (await request("agent.outside.get", {})) as unknown as { command: string[] };
    expect(command.slice(-2)).toEqual(["mcp", fixture.projectDir]);
    expect((await before.ask("tools/list")).result?.tools?.map(({ name }) => name)).toContain("note_suggest");
    expect((await before.ask("tools/call", claims)).result?.content?.[0]?.text).toContain("claims");
    const { sessions } = (await request("agent.sessions", {})) as unknown as { sessions: { outside?: string }[] };
    expect(sessions.map(({ outside }) => outside), "it is seen in the window").toEqual(["Another program"]);
    await app.close();

    await expect(async () => {
      expect((await before.ask("tools/call", claims)).result?.content?.[0]?.text).toContain("claims");
    }).toPass({ timeout: 20_000 });
    expect(before.other, "nothing but the protocol is written").toEqual([]);
    expect(await before.close()).toBe(0);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

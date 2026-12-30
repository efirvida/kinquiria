import { createRequire } from "node:module";
import { access, mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { root } from "./fixtures.ts";

const appDir = `${root}packages/workbench-app`;
const executablePath: string = createRequire(`${appDir}/package.json`)("electron");

/** The computer of the mockups, whatever the tests run on. */
const SYSTEM = 'NAME="Fedora Linux"\nVERSION_ID=44\nID=fedora\n';

/** Writes it, for `WORKBENCH_OS_RELEASE`. */
export async function osRelease(dir: string): Promise<string> {
  const path = join(dir, "os-release");
  await writeFile(path, SYSTEM);
  return path;
}

/** The assistant of the first start does not open by itself (ADR-0090): only the tests of it want it. */
async function guideSeen(global: string) {
  await mkdir(global, { recursive: true });
  await writeFile(join(global, "settings.json"), JSON.stringify({ values: { "startup.guideSeen": true }, routing: {} }), { flag: "wx" }).catch(() => undefined);
}

/** A project opens in its files; until then, the place that a test goes to would be left for them. */
export const opened = (page: Page) => page.getByRole("tree", { name: "Project files" }).waitFor({ timeout: 30_000 });

/** Isolated HOME/config/registry; credentials are removed by key name, never read or printed. */
export async function launchStartup(dir: string, registry: string, script?: string, extra: Record<string, string> = {}, guide = false): Promise<ElectronApplication> {
  if (!guide) await guideSeen(dirname(registry));
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^ANTHROPIC|^OPENAI|^GEMINI|^WORKBENCH_|^KINQUIRIA_HOME)/i.test(key)) continue;
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return electron.launch({ executablePath,
    args: [appDir, ...(process.platform === "linux" ? ["--ozone-platform=headless"] : [])],
    env: { ...env, HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "config"),
      XDG_CACHE_HOME: join(dir, "cache"), XDG_DATA_HOME: join(dir, "data"),
      KINQUIRIA_HOME: join(dir, "global"), WORKBENCH_REGISTRY: registry,
      WORKBENCH_TEST: "1", WORKBENCH_OS_RELEASE: await osRelease(dir), ELECTRON_DISABLE_SECURITY_WARNINGS: "1",
      ...(script ? { WORKBENCH_AGENT_SCRIPT: script } : {}), ...extra }, timeout: 60_000 });
}

/** A provider that is connected, with the models of the mockups. Nothing answers at its address. */
export async function connectModels(global: string) {
  const models = ["Sonnet 5.5", "Opus 5.5", "Fable 5.1", "Haiku 5.5"].map((name) => ({ id: name.toLowerCase().replace(/[ .]/g, "-"), name, family: "claude" }));
  await writeFile(join(global, "providers.json"), JSON.stringify({ ollama: { id: "ollama", authMethod: "local", baseUrl: "http://127.0.0.1:9", connected: true, models } }));
}

/** Puts what isolating a command takes on a test's own PATH, when this computer has it. */
export async function linkIsolation(bin: string) {
  for (const name of ["bwrap", "socat", "rg", "which", "sh"])
    for (const from of [`/usr/bin/${name}`, `/bin/${name}`])
      if (await access(from).then(() => true, () => false)) { await symlink(from, join(bin, name)).catch(() => undefined); break; }
}

/** The native folder dialog answers with a folder: "Open project…" opens the project folder (ADR-0067 d.2). */
export async function chooseNativeFolder(app: ElectronApplication, path: string | null) {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: chosen === null, filePaths: chosen ? [chosen] : [] });
  }, path);
}

/** Process-local timing seam: queue only the real prepare request, never fabricate a reply.
 * The wrapper still imports the production utility entry and uses the real server/filesystem.
 * Main kills the same candidate on cancellation. No product flag or simulation control exists.
 */
export async function gatePreparation(app: ElectronApplication, dir: string) {
  const wrapper = join(dir, "prepare-gate.mjs");
  await writeFile(wrapper, `
const parent = process.parentPort;
const on = parent.on.bind(parent);
let release;
parent.on = (name, listener) => on(name, event => {
  if (event.data?.kind === 'startup-test:release') { release?.(event.data.failure); return; }
  for (const port of event.ports ?? []) {
    const listen = port.on.bind(port);
    port.on = (kind, callback) => listen(kind, message => {
      if (message.data?.method === 'project.prepare') {
        release = failure => failure
          ? port.postMessage({ id: message.data.id, ok: false, error: { code: 'controlled_preparation_failure', message: failure } })
          : callback(message);
        parent.postMessage({ kind: 'startup-test:held' });
      }
      else callback(message);
    });
  }
  listener(event);
});
await import(process.argv[process.argv.indexOf('--startup-real-entry') + 1]);
`);
  await app.evaluate(({ utilityProcess }, entry) => {
    const fork = utilityProcess.fork.bind(utilityProcess);
    utilityProcess.fork = ((real: string, args: string[] = [], options: any) => {
      // The application's own server (no project) prepares nothing.
      if (!args.includes("--project")) return fork(real, args, options);
      const child = fork(entry, [...args, "--startup-real-entry", real], options);
      (globalThis as any).startupCandidate = child;
      (globalThis as any).startupHeld = new Promise<void>((done) => {
        child.on("message", (message: any) => { if (message?.kind === "startup-test:held") done(); });
      });
      return child;
    }) as typeof utilityProcess.fork;
  }, wrapper);
}
export async function preparationHeld(app: ElectronApplication) {
  await app.evaluate(async () => {
    if (!(globalThis as any).startupHeld) throw new Error("No gated candidate was started");
    await (globalThis as any).startupHeld;
  });
}
export async function releasePreparation(app: ElectronApplication, failure?: string) {
  await preparationHeld(app);
  await app.evaluate((_electron, reason) => {
    (globalThis as any).startupCandidate.postMessage({ kind: "startup-test:release", failure: reason });
  }, failure);
}

export async function startupPage(app: ElectronApplication, theme: string) {
  const page = await app.firstWindow();
  await page.waitForLoadState("load");
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win?.setContentSize(1440, 900); win?.showInactive(); });
  await page.emulateMedia({ colorScheme: theme === "dark" ? "dark" : "light", reducedMotion: "reduce" });
  // Choose the theme in the theme menu, as a person does. The selector is modal, so the menu is
  // driven by DOM clicks (a reload would lose the renderer's port to the server).
  await page.locator('button[aria-label^="Theme:"]').waitFor();
  await page.evaluate(async (value) => {
    (document.querySelector('button[aria-label^="Theme:"]') as HTMLElement).click();
    for (let tries = 0; tries < 60; tries++) {
      const item = ([...document.querySelectorAll('[role="menuitemradio"]')] as HTMLElement[])
        .find((candidate) => candidate.textContent?.trim().toLowerCase() === value);
      if (item) { item.click(); return; }
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error("The theme menu did not offer " + value);
  }, theme);
  return page;
}

/** Headless Electron cannot answer page.screenshot (the window is never shown); ask the window for its pixels. */
export async function captureWindow(app: ElectronApplication, path: string) {
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]!.webContents;
    // A window that was never shown paints lazily: ask for a fresh frame, then take it.
    contents.invalidate();
    await new Promise((done) => setTimeout(done, 300));
    return (await contents.capturePage()).toPNG().toString("base64");
  });
  await writeFile(path, Buffer.from(png, "base64"));
}

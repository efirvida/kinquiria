import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  session,
  shell,
  utilityProcess,
} from "electron";
import { connectBrowser } from "./browser.js";

const flag = process.argv.indexOf("--project");
const projectDir = resolve(
  (flag >= 0 ? process.argv[flag + 1] : undefined) ??
    process.env.WORKBENCH_PROJECT ??
    process.cwd(),
);
const testMode = process.env.WORKBENCH_TEST === "1";
// Tests point at a registry of their own; otherwise it lives in the app's own hidden folder, ~/.gentle-science.
const registryPath = (): string =>
  resolve(
    process.env.WORKBENCH_REGISTRY ??
      join(process.env.GENTLE_SCIENCE_HOME ?? join(homedir(), ".gentle-science"), "libraries.json"),
  );

const rendererIndex = resolve(import.meta.dirname, "../renderer/index.html");
// The mark of the mockups (provisional, like the product name); packaging will derive the platform icons from it.
const icon = resolve(import.meta.dirname, "../../assets/icon.png");
const preload = resolve(import.meta.dirname, "../preload/preload.cjs");
const serverEntry = fileURLToPath(
  import.meta.resolve("@gentle-science/workbench-server/utility-entry"),
);

async function start(): Promise<void> {
  await app.whenReady();

  // The window asks for nothing: deny every permission, whatever the origin.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);

  // Without a script the agent is unavailable (ADR-0013 decision 20); tests and demos replay one.
  const agentScript = process.env.WORKBENCH_AGENT_SCRIPT;
  const server = utilityProcess.fork(
    serverEntry,
    [
      "--project",
      projectDir,
      "--registry",
      registryPath(),
      ...(agentScript ? ["--agent-script", resolve(agentScript)] : []),
    ],
    { serviceName: "workbench-server" },
  );
  app.on("will-quit", () => server.kill());

  // The window has no native menu bar; the app draws its own chrome. macOS keeps its menu, which
  // is where copy and paste live there.
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);

  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    show: !testMode,
    icon,
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });

  const home = pathToFileURL(rendererIndex);
  const isHome = (target: string) => {
    const url = new URL(target);
    return url.protocol === home.protocol && url.pathname === home.pathname;
  };
  // The native folder dialog is main's: the window asks, and receives a path or null.
  ipcMain.handle("dialog.chooseFolder", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openDirectory"],
      defaultPath: projectDir,
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // Likewise for a file of references: the window asks, and receives a path or null.
  ipcMain.handle("dialog.chooseFile", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      defaultPath: projectDir,
      filters: [
        { name: "References", extensions: ["bib", "ris", "json"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // A full text the person holds, to attach to a reference: the window asks, main shows the dialog.
  ipcMain.handle("dialog.chooseDocument", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [
        { name: "Full texts", extensions: ["pdf", "xml", "html", "htm"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // A web page the person asked to open (a DOI, or a site that wants a check): the system browser,
  // web addresses only, never a file or another scheme.
  ipcMain.handle("shell.openExternal", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const url = (params as { url?: unknown } | undefined)?.url;
    if (typeof url !== "string") return false;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    await shell.openExternal(parsed.toString());
    return true;
  });

  // The only window the page may open is the provider's own sign-in page, in the system browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/auth\.openai\.com\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!isHome(url)) event.preventDefault();
  });
  window.webContents.on("will-redirect", (event, url) => {
    if (!isHome(url)) event.preventDefault();
  });

  await window.loadFile(rendererIndex);

  // One end to the server, the other to the window. No TCP port is opened.
  const { port1, port2 } = new MessageChannelMain();
  server.postMessage(null, [port1]);
  window.webContents.postMessage("workbench:port", null, [port2]);
  // And a third port for the browser that gets full texts (ADR-0028 decision 4).
  connectBrowser(server, window);
}

app.on("window-all-closed", () => app.quit());
start().catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});

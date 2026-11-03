import { basename, dirname, join, resolve } from "node:path";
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
import {
  appConfigDirectory,
  appDataDirectory,
  createProjectLifecycle,
  explicitProject,
  type ProjectBackend,
  projectHistoryPath,
} from "./project-lifecycle.js";
import { createProjectProcess } from "./project-process.js";

const projectDir = explicitProject(process.argv, process.env);
// Settings and Electron's own state live in the configuration folder, the person's libraries and shared data in the
// data folder.
if (!process.env.WORKBENCH_REGISTRY) {
  app.setName("kinquiria");
  app.setPath("userData", appConfigDirectory());
}
const testMode = process.env.WORKBENCH_TEST === "1";
// Tests point at a registry of their own; otherwise it lives in the data folder (appDataHome in the harness).
const registryPath = (): string =>
  resolve(process.env.WORKBENCH_REGISTRY ?? join(appDataDirectory(), "libraries.json"));

const rendererIndex = resolve(import.meta.dirname, "../renderer/index.html");
// The mark of the mockups; packaging will derive the platform icons from it.
const icon = resolve(import.meta.dirname, "../../assets/icon.png");
const preload = resolve(import.meta.dirname, "../preload/preload.cjs");
const serverEntry = fileURLToPath(import.meta.resolve("@kinquiria/workbench-server/utility-entry"));

async function start(): Promise<void> {
  await app.whenReady();

  // The window asks for nothing: deny every permission, whatever the origin.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);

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
  let dialogProjectDir = projectDir;
  // The native folder dialog is main's: the window asks, and receives a path or null.
  ipcMain.handle("dialog.chooseFolder", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openDirectory"],
      ...(dialogProjectDir ? { defaultPath: dialogProjectDir } : {}),
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // A project is opened by its descriptor: the person picks `project.yaml`, the window receives the folder that
  // holds it (or null), so the file browser lands on the project and the rest of the app keeps working with folders.
  ipcMain.handle("dialog.chooseProject", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      ...(dialogProjectDir ? { defaultPath: dialogProjectDir } : {}),
      filters: [
        { name: "Kinquiria project", extensions: ["yaml"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    const file = chosen.canceled ? undefined : chosen.filePaths[0];
    return file !== undefined && basename(file) === "project.yaml" ? dirname(file) : null;
  });

  // Likewise for a file of references: the window asks, and receives a path or null.
  ipcMain.handle("dialog.chooseFile", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      ...(dialogProjectDir ? { defaultPath: dialogProjectDir } : {}),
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

  const historyFile = projectHistoryPath(process.env, app.getPath("userData"));
  const projects = createProjectLifecycle({
    history: historyFile,
    registry: registryPath(),
    start: (path, signal) => startProjectServer(path, signal, window),
    explicit: projectDir !== undefined,
  });
  let flushed = false;
  let quitting = false;
  app.on("before-quit", (event) => {
    if (flushed) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    void projects
      .close()
      .catch((error: unknown) => {
        console.error("Project shutdown failed", error);
        process.exitCode = 1;
      })
      .finally(() => {
        flushed = true;
        if (process.exitCode) app.exit(Number(process.exitCode));
        else app.quit();
      });
  });

  // Keep the renderer port stable; main owns the replaceable server connection.
  const { port1, port2 } = new MessageChannelMain();
  projects.subscribe((event) => {
    if (event.event === "project.changed") {
      dialogProjectDir = (event.data as { active: { path: string } | null }).active?.path;
    }
    if (!window.isDestroyed()) port1.postMessage(event);
  });
  // An explicit project starts opening once the window has asked for the session: it is subscribed by then,
  // so every step of the preparation reaches it.
  let explicitOpened = false;
  port1.on("message", (event) => {
    void projects.handle(event.data).then((response) => {
      if (!window.isDestroyed()) port1.postMessage(response);
      if (
        projectDir &&
        !explicitOpened &&
        (event.data as { method?: unknown } | null)?.method === "project.session"
      ) {
        explicitOpened = true;
        void projects.restore(projectDir).catch((error: unknown) => {
          console.error(`Could not open ${projectDir}:`, error);
        });
      }
    });
  });
  port1.start();
  await window.loadFile(rendererIndex);
  window.webContents.postMessage("workbench:port", null, [port2]);
  window.on("closed", () => port1.close());
}

/** Candidate server and its browser remain private to main; the renderer port is never rebound. */
async function startProjectServer(
  path: string,
  signal: AbortSignal,
  window: BrowserWindow,
): Promise<ProjectBackend> {
  const agentScript = process.env.WORKBENCH_AGENT_SCRIPT;
  const server = utilityProcess.fork(
    serverEntry,
    [
      "--project",
      path,
      "--registry",
      registryPath(),
      // With a registry of its own (tests) everything stays beside it; otherwise settings and keys are configuration.
      ...(process.env.WORKBENCH_REGISTRY ? [] : ["--config-dir", appConfigDirectory()]),
      ...(agentScript ? ["--agent-script", resolve(agentScript)] : []),
    ],
    { serviceName: "workbench-server" },
  );
  const { port1, port2 } = new MessageChannelMain();
  const backend = createProjectProcess({ server, port: port2, signal });
  try {
    server.postMessage(null, [port1]);
    connectBrowser(server, window);
    return backend;
  } catch (error) {
    await backend.close();
    throw error;
  }
}

app.on("window-all-closed", () => app.quit());
start().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
  app.quit();
});

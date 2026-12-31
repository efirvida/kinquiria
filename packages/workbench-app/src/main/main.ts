import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  Notification,
  nativeImage,
  protocol,
  session,
  shell,
  utilityProcess,
} from "electron";
import { connectBrowser } from "./browser.js";
import { outsideCommand, outsideFolder, serveOutside } from "./outside-program.js";
import {
  appConfigDirectory,
  appDataDirectory,
  createProjectLifecycle,
  explicitProject,
  type ProjectBackend,
  projectHistoryPath,
} from "./project-lifecycle.js";
import { createProjectProcess } from "./project-process.js";
import { dictionaries, textMenu, type Writing, writingOf } from "./text-menu.js";
import { connectTrash } from "./trash.js";
import { createCloseGate } from "./window-close.js";

// `kq-file:` serves the project's bytes to the window (ADR-0060, Stream): images, media and PDFs without a base64
// round trip. It must be declared before the app is ready. `corsEnabled` lets the window's `fetch` read it, `stream`
// lets a media element seek by `Range`; it is not `bypassCSP`, so the page's policy still applies to it.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "kq-file",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const outside = outsideFolder(process.argv, app.isPackaged);
const projectDir = outside === undefined ? explicitProject(process.argv, process.env) : undefined;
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
/** The longest picture that is copied, in characters of base64: about 48 MB of PNG. */
const MAX_COPIED_IMAGE = 64 * 1024 * 1024;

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

  // `kq-file://project/<path>`: the open project's files, through the server's own reader (confinement, `Range`, 416,
  // the format's type, `nosniff`). The path is read from the raw URL so a `..` is refused, not folded away.
  const projectPrefix = "kq-file://project/";
  let streamer:
    | {
        dir: string;
        serve: ReturnType<typeof import("@kinquiria/workbench-server").createFileStreamer>["serve"];
      }
    | undefined;
  protocol.handle("kq-file", async (request) => {
    const refuse = (status: number) => new Response(null, { status });
    if (!request.url.startsWith(projectPrefix) || dialogProjectDir === undefined)
      return refuse(404);
    let path: string;
    try {
      path = decodeURIComponent(request.url.slice(projectPrefix.length).split(/[?#]/, 1)[0] ?? "");
    } catch {
      return refuse(400);
    }
    if (streamer?.dir !== dialogProjectDir) {
      const { createFileStreamer } = await import("@kinquiria/workbench-server");
      streamer = {
        dir: dialogProjectDir,
        serve: createFileStreamer({ projectDir: dialogProjectDir }).serve,
      };
    }
    const answer = await streamer.serve({
      path,
      range: request.headers.get("range") ?? undefined,
      method:
        request.method === "HEAD" ? "HEAD" : request.method === "GET" ? "GET" : ("OTHER" as "GET"),
    });
    return new Response(
      answer.body === undefined
        ? null
        : (Readable.toWeb(answer.body) as unknown as ConstructorParameters<typeof Response>[0]),
      // The window is a `file:` page: its origin is opaque, so a `fetch` of this scheme needs CORS to read it.
      { status: answer.status, headers: { ...answer.headers, "Access-Control-Allow-Origin": "*" } },
    );
  });
  // The native folder dialog is main's: the window asks, and receives a path or null.
  ipcMain.handle("dialog.chooseFolder", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openDirectory"],
      ...(dialogProjectDir ? { defaultPath: dialogProjectDir } : {}),
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // Likewise for a file of references: the window asks, and receives a path or null.
  ipcMain.handle("dialog.chooseFile", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      ...(dialogProjectDir ? { defaultPath: dialogProjectDir } : {}),
      filters: [
        { name: "References", extensions: ["bib", "ris", "json", "pdf"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // The library a person has in EndNote. On some computers it is a folder that the dialog shows as a file.
  ipcMain.handle("dialog.chooseEndnote", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [
        { name: "EndNote", extensions: ["enl", "enlx", "xml"] },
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

  // A controlled vocabulary, to match with the keywords of a library.
  ipcMain.handle("dialog.chooseVocabulary", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [
        { name: "Vocabularies", extensions: ["rdf", "skos", "xml", "ttl", "nt", "csv", "tsv"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // A copy to review, which becomes a project of its own (ADR-0086).
  ipcMain.handle("dialog.chooseReview", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [{ name: "Review files", extensions: ["kqreview"] }],
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // A whole library that somebody exported (ADR-0112), which becomes one of the person's.
  ipcMain.handle("dialog.chooseLibrary", async (event) => {
    if (event.sender !== window.webContents) return null;
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile"],
      filters: [{ name: "Libraries", extensions: ["kqlibrary"] }],
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // The key of a computer by SSH (ADR-0087): only its path is taken. The folder where they are is hidden.
  ipcMain.handle("dialog.chooseKey", async (event) => {
    if (event.sender !== window.webContents) return null;
    const { join } = await import("node:path");
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile", "showHiddenFiles"],
      defaultPath: join(app.getPath("home"), ".ssh"),
    });
    return chosen.canceled || chosen.filePaths[0] === undefined ? null : chosen.filePaths[0];
  });

  // A file the person keeps outside the project: they say where, and only what they chose is written. The name it got, or null.
  ipcMain.handle("dialog.saveFile", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return null;
    const { name, data } = (params ?? {}) as { name?: unknown; data?: unknown };
    if (typeof name !== "string" || typeof data !== "string") return null;
    const { basename, extname } = await import("node:path");
    const { writeFile } = await import("node:fs/promises");
    const ext = extname(name).slice(1);
    const chosen = await dialog.showSaveDialog(window, {
      defaultPath: basename(name),
      ...(ext === "" ? {} : { filters: [{ name: ext, extensions: [ext] }] }),
    });
    if (chosen.canceled || !chosen.filePath) return null;
    await writeFile(chosen.filePath, Buffer.from(data, "base64"));
    return basename(chosen.filePath);
  });

  // Files for the project (the drop zone of Start, the tree of Files): the ones dropped on the window, or those chosen in the
  // system's dialog. They are copied into the project folder, or the folder of it named in `to`; null when the person cancelled the dialog.
  ipcMain.handle("files.add", async (event, params: unknown) => {
    if (event.sender !== window.webContents || dialogProjectDir === undefined) return null;
    const { addFiles } = await import("./add-files.js");
    const { files: dropped, to } = (params ?? {}) as { files?: unknown; to?: unknown };
    if (Array.isArray(dropped))
      return addFiles(dialogProjectDir, dropped, typeof to === "string" ? to : "");
    const chosen = await dialog.showOpenDialog(window, {
      properties: ["openFile", "multiSelections"],
    });
    return chosen.canceled ? null : addFiles(dialogProjectDir, chosen.filePaths);
  });

  // The size of the interface (ADR-0065 decision 2): the shell's zoom factor. The window asks with one of the five
  // percentages; anything else is refused here, and nothing else about the window can be changed from the page.
  ipcMain.handle("appearance.setZoom", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const percent = (params as { percent?: unknown } | undefined)?.percent;
    if (![85, 100, 115, 130, 150].includes(percent as number)) return false;
    window.webContents.setZoomFactor((percent as number) / 100);
    return true;
  });

  // The menu of a field and of a selected text, where the page draws none of its own (ADR-0109 item 10).
  let writing: Writing | undefined;
  ipcMain.handle("window.writing", (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    writing = writingOf(params);
    const { session: of } = window.webContents;
    // The system of a Mac chooses the language by what is written.
    if (writing !== undefined && process.platform !== "darwin")
      of.setSpellCheckerLanguages(
        dictionaries(writing.language, of.availableSpellCheckerLanguages),
      );
    return writing !== undefined;
  });
  window.webContents.on("context-menu", (_event, pressed) => {
    if (writing === undefined) return;
    const rows = textMenu(pressed, writing.words, {
      replace: (word) => window.webContents.replaceMisspelling(word),
      learn: (word) => window.webContents.session.addWordToSpellCheckerDictionary(word),
    });
    if (rows.length > 0) Menu.buildFromTemplate(rows).popup({ window });
  });

  // A figure the person copies as an image: the page has no permission of its own for the clipboard.
  ipcMain.handle("clipboard.writeImage", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const png = (params as { png?: unknown } | undefined)?.png;
    if (typeof png !== "string" || png.length > MAX_COPIED_IMAGE) return false;
    const image = nativeImage.createFromBuffer(Buffer.from(png, "base64"));
    if (image.isEmpty()) return false;
    await clipboard.write([
      new ClipboardItem({ "image/png": new Blob([new Uint8Array(image.toPNG())]) }),
    ]);
    return true;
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

  // What Settings › Notifications asks for outside the window (ADR-0013 decision 16). The page has no permission of its own.
  ipcMain.handle("shell.notify", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const { title, body, sound } = (params ?? {}) as Record<string, unknown>;
    if (typeof title !== "string") {
      if (sound === true) shell.beep();
      return true;
    }
    if (!Notification.isSupported()) return false;
    const message = new Notification({
      title: title.slice(0, 200),
      body: typeof body === "string" ? body.slice(0, 500) : "",
      silent: sound !== true,
      icon,
    });
    message.on("click", () => {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    });
    message.show();
    return true;
  });

  // The folder of a library, or the file of one that was exported, shown in the file manager: it is only revealed there, never opened or run.
  ipcMain.handle("shell.showFolder", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const path = (params as { path?: unknown } | undefined)?.path;
    const { isAbsolute } = await import("node:path");
    if (typeof path !== "string" || !isAbsolute(path)) return false;
    const { stat } = await import("node:fs/promises");
    if ((await stat(path).catch(() => undefined)) === undefined) return false;
    shell.showItemInFolder(path);
    return true;
  });

  /** The absolute path of a project path that exists inside the project, or undefined (never a link out of it). */
  const insideProject = async (params: unknown): Promise<string | undefined> => {
    const path = (params as { path?: unknown } | undefined)?.path;
    if (typeof path !== "string" || path === "" || dialogProjectDir === undefined) return undefined;
    const { resolve, relative, isAbsolute } = await import("node:path");
    const { realpath } = await import("node:fs/promises");
    try {
      const root = await realpath(dialogProjectDir);
      const target = await realpath(resolve(root, path));
      const inside = relative(root, target);
      return inside === "" || inside.startsWith("..") || isAbsolute(inside) ? undefined : target;
    } catch {
      return undefined;
    }
  };

  // A project file the person asked to open in the application the system uses for it. A program is refused: this opens
  // documents, it never runs code.
  ipcMain.handle("shell.openPath", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const target = await insideProject(params);
    if (
      target === undefined ||
      /\.(exe|bat|cmd|com|msi|scr|ps1|sh|bash|app|desktop|command|jar|appimage)$/i.test(target)
    )
      return false;
    return (await shell.openPath(target)) === "";
  });
  // The description of a project that cannot be opened because of an error in it: that one file of a folder, and no other.
  ipcMain.handle("shell.openDescription", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const project = (params as { project?: unknown } | undefined)?.project;
    const { isAbsolute } = await import("node:path");
    if (typeof project !== "string" || !isAbsolute(project)) return false;
    const { layoutPath } = await import("@kinquiria/workbench-server");
    const { lstat } = await import("node:fs/promises");
    const file = layoutPath(project, "projectFile");
    if (!(await lstat(file).catch(() => undefined))?.isFile()) return false;
    return (await shell.openPath(file)) === "";
  });
  // "Show in the file manager": the folder opens with the file or folder selected; nothing is run.
  // The person's own publisher rules (ADR-0070): their folder, made when it is not there yet, or one of its files.
  ipcMain.handle("shell.openRules", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const file = (params as { path?: unknown } | undefined)?.path;
    const { dirname, resolve } = await import("node:path");
    const { mkdir, lstat } = await import("node:fs/promises");
    const { layoutPath } = await import("@kinquiria/workbench-server");
    const own = resolve(appConfigDirectory(), "publisher-profiles");
    if (file === undefined) {
      await mkdir(own, { recursive: true });
      return (await shell.openPath(own)) === "";
    }
    if (typeof file !== "string" || !/\.ya?ml$/i.test(file)) return false;
    const folders = [own];
    if (dialogProjectDir !== undefined)
      folders.push(layoutPath(dialogProjectDir, "applicationFolder", "publisher-profiles"));
    if (resolve(file) !== file || !folders.includes(dirname(file))) return false;
    if (!(await lstat(file).catch(() => undefined))?.isFile()) return false;
    return (await shell.openPath(file)) === "";
  });

  ipcMain.handle("shell.showPath", async (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    const target = await insideProject(params);
    if (target === undefined) return false;
    shell.showItemInFolder(target);
    return true;
  });

  // Nothing here connects browsers to each other (WebRTC), and a page of a cell's output must not either (output-frame.html).
  window.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");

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
    example: join(app.getAppPath(), "example"),
    registry: registryPath(),
    start: (path, signal) => startProjectServer(path, signal, window),
    explicit: projectDir !== undefined,
    application: () => startServer(["--application"], new AbortController().signal),
  });
  // Closing the window, or quitting, with unsaved text asks the page first (ADR-0066 settlement 4): the page reports how many
  // files hold unsaved text, a close with some is held, and the window closes when the page answers `window.close`.
  let page: Electron.MessagePortMain | undefined;
  const tellPage = (message: unknown) => {
    if (!window.isDestroyed()) page?.postMessage(message);
  };
  const closeGate = createCloseGate({
    ask: () => {
      tellPage({ event: "window.closing", data: {} });
    },
    allow: () => {
      if (!window.isDestroyed()) window.close();
    },
  });
  window.on("close", (event) => closeGate.onClose(event));
  // A page that reloads or crashes holds nothing any more: it can never leave the window stuck open. A change of the address
  // inside the page (the rail's links change the hash) is not a reload: the page and what it holds are still there.
  window.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) closeGate.reset();
  });
  window.webContents.on("render-process-gone", () => closeGate.reset());
  ipcMain.handle("window.unsaved", (event, params: unknown) => {
    if (event.sender !== window.webContents) return false;
    closeGate.setUnsaved((params as { count?: unknown } | undefined)?.count);
    return true;
  });
  ipcMain.handle("window.close", (event) => {
    if (event.sender !== window.webContents) return false;
    closeGate.confirm();
    return true;
  });
  ipcMain.handle("window.stay", (event) => {
    if (event.sender !== window.webContents) return false;
    closeGate.cancel();
    return true;
  });
  let flushed = false;
  let quitting = false;
  app.on("before-quit", (event) => {
    if (flushed) return;
    // Quitting with unsaved text asks first, before the project is flushed and closed.
    closeGate.onClose(event);
    if (event.defaultPrevented) return;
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

  // The page keeps one port; main owns the replaceable server connection.
  projects.subscribe((event) => {
    if (event.event === "project.changed") {
      dialogProjectDir = (event.data as { active: { path: string } | null }).active?.path;
    }
    tellPage(event);
  });
  // An explicit project starts opening once the window has asked for the session: it is subscribed by then,
  // so every step of the preparation reaches it.
  let explicitOpened = false;
  const connectPage = () => {
    const { port1, port2 } = new MessageChannelMain();
    page?.close();
    page = port1;
    port1.on("message", (event) => {
      void projects.handle(event.data).then((response) => {
        if (page === port1) tellPage(response);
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
    window.webContents.postMessage("workbench:port", null, [port2]);
  };
  // A page that is loaded again (Reload in the menu of macOS) has lost its port with everything else: it gets another.
  window.webContents.on("did-finish-load", connectPage);
  window.on("closed", () => page?.close());
  await window.loadFile(rendererIndex);
}

/** A server in its own process, on its own port; `connected` gives it what else it needs before it is used. */
async function startServer(
  args: readonly string[],
  signal: AbortSignal,
  connected?: (server: Electron.UtilityProcess) => void,
): Promise<ProjectBackend> {
  const server = utilityProcess.fork(
    serverEntry,
    [
      ...args,
      "--registry",
      registryPath(),
      ...(app.isPackaged && !process.env.WORKBENCH_REGISTRY ? ["--installed"] : []),
      // With a registry of its own (tests) everything stays beside it; otherwise settings and keys are configuration.
      ...(process.env.WORKBENCH_REGISTRY ? [] : ["--config-dir", appConfigDirectory()]),
    ],
    { serviceName: "workbench-server" },
  );
  const { port1, port2 } = new MessageChannelMain();
  const backend = createProjectProcess({ server, port: port2, signal });
  try {
    server.postMessage(null, [port1]);
    connected?.(server);
    return backend;
  } catch (error) {
    await backend.close();
    throw error;
  }
}

/** Candidate server and its browser remain private to main; the renderer port is never rebound. */
function startProjectServer(
  path: string,
  signal: AbortSignal,
  window: BrowserWindow,
): Promise<ProjectBackend> {
  const agentScript = process.env.WORKBENCH_AGENT_SCRIPT;
  return startServer(
    [
      "--project",
      path,
      "--outside-command",
      JSON.stringify(
        outsideCommand(path, {
          packaged: app.isPackaged,
          appPath: app.getAppPath(),
          env: process.env,
        }),
      ),
      ...(agentScript ? ["--agent-script", resolve(agentScript)] : []),
    ],
    signal,
    (server) => {
      connectBrowser(server, window);
      connectTrash(server, path);
    },
  );
}

app.on("window-all-closed", () => app.quit());
if (outside === undefined)
  start().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
    app.quit();
  });
else {
  app.disableHardwareAcceleration();
  app.dock?.hide();
  void serveOutside(outside).then((code) => app.exit(code));
}

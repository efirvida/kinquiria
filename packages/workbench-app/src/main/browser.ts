/**
 * The workbench's browser for getting full texts (ADR-0028 decision 4). Its session is its own and
 * lasting, kept apart from the app window's. Requests go through it, with its cookies and its own
 * user agent. A robot check is shown in a visible window for the person to pass; the app never
 * solves it or interacts with it. The window closes by itself once the page no longer shows a
 * check, and closing it skips the site.
 */

import {
  type BrowserHost,
  serveBrowser,
  showsCheck,
} from "@gentle-science/workbench-server/browser";
import { type BaseWindow, BrowserWindow, MessageChannelMain, session } from "electron";

const PARTITION = "persist:fulltexts";
/** How often the window looks whether the check is passed; it reads the page, it does not touch it. */
const LOOK_EVERY_MS = 1000;
let windows: Promise<unknown> = Promise.resolve();

function host(parent: BaseWindow): BrowserHost {
  const browserSession = session.fromPartition(PARTITION);
  // The pages ask for nothing more than any web page: no camera, microphone, notifications.
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  return {
    async fetch(url, binary, headers, signal) {
      const response = await browserSession.fetch(url, {
        ...(headers ? { headers: { ...headers } } : {}),
        signal,
      });
      const answer = {
        status: response.status,
        url: response.url,
        headers: Object.fromEntries(response.headers),
      };
      return binary
        ? { ...answer, bytes: new Uint8Array(await response.arrayBuffer()) }
        : { ...answer, body: await response.text() };
    },

    challenge(url, signal) {
      // One window at a time, whoever asks: the server's queue already holds this, main does too.
      const turn = windows.then(() => showCheck(url, signal));
      windows = turn.catch(() => undefined);
      return turn;
    },
  };

  function showCheck(url: string, signal: AbortSignal): Promise<"passed" | "skipped"> {
    if (signal.aborted) return Promise.resolve("skipped");
    return new Promise((resolve) => {
      let settled = false;
      let site = url;
      try {
        site = new URL(url).host;
      } catch {
        // The address is shown as given.
      }
      const window = new BrowserWindow({
        parent,
        width: 1100,
        height: 820,
        title: `Confirm you are not a robot — ${site}`,
        autoHideMenuBar: true,
        webPreferences: {
          session: browserSession,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      // The page may not open more windows; it may navigate (a check redirects to the article).
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      const settle = (result: "passed" | "skipped") => {
        if (settled) return;
        settled = true;
        clearInterval(look);
        resolve(result);
        if (!window.isDestroyed()) window.close();
      };
      window.on("closed", () => settle("skipped"));
      // A blank window before the page arrives shows no check either: look only after a page loaded.
      let loaded = false;
      window.webContents.on("dom-ready", () => {
        if (/^https?:/.test(window.webContents.getURL())) loaded = true;
      });
      signal.addEventListener("abort", () => settle("skipped"), { once: true });
      // Pages with adverts may never finish loading: look whenever a page is there, and take the
      // check as passed after two looks in a row that show none (not a flash between pages).
      let clear = 0;
      const look = setInterval(() => {
        if (window.isDestroyed() || !loaded) return;
        void window.webContents
          .executeJavaScript("document.documentElement.outerHTML", true)
          .then((html: unknown) => {
            if (typeof html !== "string") return;
            clear = showsCheck(html, window.webContents.getURL()) ? 0 : clear + 1;
            if (clear >= 2) settle("passed");
          })
          .catch(() => undefined);
      }, LOOK_EVERY_MS);
      void window.loadURL(url).catch(() => undefined);
    });
  }
}

/** Give the server its browser: one more port, marked as the browser's. */
export function connectBrowser(server: Electron.UtilityProcess, parent: BaseWindow): void {
  const { port1, port2 } = new MessageChannelMain();
  server.postMessage({ kind: "browser" }, [port1]);
  serveBrowser(
    {
      postMessage: (message) => port2.postMessage(message),
      onMessage: (callback) => port2.on("message", (event) => callback(event.data)),
    },
    host(parent),
  );
  port2.start();
}

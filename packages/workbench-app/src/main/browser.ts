/**
 * The workbench's browser for getting full texts (ADR-0028 decision 4). Its session is its own and
 * lasting, kept apart from the app window's. Requests go through it as a browser makes them: pages
 * load in a hidden window and files come through its downloads, with its cookies and its own user
 * agent. A robot check is shown in a visible window for the person to pass; the app never
 * solves it or interacts with it. The window closes by itself once the page no longer shows a
 * check, and closing it skips the site.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type BrowserHost,
  ClearLooks,
  type Look,
  readPage,
  serveBrowser,
} from "@kinquiria/workbench-server/browser";
import { type BaseWindow, BrowserWindow, MessageChannelMain, session } from "electron";

const PARTITION = "persist:fulltexts";
/** How often the window looks whether the check is passed; it reads the page, it does not touch it. */
const LOOK_EVERY_MS = 1000;
/** The hidden page is looked at this often until it shows no check. */
const READ_EVERY_MS = 500;
let windows: Promise<unknown> = Promise.resolve();
/** Hidden page loads and downloads at a time; the server's own limits stay below this anyway. */
const SLOTS = 2;
/** A page or a file that has not come after this long is given up, like any slow request. */
const REQUEST_MS = 60_000;

export function browserHost(parent: BaseWindow): BrowserHost {
  const browserSession = session.fromPartition(PARTITION);
  // The pages ask for nothing more than any web page: no camera, microphone, notifications.
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));

  let busy = 0;
  const waiting: (() => void)[] = [];

  return {
    // As a browser asks, not as a script: a check's pass holds for page loads and downloads, and
    // a check page refuses script-style requests even once passed (observed on Wiley, 2026-10-27).
    fetch(url, binary, _headers, signal, afterPass) {
      return withSlot<Awaited<ReturnType<BrowserHost["fetch"]>>>(() =>
        binary ? download(url, signal) : navigate(url, signal, afterPass === true),
      );
    },

    challenge(url, signal) {
      // One window at a time, whoever asks: the server's queue already holds this, main does too.
      const turn = windows.then(() => showCheck(url, signal));
      windows = turn.catch(() => undefined);
      return turn;
    },
  };

  async function withSlot<T>(work: () => Promise<T>): Promise<T> {
    if (busy >= SLOTS) await new Promise<void>((resolve) => waiting.push(resolve));
    else busy++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  }

  /**
   * Load a page in a hidden window of the session and read it at dom-ready, as it is: a check is
   * returned as a check, for the person's window. Only when the server says the person has passed
   * this site (`afterPass`) is the page given up to ten seconds to clear (two clear looks, as in
   * the visible window), for the redirect interstitial that follows a pass. It only looks: it
   * never touches the page, and never waits out a check on a site not passed.
   */
  function navigate(url: string, signal: AbortSignal, afterPass: boolean) {
    return new Promise<{
      status: number;
      url: string;
      headers: Record<string, string>;
      body: string;
    }>((resolve, reject) => {
      const page = new BrowserWindow({
        show: false,
        webPreferences: { session: browserSession, sandbox: true, contextIsolation: true },
      });
      page.webContents.setAudioMuted(true);
      page.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      let status = 0;
      let finished = false;
      const end = (error?: Error) => {
        if (finished) return;
        finished = true;
        clearTimeout(limit);
        if (error) {
          if (!page.isDestroyed()) page.destroy();
          reject(error);
          return;
        }
        const lookAtPage = async (): Promise<Look | undefined> => {
          if (page.isDestroyed()) return undefined;
          const html: unknown = await page.webContents.executeJavaScript(
            "document.documentElement.outerHTML",
            true,
          );
          return typeof html === "string" ? { html, url: page.webContents.getURL() } : undefined;
        };
        void readPage(lookAtPage, { afterPass, everyMs: READ_EVERY_MS, signal })
          .then((read) => {
            if (read === undefined) throw new Error("the page could not be read");
            resolve({
              status: status || 200,
              url: read.page.url,
              headers: {},
              body: read.page.html,
            });
          })
          .catch((failure: unknown) =>
            reject(failure instanceof Error ? failure : new Error(String(failure))),
          )
          .finally(() => {
            if (!page.isDestroyed()) page.destroy();
          });
      };
      const limit = setTimeout(
        () => end(new Error("the page did not come within a minute")),
        REQUEST_MS,
      );
      signal.addEventListener("abort", () => end(new Error("aborted")), { once: true });
      page.webContents.on("did-navigate", (_event, _url, code) => {
        status = code;
      });
      page.webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
        if (isMainFrame && code !== -3) end(new Error(`the page did not load: ${description}`));
      });
      page.webContents.on("dom-ready", () => end());
      void page.loadURL(url).catch(() => undefined);
    });
  }

  /** Download a file the way the browser does, with its session, into memory. */
  function download(url: string, signal: AbortSignal) {
    return new Promise<{
      status: number;
      url: string;
      headers: Record<string, string>;
      bytes: Uint8Array;
    }>((resolve, reject) => {
      const target = join(mkdtempSync(join(tmpdir(), "gs-fulltext-")), "file");
      let done = false;
      const finish = (error?: Error, bytes?: Uint8Array, at?: string) => {
        if (done) return;
        done = true;
        clearTimeout(limit);
        browserSession.off("will-download", take);
        rmSync(dirname(target), { recursive: true, force: true });
        if (error) reject(error);
        else
          resolve({ status: 200, url: at ?? url, headers: {}, bytes: bytes ?? new Uint8Array() });
      };
      const take = (_event: Electron.Event, item: Electron.DownloadItem) => {
        if (item.getURLChain()[0] !== url && item.getURL() !== url) return;
        item.setSavePath(target);
        signal.addEventListener("abort", () => item.cancel(), { once: true });
        item.once("done", (_doneEvent, state) => {
          if (state !== "completed") {
            finish(new Error(`the download was ${state}`));
            return;
          }
          try {
            finish(undefined, new Uint8Array(readFileSync(target)), item.getURL());
          } catch (error) {
            finish(error instanceof Error ? error : new Error(String(error)));
          }
        });
      };
      const limit = setTimeout(
        () => finish(new Error("the file did not come within a minute")),
        REQUEST_MS,
      );
      signal.addEventListener("abort", () => finish(new Error("aborted")), { once: true });
      browserSession.on("will-download", take);
      browserSession.downloadURL(url);
    });
  }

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
      const clear = new ClearLooks();
      const look = setInterval(() => {
        if (window.isDestroyed() || !loaded) return;
        void window.webContents
          .executeJavaScript("document.documentElement.outerHTML", true)
          .then((html: unknown) => {
            if (typeof html !== "string") return;
            if (clear.see({ html, url: window.webContents.getURL() })) settle("passed");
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
    browserHost(parent),
  );
  port2.start();
}

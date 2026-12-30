/**
 * Sandboxed preload: CommonJS, and it may only require "electron". It keeps the
 * MessagePort and exposes exactly `request` and `subscribe`; nothing else leaks.
 */
import electron = require("electron");
import type {
  MethodName,
  Methods,
  WorkbenchBridge,
  WorkbenchEvent,
} from "@kinquiria/workbench-server/protocol" with { "resolution-mode": "import" };

interface PortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  start(): void;
}

const { contextBridge, ipcRenderer, webUtils } = electron;

let port: PortLike | undefined;
const queued: unknown[] = [];
const pending = new Map<string, { resolve(value: unknown): void; reject(error: unknown): void }>();
const listeners = new Set<(event: WorkbenchEvent) => void>();
let counter = 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * The server's refusal as a plain object: `code`, `message` and, for a conflict, `data` with the
 * file's current revision. Electron's context bridge rebuilds an `Error` on the page's side from its
 * message alone and drops the rest, but it copies a plain object whole; the renderer turns this
 * back into its typed error (transport.ts). The preload may require nothing but "electron".
 */
interface Refusal {
  readonly code: string;
  readonly message: string;
  readonly data?: Readonly<Record<string, unknown>>;
  /** The sentence and its values, for the page to write it in the person's language. */
  readonly said?: unknown;
}

function refusal(error: Record<string, unknown>): Refusal {
  const { data, said } = error;
  const base = {
    code: String(error.code),
    message: String(error.message),
    ...(isRecord(said) ? { said } : {}),
  };
  // What the refusal carries (a revision, what still uses a note) is plain data of the server: copied whole.
  return isRecord(data) ? { ...base, data } : base;
}

function receive(message: unknown): void {
  if (!isRecord(message)) return;
  if (typeof message.event === "string") {
    for (const listener of [...listeners]) listener({ event: message.event, data: message.data });
    return;
  }
  if (typeof message.id !== "string") return;
  const waiting = pending.get(message.id);
  if (!waiting) return;
  pending.delete(message.id);
  if (message.ok === true) waiting.resolve(message.result);
  else {
    const error = isRecord(message.error) ? message.error : {};
    waiting.reject(refusal(error));
  }
}

ipcRenderer.on("workbench:port", (event) => {
  port = (event.ports as unknown as PortLike[])[0];
  if (!port) return;
  port.onmessage = (portEvent) => receive(portEvent.data);
  port.start();
  // Requests made before the port arrived go out now, in order.
  for (const message of queued.splice(0)) port.postMessage(message);
});

const bridge: WorkbenchBridge = {
  request<M extends MethodName>(method: M, params: Methods[M]["params"]) {
    // The requests that are not for the server: main shows the native folder or file dialog.
    if (
      (method as string) === "dialog.chooseFolder" ||
      (method as string) === "dialog.chooseFile" ||
      (method as string) === "dialog.chooseEndnote" ||
      (method as string) === "dialog.chooseDocument" ||
      (method as string) === "dialog.chooseVocabulary" ||
      (method as string) === "dialog.chooseReview" ||
      (method as string) === "dialog.chooseLibrary"
    ) {
      return ipcRenderer.invoke(method) as Promise<Methods[M]["result"]>;
    }
    if ((method as string) === "shell.openExternal" ||
      (method as string) === "shell.openPath" ||
      (method as string) === "shell.showPath" ||
      (method as string) === "shell.openDescription" ||
      (method as string) === "shell.openRules" ||
      (method as string) === "shell.notify" ||
      (method as string) === "shell.showFolder" ||
      (method as string) === "appearance.setZoom" ||
      // A picture for another program: the page itself may not write to the clipboard.
      (method as string) === "clipboard.writeImage" ||
      // A file the person keeps outside the project: main asks them where.
      (method as string) === "dialog.saveFile" ||
      // Closing the window with unsaved text: the page reports a count and answers main's question (main/window-close.ts).
      (method as string) === "window.unsaved" ||
      (method as string) === "window.close" ||
      (method as string) === "window.stay") {
      return ipcRenderer.invoke(method, params) as Promise<Methods[M]["result"]>;
    }
    // Files dropped on the window: only the preload can tell where a dropped file is.
    if ((method as string) === "files.add") {
      const { files, to } = params as { files?: File[]; to?: string };
      return ipcRenderer.invoke(
        method,
        files === undefined ? {} : { files: files.map((file) => webUtils.getPathForFile(file)), to },
      ) as Promise<Methods[M]["result"]>;
    }
    const id = `p${++counter}`;
    return new Promise<Methods[M]["result"]>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      const message = { id, method, params };
      if (port) port.postMessage(message);
      else queued.push(message);
    });
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

contextBridge.exposeInMainWorld("workbench", bridge);

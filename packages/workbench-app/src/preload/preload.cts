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
} from "@gentle-science/workbench-server/protocol" with { "resolution-mode": "import" };

interface PortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  start(): void;
}

const { contextBridge, ipcRenderer } = electron;

let port: PortLike | undefined;
const queued: unknown[] = [];
const pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
const listeners = new Set<(event: WorkbenchEvent) => void>();
let counter = 0;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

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
    waiting.reject(new Error(`${String(error.code)}: ${String(error.message)}`));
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
    if ((method as string) === "dialog.chooseFolder" || (method as string) === "dialog.chooseFile") {
      return ipcRenderer.invoke(method) as Promise<Methods[M]["result"]>;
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

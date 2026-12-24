import type { WorkbenchServer } from "./dispatch.js";

/** The one shape both Electron's `MessagePortMain` and Node's `MessagePort` are adapted to. */
export interface MessagePortLike {
  postMessage(message: unknown): void;
  onMessage(callback: (message: unknown) => void): void;
}

/** Answer requests and forward events over a port. Returns a function that stops forwarding. */
export function servePort(server: WorkbenchServer, port: MessagePortLike): () => void {
  const stop = server.subscribe((event) => port.postMessage(event));
  port.onMessage((message) => {
    void server.handle(message).then((response) => port.postMessage(response));
  });
  return stop;
}

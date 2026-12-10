/**
 * A small client of the Language Server Protocol over the standard streams of a child process (M8b): the framing
 * (`Content-Length` headers and a JSON body), requests with their answers, notifications both ways, and the requests a
 * server makes of its client (`workspace/configuration`, `client/registerCapability`, ...).
 *
 * It is not a general LSP library and it takes no dependency: LTeX+ needs `initialize`, document sync, `executeCommand`,
 * `codeAction` and the configuration it pulls. Nothing here knows LTeX+; `ltex-checker.ts` does.
 *
 * The child is started without a shell (`spawn` with an argument list), and it is the caller's `env` that it gets.
 */
import { type ChildProcess, spawn } from "node:child_process";

/** A message of the protocol after its header. */
interface Message {
  readonly jsonrpc: "2.0";
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

/** The server answered a request with an error. */
export class LspError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

/** The process ended (or never started) before the answer came. */
export class LspClosed extends Error {}

/** The caller gave up on the request (its signal aborted) or it ran out of time. */
export class LspCancelled extends Error {}

/** What the client says when the server asks something of it: the answer, or `undefined` for `null`. */
export type ServerRequestHandler = (method: string, params: unknown) => unknown;

export interface LspClientOptions {
  readonly command: string;
  readonly args?: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;
  /** Called with every notification of the server (`textDocument/publishDiagnostics`, ...). */
  readonly onNotification?: (method: string, params: unknown) => void;
  /** Called with a line the server wrote on its standard error, for the log; never for the protocol. */
  readonly onStderr?: (text: string) => void;
  readonly onServerRequest?: ServerRequestHandler;
  /** Called once when the process ends, with its exit code or the signal that ended it, and whether `close` was asked. */
  readonly onExit?: (how: { code: number | null; signal: string | null; asked: boolean }) => void;
}

export interface LspClient {
  readonly pid: number | undefined;
  /** `signal` and `timeoutMs` end the wait, not the work: the server is sent `$/cancelRequest`. */
  request<T = unknown>(
    method: string,
    params: unknown,
    options?: { readonly signal?: AbortSignal; readonly timeoutMs?: number },
  ): Promise<T>;
  notify(method: string, params: unknown): void;
  /** Asks the server to shut down and exit; kills it if it has not ended after `graceMs`. Resolves when the process is gone. */
  close(graceMs?: number): Promise<void>;
  /** Ends the process now. */
  kill(): void;
  /** Resolves when the process has ended. */
  readonly exited: Promise<void>;
}

/** Frames one message. The length is in bytes, as the protocol says. */
export function frame(message: object): Buffer {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii"), body]);
}

/** Reads framed messages out of chunks of bytes; a message cut across chunks waits for the rest. */
export class FrameReader {
  #buffer: Buffer = Buffer.alloc(0);
  constructor(private readonly onMessage: (message: Message) => void) {}
  push(chunk: Buffer): void {
    this.#buffer = this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk]);
    for (;;) {
      const end = this.#buffer.indexOf("\r\n\r\n");
      if (end < 0) return;
      const header = this.#buffer.subarray(0, end).toString("ascii");
      const length = /^content-length:\s*(\d+)/im.exec(header)?.[1];
      if (length === undefined) {
        // Not a frame: drop the header and go on from what follows it.
        this.#buffer = this.#buffer.subarray(end + 4);
        continue;
      }
      const size = Number(length);
      if (this.#buffer.length < end + 4 + size) return;
      const body = this.#buffer.subarray(end + 4, end + 4 + size).toString("utf8");
      this.#buffer = this.#buffer.subarray(end + 4 + size);
      let parsed: Message;
      try {
        parsed = JSON.parse(body) as Message;
      } catch {
        continue;
      }
      this.onMessage(parsed);
    }
  }
}

export function startLsp(options: LspClientOptions): LspClient {
  const child: ChildProcess = spawn(options.command, [...(options.args ?? [])], {
    shell: false,
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...options.env },
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    windowsHide: true,
  });
  let nextId = 0;
  let ended = false;
  let asked = false;
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  const failAll = (error: Error) => {
    for (const entry of waiting.values()) entry.reject(error);
    waiting.clear();
  };
  const send = (message: object): void => {
    if (ended || !child.stdin?.writable) return;
    child.stdin.write(frame(message), () => undefined);
  };
  const reader = new FrameReader((message) => {
    if (message.method !== undefined) {
      if (message.id === undefined) {
        options.onNotification?.(message.method, message.params);
        return;
      }
      const id = message.id;
      Promise.resolve()
        .then(() => options.onServerRequest?.(message.method as string, message.params))
        .then(
          (result) => send({ jsonrpc: "2.0", id, result: result ?? null }),
          () => send({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } }),
        );
      return;
    }
    if (typeof message.id !== "number") return;
    const entry = waiting.get(message.id);
    if (!entry) return;
    waiting.delete(message.id);
    if (message.error) entry.reject(new LspError(message.error.message, message.error.code));
    else entry.resolve(message.result);
  });
  child.stdout?.on("data", (chunk: Buffer) => reader.push(chunk));
  let pending = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    if (!options.onStderr) return;
    pending += chunk.toString("utf8");
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) options.onStderr(line);
  });
  // Writing to a process that is gone is not an error of ours.
  child.stdin?.on("error", () => undefined);
  const exited = new Promise<void>((resolve) => {
    const done = (code: number | null, signal: string | null) => {
      if (ended) return;
      ended = true;
      failAll(new LspClosed("the language server ended"));
      options.onExit?.({ code, signal, asked });
      resolve();
    };
    child.once("exit", (code, signal) => done(code, signal));
    // A launcher that cannot start (ENOENT, EACCES) emits `error` and never `exit`.
    child.once("error", () => done(null, null));
  });
  const kill = () => {
    asked = true;
    if (!ended) child.kill("SIGKILL");
  };
  return {
    pid: child.pid,
    exited,
    kill,
    notify: (method, params) => send({ jsonrpc: "2.0", method, params }),
    request<T>(
      method: string,
      params: unknown,
      call?: { signal?: AbortSignal; timeoutMs?: number },
    ): Promise<T> {
      if (ended) return Promise.reject(new LspClosed("the language server ended"));
      if (call?.signal?.aborted) return Promise.reject(new LspCancelled("cancelled"));
      const id = ++nextId;
      return new Promise<T>((resolve, reject) => {
        let timer: NodeJS.Timeout | undefined;
        const stop = (error: Error) => {
          if (!waiting.delete(id)) return;
          send({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id } });
          cleanup();
          reject(error);
        };
        const onAbort = () => stop(new LspCancelled("cancelled"));
        const cleanup = () => {
          if (timer) clearTimeout(timer);
          call?.signal?.removeEventListener("abort", onAbort);
        };
        waiting.set(id, {
          resolve: (value) => {
            cleanup();
            resolve(value as T);
          },
          reject: (error) => {
            cleanup();
            reject(error);
          },
        });
        call?.signal?.addEventListener("abort", onAbort, { once: true });
        if (call?.timeoutMs !== undefined)
          timer = setTimeout(() => stop(new LspCancelled("timed out")), call.timeoutMs);
        send({ jsonrpc: "2.0", id, method, params });
      });
    },
    async close(graceMs = 3000) {
      if (ended) return;
      asked = true;
      const timer = setTimeout(kill, graceMs);
      try {
        await this.request("shutdown", null, { timeoutMs: graceMs }).catch(() => undefined);
        this.notify("exit", null);
        child.stdin?.end();
        await exited;
      } finally {
        clearTimeout(timer);
        kill();
      }
    },
  };
}

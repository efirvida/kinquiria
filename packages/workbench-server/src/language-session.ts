/**
 * The life of one language server of the application (LTeX+, Lean): a process that is started by the first request, kept while
 * it is used and stopped when it is not.
 *
 * - Lazy: nothing starts until `ensure`, and nothing when `launch` finds no program.
 * - Idle: `touch` begins the count again; after `idleMs` with nothing `busy` the process is stopped.
 * - Crash: a process that ends by itself is started again by the next request, at most `maxRestarts` times in a row. A start
 *   that fails or takes longer than `startTimeoutMs` counts as a crash; `worked` resets the count.
 * - Texts: `sync` opens a document at the first and changes it after; past `maxOpen` the least recently used is closed.
 */
import { type LspClient, type LspClientOptions, LspClosed, startLsp } from "./lsp.js";

export interface LanguageSessionOptions
  extends Pick<LspClientOptions, "onNotification" | "onServerRequest"> {
  /** The name a person reads. */
  readonly label: string;
  /** For the log. */
  readonly id: string;
  readonly languageId: string;
  /** What starts it; `undefined` when it is not installed, `refused` when this computer cannot start it. */
  readonly launch: () => Promise<
    | {
        readonly command: string;
        readonly args: readonly string[];
        readonly env: Readonly<Record<string, string>>;
        readonly cwd: string;
      }
    | { readonly refused: string }
    | undefined
  >;
  readonly capabilities: object;
  /** Right after `initialized`. */
  readonly started?: () => void;
  /** Whether something waits for it now: it is not stopped for idleness then. */
  readonly busy: () => boolean;
  readonly maxOpen: number;
  /** Once its process is there; the answer is called when it ends. */
  readonly watch?: (pid: number | undefined) => () => void;
  readonly idleMs: number;
  readonly maxRestarts: number;
  readonly startTimeoutMs: number;
  readonly log?: (line: string) => void;
}

export type SessionFailure =
  { readonly state: "not_installed" } | { readonly state: "unavailable"; readonly reason: string };

export function createLanguageSession(options: LanguageSessionOptions) {
  const { id, label, maxRestarts } = options;
  const log = options.log ?? (() => undefined);
  interface Live {
    readonly client: LspClient;
    readonly documents: Map<string, { version: number; text: string }>;
  }
  let live: Live | undefined;
  /** Never the same twice, not even in another process: an answer about an old text is told by its version. */
  let versions = 0;
  let starting: Promise<LspClient | SessionFailure> | undefined;
  /** The process of a start that is not ready yet, so that `close` can end it. */
  let booting: LspClient | undefined;
  let crashes = 0;
  let closed = false;
  let idleTimer: NodeJS.Timeout | undefined;

  const tooMany = () => `${label} ended unexpectedly ${crashes} times in a row.`;

  async function stop(): Promise<void> {
    const current = live;
    live = undefined;
    starting = undefined;
    if (current) await current.client.close().catch(() => undefined);
  }

  function touch(): void {
    if (idleTimer) clearTimeout(idleTimer);
    if (closed) return;
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      if (options.busy()) return touch();
      log(`${id}: idle, stopping`);
      void stop();
    }, options.idleMs);
    idleTimer.unref();
  }

  async function start(): Promise<LspClient | SessionFailure> {
    const found = await options.launch();
    if (found === undefined) return { state: "not_installed" };
    if ("refused" in found) return { state: "unavailable", reason: found.refused };
    let unwatch: (() => void) | undefined;
    let client: LspClient;
    try {
      client = startLsp({
        ...found,
        ...(options.onNotification === undefined ? {} : { onNotification: options.onNotification }),
        ...(options.onServerRequest === undefined
          ? {}
          : { onServerRequest: options.onServerRequest }),
        onStderr: (line) => log(`${id}: ${line}`),
        onExit({ code, signal, asked }) {
          unwatch?.();
          if (live?.client === client) live = undefined;
          if (!asked && !closed) {
            crashes++;
            log(`${id}: ended by itself (${signal ?? code}), crash ${crashes} of ${maxRestarts}`);
          }
        },
      });
    } catch (error) {
      // What is not a program of this system is refused at once, before there is a process (macOS and Windows).
      crashes++;
      log(`${id}: could not be started: ${error instanceof Error ? error.message : error}`);
      return { state: "unavailable", reason: `${label} could not start.` };
    }
    booting = client;
    unwatch = options.watch?.(client.pid);
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        client.request("initialize", {
          processId: process.pid,
          // No workspace: a server given one looks through it, and a project holds libraries, PDFs and kernels (LTeX+ took 45 s).
          rootUri: null,
          capabilities: options.capabilities,
          workspaceFolders: null,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`${label} did not start in time.`)),
            options.startTimeoutMs,
          );
          timer.unref();
        }),
      ]);
      client.notify("initialized", {});
      // Live before `started`, for what it tells the server goes through `notify`.
      live = { client, documents: new Map() };
      options.started?.();
    } catch (error) {
      client.kill();
      await client.exited;
      // An end by itself already counted; a start that only timed out or was refused counts here.
      if (!(error instanceof LspClosed)) crashes++;
      return {
        state: "unavailable",
        reason: error instanceof Error ? error.message : `${label} could not start.`,
      };
    } finally {
      clearTimeout(timer);
      booting = undefined;
    }
    log(`${id}: started, pid ${client.pid}`);
    return client;
  }

  return {
    /** The running server, started if it was not; or why there is none. */
    async ensure(): Promise<LspClient | SessionFailure> {
      if (live) return live.client;
      if (crashes > maxRestarts) return { state: "unavailable", reason: tooMany() };
      starting ??= start().finally(() => {
        starting = undefined;
      });
      return starting;
    },

    /** Gives the server the text of `uri`; the answer is the version it has there. */
    sync(uri: string, text: string): number {
      if (live === undefined) throw new LspClosed("the language server ended");
      const { client, documents } = live;
      const known = documents.get(uri);
      // Most recently used goes last.
      documents.delete(uri);
      if (known?.text === text) {
        documents.set(uri, known);
        return known.version;
      }
      const version = ++versions;
      documents.set(uri, { version, text });
      if (known === undefined)
        client.notify("textDocument/didOpen", {
          textDocument: { uri, languageId: options.languageId, version, text },
        });
      else
        client.notify("textDocument/didChange", {
          textDocument: { uri, version },
          contentChanges: [{ text }],
        });
      while (documents.size > options.maxOpen) {
        const oldest = documents.keys().next().value as string;
        documents.delete(oldest);
        client.notify("textDocument/didClose", { textDocument: { uri: oldest } });
      }
      return version;
    },

    /**
     * After a request that failed: `true` when the process ended and another try starts a new one; else it was stopped, and
     * the answer says why.
     */
    async failed(error: unknown): Promise<true | SessionFailure> {
      const ended = error instanceof LspClosed;
      if (ended && !closed && crashes <= maxRestarts) return true;
      await stop();
      if (!ended) crashes++;
      return {
        state: "unavailable",
        reason: ended ? tooMany() : `${label} did not answer in time and was stopped.`,
      };
    },
    worked(): void {
      crashes = 0;
    },
    /** The person asked for it to be started again. */
    forgive(): void {
      crashes = 0;
    },
    touch,
    /** Tells the running server something; nothing when there is none. */
    notify(method: string, params: unknown): void {
      live?.client.notify(method, params);
    },
    stop,
    isClosed: () => closed,
    status: () => ({
      running: live !== undefined || starting !== undefined,
      crashes,
      pid: live?.client.pid,
    }),
    /** Stops the process, also one that is starting, and waits for it to be gone. */
    async close(): Promise<void> {
      closed = true;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = undefined;
      booting?.kill();
      await starting?.catch(() => undefined);
      await stop();
    },
  };
}

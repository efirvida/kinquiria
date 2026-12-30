/**
 * The Model Context Protocol as a server speaks it over one line for each message (ADR-0083): the version of 2026-07-28, which has
 * no session, and those before it, which begin with `initialize`. It knows nothing of the project: `McpHost` does.
 */
const VERSION = "2026-07-28";
/** The versions with a session, the newest first. */
const WITH_SESSION = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const META = "io.modelcontextprotocol/";
/** How often a call that goes on says so: a program gives up on one that is silent. */
const STILL_HERE_MS = 10_000;

export interface McpTool {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations?: Readonly<Record<string, unknown>>;
}
export interface McpPrompt {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly text: string;
}
export interface McpAnswer {
  readonly content: readonly { readonly type: "text"; readonly text: string }[];
  readonly isError?: true;
}
export interface McpHost {
  readonly info: { readonly name: string; readonly title: string; readonly version: string };
  instructions(): string;
  tools(): Promise<readonly McpTool[]>;
  prompts(): readonly McpPrompt[];
  /** What goes wrong inside a tool is an answer with `isError`, for the model to read. */
  call(
    name: string,
    params: Readonly<Record<string, unknown>>,
    by: { readonly client: string; readonly signal: AbortSignal },
  ): Promise<McpAnswer>;
}

type Json = Readonly<Record<string, unknown>>;
const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const jsonOf = (value: unknown): Json => (isJson(value) ? value : {});

/** A refusal of the protocol itself, with its number. */
class ProtocolError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: Json,
  ) {
    super(message);
  }
}
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const UNSUPPORTED_VERSION = -32022;

/** One connection with one program. `client` is its name when another connection of the same program said it before. */
export function createMcpPeer(host: McpHost, send: (message: Json) => void, client?: string) {
  let named = client ?? "";
  const running = new Map<unknown, AbortController>();

  const capabilities = { tools: {}, prompts: {} };
  /** A list of now: what the person allows may change at any time. */
  const now = { ttlMs: 0, cacheScope: "private" };
  const results: Readonly<
    Record<string, (params: Json, signal: AbortSignal) => Json | Promise<Json>>
  > = {
    initialize({ protocolVersion }) {
      return {
        protocolVersion: WITH_SESSION.find((one) => one === protocolVersion) ?? WITH_SESSION[0],
        capabilities,
        serverInfo: host.info,
        instructions: host.instructions(),
      };
    },
    "server/discover": () => ({
      supportedVersions: [VERSION, ...WITH_SESSION],
      capabilities,
      instructions: host.instructions(),
      ...now,
    }),
    ping: () => ({}),
    "tools/list": async () => ({ tools: await host.tools(), ...now }),
    async "tools/call"({ name, arguments: given }, signal) {
      if (typeof name !== "string") throw new ProtocolError(INVALID_PARAMS, "name is missing");
      if (!(await host.tools()).some((tool) => tool.name === name))
        throw new ProtocolError(INVALID_PARAMS, `Unknown tool: ${name}`);
      return { ...(await host.call(name, jsonOf(given), { client: named, signal })) };
    },
    "prompts/list": () => ({
      prompts: host.prompts().map(({ name, title, description }) => ({ name, title, description })),
      ...now,
    }),
    "prompts/get"({ name }) {
      const prompt = host.prompts().find((one) => one.name === name);
      if (prompt === undefined) throw new ProtocolError(INVALID_PARAMS, "Unknown prompt");
      return {
        description: prompt.description,
        messages: [{ role: "user", content: { type: "text", text: prompt.text } }],
      };
    },
  };

  async function answer(id: unknown, method: string, params: Json): Promise<void> {
    const meta = jsonOf(params._meta);
    const version = meta[`${META}protocolVersion`];
    const who = jsonOf(params.clientInfo ?? meta[`${META}clientInfo`]).name;
    if (typeof who === "string" && who.trim() !== "") named = who.trim().slice(0, 80);
    const stop = new AbortController();
    running.set(id, stop);
    const { progressToken } = meta;
    let progress = 0;
    const waiting =
      progressToken === undefined || method !== "tools/call"
        ? undefined
        : setInterval(
            () =>
              send({
                jsonrpc: "2.0",
                method: "notifications/progress",
                params: { progressToken, progress: ++progress },
              }),
            STILL_HERE_MS,
          );
    try {
      if (version !== undefined && version !== VERSION)
        throw new ProtocolError(UNSUPPORTED_VERSION, "Unsupported protocol version", {
          supported: [VERSION],
          requested: version,
        });
      const work = Object.hasOwn(results, method) ? results[method] : undefined;
      if (work === undefined)
        throw new ProtocolError(METHOD_NOT_FOUND, `Method not found: ${method}`);
      const result = await work(params, stop.signal);
      // Nothing is said about what the other side stopped.
      if (stop.signal.aborted) return;
      send({
        jsonrpc: "2.0",
        id,
        result:
          version === undefined && method !== "server/discover"
            ? result
            : { resultType: "complete", ...result, _meta: { [`${META}serverInfo`]: host.info } },
      });
    } catch (error) {
      if (stop.signal.aborted) return;
      const known = error instanceof ProtocolError;
      send({
        jsonrpc: "2.0",
        id,
        error: {
          code: known ? error.code : -32603,
          message: known ? error.message : "Internal error",
          ...(known && error.data !== undefined ? { data: error.data } : {}),
        },
      });
    } finally {
      clearInterval(waiting);
      running.delete(id);
    }
  }

  return {
    /** One line of the other side. */
    receive(line: string): void {
      if (line.trim() === "") return;
      const refuse = (code: number, message: string) =>
        send({ jsonrpc: "2.0", id: null, error: { code, message } });
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        refuse(-32700, "Parse error");
        return;
      }
      if (!isJson(message) || message.jsonrpc !== "2.0") {
        refuse(-32600, "Invalid Request");
        return;
      }
      const { id, method } = message;
      // An answer to something we asked: nothing is asked here.
      if (typeof method !== "string") return;
      const params = jsonOf(message.params);
      if (id === undefined) {
        if (method === "notifications/cancelled") running.get(params.requestId)?.abort();
        return;
      }
      if (typeof id === "string" || typeof id === "number") void answer(id, method, params);
      else refuse(-32600, "Invalid Request");
    },
    close(): void {
      for (const stop of running.values()) stop.abort();
    },
  };
}
export type McpPeer = ReturnType<typeof createMcpPeer>;

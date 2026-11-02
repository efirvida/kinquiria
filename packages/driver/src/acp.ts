/**
 * Agent Client Protocol (ACP) v1 host adapter (ADR-0045).
 *
 * The client spawns the agent as a subprocess and speaks newline-delimited
 * JSON-RPC 2.0 with it: one JSON object per line, no embedded newlines, stderr
 * left as free-form logging. Only stdio is specified by ACP, so there is no
 * other transport here.
 *
 * What this host does and refuses to do:
 * - It calls `initialize`, `session/new` and `session/prompt`, and sends
 *   `session/cancel` when a turn is aborted.
 * - It declares `fs` and `terminal` **off** and implements neither: an agent
 *   MUST NOT call what was not advertised, and ACP v2 removes both anyway. The
 *   notebook is reached through MCP servers, not through this protocol.
 * - It answers `session/request_permission` by asking the person, and it never
 *   auto-approves from a tool's title or kind: permission handling in ACP is
 *   advisory, so the policy is ours.
 * - It maps only the `session/update` variants the workbench can render
 *   (messages and tool calls). Thoughts, plans, modes, usage, notices and
 *   compaction have no `DriverEvent` and are dropped on purpose.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import type { DialogHandler, DriverEvent, PiDriver } from "./types.js";

const PROTOCOL_VERSION = 1;
const DEFAULT_TIMEOUT_MS = 300_000;
const GRACE_MS = 1_000;

export interface AcpDriverOptions {
  readonly command: string;
  readonly args?: readonly string[];
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly onDialog: DialogHandler;
  readonly clientInfo?: { readonly name: string; readonly version: string };
  /** How long any single request may wait for its answer. A turn is one request, so this bounds a turn. */
  readonly requestTimeoutMs?: number;
}

/** A JSON-RPC error the protocol defines, kept separate from our own failures. */
export class AcpError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = "AcpError";
  }
}

const describe = (error: unknown): string =>
  error instanceof AcpError
    ? `${error.message} (ACP ${error.code})`
    : error instanceof Error
      ? error.message
      : String(error);

/** One JSON object per line, in order, with no assumption about chunking. */
class Lines {
  private readonly queued: string[] = [];
  private readonly waiters: ((line: string) => void)[] = [];
  private buffer = "";
  private ended = false;
  constructor(stream: NodeJS.ReadableStream) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk: string) => {
      this.buffer += chunk;
      for (;;) {
        const at = this.buffer.indexOf("\n");
        if (at < 0) return;
        const line = this.buffer.slice(0, at).trim();
        this.buffer = this.buffer.slice(at + 1);
        if (line === "") continue;
        const waiter = this.waiters.shift();
        if (waiter === undefined) this.queued.push(line);
        else waiter(line);
      }
    });
    stream.on("end", () => this.end());
  }
  /** An empty line means "the stream ended"; the pump stops there. */
  next(): Promise<string> {
    const line = this.queued.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (this.ended) return Promise.resolve("");
    return new Promise<string>((resolve) => this.waiters.push(resolve));
  }
  end(): void {
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) waiter("");
  }
}

type Json = Record<string, unknown>;
const objectOf = (value: unknown): Json =>
  typeof value === "object" && value !== null ? (value as Json) : {};
const stringOf = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback;
const arrayOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

export class AcpDriver implements PiDriver {
  private readonly listeners = new Set<(event: DriverEvent) => void>();
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >();
  private readonly inbound = new Set<number>();
  private readonly timeout: number;
  private child: ChildProcessWithoutNullStreams | undefined;
  private reader: Lines | undefined;
  private nextId = 1;
  private sessionId: string | undefined;
  private turn: AbortController | undefined;
  private closed = false;

  constructor(private readonly options: AcpDriverOptions) {
    this.timeout = options.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  subscribe(listener: (event: DriverEvent) => void): () => void {
    this.assertOpen();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async prompt(text: string): Promise<void> {
    this.assertOpen();
    this.emit({ type: "turn_start" });
    const turn = new AbortController();
    this.turn = turn;
    try {
      await this.start();
      const answer = objectOf(
        await this.request("session/prompt", {
          sessionId: this.sessionId,
          prompt: [{ type: "text", text }],
        }),
      );
      const stop = stringOf(answer.stopReason);
      if (stop === "refusal") this.emit({ type: "error", message: "the agent refused the turn" });
      else if (stop === "max_tokens")
        this.emit({ type: "error", message: "the agent stopped at its token limit" });
      else if (stop === "max_turn_requests")
        this.emit({ type: "error", message: "the agent stopped at its turn limit" });
    } catch (error) {
      if (!turn.signal.aborted) this.emit({ type: "error", message: describe(error) });
    } finally {
      this.turn = undefined;
      this.emit({ type: "turn_end" });
    }
  }

  /** ACP has no steering: the agent is in the middle of a turn and takes the next prompt as a new one. */
  async steer(_text: string): Promise<void> {
    throw new Error(
      "ACP has no steering: send another prompt to redirect the agent, or abort this turn first",
    );
  }

  async abort(): Promise<void> {
    if (this.closed) return;
    this.turn?.abort();
    // Pending permission requests must be answered, or the agent waits forever.
    for (const id of [...this.inbound]) {
      this.inbound.delete(id);
      this.write({
        jsonrpc: "2.0",
        id,
        result: { outcome: { outcome: "cancelled" } },
      });
    }
    if (this.sessionId !== undefined)
      this.write({
        jsonrpc: "2.0",
        method: "session/cancel",
        params: { sessionId: this.sessionId },
      });
  }

  async dispose(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error("Driver is disposed"));
    }
    this.pending.clear();
    for (const id of [...this.inbound]) {
      this.inbound.delete(id);
      this.write({ jsonrpc: "2.0", id, result: { outcome: { outcome: "cancelled" } } });
    }
    const child = this.child;
    this.child = undefined;
    this.reader?.end();
    this.reader = undefined;
    this.listeners.clear();
    if (child === undefined) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, GRACE_MS);
      timer.unref();
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.stdin.end();
      child.kill("SIGTERM");
    });
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("Driver is disposed");
  }

  private emit(event: DriverEvent): void {
    if (this.closed) return;
    for (const listener of this.listeners) listener(event);
  }

  private write(message: Json): void {
    const child = this.child;
    if (child === undefined) return;
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private async start(): Promise<void> {
    if (this.sessionId !== undefined) return;
    const child = spawn(this.options.command, [...(this.options.args ?? [])], {
      cwd: this.options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...this.options.env },
    });
    child.stdin.on("error", () => undefined);
    child.stderr.on("data", () => undefined);
    child.once("exit", () => {
      this.reader?.end();
      this.reader = undefined;
      for (const [, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error("the agent exited before answering"));
      }
      this.pending.clear();
    });
    this.child = child;
    this.reader = new Lines(child.stdout);
    void this.pump();

    const initialized = objectOf(
      await this.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
        clientInfo: this.options.clientInfo ?? { name: "kinquiria", version: "0.0.0" },
      }),
    );
    const version = Number(initialized.protocolVersion);
    if (version !== PROTOCOL_VERSION)
      throw new AcpError(
        -32022,
        `the agent speaks ACP ${Number.isFinite(version) ? version : "an unknown version"}; this host speaks ${PROTOCOL_VERSION}`,
      );
    const session = objectOf(
      await this.request("session/new", { cwd: this.options.cwd, mcpServers: [] }),
    );
    const sessionId = stringOf(session.sessionId);
    if (sessionId === "") throw new AcpError(-32603, "the agent returned no session id");
    this.sessionId = sessionId;
  }

  private async pump(): Promise<void> {
    const reader = this.reader;
    if (reader === undefined) return;
    for (;;) {
      const line = await reader.next();
      if (line === "") return;
      let message: Json;
      try {
        message = objectOf(JSON.parse(line));
      } catch {
        continue;
      }
      this.dispatch(message);
    }
  }

  private dispatch(message: Json): void {
    const method = message.method;
    const id = message.id;
    if (method === undefined) {
      const number = Number(id);
      const entry = this.pending.get(number);
      if (entry === undefined) return;
      this.pending.delete(number);
      clearTimeout(entry.timer);
      const error = objectOf(message.error);
      if (Object.keys(error).length > 0)
        entry.reject(
          new AcpError(
            Number(error.code ?? -32603),
            stringOf(error.message, "the agent answered with an error"),
          ),
        );
      else entry.resolve(message.result);
      return;
    }
    if (id !== undefined && id !== null) {
      const number = Number(id);
      if (method === "session/request_permission") {
        void this.askPermission(number, objectOf(message.params));
        return;
      }
      this.write({
        jsonrpc: "2.0",
        id: number,
        error: { code: -32601, message: `this host does not implement ${String(method)}` },
      });
      return;
    }
    if (method === "session/update") this.applyUpdate(objectOf(message.params));
  }

  private async askPermission(id: number, params: Json): Promise<void> {
    const toolCall = objectOf(params.toolCall);
    const offered = arrayOf(params.options).map(objectOf);
    const allow = offered.find((option) => stringOf(option.kind).startsWith("allow_"));
    const reject = offered.find((option) => stringOf(option.kind).startsWith("reject_"));
    const title = stringOf(toolCall.title, "the agent asks for permission");
    const lines = [title];
    const kind = stringOf(toolCall.kind);
    if (kind !== "") lines.push(`Kind: ${kind}`);
    for (const location of arrayOf(toolCall.locations)) {
      const path = stringOf(objectOf(location).path);
      if (path !== "") lines.push(`Path: ${path}`);
    }
    lines.push(
      `Options: ${offered.map((option) => stringOf(option.name, stringOf(option.optionId))).join(", ") || "none"}`,
    );
    this.inbound.add(id);
    let answer: boolean | undefined;
    try {
      answer = (await this.options.onDialog(
        { kind: "confirm", title: `Allow: ${title}`, message: lines.join("\n") },
        this.turn?.signal ?? new AbortController().signal,
      )) as boolean | undefined;
    } catch {
      answer = undefined;
    }
    this.inbound.delete(id);
    if (this.closed) return;
    const chosen = answer === true ? allow : answer === false ? reject : undefined;
    this.write({
      jsonrpc: "2.0",
      id,
      result: {
        outcome:
          chosen === undefined
            ? { outcome: "cancelled" }
            : { outcome: "selected", optionId: stringOf(chosen.optionId) },
      },
    });
  }

  private applyUpdate(params: Json): void {
    const update = objectOf(params.update);
    const variant = stringOf(update.sessionUpdate);
    if (variant === "agent_message_chunk") {
      const content = objectOf(update.content);
      const text = content.type === "text" ? stringOf(content.text) : "";
      if (text !== "") this.emit({ type: "text", text });
      return;
    }
    if (variant === "tool_call") {
      this.emit({
        type: "tool_start",
        id: stringOf(update.toolCallId),
        name: stringOf(update.title, stringOf(update.kind, "tool")),
        input: update.rawInput ?? null,
      });
      return;
    }
    if (variant === "tool_call_update") {
      const status = stringOf(update.status);
      if (status !== "completed" && status !== "failed") return;
      this.emit({
        type: "tool_end",
        id: stringOf(update.toolCallId),
        name: stringOf(update.title, "tool"),
        result: update.rawOutput ?? null,
        isError: status === "failed",
      });
      return;
    }
    // Dropped on purpose, with no DriverEvent to carry them: agent_thought_chunk,
    // plan, available_commands_update, current_mode_update, config_option_update,
    // session_info_update, usage_update, notice, compaction_update,
    // compaction_summary_chunk.
  }

  private request(method: string, params: unknown): Promise<unknown> {
    if (this.child === undefined) return Promise.reject(new Error("the agent is not running"));
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new AcpError(-32800, `no answer to ${method} within ${this.timeout} ms`));
      }, this.timeout);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }
}

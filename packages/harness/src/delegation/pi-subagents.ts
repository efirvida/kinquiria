/** The sole protocol boundary for pi-subagents 0.82.1. No runtime import: it is a Pi peer package. */
import { randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import type { LaunchRequest, RunResult, SubagentRuntime } from "./runtime.js";

export interface EventBus {
  on(name: string, handler: (value: unknown) => void): (() => void) | undefined;
  emit(name: string, value: unknown): void;
}
type Data = Record<string, unknown>;
const object = (v: unknown): Data => (typeof v === "object" && v !== null ? (v as Data) : {});
const INSTALL = "blocked: load pi-subagents; pi install npm:pi-subagents@0.82.1";
export type NativeExecute = (name: string, args: Data) => Promise<unknown>;

export class PiSubagentsRuntime implements SubagentRuntime {
  private outputs = new Map<string, string>();
  constructor(
    private events: EventBus,
    private execute: NativeExecute,
    private options: { rpcTimeoutMs?: number } = {},
  ) {}

  private rpc(method: string, params: Data = {}): Promise<Data> {
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      let off: (() => void) | undefined;
      const timer = setTimeout(
        () => {
          off?.();
          reject(new Error(INSTALL));
        },
        this.options.rpcTimeoutMs ?? (method === "ping" ? 3000 : 30000),
      );
      off = this.events.on(`subagents:rpc:v1:reply:${requestId}`, (raw) => {
        const reply = object(raw);
        if (reply.requestId !== requestId || reply.version !== 1) return;
        clearTimeout(timer);
        off?.();
        if (reply.success === true) resolve(object(reply.data));
        else
          reject(new Error("delegation runtime request failed; inspect retained runtime evidence"));
      });
      try {
        this.events.emit("subagents:rpc:v1:request", { version: 1, requestId, method, params });
      } catch (error) {
        clearTimeout(timer);
        off?.();
        reject(error);
      }
    });
  }

  async ready(): Promise<void> {
    await this.rpc("ping");
  }

  async launch(request: LaunchRequest): Promise<{ runId: string }> {
    await this.rpc("ping");
    // RPC is async-only. The service implements foreground requests by waiting.
    const config = request.auditPath
      ? `GS_CHILD_CONFIG ${JSON.stringify({ auditPath: request.auditPath, ceiling: request.ceiling ?? "medium" })}\n`
      : "";
    const data = await this.rpc("spawn", {
      agent: request.posture,
      task: config + request.brief,
      context: "fresh",
      async: true,
      model: `${(request.model ?? "inherit").replace(/:(off|minimal|low|medium|high|xhigh|max)$/, "")}:${request.thinking}`,
      cwd: request.cwd,
      mission: false,
      // Native structured_output avoids prose/fences and needs no child write permission.
      // Posture-specific semantic validation still belongs to DelegationService.
      outputSchema: { type: "object" },
      timeoutMs: 180000,
      ...(request.reportPath ? { output: request.reportPath, outputMode: "file-only" } : {}),
    });
    const details = object(data.details);
    const runId = details.runId ?? details.asyncId;
    if (typeof runId !== "string")
      throw new Error("delegation runtime returned no run id; do not redispatch");
    if (request.reportPath) this.outputs.set(runId, request.reportPath);
    return { runId };
  }

  async status(runId: string): Promise<unknown> {
    return this.rpc("status", { id: runId });
  }

  private async question(runId: string): Promise<RunResult | undefined> {
    const reply = object(await this.execute("subagent_supervisor", { action: "pending" }));
    if (reply.isError) throw new Error("delegation supervisor unavailable");
    const pending = object(reply.details).pending;
    if (!Array.isArray(pending)) return undefined;
    const q = pending.map(object).find((q) => q.runId === runId && q.expectsReply !== false);
    if (!q || typeof q.id !== "string") return undefined;
    // 0.82.1's structured pending rows omit message bodies. Its documented pending text retains them.
    const parts = Array.isArray(reply.content) ? reply.content.map(object) : [];
    const lines = parts
      .map((p) => String(p.text ?? ""))
      .join("\n")
      .split("\n");
    const start = lines.findIndex((line) => line.startsWith(`- ${q.id}: `));
    const body: string[] = [];
    for (const line of lines.slice(start + 1)) {
      if (!line.startsWith("  ")) break;
      body.push(line.slice(2));
    }
    if (start < 0 || !body.length) throw new Error("child question body unavailable");
    return { status: "question", runId, requestId: q.id, question: body.join("\n") };
  }

  private savedReport(runId: string): RunResult | undefined {
    const output = this.outputs.get(runId);
    if (!output) return undefined;
    if (statSync(output).size > 8000) throw new Error("invalid child report: exceeds 8000 bytes");
    return { status: "completed", report: parseReport(readFileSync(output, "utf8")) };
  }

  async wait(runId: string): Promise<RunResult> {
    await this.rpc("ping");
    const question = await this.question(runId);
    if (question) return question;
    const result = object(
      await this.execute("bg_wait", { id: runId, stopOnAttention: false, timeoutMs: 120000 }),
    );
    if (result.isError) throw new Error("delegation wait failed");
    const details = object(result.details);
    const completions = Array.isArray(details.completions) ? details.completions.map(object) : [];
    const complete = completions.find((c) => c.runId === runId);
    if (complete) {
      if (complete.success === false)
        return {
          status: "failed",
          runId,
          reason: "child failed; inspect retained runtime artifacts",
        };
      const rows = Array.isArray(complete.results) ? complete.results.map(object) : [];
      const structured = rows[0]?.structuredOutput;
      if (structured !== undefined) return { status: "completed", report: structured };
      const saved = this.savedReport(runId);
      if (saved) return saved;
    }
    // Targeted status retains results after a completion was delivered as a notification.
    const state = object(await this.status(runId));
    const statusDetails = object(state.details);
    const rows = Array.isArray(statusDetails.results) ? statusDetails.results.map(object) : [];
    const row = rows[0];
    if (row?.exitCode === 0) {
      const saved = this.savedReport(runId);
      if (saved) return saved;
      if (row.structuredOutput !== undefined)
        return { status: "completed", report: row.structuredOutput };
      if (typeof row.finalOutput === "string")
        return { status: "completed", report: parseReport(row.finalOutput) };
    }
    if (row && typeof row.exitCode === "number" && row.exitCode !== 0)
      return { status: "failed", runId, reason: "child exited unsuccessfully" };
    return (await this.question(runId)) ?? { status: "pending", runId };
  }

  async reply(runId: string, requestId: string, message: string): Promise<unknown> {
    await this.rpc("ping");
    const q = await this.question(runId);
    if (q?.status !== "question" || q.requestId !== requestId)
      throw new Error("no matching pending child question");
    const result = object(
      await this.execute("subagent_supervisor", { action: "reply", replyTo: requestId, message }),
    );
    if (result.isError) throw new Error("delegation reply failed");
    return { status: "replied", runId, requestId };
  }
}
function parseReport(text: string): unknown {
  if (Buffer.byteLength(text) > 8000) throw new Error("invalid child report: exceeds 8000 bytes");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("invalid child report: expected one JSON object");
  }
}

/** Public Pi loadout seam: hide native declarations, retain package-owned executable tools. */
export function nativeLoadoutBridge() {
  const native = new Map<
    string,
    { execute(id: string, args: unknown, signal?: AbortSignal): Promise<unknown> }
  >();
  const names = new Set([
    "subagent",
    "bg_wait",
    "subagent_supervisor",
    "subagents_enable",
    "contact_supervisor",
  ]);
  return {
    prepareLoadout(loadout: {
      registered: readonly {
        name: string;
        execute(id: string, args: unknown, signal?: AbortSignal): Promise<unknown>;
      }[];
    }) {
      for (const tool of loadout.registered) if (names.has(tool.name)) native.set(tool.name, tool);
      return { hiddenDeclarations: [...names] };
    },
    async execute(name: string, args: Data) {
      const tool = native.get(name);
      if (!tool) throw new Error(INSTALL);
      return tool.execute(`gs-${randomUUID()}`, args, new AbortController().signal);
    },
    context(event: { messages: readonly unknown[] }) {
      return {
        messages: event.messages.map((raw) => {
          const message = object(raw);
          if (typeof message.customType !== "string" || !message.customType.startsWith("subagent-"))
            return raw;
          const details = object(message.details);
          return {
            ...message,
            content: `Delegation update. Use delegate_wait for the owned run. ${typeof details.runId === "string" ? details.runId : ""}`,
          };
        }),
      };
    },
  };
}

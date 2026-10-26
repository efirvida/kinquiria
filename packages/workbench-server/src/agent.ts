/**
 * Agent sessions over the driver (ADR-0013 decisions 3, 17 and 20). The model is reached only
 * through a `PiDriver` that the host injects; this file knows sessions, a UI-safe trace and the
 * dialogs that wait for the person. Sessions and transcripts live in memory.
 *
 * One agent in the UI: delegated work is shown by what it does, never by who does it, and no
 * text that leaves this file may name the harness, a posture or a worker.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AgentScript,
  DialogAnswer,
  DialogHandler,
  DialogRequest,
  DriverEvent,
  PiDriver,
} from "@gentle-science/driver";
import type { CredentialsStore } from "./credentials.js";
import { MethodError, safeMessage } from "./errors.js";
import type { AgentItem, AgentSession, Methods } from "./methods.js";
import type { WorkbenchEvent } from "./protocol.js";
import type { createProvidersService } from "./providers.js";
import type { createRoutingService } from "./routing.js";

export interface AgentOptions {
  available?(): boolean;
  guardPrompt?(text: string): void;
  createDriver(onDialog: DialogHandler): PiDriver | Promise<PiDriver>;
}

/** Configuration is read at session creation, not startup. Existing runs keep their model.
 * Credential values go only to the driver auth seam; no prompt, transcript or record sees them.
 */
export function configuredAgent(options: {
  providers: ReturnType<typeof createProvidersService>;
  routing: ReturnType<typeof createRoutingService>;
  credentials: CredentialsStore;
  subscriptionsPath: string;
  plugins: () => readonly string[];
  projectDir: string;
  dataDir: string;
}): AgentOptions {
  return {
    available: () => options.providers.list().providers.some((row) => row.status === "Connected"),
    guardPrompt(text) {
      if (options.credentials.secrets().some((secret) => text.includes(secret)))
        throw new MethodError("rejected", "A credential cannot be sent in a prompt.");
    },
    async createDriver(onDialog) {
      const route = options.routing
        .get({ scope: "project" })
        .rows.find((row) => row.kind === "conversation");
      const model = route?.model.value;
      if (!model) throw new Error("Choose a conversation model in Settings.");
      const provider = options.providers.configured(model.provider);
      if (!provider) throw new Error("Connect the routed provider first.");
      const key = options.credentials.get(`provider:${model.provider}`);
      const { SdkDriver } = await import("@gentle-science/driver");
      // The research tools, skills and orchestrator prompt are a Pi package of ours, loaded like any plugin.
      // Delegation runs on pi-subagents, pinned (ADR-0012) and installed with the app.
      const subagentsPackage = join(
        dirname(fileURLToPath(import.meta.resolve("pi-subagents"))),
        "..",
      );
      const harnessPackage = join(
        dirname(fileURLToPath(import.meta.resolve("@gentle-science/harness"))),
        "..",
      );
      return SdkDriver.create({
        cwd: options.projectDir,
        agentDir: join(options.dataDir, "pi"),
        model,
        harnessPackage,
        subagentsPackage,
        extensions: [...options.plugins()],
        thinkingLevel: route.thinking.value,
        ...(provider.authMethod === "subscription"
          ? { subscription: { authPath: options.subscriptionsPath } }
          : { credentials: key === undefined ? {} : { [model.provider]: key } }),
        ...(provider.baseUrl ? { endpoint: { baseUrl: provider.baseUrl } } : {}),
        onDialog,
      });
    },
  };
}

/** Script mode for tests and demos: every session replays `script` with a `ScriptedDriver`. */
export function scriptAgent(script: AgentScript): AgentOptions {
  return {
    createDriver: async (onDialog) => {
      const { ScriptedDriver } = await import("@gentle-science/driver");
      return ScriptedDriver.create(script, onDialog);
    },
  };
}

export function parseAgentScript(text: string): AgentScript {
  const value: unknown = JSON.parse(text);
  const steps = (value as { steps?: unknown } | null)?.steps;
  if ((value as { version?: unknown } | null)?.version !== 1 || !Array.isArray(steps))
    throw new Error("an agent script is { version: 1, steps: [...] }");
  return value as AgentScript;
}

/** What a delegated piece of work is called in the UI, keyed by the worker the harness chose. */
const WORK_LABELS: Record<string, string> = {
  scout: "Literature search",
  critic: "Independent review",
  verifier: "Independent review",
  judge: "Independent review",
  writer: "Writing",
  worker: "Writing and testing code",
};
const FALLBACK_LABEL = "Background work";

// Whole words only: "judged" or "writers" in the agent's own prose must stay readable.
const FORBIDDEN = /\b(?:gentle-pi|posture|scout|worker|verifier|critic|judge|writer)\b/gi;
const clean = (text: string): string => text.replace(FORBIDDEN, "assistant");
const shorten = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function workerOf(input: unknown): string | undefined {
  if (!isRecord(input)) return undefined;
  if (typeof input.agent === "string") return input.agent;
  const first = Array.isArray(input.tasks) ? input.tasks[0] : undefined;
  return isRecord(first) && typeof first.agent === "string" ? first.agent : undefined;
}

const labelFor = (worker: string | undefined): string =>
  (worker !== undefined && Object.hasOwn(WORK_LABELS, worker) ? WORK_LABELS[worker] : undefined) ??
  FALLBACK_LABEL;

function describeInput(input: unknown): string {
  if (!isRecord(input)) return "";
  const text = Object.values(input).find((value) => typeof value === "string");
  return typeof text === "string" ? clean(shorten(text, 120)) : "";
}

function describeResult(result: unknown): string {
  if (typeof result === "string") return clean(shorten(result, 200));
  const content = isRecord(result) && Array.isArray(result.content) ? result.content : [];
  const text = content
    .map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : ""))
    .filter((part) => part !== "")
    .join(" ");
  return clean(shorten(text, 200));
}

function cleanRequest(request: DialogRequest): DialogRequest {
  switch (request.kind) {
    case "confirm":
      return { ...request, title: clean(request.title), message: clean(request.message) };
    case "select":
      return { ...request, title: clean(request.title) };
    case "input":
      return {
        kind: "input",
        title: clean(request.title),
        ...(request.placeholder === undefined ? {} : { placeholder: clean(request.placeholder) }),
      };
    case "editor":
      return {
        kind: "editor",
        title: clean(request.title),
        ...(request.prefill === undefined ? {} : { prefill: clean(request.prefill) }),
      };
  }
}

type State = AgentSession["state"];

interface Pending {
  request: DialogRequest;
  resolve(answer: DialogAnswer): void;
}

interface Session {
  id: string;
  kind: AgentSession["kind"];
  title: string;
  createdAt: string;
  state: State;
  message: string | undefined;
  driver: PiDriver | undefined;
  unsubscribe: (() => void) | undefined;
  items: AgentItem[];
  dialogs: Map<string, Pending>;
  /** The text item the current stretch of streamed text appends to. */
  text: Extract<AgentItem, { kind: "agent_text" }> | undefined;
  rawText: string;
  /** The worker the harness chose for each delegation, until its work item exists. */
  workers: Map<string, string | undefined>;
  counter: number;
  failure: string | undefined;
}

export interface AgentService {
  status(): Methods["agent.status"]["result"];
  sessions(): Methods["agent.sessions"]["result"];
  create(params: Methods["agent.session.create"]["params"]): Promise<{ sessionId: string }>;
  prompt(params: Methods["agent.prompt"]["params"]): Record<string, never>;
  abort(params: Methods["agent.abort"]["params"]): Promise<Record<string, never>>;
  answer(params: Methods["agent.dialog.answer"]["params"]): Record<string, never>;
  transcript(params: Methods["agent.transcript"]["params"]): Methods["agent.transcript"]["result"];
  close(): Promise<void>;
}

export function createAgentService(options: {
  agent: AgentOptions | undefined;
  now: () => Date;
  emit: (event: WorkbenchEvent) => void;
}): AgentService {
  const sessions = new Map<string, Session>();
  let created = 0;
  let closed = false;

  const available = (): AgentOptions => {
    if (!options.agent || options.agent.available?.() === false)
      throw new MethodError("agent_unavailable", "No agent is connected.");
    return options.agent;
  };
  const find = (sessionId: string): Session => {
    available();
    const session = sessions.get(sessionId);
    if (!session) throw new MethodError("not_found", "no such session");
    return session;
  };

  const setState = (session: Session, state: State, message?: string): void => {
    if (session.state === state && session.message === message) return;
    session.state = state;
    session.message = message;
    options.emit({
      event: "agent.state",
      data: { sessionId: session.id, state, ...(message === undefined ? {} : { message }) },
    });
  };

  /** Items are upserts keyed by id; a changed item is announced whole. */
  const put = (session: Session, item: AgentItem): void => {
    const at = session.items.findIndex((existing) => existing.id === item.id);
    if (at >= 0) session.items[at] = item;
    else session.items.push(item);
    options.emit({ event: "agent.item", data: { sessionId: session.id, item: { ...item } } });
  };
  const itemOf = (session: Session, id: string): AgentItem | undefined =>
    session.items.find((item) => item.id === id);

  const onEvent = (session: Session, event: DriverEvent): void => {
    switch (event.type) {
      case "turn_start":
      case "turn_end":
        session.text = undefined;
        return;
      case "text": {
        const text = session.text ?? {
          kind: "agent_text" as const,
          id: `a${++session.counter}`,
          text: "",
        };
        if (!session.text) session.rawText = "";
        session.rawText += event.text;
        session.text = { ...text, text: clean(session.rawText) };
        put(session, session.text);
        return;
      }
      case "tool_start":
        session.text = undefined;
        // The delegation is shown as work, not as the tool that starts it.
        if (event.name === "subagent") session.workers.set(event.id, workerOf(event.input));
        else
          put(session, {
            kind: "tool",
            id: `tool:${event.id}`,
            tool: clean(event.name),
            state: "running",
            summary: describeInput(event.input),
          });
        return;
      case "tool_end": {
        if (event.name === "subagent") return;
        const before = itemOf(session, `tool:${event.id}`);
        const summary = describeResult(event.result);
        put(session, {
          kind: "tool",
          id: `tool:${event.id}`,
          tool: clean(event.name),
          state: event.isError ? "error" : "done",
          summary: summary !== "" ? summary : before?.kind === "tool" ? before.summary : "",
        });
        return;
      }
      case "subagent_start":
        session.text = undefined;
        put(session, {
          kind: "work",
          id: `work:${event.id}`,
          label: labelFor(session.workers.get(event.id)),
          state: "running",
        });
        return;
      case "subagent_end": {
        const before = itemOf(session, `work:${event.id}`);
        put(session, {
          kind: "work",
          id: `work:${event.id}`,
          label: before?.kind === "work" ? before.label : labelFor(session.workers.get(event.id)),
          state: event.isError ? "error" : "done",
        });
        session.workers.delete(event.id);
        return;
      }
      case "error":
        session.failure = clean(shorten(event.message, 200));
        setState(session, "error", session.failure);
        return;
      case "handoff": // who gets the work is never shown
      case "dialog": // announced from the dialog handler, which also carries the answer
        return;
    }
  };

  const onDialog =
    (session: Session): DialogHandler =>
    (request, signal) =>
      new Promise<DialogAnswer>((resolve) => {
        if (signal.aborted) return resolve(undefined);
        const dialogId = `d${++session.counter}`;
        const shown = cleanRequest(request);
        session.dialogs.set(dialogId, { request: shown, resolve });
        signal.addEventListener(
          "abort",
          () => {
            if (session.dialogs.delete(dialogId)) resolve(undefined);
          },
          { once: true },
        );
        options.emit({
          event: "agent.dialog",
          data: { sessionId: session.id, dialogId, request: shown },
        });
        setState(session, "needs_you");
      });

  return {
    status: () =>
      options.agent && options.agent.available?.() !== false
        ? { available: true }
        : { available: false, reason: "No agent is connected." },
    sessions: () => {
      available();
      return {
        sessions: [...sessions.values()].map((session) => ({
          id: session.id,
          kind: session.kind,
          title: session.title,
          state: session.state,
          createdAt: session.createdAt,
          ...(session.message === undefined ? {} : { message: session.message }),
        })),
      };
    },
    async create({ kind }) {
      const agent = available();
      if (closed) throw new MethodError("closed", "server is closed");
      const session: Session = {
        id: `s${++created}`,
        kind,
        title: kind === "research" ? "New research session" : "New code session",
        createdAt: options.now().toISOString(),
        state: "idle",
        message: undefined,
        driver: undefined,
        unsubscribe: undefined,
        items: [],
        dialogs: new Map(),
        text: undefined,
        rawText: "",
        workers: new Map(),
        counter: 0,
        failure: undefined,
      };
      try {
        const driver = await agent.createDriver(onDialog(session));
        session.driver = driver;
        session.unsubscribe = driver.subscribe((event) => onEvent(session, event));
      } catch (error) {
        // Say what the person can act on: our own refusals and the one Pi message that means a missing model.
        const known = [
          "Choose a conversation model in Settings.",
          "Connect the routed provider first.",
          "This provider has no subscription sign-in.",
        ];
        const message =
          error instanceof Error && known.includes(error.message)
            ? error.message
            : error instanceof Error && /model is not registered/i.test(error.message)
              ? "The chosen model is not available from its provider right now. Pick another in Settings, or check the provider."
              : "The agent could not be started.";
        throw new MethodError("agent_unavailable", message);
      }
      sessions.set(session.id, session);
      return { sessionId: session.id };
    },
    prompt({ sessionId, text }) {
      options.agent?.guardPrompt?.(text);
      const session = find(sessionId);
      const driver = session.driver;
      if (!driver) throw new MethodError("agent_unavailable", "The agent could not be started.");
      if (session.state === "working" || session.state === "needs_you")
        throw new MethodError("rejected", "The agent is already working.");
      if (session.items.length === 0) session.title = shorten(text.trim(), 60);
      session.failure = undefined;
      session.text = undefined;
      put(session, { kind: "user_text", id: `u${++session.counter}`, text });
      setState(session, "working");
      driver.prompt(text).then(
        () => {
          if (session.failure === undefined) setState(session, "idle");
        },
        (error: unknown) => {
          const message = clean(safeMessage(error, "The agent stopped unexpectedly."));
          session.failure = message;
          setState(session, "error", message);
        },
      );
      return {};
    },
    async abort({ sessionId }) {
      const session = find(sessionId);
      if (session.driver && (session.state === "working" || session.state === "needs_you")) {
        try {
          await session.driver.abort();
        } catch (error) {
          throw new MethodError(
            "rejected",
            clean(safeMessage(error, "The run could not be stopped.")),
          );
        }
      }
      return {};
    },
    answer({ sessionId, dialogId, answer }) {
      const session = find(sessionId);
      const pending = session.dialogs.get(dialogId);
      if (!pending) throw new MethodError("not_found", "no such dialog");
      session.dialogs.delete(dialogId);
      if (session.dialogs.size === 0) setState(session, "working");
      pending.resolve(answer === null ? undefined : answer);
      return {};
    },
    transcript({ sessionId }) {
      const session = find(sessionId);
      return {
        items: session.items.map((item) => ({ ...item })),
        dialogs: [...session.dialogs].map(([dialogId, { request }]) => ({
          dialogId,
          request: request as Methods["agent.transcript"]["result"]["dialogs"][number]["request"],
        })),
      };
    },
    async close() {
      closed = true;
      for (const session of sessions.values()) {
        session.unsubscribe?.();
        for (const pending of session.dialogs.values()) pending.resolve(undefined);
        session.dialogs.clear();
        try {
          await session.driver?.dispose();
        } catch {
          // Closing must finish even when a driver cannot.
        }
      }
      sessions.clear();
    },
  };
}

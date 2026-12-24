/**
 * Sessions of helpers beside the agent's own: each one starts empty, with its own instructions and a closed list of
 * tools, and uses the models and keys that this session already holds in memory. The extensions of the session ask for
 * them on the events of that session, which no helper has.
 */
import {
  type AgentSession,
  createAgentSession,
  createEventBus,
  DefaultResourceLoader,
  type EventBusController,
  type ExtensionFactory,
  type ExtensionUIDialogOptions,
  type ModelRuntime,
  SessionManager,
  SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { headlessUiCompat } from "./compat.js";
import type {
  DialogAnswer,
  DialogRequest,
  DriverEvent,
  HelperHost,
  HelperRequest,
  HelperSession,
} from "./types.js";

/** An extension emits a function on this channel and is given the host. */
const HOST_CHANNEL = "kinquiria:helpers";

export interface Helpers {
  readonly events: EventBusController;
  /** Ends every helper and what waits to start one. */
  stop(): Promise<void>;
}

export function helpers(options: {
  readonly agentDir: string;
  readonly modelRuntime: ModelRuntime;
  /** Tools that only the application has, by the name a helper's definition asks for: `application:<name>`. */
  readonly extensions: Readonly<Record<string, ExtensionFactory>>;
  ask(request: DialogRequest, dialog?: ExtensionUIDialogOptions): Promise<DialogAnswer>;
  emit(event: DriverEvent): void;
  assertNoSecrets(text: string): void;
}): Helpers {
  const events = createEventBus();
  const open = new Set<HelperSession>();
  const stops = new Set<() => void>();
  const host: HelperHost = {
    async open(request) {
      const session = await openHelper(options, request, () => open.delete(session));
      open.add(session);
      return session;
    },
    onStop: (listener) => {
      stops.add(listener);
    },
    announce: (event) => options.emit(event),
  };
  events.on(HOST_CHANNEL, (offer) => {
    if (typeof offer === "function") offer(host);
  });
  return {
    events,
    async stop() {
      for (const listener of stops) listener();
      await Promise.all([...open].map((session) => session.dispose()));
    },
  };
}

async function openHelper(
  options: Parameters<typeof helpers>[0],
  request: HelperRequest,
  closed: () => void,
): Promise<HelperSession> {
  const slash = request.model.indexOf("/");
  const model = options.modelRuntime.getModel(
    request.model.slice(0, slash),
    request.model.slice(slash + 1),
  );
  if (!model)
    throw new Error(
      "The model chosen for this work is not available in this session. Open a new session, or choose another model in Settings.",
    );
  const settingsManager = SettingsManager.inMemory({
    compaction: { enabled: false },
    retry: { enabled: false },
  });
  const own = request.extensions.filter((one) => one.startsWith("application:"));
  const resourceLoader = new DefaultResourceLoader({
    cwd: request.cwd,
    agentDir: options.agentDir,
    settingsManager,
    additionalExtensionPaths: request.extensions.filter((one) => !own.includes(one)),
    extensionFactories: [
      ...own.flatMap((one) => options.extensions[one.slice("application:".length)] ?? []),
      (pi) => {
        pi.on("tool_call", (event) => {
          const reason = request.refuse(event.toolName, event.input as Record<string, unknown>);
          return reason === undefined ? undefined : { block: true, reason };
        });
      },
    ],
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    systemPromptOverride: () => request.instructions,
    // Without this Pi adds the project's own .pi/APPEND_SYSTEM.md.
    appendSystemPromptOverride: () => [],
  });
  await resourceLoader.reload();
  if (resourceLoader.getExtensions().errors.length)
    throw new Error("The tools of this work could not be loaded.");
  const { session } = await createAgentSession({
    cwd: request.cwd,
    agentDir: options.agentDir,
    modelRuntime: options.modelRuntime,
    model,
    thinkingLevel: request.thinking,
    resourceLoader,
    settingsManager,
    sessionManager: SessionManager.inMemory(request.cwd),
    tools: [...request.tools],
    customTools: request.own as unknown as ToolDefinition[],
  });
  const unsubscribe = session.subscribe((event) => {
    if (event.type === "tool_execution_start")
      request.on({
        type: "tool_start",
        id: event.toolCallId,
        name: event.toolName,
        input: event.args,
      });
    else if (event.type === "tool_execution_end")
      request.on({
        type: "tool_end",
        id: event.toolCallId,
        name: event.toolName,
        result: event.result,
        isError: event.isError,
      });
    else if (event.type === "message_end" && event.message.role === "assistant") {
      const { usage } = event.message;
      // A server of the person's has no prices: zero there means that the cost is not known.
      request.on({
        type: "usage",
        tokens: usage.totalTokens,
        cached: usage.cacheRead,
        ...(usage.cost.total ? { cost: usage.cost.total } : {}),
      });
    }
  });
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    closed();
    await session.abort();
    session.dispose();
  };
  try {
    await session.bindExtensions({
      // What a helper's tool asks, the person answers in the agent's own dialogs.
      uiContext: headlessUiCompat(async (asked, dialog) => {
        request.on({ type: "waiting", waiting: true });
        try {
          return await options.ask(asked, dialog);
        } finally {
          request.on({ type: "waiting", waiting: false });
        }
      }),
      mode: "print",
    });
    // An extension may switch tools on or off as it starts: the list of the helper is the last word.
    session.setActiveToolsByName([...request.tools]);
  } catch (error) {
    await dispose();
    throw error;
  }
  return {
    async prompt(text) {
      options.assertNoSecrets(text);
      try {
        await session.prompt(text, { expandPromptTemplates: false });
      } catch (error) {
        return { failure: String((error as Error)?.message ?? error) };
      }
      return lastAnswer(session);
    },
    thinking: () => session.thinkingLevel,
    setThinking: (level) => session.setThinkingLevel(level),
    abort: () => session.abort(),
    dispose,
  };
}

/** The words of the last answer; none when the model did not end it by itself. */
function lastAnswer(session: AgentSession): { text?: string; failure?: string } {
  const last = session.messages.findLast((message) => message.role === "assistant");
  if (last?.role !== "assistant") return {};
  if (last.stopReason === "error") return { failure: last.errorMessage ?? "" };
  const text = last.content.map((part) => (part.type === "text" ? part.text : "")).join("");
  return last.stopReason === "stop" && text.trim() !== "" ? { text } : {};
}

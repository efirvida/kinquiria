import type {
  AgentSessionEvent,
  CreateModelRuntimeOptions,
  ExtensionUIContext,
  ExtensionUIDialogOptions,
} from "@earendil-works/pi-coding-agent";
import { confirmDecision, permissionOffer, rememberOffer } from "./confirm.js";
import type { DialogAnswer, DialogRequest, DriverEvent } from "./types.js";

/** Pi 1.11 does not export AuthStorage. Reuse its in-memory store rather than
 * implementing credential storage or ever opening a host credential file.
 */
export async function inMemoryAuthCompat(
  keys: Readonly<Record<string, string>> = {},
): Promise<NonNullable<CreateModelRuntimeOptions["credentials"]>> {
  const path = new URL(
    "./core/auth-storage.js",
    import.meta.resolve("@earendil-works/pi-coding-agent"),
  );
  const module = await import(path.href);
  return module.AuthStorage.inMemory(
    Object.fromEntries(
      Object.entries(keys).map(([provider, key]) => [provider, { type: "api_key", key }]),
    ),
  );
}

/** The app's own owner-only subscription file (never a host Pi auth.json): pi refreshes and rotates OAuth
 * tokens inside it under its lock.
 */
export async function fileAuthCompat(
  path: string,
): Promise<NonNullable<CreateModelRuntimeOptions["credentials"]>> {
  const module = await import(
    new URL("./core/auth-storage.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href
  );
  return module.AuthStorage.create(path);
}

/**
 * The subscription file for the providers that sign in with an account, and the host's own API keys for
 * the rest, in one store: the keys are answered from memory and never written to the file.
 */
export async function combinedAuthCompat(
  path: string,
  keys: Readonly<Record<string, string>>,
): Promise<NonNullable<CreateModelRuntimeOptions["credentials"]>> {
  type Store = NonNullable<CreateModelRuntimeOptions["credentials"]>;
  const file = (await fileAuthCompat(path)) as Store &
    Record<string, (...args: never[]) => unknown>;
  const own = (provider: string) =>
    Object.hasOwn(keys, provider) ? { type: "api_key", key: keys[provider] } : undefined;
  return new Proxy(file, {
    get(target, property, receiver) {
      if (property === "read")
        return (provider: string, ...rest: unknown[]) =>
          own(provider) !== undefined
            ? Promise.resolve(own(provider))
            : (target.read as (...args: unknown[]) => unknown)(provider, ...rest);
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as Store;
}

/** Pi 1.11 headless UI seam. No private SDK members are accessed.
 * Unknown terminal-only capabilities fail explicitly rather than pretending to render.
 */
export function headlessUiCompat(
  ask: (request: DialogRequest, options?: ExtensionUIDialogOptions) => Promise<DialogAnswer>,
): ExtensionUIContext {
  const supported: Partial<ExtensionUIContext> = {
    confirm: async (title, message, opts) => {
      // A confirmation that offers "Don't ask again" (ADR-0052) gets the richer answer back; every other
      // caller keeps the boolean Pi's API promises.
      const remember = rememberOffer(opts);
      const permission = permissionOffer(opts);
      const answer = await ask(
        {
          kind: "confirm",
          title,
          message,
          ...(remember === undefined ? {} : { remember }),
          ...(permission === undefined ? {} : { permission }),
        },
        opts,
      );
      return remember === undefined ? answer === true : (confirmDecision(answer) as never);
    },
    select: async (title, options, opts) => {
      const value = await ask({ kind: "select", title, options }, opts);
      return typeof value === "string" && options.includes(value) ? value : undefined;
    },
    input: async (title, placeholder, opts) => {
      const value = await ask(
        { kind: "input", title, ...(placeholder === undefined ? {} : { placeholder }) },
        opts,
      );
      return typeof value === "string" ? value : undefined;
    },
    editor: async (title, prefill) => {
      const value = await ask({
        kind: "editor",
        title,
        ...(prefill === undefined ? {} : { prefill }),
      });
      return typeof value === "string" ? value : undefined;
    },
    // Presentation-only updates are intentionally not logged (they can contain a key).
    notify: () => {},
    setStatus: () => {},
    setWorkingMessage: () => {},
    setWorkingVisible: () => {},
    setWorkingIndicator: () => {},
    setHiddenThinkingLabel: () => {},
    setWidget: () => {},
    setFooter: () => {},
    setHeader: () => {},
    setTitle: () => {},
    getEditorText: () => "",
    getEditorComponent: () => undefined,
    getAllThemes: () => [],
    getTheme: () => undefined,
    getToolsExpanded: () => false,
    setToolsExpanded: () => {},
    onTerminalInput: () => () => {},
  };
  return new Proxy(supported, {
    get(target, property) {
      if (property in target) return Reflect.get(target, property);
      throw new Error("Terminal-only Pi UI capability is unavailable in the driver");
    },
  }) as ExtensionUIContext;
}

/** What one answer used. A server of the person's has no prices: zero there means that the cost is not known. */
export const usageCompat = (usage: {
  readonly totalTokens: number;
  readonly cacheRead: number;
  readonly cost: { readonly total: number };
}): Extract<DriverEvent, { type: "usage" }> => ({
  type: "usage",
  tokens: usage.totalTokens,
  cached: usage.cacheRead,
  ...(usage.cost.total ? { cost: usage.cost.total } : {}),
});

/** What Pi reports, as the driver's own events. Custom handoffs use the explicit host-owned
 * driver:handoff message convention.
 */
export function normalizePiEventCompat(event: AgentSessionEvent): DriverEvent[] {
  switch (event.type) {
    case "turn_start":
      return [{ type: "turn_start" }];
    case "turn_end":
      return [{ type: "turn_end" }];
    case "message_update":
      return event.assistantMessageEvent.type === "text_delta"
        ? [{ type: "text", text: event.assistantMessageEvent.delta }]
        : [];
    case "tool_execution_start":
      return [
        { type: "tool_start", id: event.toolCallId, name: event.toolName, input: event.args },
      ];
    case "tool_execution_end":
      return [
        {
          type: "tool_end",
          id: event.toolCallId,
          name: event.toolName,
          result: event.result,
          isError: event.isError,
        },
      ];
    case "message_end": {
      const message = event.message;
      if (message.role === "assistant") {
        // An answer that failed half way was used too.
        const used = message.usage?.totalTokens ? [usageCompat(message.usage)] : [];
        return message.stopReason === "error"
          ? [...used, { type: "error", message: message.errorMessage ?? "Pi provider failed" }]
          : used;
      }
      if (message.role === "custom" && message.customType === "driver:handoff") {
        const details: unknown = message.details;
        if (
          details &&
          typeof details === "object" &&
          "id" in details &&
          "target" in details &&
          typeof details.id === "string" &&
          typeof details.target === "string"
        ) {
          return [{ type: "handoff", id: details.id, target: details.target }];
        }
      }
      return [];
    }
    // While nobody writes, Pi asks for one word so that the provider keeps what it has read: that is paid too.
    case "entry_appended":
      return event.entry.type === "usage" ? [usageCompat(event.entry.usage)] : [];
    default:
      return [];
  }
}

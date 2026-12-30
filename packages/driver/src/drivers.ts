import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  AgentSession,
  ExtensionUIDialogOptions,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
import {
  combinedAuthCompat,
  fileAuthCompat,
  headlessUiCompat,
  inMemoryAuthCompat,
  normalizePiEventCompat,
} from "./compat.js";
import { sameAnswer } from "./confirm.js";
import { type Helpers, helpers } from "./helpers.js";
import { pi } from "./pi.js";
import type {
  AgentScript,
  DialogAnswer,
  DialogHandler,
  DialogRequest,
  DriverEvent,
  PiDriver,
  SdkDriverOptions,
} from "./types.js";

abstract class SessionDriver implements PiDriver {
  protected disposed = false;
  private listeners = new Set<(event: DriverEvent) => void>();
  private secrets = new Set<string>();
  private dialogs = new Set<AbortController>();
  private textTail = "";

  constructor(private readonly onDialog: DialogHandler) {}

  subscribe(listener: (event: DriverEvent) => void): () => void {
    this.assertOpen();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected rememberSecret(value: string): void {
    if (value) this.secrets.add(value);
  }

  protected assertNoSecrets(text: string): void {
    if ([...this.secrets].some((secret) => text.includes(secret)))
      throw new Error("A credential cannot be sent in a prompt.");
  }

  protected assertOpen(): void {
    if (this.disposed) throw new Error("Driver is disposed");
  }

  protected emit(event: DriverEvent): void {
    if (this.disposed) return;
    if (event.type === "text") {
      this.textTail += event.text;
      let output = "";
      while (this.textTail) {
        const full = [...this.secrets].find((secret) => this.textTail.startsWith(secret));
        if (full) {
          output += "[REDACTED]";
          this.textTail = this.textTail.slice(full.length);
        } else if ([...this.secrets].some((secret) => secret.startsWith(this.textTail))) {
          break;
        } else {
          output += this.textTail[0];
          this.textTail = this.textTail.slice(1);
        }
      }
      if (output) this.publish({ type: "text", text: output });
      return;
    }
    if (this.textTail) {
      this.textTail = "";
      this.publish({ type: "text", text: "[REDACTED]" });
    }
    this.publish(event);
  }

  private publish(event: DriverEvent): void {
    // Redact all string values, including tool results and provider errors. Answers
    // are never themselves events. Retain redaction values until disposal.
    const redact = (value: unknown): unknown => {
      if (typeof value === "string") {
        for (const secret of this.secrets)
          value = (value as string).split(secret).join("[REDACTED]");
        return value;
      }
      if (Array.isArray(value)) return value.map(redact);
      if (value && typeof value === "object")
        return Object.fromEntries(
          Object.entries(value).map(([key, entry]) => [redact(key), redact(entry)]),
        );
      return value;
    };
    const clean = redact(event) as DriverEvent;
    for (const listener of this.listeners) listener(clean);
  }

  protected async ask(
    request: DialogRequest,
    options?: ExtensionUIDialogOptions,
  ): Promise<DialogAnswer> {
    this.assertOpen();
    const controller = new AbortController();
    this.dialogs.add(controller);
    const cancel = () => controller.abort();
    options?.signal?.addEventListener("abort", cancel, { once: true });
    if (options?.signal?.aborted) cancel();
    const timer = options?.timeout === undefined ? undefined : setTimeout(cancel, options.timeout);
    try {
      if (controller.signal.aborted) return undefined;
      this.emit({ type: "dialog", request });
      if (controller.signal.aborted) return undefined;
      return await new Promise<DialogAnswer>((resolve) => {
        controller.signal.addEventListener("abort", () => resolve(undefined), { once: true });
        Promise.resolve()
          .then(() => this.onDialog(request, controller.signal))
          .then(
            (answer) => {
              // Also protect late answers from callbacks that ignored cancellation.
              if (typeof answer === "string" && answer.length > 0) this.secrets.add(answer);
              resolve(controller.signal.aborted ? undefined : answer);
            },
            () => {
              this.emit({ type: "error", message: "Dialog callback failed" });
              resolve(undefined);
            },
          );
      });
    } finally {
      clearTimeout(timer);
      options?.signal?.removeEventListener("abort", cancel);
      this.dialogs.delete(controller);
    }
  }

  protected cancelDialogs(): void {
    for (const controller of this.dialogs) controller.abort();
  }

  protected close(): void {
    this.disposed = true;
    this.cancelDialogs();
    this.listeners.clear();
    this.secrets.clear();
    this.textTail = "";
  }

  abstract prompt(text: string): Promise<void>;
  abstract steer(text: string): Promise<void>;
  abstract abort(): Promise<void>;
  abstract dispose(): Promise<void>;
}

/** The first words of the instructions of a session that has our tools; what the work asks is in the sections after them. */
const WHO =
  "You help a researcher with a project of theirs, in a desktop application. You act through the tools you are given.";

async function conversationOf({ session, cwd }: SdkDriverOptions): Promise<SessionManager> {
  const { SessionManager } = await pi();
  if (session === undefined) return SessionManager.inMemory(cwd);
  if (session.file === undefined || !existsSync(session.file))
    return SessionManager.create(cwd, session.dir);
  const conversation = SessionManager.open(session.file, session.dir, cwd);
  if (session.at !== undefined) conversation.createBranchedSession(session.at);
  return conversation;
}

export class SdkDriver extends SessionDriver {
  private session!: AgentSession;
  private helpers!: Helpers;
  private stopping = false;

  get sessionFile(): string | undefined {
    return this.session?.sessionManager.getSessionFile();
  }

  get sessionPlace(): string | undefined {
    return this.session?.sessionManager.getLeafId() ?? undefined;
  }

  private unsubscribe: (() => void) | undefined;

  static async create(options: SdkDriverOptions): Promise<SdkDriver> {
    const { createAgentSession, DefaultResourceLoader, ModelRuntime, SettingsManager } = await pi();
    const driver = new SdkDriver(options.onDialog);
    for (const key of Object.values(options.credentials ?? {})) driver.rememberSecret(key);
    // Explicit local-only resources and in-memory settings/auth prevent accidental
    // discovery of the user's Pi configuration, credentials or project extensions.
    const settingsManager = SettingsManager.inMemory({
      compaction: { enabled: false },
      retry: { enabled: false },
    });
    const modelRuntime = await ModelRuntime.create({
      credentials: options.subscription
        ? Object.keys(options.credentials ?? {}).length > 0
          ? await combinedAuthCompat(options.subscription.authPath, options.credentials ?? {})
          : await fileAuthCompat(options.subscription.authPath)
        : await inMemoryAuthCompat(options.credentials),
      modelsPath: null,
      modelsStorePath: join(options.agentDir, "model-cache.json"),
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    const register = (
      provider: string,
      ids: readonly string[],
      endpoint: { baseUrl: string; contextWindow?: number },
    ) =>
      modelRuntime.registerProvider(provider, {
        baseUrl: endpoint.baseUrl,
        api: "openai-completions",
        apiKey: options.credentials?.[provider] ?? "local-no-key",
        models: [...new Set(ids)].map((id) => ({
          id,
          name: id,
          reasoning: true,
          input: ["text" as const, ...(options.pictures ? ["image" as const] : [])],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: endpoint.contextWindow ?? 32768,
          maxTokens: 4096,
        })),
      });
    const { model, endpoint, otherEndpoints = [] } = options;
    const beside = otherEndpoints.find(({ provider }) => provider === model.provider)?.models ?? [];
    if (endpoint) register(model.provider, [model.id, ...beside], endpoint);
    for (const other of otherEndpoints)
      if (other.provider !== model.provider) register(other.provider, other.models, other);
    const extensions = [
      ...new Set(
        [...(options.extensions ?? []), options.harnessPackage].filter(
          (path): path is string => path !== undefined,
        ),
      ),
    ];
    if (extensions.some((path) => /^(npm:|git:|https?:)/.test(path))) {
      throw new Error("Driver extensions must be installed local paths");
    }
    driver.helpers = await helpers({
      agentDir: options.agentDir,
      modelRuntime,
      extensions: options.helperExtensions ?? {},
      ask: (request, dialog) => driver.ask(request, dialog),
      emit: (event) => driver.emit(event),
      assertNoSecrets: (text) => driver.assertNoSecrets(text),
    });
    const resourceLoader = new DefaultResourceLoader({
      eventBus: driver.helpers.events,
      cwd: options.cwd,
      agentDir: options.agentDir,
      settingsManager,
      additionalExtensionPaths: extensions,
      extensionFactories: options.extensionFactory ? [options.extensionFactory] : [],
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      // Pi's own first words are those of a programming agent, with where its manual is.
      ...(options.harnessPackage === undefined ? {} : { systemPromptOverride: () => WHO }),
    });
    await resourceLoader.reload();
    if (resourceLoader.getExtensions().errors.length)
      throw new Error("Pi extension loading failed");
    // Provider registrations from inline factories are bound by createAgentSession.
    const { session } = await createAgentSession({
      cwd: options.cwd,
      agentDir: options.agentDir,
      modelRuntime,
      resourceLoader,
      sessionManager: await conversationOf(options),
      settingsManager,
      // Without an explicit list, nothing of Pi's own (read, bash, edit, write) is on; only our harness package's tools are.
      ...(options.tools
        ? { tools: options.tools }
        : options.harnessPackage
          ? { noTools: "builtin" as const }
          : { tools: [] }),
      ...(options.thinkingLevel ? { thinkingLevel: options.thinkingLevel } : {}),
    });
    driver.session = session;
    try {
      const model = modelRuntime.getModel(options.model.provider, options.model.id);
      if (!model) throw new Error("Requested Pi model is not registered");
      await session.setModel(model);
      driver.unsubscribe = session.subscribe((event) => {
        // A call to the model that the person's stop cuts can end as an error: it is not one.
        for (const normalized of normalizePiEventCompat(event))
          if (!driver.stopping || normalized.type !== "error") driver.emit(normalized);
      });
      await session.bindExtensions({
        uiContext: headlessUiCompat((request, opts) => driver.ask(request, opts)),
        mode: "print",
        onError: () => driver.emit({ type: "error", message: "Pi extension failed" }),
      });
      return driver;
    } catch (error) {
      await driver.dispose();
      throw error;
    }
  }

  async prompt(text: string): Promise<void> {
    this.assertOpen();
    this.assertNoSecrets(text);
    await this.session.prompt(text);
  }

  async steer(text: string): Promise<void> {
    this.assertOpen();
    this.assertNoSecrets(text);
    await this.session.steer(text);
  }

  async abort(): Promise<void> {
    if (this.disposed) return;
    this.cancelDialogs();
    this.stopping = true;
    try {
      await Promise.all([this.helpers.stop(), this.session.abort()]);
    } finally {
      this.stopping = false;
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.close();
    this.unsubscribe?.();
    await Promise.all([this.helpers.stop(), this.session.abort()]);
    this.session.dispose();
  }
}

export class ScriptedDriver extends SessionDriver {
  private cursor = 0;
  private running = false;
  private stopped = false;

  private constructor(
    private readonly script: AgentScript,
    onDialog: DialogHandler,
  ) {
    super(onDialog);
  }

  static async create(script: AgentScript, onDialog: DialogHandler): Promise<ScriptedDriver> {
    if (script.version !== 1) throw new Error("Unsupported agent script version");
    return new ScriptedDriver(structuredClone(script), onDialog);
  }

  private mismatch(expected: string): never {
    throw new Error(`Script mismatch at step ${this.cursor}: expected ${expected}`);
  }

  private async input(action: "prompt" | "steer", text: string): Promise<void> {
    this.assertOpen();
    const step = this.script.steps[this.cursor];
    // A script step with the text "*" accepts any prompt, for tests whose prompt is computed by the caller.
    if (!step || step.action !== action || (step.text !== "*" && step.text !== text))
      this.mismatch(action);
    if (this.running) this.mismatch("idle script");
    this.cursor++;
    this.running = true;
    this.stopped = false;
    try {
      while (!this.stopped && !this.disposed) {
        const next = this.script.steps[this.cursor];
        if (next?.action === "event") {
          this.cursor++;
          this.emit(next.event);
        } else if (next?.action === "dialog") {
          const answer = await this.ask(next.request);
          if (this.stopped || this.disposed) break;
          if (!sameAnswer(answer, next.answer)) this.mismatch("dialog answer");
          this.cursor++;
        } else break;
      }
    } finally {
      this.running = false;
    }
  }

  async prompt(text: string): Promise<void> {
    await this.input("prompt", text);
  }
  async steer(text: string): Promise<void> {
    await this.input("steer", text);
  }

  async abort(): Promise<void> {
    if (this.disposed) return;
    const current = this.script.steps[this.cursor];
    if (
      this.running &&
      current?.action === "dialog" &&
      current.answer === undefined &&
      this.script.steps[this.cursor + 1]?.action === "abort"
    )
      this.cursor++;
    if (this.script.steps[this.cursor]?.action !== "abort") this.mismatch("abort");
    this.cursor++;
    this.stopped = true;
    this.cancelDialogs();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.close();
  }
}

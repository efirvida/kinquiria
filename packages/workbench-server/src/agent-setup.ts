/** What a session of the agent is opened with: the model that the person chose for each work, and its tools. */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentScript, DialogHandler, PiDriver, SdkDriverOptions } from "@kinquiria/driver";
import type { AskModel, MemoryAddress, ModelRegistryLike, WorkRoute } from "@kinquiria/harness";
import {
  type CommandEnvironment,
  type ComputersPort,
  citedExtension,
  commandEnvironmentExtension,
  computerTools,
  type FoldersPort,
  folderTools,
  type GroundedPort,
  groundedExtension,
  type ManuscriptPort,
  manuscriptExtension,
  modelCaller,
  type NotebookPermissions,
  type NotebookPort,
  type NotebookTool,
  notebookExtension,
  type ProofPort,
  proofTools,
  readingExtension,
  type ScriptPort,
  type SuggestionPort,
  suggestionExtension,
} from "@kinquiria/harness";
import type { CredentialsStore } from "./credentials.js";
import { modelNotChosen, refusal } from "./errors.js";
import type { AgentSession, Methods, WorkKind } from "./methods.js";
import type { createProvidersService, ModelState } from "./providers.js";
import type { createRoutingService } from "./routing.js";

export interface AgentOptions {
  available?(): boolean;
  /** What the person's models can do now; absent, the agent is ready. */
  models?(): ModelState;
  guardPrompt?(text: string): void;
  /** `session` asks Pi to keep the conversation in its own file, and to resume `file` when it is given. */
  createDriver(
    onDialog: DialogHandler,
    session?: { dir: string; file?: string; at?: string },
    /** The kind of work whose route (Settings › Models) chooses the model; the conversation's when unset there. */
    work?: WorkKind,
    /** A grounded session's scope and handle counter (ADR-0029): the driver offers the project's own retrieval tools over it and nothing wider. */
    grounded?: GroundedPort,
    /** The model and the thinking the person chose for this session, over the route. */
    choice?: ModelChoice,
    /** The conversation the driver serves, for a tool that has to know it. */
    conversation?: ConversationFacts,
    /** Tools of ours that are on from the first word, for a task that only has to use them. */
    tools?: readonly string[],
  ): PiDriver | Promise<PiDriver>;
  /** The model that kind of work runs with now, as it is said to the person. */
  routed?(work: WorkKind, choice?: ModelChoice): UsedModel | undefined;
  /** The person's models without a conversation, for work that reads only what it is given (ADR-0079). */
  openModels?(): Promise<OpenModels>;
}
export interface OpenModels {
  readonly ask: AskModel;
  /** Whether a provider is connected in this session. */
  reaches(provider: string): boolean;
  close(): Promise<void>;
}

/** What a tool may know of the conversation it works in. */
export interface ConversationFacts {
  readonly id: string;
  /** What the person wrote in it, for a tool that has to know what they asked for. */
  said(): readonly string[];
  /** The model that answers in it, `provider/id`. */
  model(): string | undefined;
  /** The project's libraries, for the passages it finds to be named and opened from its answers. */
  readonly cites?: GroundedPort | undefined;
}

type Thinking = NonNullable<AgentSession["thinking"]>;
/** What a person chose for one session, instead of what Settings says. */
export interface ModelChoice {
  readonly model?: NonNullable<AgentSession["model"]> | undefined;
  readonly thinking?: Thinking | undefined;
}
/** A model that worked in a session, and the work it did. */
export type UsedModel = Methods["agent.session.about"]["result"]["models"][number];

/** A task of its own kind of work follows that route; with no model chosen there it uses the conversation's. */
export function routeOf<R extends { kind: string; model: { value: unknown } }>(
  rows: readonly R[],
  work?: string,
): R | undefined {
  const task = work === undefined ? undefined : rows.find((row) => row.kind === work);
  return task?.model.value ? task : rows.find((row) => row.kind === "conversation");
}

type Rows = ReturnType<ReturnType<typeof createRoutingService>["get"]>["rows"];
const rowOf = (rows: Rows, kind: WorkKind): Rows[number] =>
  rows.find((row) => row.kind === kind) as Rows[number];
export const chosenOf = (row: Rows[number]) =>
  row.models.value.length > 0
    ? row.models.value
    : row.model.value === null
      ? []
      : [row.model.value];

/** The harness runs as an extension of this process and asks for what the person chose through these. */
const setPort = (name: string, port: unknown): void => {
  (globalThis as Record<symbol, unknown>)[Symbol.for(name)] = port;
};

/** Every connected provider that a row of Settings names, with what the driver needs to use it. */
function reachable(
  options: Pick<Parameters<typeof configuredAgent>[0], "providers" | "routing" | "credentials">,
  conversation: Rows[number]["models"]["value"][number]["provider"],
) {
  const models = options.routing.get({ scope: "project" }).rows.flatMap(chosenOf);
  const providers = new Set<string>();
  const credentials: Record<string, string> = {};
  const endpoints: { provider: string; models: string[]; baseUrl: string }[] = [];
  let subscription = false;
  for (const id of new Set([conversation, ...models.map(({ provider }) => provider)])) {
    const provider = options.providers.configured(id);
    if (provider === undefined) continue;
    providers.add(id);
    if (provider.authMethod === "subscription") subscription = true;
    const key = options.credentials.get(`provider:${id}`);
    if (key !== undefined) credentials[id] = key;
    if (provider.baseUrl)
      endpoints.push({
        provider: id,
        models: models.filter((m) => m.provider === id).map((m) => m.id),
        baseUrl: provider.baseUrl,
      });
  }
  return { providers, credentials, endpoints, subscription };
}

/** What a helper of this kind of work runs with. A chosen model out of reach blocks the work; none takes its place. */
export function delegatedWork(
  routing: ReturnType<ReturnType<typeof createRoutingService>["get"]>,
  kind: string,
  reached: ReadonlySet<string>,
  difficulty?: string,
): WorkRoute {
  const of = (wanted: string | undefined) => routing.rows.find((one) => one.kind === wanted);
  const own = of(kind);
  // What the person chose for this work goes before how hard the task is (ADR-0100). Who reviews is never a cheaper one.
  const reviews = kind === "reviewing" || kind === "judging";
  const settled = reviews || (own !== undefined && chosenOf(own).length > 0);
  const row = settled ? own : (of(difficulty) ?? own);
  const chosen = row === undefined ? [] : chosenOf(row);
  const missing = chosen.find(({ provider }) => !reached.has(provider));
  return {
    models: chosen.map(({ provider, id }) => `${provider}/${id}`),
    ...(own?.thinking.value ? { thinking: own.thinking.value } : {}),
    ceiling: routing.ceiling.value,
    ...(missing === undefined
      ? {}
      : {
          blocked: `The model chosen in Settings for ${row?.label.toLowerCase()}, ${missing.id}, cannot be used in this session: connect ${missing.provider} and open a new session, or choose another model there.`,
        }),
  };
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
  /** The agent's door to the notebooks, for one conversation. Absent: the notebook tools are not offered at all. */
  notebookPort?: (conversation?: ConversationFacts) => NotebookPort;
  /** The same for the scripts of Analysis (ADR-0073); offered with the notebooks. */
  scriptPort?: ScriptPort;
  /** Lean, for the agent (ADR-0085). Nothing while the person has not added it: nobody sees Lean until then. */
  proofPort?: () => Promise<ProofPort | undefined>;
  /** Other computers (ADR-0087). Nothing while the person has added none. */
  computersPort?: () => ComputersPort | undefined;
  /** Where the memory of the project answers (ADR-0024). */
  memory?: (() => Promise<MemoryAddress>) | undefined;
  /** Their folders where the person works (ADR-0108). Nothing while there is none. */
  foldersPort?: (conversation?: ConversationFacts) => FoldersPort | undefined;
  /** What a command of the agent runs with. */
  commandEnvironment?: () => CommandEnvironment | undefined;
  /** What the person chose to stop being asked about (ADR-0052). Absent: every edit and run asks. */
  notebookPermissions?: NotebookPermissions;
  /** The project's manuscripts, for a conversation in which the person said this. */
  manuscriptPort?: (
    said: () => readonly string[],
    model: () => string | undefined,
  ) => ManuscriptPort;
  /** What the application keeps and the agent only reads: the claims, the kept figures and tables. */
  readingTools?: (conversation?: ConversationFacts) => readonly NotebookTool[];
  /** The door through which the agent offers a file or a note to accept, from the conversation of that id. */
  suggestionPort?: (session: () => string) => SuggestionPort;
}): AgentOptions {
  const thinkingOf = (route: Rows[number]): Thinking =>
    route.thinking.value ??
    rowOf(options.routing.get({ scope: "project" }).rows, "conversation").thinking.value ??
    "medium";
  return {
    available: () => options.providers.list().providers.some((row) => row.status === "Connected"),
    models: () => options.providers.state(),
    routed(work, choice) {
      const route = routeOf(options.routing.get({ scope: "project" }).rows, work);
      const chosen = work === "conversation" ? choice : undefined;
      const model =
        chosen?.model?.id ??
        route?.model.value?.id ??
        (route === undefined ? undefined : chosenOf(route)[0]?.id);
      return route === undefined || model === undefined
        ? undefined
        : { work, model, thinking: chosen?.thinking ?? thinkingOf(route) };
    },
    guardPrompt(text) {
      if (options.credentials.secrets().some((secret) => text.includes(secret)))
        throw refusal("rejected", "A credential cannot be sent in a prompt.");
    },
    async createDriver(onDialog, session, work, grounded, choice, conversation, tools) {
      const route = routeOf(options.routing.get({ scope: "project" }).rows, work);
      const model = choice?.model ?? route?.model.value;
      if (!model || !route) throw modelNotChosen();
      const provider = options.providers.configured(model.provider);
      if (!provider) throw new Error("Connect the routed provider first.");
      const { SdkDriver } = await import("@kinquiria/driver");
      // The research tools, skills and orchestrator prompt are a Pi package of ours, loaded like any plugin.
      const harnessPackage = join(
        dirname(fileURLToPath(import.meta.resolve("@kinquiria/harness"))),
        "..",
      );
      // Work handed to a helper runs with the model of its own row (ADR-0078 decision 5). What this session can
      // reach is fixed as it opens: a provider connected later serves the sessions opened after it.
      const reach = reachable(options, model.provider);
      setPort(
        "kinquiria.delegated-work",
        (kind: string, difficulty?: string): WorkRoute =>
          delegatedWork(
            options.routing.get({ scope: "project" }),
            kind,
            reach.providers,
            difficulty,
          ),
      );
      // The independent judges, one call for each work, use the model of their own row: that of searching screens what a
      // search found, that of reading reads the articles. When this session cannot reach it, the conversation's does.
      setPort("kinquiria.memory", options.memory);
      setPort("kinquiria.judge-model", (kind: "searching" | "reading") => {
        const { model: chosen } = rowOf(options.routing.get({ scope: "project" }).rows, kind);
        return chosen.value !== null && reach.providers.has(chosen.value.provider)
          ? { provider: chosen.value.provider, id: chosen.value.id }
          : undefined;
      });
      const proofs = await options.proofPort?.();
      const workplaces = {
        proofs,
        computers: options.computersPort?.(),
        folders: options.foldersPort?.(conversation),
        notebook: options.notebookPort?.(conversation),
        scripts: options.scriptPort,
        commands: options.commandEnvironment,
        permissions: options.notebookPermissions,
      };
      return SdkDriver.create({
        ...sessionOf(options, model, provider.baseUrl, reach),
        harnessPackage,
        thinkingLevel: choice?.thinking ?? thinkingOf(route),
        ...(session ? { session } : {}),
        ...(options.notebookPort === undefined &&
        options.manuscriptPort === undefined &&
        options.suggestionPort === undefined &&
        options.readingTools === undefined &&
        grounded === undefined &&
        tools === undefined
          ? {}
          : {
              extensionFactory: piExtension({
                ...workplaces,
                grounded,
                tools,
                // A grounded conversation answers from its sources and has nothing wider.
                ...(grounded === undefined && conversation !== undefined
                  ? {
                      manuscript: options.manuscriptPort?.(conversation.said, conversation.model),
                      suggestions: options.suggestionPort?.(() => conversation.id),
                      reading: options.readingTools?.(conversation),
                      cites: conversation.cites,
                    }
                  : {}),
              }),
            }),
        // The calculations handed to a helper use the same notebooks and scripts, and ask the person the same way.
        ...(options.notebookPort === undefined
          ? {}
          : { helperExtensions: { analysis: piExtension(workplaces) } }),
        onDialog,
      });
    },
    async openModels() {
      const model = routeOf(options.routing.get({ scope: "project" }).rows)?.model.value;
      if (!model) throw modelNotChosen();
      const provider = options.providers.configured(model.provider);
      if (!provider) throw new Error("Connect the routed provider first.");
      const { SdkDriver } = await import("@kinquiria/driver");
      const reach = reachable(options, model.provider);
      let registry: ModelRegistryLike | undefined;
      // A session that nobody talks to: it only holds the providers and their models, those of the plugins included.
      const driver = await SdkDriver.create({
        ...sessionOf(options, model, provider.baseUrl, reach),
        pictures: true,
        extensionFactory: (pi) => {
          pi.on("session_start", (_event, ctx) => {
            registry = ctx.modelRegistry as unknown as ModelRegistryLike;
          });
        },
        onDialog: async () => undefined,
      });
      if (registry === undefined) {
        await driver.dispose();
        throw new Error("The models of this session cannot be reached.");
      }
      return {
        ask: modelCaller(registry),
        reaches: (id) => reach.providers.has(id),
        close: () => driver.dispose(),
      };
    },
  };
}

/** What every session of the application's agent opens with: where it works, its model and the providers it reaches. */
const sessionOf = (
  options: Pick<
    Parameters<typeof configuredAgent>[0],
    "projectDir" | "dataDir" | "plugins" | "subscriptionsPath"
  >,
  model: SdkDriverOptions["model"],
  baseUrl: string | undefined,
  reach: ReturnType<typeof reachable>,
) => ({
  cwd: options.projectDir,
  agentDir: join(options.dataDir, "pi"),
  model,
  extensions: [...options.plugins()],
  // The account sign-in file serves the providers that use one; the host's API keys serve the others and
  // are never written to that file.
  ...(reach.subscription ? { subscription: { authPath: options.subscriptionsPath } } : {}),
  credentials: reach.credentials,
  ...(baseUrl ? { endpoint: { baseUrl } } : {}),
  otherEndpoints: reach.endpoints,
});

/** Turns tools on as the session opens, beside those that already are. */
const readyTools =
  (names: readonly string[]) =>
  (pi: {
    on(event: "session_start", handler: () => void): void;
    getActiveTools(): string[];
    setActiveTools(names: string[]): void;
  }): void =>
    pi.on("session_start", () =>
      pi.setActiveTools([...new Set([...pi.getActiveTools(), ...names])]),
    );

/**
 * The notebook tools as Pi's extension factory. Harness states Pi's extension API structurally, so this
 * is the one place the two meet: the runtime contract is the one the notebook-tools tests check.
 */
function piExtension(ports: {
  notebook?: NotebookPort | undefined;
  scripts?: ScriptPort | undefined;
  proofs?: ProofPort | undefined;
  computers?: ComputersPort | undefined;
  folders?: FoldersPort | undefined;
  commands?: (() => CommandEnvironment | undefined) | undefined;
  permissions?: NotebookPermissions | undefined;
  grounded?: GroundedPort | undefined;
  cites?: GroundedPort | undefined;
  manuscript?: ManuscriptPort | undefined;
  suggestions?: SuggestionPort | undefined;
  reading?: readonly NotebookTool[] | undefined;
  tools?: readonly string[] | undefined;
}): NonNullable<SdkDriverOptions["extensionFactory"]> {
  const {
    notebook,
    scripts,
    proofs,
    computers,
    folders,
    commands,
    permissions,
    grounded,
    cites,
    manuscript,
    suggestions,
    reading,
    tools,
  } = ports;
  const parts = [
    notebook &&
      notebookExtension(
        notebook,
        {
          ...(permissions === undefined ? {} : { permissions }),
          ...(folders === undefined ? {} : { there: folders.analyses }),
        },
        scripts,
      ),
    proofs && readingExtension(proofTools(proofs)),
    computers && readingExtension(computerTools(computers)),
    folders && readingExtension(folderTools(folders)),
    commands && commandEnvironmentExtension(commands),
    grounded && groundedExtension(grounded),
    cites && citedExtension(cites),
    manuscript && manuscriptExtension(manuscript),
    suggestions && suggestionExtension(suggestions),
    reading && readingExtension(reading),
    tools && readyTools(tools),
  ];
  return ((pi: never) => {
    for (const part of parts) part?.(pi);
  }) as NonNullable<SdkDriverOptions["extensionFactory"]>;
}

/** Script mode for tests and demos: every session replays `script` with a `ScriptedDriver`. */
export function scriptAgent(script: AgentScript): AgentOptions {
  return {
    createDriver: async (onDialog) => {
      const { ScriptedDriver } = await import("@kinquiria/driver");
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

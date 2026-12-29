/**
 * Agent sessions over the driver (ADR-0013 decisions 3, 17 and 20). The model is reached only
 * through a `PiDriver` that the host injects; this file knows sessions, a UI-safe trace and the
 * dialogs that wait for the person. Sessions and transcripts live in memory.
 *
 * One agent in the UI: delegated work is shown by what it does, never by who does it, and no
 * text that leaves this file may name the harness, a posture or a worker.
 */

import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { contentHash } from "@kinquiria/core/content-hash";
import { isPlainObject } from "@kinquiria/core/guards";
import type {
  AgentScript,
  DialogAnswer,
  DialogHandler,
  DialogRequest,
  DriverEvent,
  PiDriver,
  SdkDriverOptions,
} from "@kinquiria/driver";
import type { AskModel, ModelRegistryLike, WorkRoute } from "@kinquiria/harness";
import {
  type CommandEnvironment,
  type ComputersPort,
  citedExtension,
  commandEnvironmentExtension,
  computerTools,
  type FoldersPort,
  folderTools,
  type GroundedPort,
  type GroundedScope,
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
import {
  appendSessionLog,
  deleteSession,
  loadSessions,
  type Place,
  type StoredSession,
  saveSession,
} from "./agent-store.js";
import type { Attached } from "./attachments.js";
import type { CredentialsStore } from "./credentials.js";
import { InvalidParams, MethodError, modelNotChosen, refusal, safeMessage } from "./errors.js";
import {
  HitRegistry,
  nameSources,
  newTurn,
  type Places,
  plainWords,
  RETRIEVAL_TOOLS,
  type RecordName,
  resolveText,
  searchOutcome,
  summarize,
  type Turn,
} from "./grounded.js";
import type { GroundedSources } from "./grounded-sources.js";
import type {
  AgentItem,
  AgentSession,
  GroundedCitation,
  GroundedSummary,
  Methods,
  WorkKind,
} from "./methods.js";
import { citedIn, databasesOf, type ReadItem, readBy, readOrigins } from "./origins.js";
import type { WorkbenchEvent } from "./protocol.js";
import type { createProvidersService, ModelState } from "./providers.js";
import { type createRoutingService, WORK_LABELS } from "./routing.js";
import { type WorkStep, workDone, workOf } from "./work-trace.js";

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
  /** Their folders where the person works (ADR-0108). Nothing while there is none. */
  foldersPort?: () => FoldersPort | undefined;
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
        folders: options.foldersPort?.(),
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
      notebookExtension(notebook, permissions === undefined ? {} : { permissions }, scripts),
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

/** What work handed over is called when its kind is not told. */
const FALLBACK_LABEL = "Background work";
const labelFor = (work: string | undefined): string =>
  work !== undefined && Object.hasOwn(WORK_LABELS, work)
    ? (WORK_LABELS[work as WorkKind] as string)
    : FALLBACK_LABEL;
/** The tools that hand work over: the trace draws the work, not them. */
const HANDS_OVER: ReadonlySet<string> = new Set([
  "delegate",
  "delegate_wait",
  "delegate_reply",
  "review_panel",
]);

/** The tools that offer something to accept: the card they leave in the conversation is their trace. */
const OFFERS: ReadonlySet<string> = new Set([
  "file_suggest",
  "note_suggest",
  "map_suggest",
  "manuscript_suggest",
]);

// Whole words only: "judged" or "writers" in the agent's own prose must stay readable.
const FORBIDDEN = /\b(?:gentle-pi|posture|scout|worker|verifier|critic|judge|writer)\b/gi;
const clean = (text: string): string => text.replace(FORBIDDEN, "assistant");
const shorten = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Tools that only reach other tools: a grounded session draws what they do, not them. */
const PLUMBING_TOOLS: ReadonlySet<string> = new Set(["capability_search", "capability_call"]);

function describeInput(input: unknown): string {
  if (!isPlainObject(input)) return "";
  const text = Object.values(input).find((value) => typeof value === "string");
  return typeof text === "string" ? clean(shorten(text, 120)) : "";
}

function describeResult(result: unknown): string {
  if (typeof result === "string") return clean(shorten(result, 200));
  const content = isPlainObject(result) && Array.isArray(result.content) ? result.content : [];
  const text = content
    .map((part) => (isPlainObject(part) && typeof part.text === "string" ? part.text : ""))
    .filter((part) => part !== "")
    .join(" ");
  return clean(shorten(text, 200));
}

/** The suggestion a tool recorded; one that cannot be accepted is not offered. */
function proposalIn(result: unknown): string | undefined {
  const details = isPlainObject(result) ? result.details : undefined;
  if (!isPlainObject(details) || details.status === "blocked") return undefined;
  const id = isPlainObject(details.proposal) ? details.proposal.id : details.proposalId;
  return typeof id === "string" && /^[PW]-[\w-]+$/.test(id) ? id : undefined;
}

function cleanRequest(request: DialogRequest): DialogRequest {
  switch (request.kind) {
    case "confirm":
      return {
        ...request,
        title: clean(request.title),
        message: clean(request.message),
        ...(request.remember === undefined
          ? {}
          : {
              remember: {
                ...request.remember,
                notebook: clean(request.remember.notebook),
                cell: clean(request.remember.cell),
                // Code is shown as written, line breaks and all: only the secrets `clean` hides are touched.
                after: request.remember.after,
                ...(request.remember.before === undefined
                  ? {}
                  : { before: request.remember.before }),
              },
            }),
        ...(request.permission?.kind === "command"
          ? { permission: { ...request.permission, command: clean(request.permission.command) } }
          : {}),
      };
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

/** The most the agent is re-told of a restored conversation. */
const RESTORED_CONTEXT_CHARS = 6000;

/** The visible conversation, newest last, cut to the most recent part that fits. */
function conversationSoFar(items: readonly AgentItem[]): string {
  const lines: string[] = [];
  for (const item of items) {
    if (item.kind === "user_text") lines.push(`Person: ${item.text}`);
    else if (item.kind === "agent_text") lines.push(`Agent: ${item.text}`);
  }
  if (lines.length === 0) return "";
  let kept = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const next = `${lines[i]}\n${kept}`;
    if (next.length > RESTORED_CONTEXT_CHARS) break;
    kept = next;
  }
  return `This conversation was closed and reopened; you have no other memory of it. What was said so far (most recent part):\n${kept.trimEnd()}`;
}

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
  /** How the session stood at each message of the person. */
  places: Map<string, Place>;
  dialogs: Map<string, Pending>;
  /** The permissions the person gave for the rest of this session, as they were asked. */
  readonly allowed: Set<string>;
  /** The text item the current stretch of streamed text appends to. */
  text: Extract<AgentItem, { kind: "agent_text" }> | undefined;
  rawText: string;
  /** What each piece of work in progress has done so far. */
  work: Map<string, WorkStep[]>;
  /** A turn of the agent is in progress. Work handed over may outlive it. */
  busy: boolean;
  counter: number;
  choice: ModelChoice;
  used: UsedModel[];
  /** What the agent was given to read, and the databases it asked (origins.ts). */
  read: ReadItem[];
  asked: Set<string>;
  failure: string | undefined;
  /** Read back from disk: the agent has no memory of it until the next prompt hands it the conversation. */
  restored?: boolean;
  /** Pi's own file for this conversation: resuming it gives the agent its memory back. */
  piFile?: string | undefined;
  /** The place of another conversation's file where this one began, until it has its own. */
  begins?: { file: string; at: string } | undefined;
  /** A grounded session (ADR-0029): what it answers from, the hits its searches returned and the turn in progress. */
  grounded?: { libraries: string[]; notes: boolean };
  registry: HitRegistry;
  handleCounter: number;
  turn?: Turn | undefined;
  turnItemId?: string | undefined;
  /** Calls in flight, for the duration and the log. */
  calls: Map<string, { name: string; input: unknown; started: number }>;
  /** Ids of the model-issued calls that made a call of their own (Pi reports it as `<id>/<n>`), for `capability_call`. */
  nested: Set<string>;
}

/** The models that worked in a session and the tools they called: what the statement on the use of AI is made from. */
export interface SessionWork {
  readonly models: readonly UsedModel[];
  readonly tools: readonly string[];
}

export interface AgentService {
  /** The work of every session that is kept, whether or not an agent is connected. */
  work(): SessionWork[];
  status(): Methods["agent.status"]["result"];
  sessions(): Methods["agent.sessions"]["result"];
  /** `literature` is created only by Discover; the public method offers research. */
  create(params: {
    kind: Exclude<AgentSession["kind"], "code">;
    /** Makes a research session grounded (ADR-0029): see `agent.session.create`. */
    grounded?: Methods["agent.session.create"]["params"]["grounded"];
    model?: ModelChoice["model"];
    thinking?: ModelChoice["thinking"];
    /** A task of its own kind of work, routed in Settings › Models; the public method never sets it. */
    work?: WorkKind;
    /** The tools a task of ours cannot do without: a provider may fix its list before the agent could ask for them. */
    tools?: readonly string[];
  }): Promise<{ sessionId: string }>;
  /** `shown` is what the conversation displays when the text sent to the agent carries instructions of ours. */
  /** `text` is all the agent is told; `shown` and `files` are what the conversation shows of it. */
  prompt(
    params: Pick<Methods["agent.prompt"]["params"], "sessionId" | "text"> & {
      shown?: string;
      files?: readonly Attached[];
      /** What the text gives the agent to read. */
      read?: readonly ReadItem[];
      /** The conversation this message goes on apart from. */
      from?: string;
    } & Pick<Place, "about" | "mentions">,
  ): Record<string, never>;
  /** A new session with the conversation as it was before the message `itemId`, for `prompt` to go on with. */
  branch(params: {
    sessionId: string;
    itemId: string;
  }): { sessionId: string } & Pick<Place, "about" | "mentions">;
  abort(params: Methods["agent.abort"]["params"]): Promise<Record<string, never>>;
  rename(params: Methods["agent.session.rename"]["params"]): Record<string, never>;
  remove(params: Methods["agent.session.delete"]["params"]): Promise<Record<string, never>>;
  setModel(params: Methods["agent.session.setModel"]["params"]): Promise<Record<string, never>>;
  about(params: Methods["agent.session.about"]["params"]): Methods["agent.session.about"]["result"];
  /** The conversations in which the agent read each note, by the name of the note's file without its extension. */
  sessionsByNote(): Map<string, { readonly id: string; readonly title: string }[]>;
  answer(params: Methods["agent.dialog.answer"]["params"]): Record<string, never>;
  setScope(
    params: Methods["agent.session.setScope"]["params"],
  ): Methods["agent.session.setScope"]["result"];
  /** Async since a grounded session checks its citations against the libraries' current texts (stale ones lose their quote). */
  transcript(
    params: Methods["agent.transcript"]["params"],
  ): Promise<Methods["agent.transcript"]["result"]>;
  close(): Promise<void>;
}

/** The name of a tool in a conversation, with what it does. */
const toolOf = (name: string) => {
  const { does, place } = workOf(name);
  return { tool: clean(name), does, ...(place === undefined ? {} : { place }) };
};

export function createAgentService(options: {
  agent: AgentOptions | undefined;
  now: () => Date;
  emit: (event: WorkbenchEvent) => void;
  /** Where conversations are kept between runs; without it they live only as long as the server. */
  sessionsDir?: string;
  sessionRun?(sessionId: string): AgentSession["run"];
  /** The sites the person lets the agent reach from this project (ADR-0052); without it, each is asked. */
  sites?: { allowsSite(site: string): boolean; grantSite(site: string): unknown };
  /** The libraries and notes a grounded session can answer from. Absent: no session can be grounded. */
  sources?: GroundedSources;
  /** The name of a kept figure or table, for an answer that names it. A claim is named by its id. */
  resultName?(id: string): RecordName | undefined;
}): AgentService {
  // An answer arrives in many pieces, and each is read whole again.
  const names = new Map<string, RecordName | undefined>();
  const nameOf = (id: string): RecordName | undefined => {
    if (id.startsWith("C-")) return { name: id, type: "claim" };
    if (!names.has(id)) names.set(id, options.resultName?.(id));
    return names.get(id);
  };
  const sessions = new Map<string, Session>();
  let created = 0;
  let closed = false;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Where Pi keeps the conversations it resumes; with `file`, the one to resume. */
  const piSessions = (from: { file?: string | undefined; at?: string } = {}) =>
    options.sessionsDir === undefined
      ? undefined
      : {
          dir: join(options.sessionsDir, "pi"),
          ...(from.file === undefined ? {} : { file: from.file }),
          ...(from.at === undefined ? {} : { at: from.at }),
        };

  const store = (session: Session): void => {
    const directory = options.sessionsDir;
    if (directory === undefined) return;
    timers.delete(session.id);
    if (!sessions.has(session.id)) return; // deleted while it was ending
    try {
      saveSession(directory, {
        id: session.id,
        kind: session.kind,
        title: session.title,
        createdAt: session.createdAt,
        state:
          session.state === "needs_you" || session.state === "working" ? "idle" : session.state,
        ...(session.message === undefined ? {} : { message: session.message }),
        counter: session.counter,
        ...(session.piFile === undefined ? {} : { piSession: session.piFile }),
        ...session.choice,
        used: session.used,
        read: session.read,
        asked: [...session.asked],
        items: session.items,
        places: Object.fromEntries(session.places),
        ...(session.grounded === undefined
          ? {}
          : {
              grounded: session.grounded,
              handleCounter: session.handleCounter,
              registry: session.registry.all(),
            }),
      });
    } catch {
      // Keeping history is best effort: a full disk must not stop the conversation.
    }
  };
  const keepRead = (session: Session, one: ReadItem): void => {
    if (!session.read.some(({ id, kind }) => id === one.id && kind === one.kind))
      session.read.push(one);
  };
  /** Writes soon, once for a burst of streamed items. */
  const keep = (session: Session): void => {
    if (options.sessionsDir === undefined || timers.has(session.id)) return;
    timers.set(
      session.id,
      setTimeout(() => store(session), 400),
    );
  };

  /** A conversation as it was kept: history, with no driver until the person writes again. */
  const revived = (saved: StoredSession): Session => ({
    id: saved.id,
    kind: saved.kind,
    title: saved.title,
    createdAt: saved.createdAt,
    state: "idle",
    message: saved.message,
    driver: undefined,
    unsubscribe: undefined,
    // Work ends with the application that ran it.
    items: saved.items.map((item) =>
      item.kind === "work" && item.state === "running" ? { ...item, state: "error" } : item,
    ),
    places: new Map(Object.entries(saved.places ?? {})),
    dialogs: new Map(),
    allowed: new Set(),
    text: undefined,
    rawText: "",
    work: new Map(),
    busy: false,
    counter: saved.counter,
    choice: { model: saved.model, thinking: saved.thinking },
    used: [...(saved.used ?? [])],
    read: [...(saved.read ?? [])],
    asked: new Set(saved.asked),
    failure: undefined,
    restored: true,
    piFile: saved.piSession,
    ...(saved.grounded === undefined
      ? {}
      : { grounded: { libraries: [...saved.grounded.libraries], notes: saved.grounded.notes } }),
    registry: new HitRegistry(saved.registry),
    handleCounter: saved.handleCounter ?? 0,
    calls: new Map(),
    nested: new Set(),
  });
  for (const saved of options.sessionsDir === undefined ? [] : loadSessions(options.sessionsDir)) {
    created = Math.max(created, Number(saved.id.slice(1)));
    sessions.set(saved.id, revived(saved));
  }

  const available = (): AgentOptions => {
    if (!options.agent || options.agent.available?.() === false)
      throw refusal("agent_unavailable", "No agent is connected.");
    return options.agent;
  };
  const find = (sessionId: string): Session => {
    available();
    const session = sessions.get(sessionId);
    if (!session) throw refusal("not_found", "no such session");
    return session;
  };

  const setState = (session: Session, state: State, message?: string): void => {
    if (session.state === state && session.message === message) return;
    session.state = state;
    session.message = message;
    keep(session);
    options.emit({
      event: "agent.state",
      data: { sessionId: session.id, state, ...(message === undefined ? {} : { message }) },
    });
  };

  /** Notes which model did a piece of work, once for each model that did it. */
  const noteModel = (session: Session, work: WorkKind): void => {
    const used = options.agent?.routed?.(work, session.choice);
    if (used === undefined) return;
    const same = (one: UsedModel) =>
      one.work === used.work && one.model === used.model && one.thinking === used.thinking;
    if (!session.used.some(same)) session.used.push(used);
  };

  /** Items are upserts keyed by id; a changed item is announced whole. */
  const put = (session: Session, stamped: AgentItem): void => {
    const at = session.items.findIndex((existing) => existing.id === stamped.id);
    // The time an item began is kept through its updates (a streamed answer, a tool that ends).
    const item: AgentItem = {
      ...stamped,
      ts: stamped.ts ?? session.items[at]?.ts ?? options.now().toISOString(),
    };
    if (at >= 0) session.items[at] = item;
    else session.items.push(item);
    keep(session);
    options.emit({ event: "agent.item", data: { sessionId: session.id, item: { ...item } } });
  };
  const itemOf = (session: Session, id: string): AgentItem | undefined =>
    session.items.find((item) => item.id === id);

  // ---- grounded sessions (ADR-0029) ----------------------------------------------------------------------
  const sources = options.sources;
  /** What the session may search now: its ticked libraries that are still on the project's path, and the notes. */
  const scopeOf = (session: Session): GroundedScope => {
    const ticked = new Set(session.grounded?.libraries ?? []);
    const notes = sources?.notes();
    return {
      workspace: sources?.workspace ?? "",
      libraries: (sources?.libraries() ?? [])
        .filter((info) => ticked.has(info.id))
        .map((info) => ({ id: info.id, name: info.name, root: info.root })),
      ...(session.grounded?.notes && notes
        ? { notes: { dir: notes.dir, label: notes.label, libraries: sources?.libraries() ?? [] } }
        : {}),
    };
  };
  /** The person's own messages of a session, in their words. */
  const saidIn = (session: Session): string[] =>
    session.items.flatMap((item) => (item.kind === "user_text" ? [item.text] : []));
  const factsOf = (session: Session): ConversationFacts => ({
    id: session.id,
    said: () => saidIn(session),
    model: () => options.agent?.routed?.("conversation", session.choice)?.model,
    cites:
      session.grounded || !sources
        ? undefined
        : {
            scope: () => ({ workspace: sources.workspace, libraries: sources.libraries() }),
            handle: () => ++session.handleCounter,
          },
  });
  const portOf = (session: Session): GroundedPort | undefined =>
    session.grounded && sources
      ? { scope: () => scopeOf(session), handle: () => ++session.handleCounter }
      : undefined;
  const placesOf = (session: Session): Places => {
    const names = new Map((sources?.libraries() ?? []).map((info) => [info.id, info.name]));
    return {
      name: (id) => names.get(id) ?? id,
      nameOfRoot: (root) =>
        (sources?.libraries() ?? []).find(
          (info) => resolve(sources?.workspace ?? "", root) === resolve(info.root),
        )?.name,
      libraries: scopeOf(session).libraries.map((library) => library.id),
      notes: session.grounded?.notes === true && sources !== undefined,
    };
  };
  const summaryOf = (session: Session): GroundedSummary | undefined => {
    if (!session.grounded || !sources) return undefined;
    const ticked = new Set(session.grounded.libraries);
    const infos = sources.libraries();
    const notes = sources.notes();
    const chosen = infos.filter((info) => ticked.has(info.id));
    const cited = new Set<string>();
    for (const item of session.items)
      if (item.kind === "grounded_turn")
        for (const found of item.citations)
          if (found.evidence === "literature" && found.qualifiedRef !== undefined)
            cited.add(found.qualifiedRef);
    return {
      items: [
        ...infos.map((info) => ({
          kind: "library" as const,
          id: info.id,
          label: info.name,
          sources: info.sources,
          selected: ticked.has(info.id),
          available: true,
        })),
        ...session.grounded.libraries
          .filter((id) => !infos.some((info) => info.id === id))
          .map((id) => ({
            kind: "library" as const,
            id,
            label: id,
            sources: 0,
            selected: true,
            available: false,
          })),
        {
          kind: "notes" as const,
          label: notes.label,
          count: notes.count,
          selected: session.grounded.notes,
        },
      ],
      sources: chosen.reduce((total, info) => total + info.sources, 0),
      notes: session.grounded.notes ? notes.count : 0,
      abstractOnly: chosen.reduce((total, info) => total + info.noFullText, 0),
      cited: cited.size,
    };
  };
  const announceScope = (session: Session): void => {
    const grounded = summaryOf(session);
    if (grounded) options.emit({ event: "agent.scope", data: { sessionId: session.id, grounded } });
  };
  /** The exact call, for the person who wants it: the session's log, never the transcript. */
  const logCall = (session: Session, entry: Record<string, unknown>): void => {
    if (options.sessionsDir === undefined) return;
    try {
      appendSessionLog(options.sessionsDir, session.id, {
        at: options.now().toISOString(),
        ...entry,
      });
    } catch {
      // The log is best effort, like the history.
    }
  };
  /**
   * The end of a turn. What was still running when it ended (the person stopped it) did not finish. In a grounded
   * session: the citations, the gaps, and whether it was grounded at all.
   */
  const finishTurn = (session: Session): void => {
    // Work handed over ends by itself: it can go on after the turn.
    for (const item of [...session.items])
      if (item.kind === "tool" && item.state === "running")
        put(session, { ...item, state: "error" });
    const turn = session.turn;
    const id = session.turnItemId;
    session.turn = undefined;
    session.turnItemId = undefined;
    if (!session.grounded || turn === undefined || id === undefined) return;
    const done = summarize(turn, session.registry);
    if (done === undefined) return;
    put(session, {
      kind: "grounded_turn",
      id,
      state: done.state,
      searches: done.searches,
      citations: done.citations,
      unresolved: done.unresolved,
      gaps: done.gaps,
    });
    announceScope(session);
  };
  /** A scope as the person ticked it: known libraries of the path, at least one place to answer from. */
  const checkedScope = (
    ids: readonly string[],
    notes: boolean,
  ): { libraries: string[]; notes: boolean } => {
    const known = new Set((sources?.libraries() ?? []).map((info) => info.id));
    const libraries = [...new Set(ids)];
    const unknown = libraries.find((id) => !known.has(id));
    if (unknown !== undefined)
      throw refusal("not_found", "library {id} is not on the project's path", { id: unknown });
    if (libraries.length === 0 && !notes)
      throw new InvalidParams("choose at least one library, or the notes, to answer from");
    return { libraries, notes };
  };
  /** The transcript with each citation checked against the text it was read from; a stale one loses its quote. */
  const checked = async (session: Session): Promise<AgentItem[]> => {
    const items = session.items.map((item) => ({ ...item }));
    if (!session.grounded || !sources) return items;
    const wanted = new Map<string, Set<string>>();
    for (const item of items)
      if (item.kind === "grounded_turn")
        for (const found of item.citations)
          if (
            found.kind === "passage" &&
            found.libraryId !== undefined &&
            found.sourceId !== undefined
          )
            wanted.set(
              found.libraryId,
              (wanted.get(found.libraryId) ?? new Set()).add(found.sourceId),
            );
    const current = new Map<string, Map<string, string> | undefined>();
    for (const [libraryId, ids] of wanted)
      try {
        current.set(libraryId, await sources.textAssets(libraryId, [...ids]));
      } catch {
        current.set(libraryId, undefined); // cannot be verified: not shown as matching
      }
    const stale = async (found: GroundedCitation): Promise<boolean> => {
      if (found.quote === undefined || contentHash(found.quote) !== found.quoteHash) return true;
      if (found.kind === "note")
        return found.notePath === undefined || !sources.noteHolds(found.notePath, found.quote);
      const { libraryId, sourceId } = found;
      const asset =
        libraryId === undefined || sourceId === undefined
          ? undefined
          : current.get(libraryId)?.get(sourceId);
      if (asset === undefined || libraryId === undefined || sourceId === undefined) return true;
      if (asset === found.textAssetId) return false;
      // The PDF was replaced: the passage is lost only when the new text does not have it.
      return !(await sources.sourceHolds(libraryId, sourceId, found.quote).catch(() => false));
    };
    return Promise.all(
      items.map(async (item) =>
        item.kind !== "grounded_turn"
          ? item
          : {
              ...item,
              citations: await Promise.all(
                item.citations.map(async (found) => {
                  if (!(await stale(found))) return found;
                  const { quote: _hidden, ...rest } = found;
                  return { ...rest, stale: true };
                }),
              ),
            },
      ),
    );
  };

  /** Work of this session that goes on, also when the agent has nothing to say. */
  const working = (session: Session): boolean =>
    session.items.some((item) => item.kind === "work" && item.state === "running");
  /** The state once a turn or a question ends: work handed over may still be asking the person. */
  const settle = (session: Session): void => {
    if (session.dialogs.size > 0) setState(session, "needs_you");
    else if (session.busy) setState(session, "working");
    else if (session.failure === undefined) setState(session, "idle");
    else setState(session, "error", session.failure);
  };

  /** What a call recorded for the person to decide takes its place in the conversation, once. */
  const offer = (session: Session, result: unknown): void => {
    const proposalId = proposalIn(result);
    if (proposalId === undefined || itemOf(session, `offer:${proposalId}`) !== undefined) return;
    put(session, { kind: "suggestion", id: `offer:${proposalId}`, proposalId });
  };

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
        if (!session.text) {
          session.rawText = "";
          names.clear();
        }
        session.rawText += event.text;
        session.text = { ...text, text: clean(session.rawText) };
        if (session.grounded && session.turn) {
          // The person reads citations, never handles; gap lines go to the turn's gaps.
          const resolved = resolveText(text.id, session.text.text, session.registry, session.turn);
          if (resolved.text.trim() !== "") session.turn.answered = true;
          session.text = { ...text, text: resolved.text, segments: resolved.segments };
        } else {
          const said = readOrigins(session.text.text, session.asked);
          const named = nameSources(said.text, session.registry, said.origins, nameOf);
          session.text = {
            kind: text.kind,
            id: text.id,
            text: named.text,
            ...(named.marks.length === 0 ? {} : { origins: named.marks }),
            ...(named.cites.length === 0 ? {} : { cites: named.cites }),
            ...(named.records.length === 0 ? {} : { records: named.records }),
          };
        }
        put(session, session.text);
        return;
      }
      case "tool_start":
        session.text = undefined;
        if (HANDS_OVER.has(event.name) || OFFERS.has(event.name)) return;
        // Looking for a tool is no work of the project.
        if (!session.grounded && event.name === "capability_search") return;
        session.calls.set(event.id, {
          name: event.name,
          input: event.input,
          started: Date.now(),
        });
        if (session.grounded) {
          // Tool discovery is plumbing, and a call through `capability_call` is drawn by the call it makes (Pi
          // reports that one as its own event, with the inner tool's name): neither draws a row of its own.
          if (PLUMBING_TOOLS.has(event.name)) return;
          const parent = event.id.lastIndexOf("/");
          if (parent > 0) session.nested.add(event.id.slice(0, parent));
          const words = plainWords(event.name, event.input, {}, placesOf(session));
          put(session, {
            kind: "tool",
            id: `tool:${event.id}`,
            tool: words.tool,
            state: "running",
            summary: words.summary,
          });
        } else
          put(session, {
            kind: "tool",
            id: `tool:${event.id}`,
            ...toolOf(event.name),
            state: "running",
            summary: describeInput(event.input),
          });
        return;
      case "tool_end": {
        if (HANDS_OVER.has(event.name)) return;
        if (!event.isError) offer(session, event.result);
        if (OFFERS.has(event.name)) return;
        if (!session.grounded && event.name === "capability_search") return;
        if (!session.grounded && !event.isError) {
          const input = session.calls.get(event.id)?.input;
          if (RETRIEVAL_TOOLS.has(event.name))
            for (const hit of searchOutcome(event.result)?.hits ?? []) session.registry.add(hit);
          for (const database of databasesOf(event.name, input, event.result))
            session.asked.add(database);
          for (const one of readBy(event.name, input, event.result, (root, id) =>
            sources?.sourceName?.(root, id),
          ))
            keepRead(session, one);
          session.calls.delete(event.id);
        }
        if (session.grounded) {
          const call = session.calls.get(event.id);
          session.calls.delete(event.id);
          const input = call?.input;
          const ms = call === undefined ? 0 : Math.max(0, Date.now() - call.started);
          const logIt = () =>
            logCall(session, {
              tool: event.name,
              input,
              ok: !event.isError,
              result: describeResult(event.result),
              ms,
            });
          logIt();
          if (event.name === "capability_search") return;
          let name = event.name;
          let args = input;
          if (event.name === "capability_call") {
            // The call it made drew its own row and registered its own hits.
            if (session.nested.delete(event.id)) return;
            // A host that does not report the nested call: the wrapper stands for the tool it ran, and its
            // result is that tool's result. Without a tool to name, only a failure is drawn.
            const asked = isPlainObject(input) ? input : {};
            if (typeof asked.tool === "string") {
              name = asked.tool;
              args = asked.arguments ?? {};
            } else if (!event.isError) return;
          }
          const outcome =
            RETRIEVAL_TOOLS.has(name) && !event.isError ? searchOutcome(event.result) : undefined;
          if (outcome !== undefined && session.turn !== undefined) {
            for (const hit of outcome.hits) session.registry.add(hit);
            session.turn.searches++;
            if (outcome.status === "no_evidence" && name !== "library_read")
              session.turn.empty.push(
                String((args as { query?: unknown } | undefined)?.query ?? "").trim(),
              );
          }
          const words = plainWords(
            name,
            args,
            { ...(outcome === undefined ? {} : { outcome }), failed: event.isError },
            placesOf(session),
          );
          put(session, {
            kind: "tool",
            id: `tool:${event.id}`,
            tool: words.tool,
            state: event.isError ? "error" : "done",
            summary: words.summary,
            ...(words.looked === undefined ? {} : { looked: words.looked }),
            ...(outcome === undefined ? {} : { found: outcome.hits.length }),
            ms,
          });
          return;
        }
        const before = itemOf(session, `tool:${event.id}`);
        const summary = describeResult(event.result);
        put(session, {
          kind: "tool",
          id: `tool:${event.id}`,
          ...toolOf(event.name),
          state: event.isError ? "error" : "done",
          summary: summary !== "" ? summary : before?.kind === "tool" ? before.summary : "",
        });
        return;
      }
      case "subagent_start": {
        session.text = undefined;
        if (event.work !== undefined && Object.hasOwn(WORK_LABELS, event.work))
          noteModel(session, event.work as WorkKind);
        session.work.set(event.id, session.work.get(event.id) ?? []);
        const before = itemOf(session, `work:${event.id}`);
        // The same work again is work that goes on: its report is being written once more.
        const { durationMs: _ended, ...going } =
          before?.kind === "work" ? before : { durationMs: 0 };
        put(session, {
          ...going,
          kind: "work",
          id: `work:${event.id}`,
          label: labelFor(event.work),
          state: "running",
        });
        return;
      }
      case "subagent_step": {
        const steps = session.work.get(event.id);
        const before = itemOf(session, `work:${event.id}`);
        const { type: _type, id, input: _input, ...step } = event;
        logCall(session, { work: id, ...step });
        for (const database of event.isError ? [] : databasesOf(event.tool, event.input))
          session.asked.add(database);
        if (steps === undefined || before?.kind !== "work" || event.isError) return;
        steps.push(step);
        put(session, { ...before, did: workDone(steps) });
        return;
      }
      case "subagent_end": {
        const before = itemOf(session, `work:${event.id}`);
        const { type: _type, id, ...how } = event;
        logCall(session, { work: id, ended: true, ...how });
        put(session, {
          kind: "work",
          id: `work:${event.id}`,
          label: before?.kind === "work" ? before.label : FALLBACK_LABEL,
          state: event.isError ? "error" : "done",
          did: workDone(session.work.get(event.id) ?? []),
          ...(event.reason === undefined ? {} : { reason: clean(shorten(event.reason, 300)) }),
          ...(before?.ts === undefined
            ? {}
            : {
                durationMs: Math.max(0, options.now().getTime() - new Date(before.ts).getTime()),
              }),
        });
        return;
      }
      case "error":
        session.failure = clean(shorten(event.message, 200));
        setState(session, "error", session.failure);
        return;
      case "usage": // counted by `usage.ts`, for Settings
        return;
      case "handoff": // who gets the work is never shown
      case "dialog": // announced from the dialog handler, which also carries the answer
        return;
    }
  };

  /** Ends what runs a session: its open questions get no answer, and its driver is closed. */
  const letGo = async (session: Session): Promise<void> => {
    session.unsubscribe?.();
    session.unsubscribe = undefined;
    for (const pending of session.dialogs.values()) pending.resolve(undefined);
    session.dialogs.clear();
    try {
      await session.driver?.dispose();
    } catch {
      // It must finish even when a driver cannot.
    }
  };

  /** What the person allowed is that command with those files and sites, or that site; nothing like it. */
  const permitted = (session: Session, request: DialogRequest): boolean => {
    const asked = request.kind === "confirm" ? request.permission : undefined;
    if (asked === undefined) return false;
    return (
      session.allowed.has(JSON.stringify(asked)) ||
      (asked.kind === "site" && options.sites?.allowsSite(asked.site) === true)
    );
  };
  const remember = (session: Session, request: DialogRequest, answer: DialogAnswer): void => {
    const asked = request.kind === "confirm" ? request.permission : undefined;
    // What runs on another computer has the whole account there: each one is asked about, and each copy from it.
    if (
      asked === undefined ||
      asked.kind === "job" ||
      asked.kind === "line" ||
      asked.kind === "copy" ||
      typeof answer !== "object" ||
      !answer.approved
    )
      return;
    const scope = answer.remember?.scope;
    if (scope === "session") session.allowed.add(JSON.stringify(asked));
    if (scope === "project" && asked.kind === "site") options.sites?.grantSite(asked.site);
  };

  const onDialog =
    (session: Session): DialogHandler =>
    (request, signal) =>
      new Promise<DialogAnswer>((resolve) => {
        if (signal.aborted) return resolve(undefined);
        if (permitted(session, request)) return resolve(true);
        const dialogId = `d${++session.counter}`;
        const shown = cleanRequest(request);
        session.dialogs.set(dialogId, {
          request: shown,
          resolve(answer) {
            remember(session, request, answer);
            const asked = request.kind === "confirm" && request.permission !== undefined;
            resolve(asked && typeof answer === "object" ? answer.approved : answer);
          },
        });
        signal.addEventListener(
          "abort",
          () => {
            if (!session.dialogs.delete(dialogId)) return;
            if (!session.busy) settle(session);
            resolve(undefined);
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
    work: () =>
      [...sessions.values()].map(({ used, items }) => ({
        models: used,
        tools: items.flatMap((item) => (item.kind === "tool" ? [item.tool] : [])),
      })),
    status: () => {
      const none = { available: false, setUp: false, reason: "No agent is connected." };
      if (!options.agent) return none;
      const models = options.agent.models?.();
      if (models === undefined)
        return options.agent.available?.() === false ? none : { available: true, setUp: true };
      switch (models.state) {
        case "none":
          return none;
        case "ready":
          return { available: true, setUp: true, local: models.local };
        default:
          return { available: false, setUp: true, reason: models.reason, cause: models.state };
      }
    },
    sessions: () => {
      available();
      return {
        sessions: [...sessions.values()].map((session) => {
          const run = session.kind === "literature" ? options.sessionRun?.(session.id) : undefined;
          const grounded = summaryOf(session);
          return {
            id: session.id,
            kind: session.kind,
            title: session.title,
            state: session.state,
            createdAt: session.createdAt,
            ...(session.message === undefined ? {} : { message: session.message }),
            ...(run === undefined ? {} : { run }),
            ...(grounded === undefined ? {} : { grounded }),
            ...(session.choice.model === undefined ? {} : { model: session.choice.model }),
            ...(session.choice.thinking === undefined ? {} : { thinking: session.choice.thinking }),
          };
        }),
      };
    },
    async create({ kind, work, grounded, model, thinking, tools }) {
      const agent = available();
      if (closed) throw refusal("closed", "server is closed");
      let scope: { libraries: string[]; notes: boolean } | undefined;
      if (grounded !== undefined) {
        if (kind !== "research")
          throw new InvalidParams("params.grounded: only a research session can be grounded");
        if (!sources) throw refusal("not_available", "Grounded sessions are not available.");
        scope = checkedScope(
          grounded.libraries ?? sources.libraries().map((info) => info.id),
          grounded.notes ?? true,
        );
      }
      const session: Session = {
        id: `s${++created}`,
        kind,
        title: kind === "research" ? "New research session" : "New literature search",
        createdAt: options.now().toISOString(),
        state: "idle",
        message: undefined,
        driver: undefined,
        unsubscribe: undefined,
        items: [],
        places: new Map(),
        dialogs: new Map(),
        allowed: new Set(),
        text: undefined,
        rawText: "",
        work: new Map(),
        busy: false,
        counter: 0,
        choice: { model, thinking },
        used: [],
        read: [],
        asked: new Set(),
        failure: undefined,
        ...(scope === undefined ? {} : { grounded: scope }),
        registry: new HitRegistry(),
        handleCounter: 0,
        calls: new Map(),
        nested: new Set(),
      };
      try {
        const driver = await agent.createDriver(
          onDialog(session),
          piSessions(),
          work,
          portOf(session),
          session.choice,
          factsOf(session),
          tools,
        );
        noteModel(session, work ?? "conversation");
        session.driver = driver;
        session.piFile = driver.sessionFile;
        keep(session);
        session.unsubscribe = driver.subscribe((event) => onEvent(session, event));
      } catch (error) {
        if (error instanceof MethodError && error.code === "model_not_chosen") throw error;
        // Say what the person can act on: our own refusals and the one Pi message that means a missing model.
        const message = error instanceof Error ? error.message : "";
        if (message === "Connect the routed provider first.")
          throw refusal("agent_unavailable", "Connect the routed provider first.");
        if (message === "This provider has no subscription sign-in.")
          throw refusal("agent_unavailable", "This provider has no subscription sign-in.");
        if (/model is not registered/i.test(message))
          throw refusal(
            "agent_unavailable",
            "The chosen model is not available from its provider right now. Pick another in Settings, or check the provider.",
          );
        throw refusal("agent_unavailable", "The agent could not be started.");
      }
      sessions.set(session.id, session);
      return { sessionId: session.id };
    },
    prompt({ sessionId, text, shown, files, read, about, mentions, from }) {
      options.agent?.guardPrompt?.(text);
      const session = find(sessionId);
      if (session.state === "working" || session.state === "needs_you")
        throw refusal("rejected", "The agent is already working.");
      const restored = session.driver === undefined && session.restored === true;
      if (!session.driver && !restored)
        throw refusal("agent_unavailable", "The agent could not be started.");
      const visible = shown ?? text;
      if (session.items.length === 0 || from !== undefined)
        session.title = shorten(visible.trim(), 60);
      const earlier = restored ? conversationSoFar(session.items) : "";
      session.failure = undefined;
      session.text = undefined;
      if (session.grounded) {
        session.turn = newTurn(session.counter);
        session.turnItemId = `g${++session.counter}`;
      }
      const said = `u${++session.counter}`;
      put(session, {
        kind: "user_text",
        id: said,
        text: visible,
        ...(files === undefined ? {} : { files: [...files] }),
        ...(from === undefined ? {} : { from }),
      });
      const place: Place = {
        read: session.read.length,
        asked: session.asked.size,
        used: session.used.length,
        hits: session.registry.all().length,
        ...(about === undefined ? {} : { about }),
        ...(mentions === undefined ? {} : { mentions }),
      };
      session.places.set(said, place);
      for (const one of read ?? []) keepRead(session, one);
      session.busy = true;
      setState(session, "working");
      const run = (driver: PiDriver, sent: string) => {
        const at = driver.sessionPlace;
        if (at !== undefined) session.places.set(said, { ...place, at });
        return driver.prompt(sent).then(
          () => {
            finishTurn(session);
            session.busy = false;
            settle(session);
          },
          (error: unknown) => {
            finishTurn(session);
            session.busy = false;
            session.failure = clean(safeMessage(error, "The agent stopped unexpectedly."));
            settle(session);
          },
        );
      };
      if (session.driver) {
        void run(session.driver, text);
        return {};
      }
      // A conversation read back from disk: Pi resumes its own session file, memory and all. Only when that
      // file is gone does a new run take over, told what was said so far.
      const source = session.begins ?? { file: session.piFile };
      const resumable = source.file !== undefined && existsSync(source.file);
      const failed = (error: unknown) => {
        finishTurn(session);
        session.busy = false;
        const message = clean(safeMessage(error, "The agent could not be started."));
        session.failure = message;
        setState(session, "error", message);
      };
      void Promise.resolve(
        available().createDriver(
          onDialog(session),
          piSessions(source),
          undefined,
          portOf(session),
          session.choice,
          factsOf(session),
        ),
      ).then((driver) => {
        noteModel(session, "conversation");
        session.driver = driver;
        session.restored = false;
        session.piFile = driver.sessionFile ?? session.piFile;
        session.begins = undefined;
        keep(session);
        session.unsubscribe = driver.subscribe((event) => onEvent(session, event));
        return run(
          driver,
          resumable || earlier === "" ? text : `${earlier}\n\nThe person's new message:\n${text}`,
        );
      }, failed);
      return {};
    },
    branch({ sessionId, itemId }) {
      const session = find(sessionId);
      if (closed) throw refusal("closed", "server is closed");
      if (session.kind !== "research")
        throw refusal("rejected", "This conversation cannot go on another way.");
      if (session.state === "working" || session.state === "needs_you")
        throw refusal("rejected", "The agent is already working.");
      const end = session.items.findIndex(({ id, kind }) => id === itemId && kind === "user_text");
      if (end < 0) throw refusal("not_found", "no such message");
      const items = session.items.slice(0, end);
      const place = session.places.get(itemId);
      // What it had then. A message of before the places were kept: all that the session has, unless it was the first.
      const then = <T>(all: Iterable<T>, count: number | undefined): T[] =>
        [...all].slice(0, count ?? (end === 0 ? 0 : undefined));
      const kept = new Set(items.map(({ id }) => id));
      const branch = revived({
        id: `s${++created}`,
        kind: session.kind,
        title: session.title,
        createdAt: options.now().toISOString(),
        state: "idle",
        counter: session.counter,
        ...session.choice,
        items,
        places: Object.fromEntries([...session.places].filter(([id]) => kept.has(id))),
        used: then(session.used, place?.used),
        read: then(session.read, place?.read),
        asked: then(session.asked, place?.asked),
        registry: then(session.registry.all(), place?.hits),
        handleCounter: session.handleCounter,
        ...(session.grounded === undefined ? {} : { grounded: session.grounded }),
      });
      if (end > 0 && place?.at !== undefined && session.piFile !== undefined)
        branch.begins = { file: session.piFile, at: place.at };
      sessions.set(branch.id, branch);
      options.emit({ event: "agent.sessions.changed", data: {} });
      return {
        sessionId: branch.id,
        ...(place?.about === undefined ? {} : { about: place.about }),
        ...(place?.mentions === undefined ? {} : { mentions: place.mentions }),
      };
    },
    async abort({ sessionId }) {
      const session = find(sessionId);
      if (
        session.driver &&
        (session.state === "working" || session.state === "needs_you" || working(session))
      ) {
        try {
          await session.driver.abort();
        } catch (error) {
          const said = clean(safeMessage(error, ""));
          throw said === ""
            ? refusal("rejected", "The run could not be stopped.")
            : // What the driver said of its own failure, passed on.
              new MethodError("rejected", said);
        }
      }
      return {};
    },
    rename({ sessionId, title }) {
      const session = find(sessionId);
      session.title = shorten(title.trim(), 200);
      keep(session);
      options.emit({ event: "agent.sessions.changed", data: {} });
      return {};
    },
    async remove({ sessionId }) {
      const session = find(sessionId);
      // Gone from the list first: whatever the run still says as it stops belongs to nobody.
      sessions.delete(sessionId);
      clearTimeout(timers.get(sessionId));
      timers.delete(sessionId);
      await letGo(session);
      clearTimeout(timers.get(sessionId));
      timers.delete(sessionId);
      if (options.sessionsDir !== undefined)
        deleteSession(options.sessionsDir, sessionId, session.piFile);
      options.emit({ event: "agent.sessions.changed", data: {} });
      return {};
    },
    async setModel({ sessionId, model, thinking }) {
      const session = find(sessionId);
      if (session.state === "working" || session.state === "needs_you")
        throw refusal("rejected", "The agent is already working.");
      session.choice = { model, thinking };
      // The conversation goes on from its own file with the model just chosen, as a reopened one does.
      if (session.driver !== undefined) {
        await letGo(session);
        session.driver = undefined;
        session.restored = true;
      }
      keep(session);
      options.emit({ event: "agent.sessions.changed", data: {} });
      return {};
    },
    sessionsByNote() {
      const found = new Map<string, { id: string; title: string }[]>();
      for (const session of sessions.values()) {
        const notes = new Set([
          ...session.read.flatMap(({ id, kind }) =>
            kind === "note" ? [id.replace(/^note:/, "")] : [],
          ),
          // A session that answers only from the person's sources keeps what its searches found.
          ...session.registry
            .all()
            .flatMap(({ notePath }) =>
              notePath === undefined ? [] : [basename(notePath).replace(/\.md$/i, "")],
            ),
        ]);
        for (const note of notes)
          found.set(note, [...(found.get(note) ?? []), { id: session.id, title: session.title }]);
      }
      return found;
    },
    about({ sessionId }) {
      const session = find(sessionId);
      const cited = new Set<string>();
      for (const item of session.items)
        if (item.kind === "grounded_turn")
          for (const found of item.citations) cited.add(found.label);
      if (session.grounded === undefined) {
        const answers = session.items
          .flatMap((item) => (item.kind === "agent_text" ? [item.text] : []))
          .join("\n");
        return {
          read: session.read
            .map((one) => ({ label: one.label, kind: one.kind, cited: citedIn(one, answers) }))
            .sort((a, b) => Number(b.cited) - Number(a.cited)),
          models: session.used,
        };
      }
      const labels = [...new Set(session.registry.all().map((hit) => hit.label))];
      return {
        read: labels
          .map((label) => ({ label, cited: cited.has(label) }))
          .sort((a, b) => Number(b.cited) - Number(a.cited)),
        models: session.used,
      };
    },
    answer({ sessionId, dialogId, answer }) {
      const session = find(sessionId);
      const pending = session.dialogs.get(dialogId);
      if (!pending) throw refusal("not_found", "no such dialog");
      session.dialogs.delete(dialogId);
      if (session.dialogs.size === 0) settle(session);
      pending.resolve(answer === null ? undefined : answer);
      return {};
    },
    setScope({ sessionId, libraries, notes }) {
      const session = find(sessionId);
      if (!session.grounded) throw refusal("rejected", "This session is not grounded.");
      if (session.state === "working" || session.state === "needs_you")
        throw refusal("rejected", "The agent is already working.");
      session.grounded = checkedScope(libraries, notes);
      keep(session);
      announceScope(session);
      const grounded = summaryOf(session);
      if (!grounded) throw refusal("not_available", "Grounded sessions are not available.");
      return { grounded };
    },
    async transcript({ sessionId }) {
      const session = find(sessionId);
      return {
        items: await checked(session),
        dialogs: [...session.dialogs].map(([dialogId, { request }]) => ({
          dialogId,
          request: request as Methods["agent.transcript"]["result"]["dialogs"][number]["request"],
        })),
      };
    },
    async close() {
      closed = true;
      for (const [id, timer] of timers) {
        clearTimeout(timer);
        const session = sessions.get(id);
        if (session) store(session);
      }
      timers.clear();
      for (const session of sessions.values()) await letGo(session);
      sessions.clear();
    },
  };
}

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

/** Where a person may ask to be spared the question: this notebook, this project, or everywhere (ADR-0052). */
export type RememberScope = "notebook" | "project" | "everywhere";

/**
 * A confirmation about a notebook cell that offers "Don't ask again" (ADR-0052). For a run, `after` is the
 * cell's code; for an edit, `before` and `after` are the cell's source before and after the change.
 */
export interface RememberOffer {
  kind: "run" | "edit";
  /** The notebook, or the script when `script` is there (ADR-0073). */
  notebook: string;
  /**
   * How many lines the script has, and which of them this is about; the whole file without them. `fresh`: it is a suggestion
   * that is not in the project, and allowing adds it.
   */
  script?: { lines: number; from?: number; to?: number; fresh?: boolean };
  /** How the cell is named for a person, for example "cell 4". */
  cell: string;
  before?: string;
  after: string;
  /** Lines of the two texts that are not here because they are too long (ADR-0046). */
  leftOut?: number;
  /** The file changed while the person was answering: this asks again, about the file as it is now. */
  moved?: boolean;
  /** The folder of another computer that the file is in: it is asked about each time. */
  there?: { folder: string; computer: string; path: string };
}

/**
 * What a permission is about, so that the person can say what happens the next time (ADR-0052): a command with exactly
 * what it may use, or a site. Whoever answers for the person remembers it; the tool that asks only hears yes or no.
 */
export type PermissionOffer =
  | {
      kind: "command";
      command: string;
      seconds: number;
      reads: string[];
      writes: string[];
      sites: string[];
    }
  | { kind: "site"; site: string }
  /** The analyses of the project, run again from the beginning in a copy. */
  | { kind: "analyses"; analyses: string[] }
  /** A job for another computer, with all that is sent: it is never remembered. */
  | {
      kind: "job";
      computer: string;
      path: string;
      queue: string;
      maxSeconds: number;
      cores: number;
      memoryGb: number;
      gpus: number;
      before: string;
      runsOn: "queues" | "machine" | "own-machines";
      /** Who has the machines, when the files go to a company. */
      holder: string;
      files: { path: string; bytes: number }[];
      code: string;
      leftOut?: number;
      moved?: boolean;
      fresh?: boolean;
      /** The environment of the project that goes with it, and about its size when it is not there yet. */
      environment?: { name: string; lock: string; bytes?: number };
    }
  /** A line in a folder of another computer, with what the file that it runs has: it is never remembered. */
  | {
      kind: "line";
      computer: string;
      folder: string;
      path: string;
      line: string;
      modules: string[];
      code: string;
      leftOut?: number;
      moved?: boolean;
    }
  /** A tool of another program, and what is sent to it. */
  | {
      kind: "connector";
      connector: string;
      name: string;
      tool: string;
      sent: string;
      leftOut?: number;
    }
  /** Something of there, copied into the project; with `there`, of the project to there. */
  | {
      kind: "copy";
      computer: string;
      path: string;
      to: string;
      files: number;
      bytes: number;
      there?: true;
      /** It changed while the person was answering. */
      moved?: true;
    };

/** The answer to a confirmation that offered `remember`: approval, and the scope when the box was ticked. */
export interface ConfirmDecision {
  approved: boolean;
  /** `session` is only for a `permission`, and no tool hears of it. */
  remember?: { scope: RememberScope | "session" };
}

export type DialogRequest =
  | {
      kind: "confirm";
      title: string;
      message: string;
      remember?: RememberOffer;
      permission?: PermissionOffer;
    }
  | { kind: "select"; title: string; options: string[] }
  | { kind: "input"; title: string; placeholder?: string }
  | { kind: "editor"; title: string; prefill?: string };
export type DialogAnswer = string | boolean | ConfirmDecision | undefined;
export type DialogHandler = (request: DialogRequest, signal: AbortSignal) => Promise<DialogAnswer>;

export type DriverEvent =
  | { type: "turn_start" }
  | { type: "turn_end" }
  | { type: "text"; text: string }
  | { type: "tool_start"; id: string; name: string; input: unknown }
  | { type: "tool_end"; id: string; name: string; result: unknown; isError: boolean }
  /** Work handed to a helper, by its kind (`reading`, `reviewing`…); who does it is not told. */
  | { type: "subagent_start"; id: string; work?: string }
  /** One call of a helper, once it ends. `item` and `revision` name what it looked at. */
  | {
      type: "subagent_step";
      id: string;
      tool: string;
      input: unknown;
      isError: boolean;
      item?: string;
      revision?: string;
    }
  | {
      type: "subagent_end";
      id: string;
      isError: boolean;
      reason?: string;
      tokens?: number;
      cost?: number;
    }
  /** One answer of the session's own model. Without `cost`, its price is not known. */
  | { type: "usage"; tokens: number; cached: number; cost?: number }
  | { type: "handoff"; id: string; target: string }
  | { type: "dialog"; request: DialogRequest }
  | { type: "error"; message: string };

export interface PiDriver {
  /** Where Pi keeps this conversation, when the driver was given a session directory: resume it with `session.file`. */
  readonly sessionFile?: string | undefined;
  /** The last entry of that file, to go on another way from here with `session.at`; absent in a conversation with none. */
  readonly sessionPlace?: string | undefined;
  subscribe(listener: (event: DriverEvent) => void): () => void;
  prompt(text: string): Promise<void>;
  steer(text: string): Promise<void>;
  abort(): Promise<void>;
  dispose(): Promise<void>;
}

export type WorkEvent = Extract<
  DriverEvent,
  { type: "subagent_start" | "subagent_step" | "subagent_end" }
>;
/** What a helper reports while it works. */
export type HelperEvent =
  | { type: "tool_start"; id: string; name: string; input: unknown }
  | { type: "tool_end"; id: string; name: string; result: unknown; isError: boolean }
  | { type: "usage"; tokens: number; cached: number; cost?: number }
  | { type: "waiting"; waiting: boolean };
/** What an extension of the session asks to open a helper with. The harness package states the same (ADR-0012). */
export interface HelperRequest {
  /** `provider/id` */
  model: string;
  thinking: NonNullable<SdkDriverOptions["thinkingLevel"]>;
  /** The whole system prompt, but for the working folder that Pi adds. */
  instructions: string;
  cwd: string;
  /** The complete list of its tools, those of its extensions and `own` included. */
  tools: readonly string[];
  /** Local files, or `application:<name>`. */
  extensions: readonly string[];
  /** Tools in Pi's own form, made for this helper. */
  own: readonly unknown[];
  /** Asked before each call: the reason to refuse it. */
  refuse(tool: string, input: Record<string, unknown>): string | undefined;
  on(event: HelperEvent): void;
}
export interface HelperSession {
  prompt(text: string): Promise<{ text?: string; failure?: string }>;
  thinking(): string;
  setThinking(level: HelperRequest["thinking"]): void;
  abort(): Promise<void>;
  dispose(): Promise<void>;
}
export interface HelperHost {
  open(request: HelperRequest): Promise<HelperSession>;
  /** The person stopped the agent, or the session closes. */
  onStop(listener: () => void): void;
  /** What the work does, for the trace. */
  announce(event: WorkEvent): void;
}

export interface SdkDriverOptions {
  cwd: string;
  agentDir: string;
  model: { provider: string; id: string };
  /** Host credentials only: passed through the in-memory auth seam, never a host auth file. */
  credentials?: Readonly<Record<string, string>>;
  /** Sign-in with a subscription account: Pi reads and rotates the OAuth tokens in this app-owned file. */
  subscription?: { authPath: string };
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  /** An explicitly configured OpenAI-compatible model; no catalog lookup or network discovery. */
  endpoint?: { baseUrl: string; contextWindow?: number };
  /** Models of other OpenAI-compatible endpoints that work handed to a helper may use. */
  /** The models of the person's own servers may be sent pictures: what they take is not known, and only a person asks. */
  pictures?: true;
  otherEndpoints?: readonly { provider: string; models: readonly string[]; baseUrl: string }[];
  /** Local installed package directories or extension files; never installed by the driver. */
  extensions?: string[];
  harnessPackage?: string;
  /** Tools of the application for the helpers whose definition names them, as `application:<name>`. */
  helperExtensions?: Readonly<Record<string, ExtensionFactory>>;
  extensionFactory?: ExtensionFactory;
  onDialog: DialogHandler;
  /** Explicit tool allowlist; default is no built-in tools. */
  tools?: string[];
  /**
   * Keep the conversation in Pi's own session file. With `file` that exists, Pi resumes it, memory and
   * all (its `SessionManager.open`); without, a new file is made in `dir`. Absent: nothing is kept.
   * With `at`, a `sessionPlace` of `file`, the conversation goes on from there in a file of its own; `file` stays as it is.
   */
  session?: { dir: string; file?: string; at?: string };
}

export type ScriptStep =
  | { action: "prompt" | "steer"; text: string }
  | { action: "event"; event: Exclude<DriverEvent, { type: "dialog" }> }
  | { action: "dialog"; request: DialogRequest; answer?: DialogAnswer }
  | { action: "abort" };
export interface AgentScript {
  version: 1;
  steps: ScriptStep[];
}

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
  /** How many lines the script has, and which of them this is about; the whole file without them. */
  script?: { lines: number; from?: number; to?: number };
  /** How the cell is named for a person, for example "cell 4". */
  cell: string;
  before?: string;
  after: string;
}

/** The answer to a confirmation that offered `remember`: approval, and the scope when the box was ticked. */
export interface ConfirmDecision {
  approved: boolean;
  remember?: { scope: RememberScope };
}

export type DialogRequest =
  | { kind: "confirm"; title: string; message: string; remember?: RememberOffer }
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
  | { type: "subagent_start"; id: string }
  | { type: "subagent_end"; id: string; isError: boolean }
  | { type: "handoff"; id: string; target: string }
  | { type: "dialog"; request: DialogRequest }
  | { type: "error"; message: string };

export interface PiDriver {
  /** Where Pi keeps this conversation, when the driver was given a session directory: resume it with `session.file`. */
  readonly sessionFile?: string | undefined;
  subscribe(listener: (event: DriverEvent) => void): () => void;
  prompt(text: string): Promise<void>;
  steer(text: string): Promise<void>;
  abort(): Promise<void>;
  dispose(): Promise<void>;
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
  otherEndpoints?: readonly { provider: string; models: readonly string[]; baseUrl: string }[];
  /** Local installed package directories or extension files; never installed by the driver. */
  extensions?: string[];
  harnessPackage?: string;
  subagentsPackage?: string;
  extensionFactory?: ExtensionFactory;
  onDialog: DialogHandler;
  /** Explicit tool allowlist; default is no built-in tools. */
  tools?: string[];
  /**
   * Keep the conversation in Pi's own session file. With `file` that exists, Pi resumes it, memory and
   * all (its `SessionManager.open`); without, a new file is made in `dir`. Absent: nothing is kept.
   */
  session?: { dir: string; file?: string };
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

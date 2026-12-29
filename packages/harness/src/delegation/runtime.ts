import type { ReportThinking, ThinkingRaised } from "@kinquiria/core";

export type Posture = "scout" | "reader" | "analyst" | "writer" | "reviewer" | "judge";
export type Thinking = ReportThinking;
export type Problems = readonly { path: string; message: string }[];
/**
 * What a task without tools is told: its own instruction, shape and check. Everything it may read is in the brief.
 */
export interface TaskContract {
  readonly system: string;
  /** The JSON Schema of the answer, told to the model as it is. */
  readonly schema: unknown;
  validate(report: unknown): Problems;
}
/** What a task used, over all its calls; the cost is in dollars and absent when the provider gives no price. */
export interface TaskUsage {
  readonly tokens: number;
  readonly cost?: number;
}
export const addedUsage = (a: TaskUsage, b: TaskUsage): TaskUsage => ({
  tokens: a.tokens + b.tokens,
  ...(a.cost === undefined && b.cost === undefined ? {} : { cost: (a.cost ?? 0) + (b.cost ?? 0) }),
});
/** One call of a helper and what it was about (ADR-0014 decision 6): identifiers, never content. */
export interface UsedItem {
  readonly tool: string;
  readonly item?: string;
  readonly revision?: string;
}
export interface LaunchRequest {
  posture: Posture;
  brief: string;
  model?: string;
  thinking: Thinking;
  context: "fresh";
  background: boolean;
  cwd: string;
  ceiling?: Thinking;
  personApprovedOverride?: boolean;
  tokenCap?: number;
  contract?: TaskContract;
  /** The check of the report; the service sets it, so that a runtime can tell a finished task from a useless one. */
  validate?(report: unknown): Problems;
}
export type RunResult = (
  | {
      status: "completed";
      report: unknown;
      exposure?: "blind";
      files?: string[];
      reviewers?: { id: string; model: string }[];
    }
  | { status: "question"; runId: string; requestId: string; question: string }
  | { status: "pending"; runId: string }
  | {
      status: "failed";
      runId: string;
      reason: string;
      problems?: Problems;
      reportPath?: string;
      failures?: RunResult[];
      files?: string[];
      report?: unknown;
      reviewers?: { id: string; model: string }[];
    }
) & {
  /** The model that did a task handed over, `provider/id`. */
  model?: string;
  panelId?: string;
  usage?: TaskUsage;
  /** Kept by the runtime as it happens, never what the helper says of itself. */
  thinkingRaised?: readonly ThinkingRaised[];
  used?: readonly UsedItem[];
};
export interface SubagentRuntime {
  launch(request: LaunchRequest): Promise<{ runId: string }>;
  /** The result, a question of the helper, or `pending` when it is still at work after a while. */
  wait(runId: string): Promise<RunResult>;
  reply(runId: string, requestId: string, message: string): Promise<unknown>;
  /** Ends a task now; its wait answers that it was stopped. */
  stop?(runId: string): void;
  /** Asks once more, with what was wrong. */
  repair?(runId: string, problems: Problems): Promise<{ runId: string }>;
  /** Nothing more will be asked of this task: what it holds can go. */
  release?(runId: string): void;
}

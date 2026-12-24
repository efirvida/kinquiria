import type { ReportThinking } from "@kinquiria/core";

export type Posture = "scout" | "reader" | "analyst" | "writer" | "verifier" | "critic" | "judge";
export type Thinking = ReportThinking;
/**
 * What a task hands back when it is not the report of its posture: its own instruction, shape and check. The task has
 * no tools: everything it may read is in the brief.
 */
export interface TaskContract {
  readonly system: string;
  /** The JSON Schema of the answer, told to the model as it is. */
  readonly schema: unknown;
  validate(report: unknown): readonly { path: string; message: string }[];
}
/** What a task used, over all its calls; the cost is in dollars and absent when the provider gives no price. */
export interface TaskUsage {
  readonly tokens: number;
  readonly cost?: number;
}
export interface LaunchRequest {
  posture: Posture;
  brief: string;
  model?: string;
  thinking: Thinking;
  context: "fresh";
  background: boolean;
  cwd: string;
  reportPath?: string;
  auditPath?: string;
  ceiling?: Thinking;
  personApprovedOverride?: boolean;
  tokenCap?: number;
  contract?: TaskContract;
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
      problems?: readonly { path: string; message: string }[];
      reportPath?: string;
      failures?: RunResult[];
      files?: string[];
      report?: unknown;
      reviewers?: { id: string; model: string }[];
    }
) & { panelId?: string; usage?: TaskUsage };
export interface SubagentRuntime {
  launch(request: LaunchRequest): Promise<{ runId: string }>;
  wait(runId: string): Promise<RunResult>;
  reply(runId: string, requestId: string, message: string): Promise<unknown>;
  status(runId: string): Promise<unknown>;
  /** Ends a task now; its wait answers that it was stopped. */
  stop?(runId: string): void;
  repair?(
    runId: string,
    problems: readonly { path: string; message: string }[],
    output: string,
  ): Promise<{ runId: string }>;
}

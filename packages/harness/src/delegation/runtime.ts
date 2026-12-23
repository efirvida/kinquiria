import type { ReportThinking } from "@kinquiria/core";

export type Posture = "scout" | "reader" | "analyst" | "writer" | "verifier" | "critic" | "judge";
export type Thinking = ReportThinking;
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
) & { panelId?: string };
export interface SubagentRuntime {
  launch(request: LaunchRequest): Promise<{ runId: string }>;
  wait(runId: string): Promise<RunResult>;
  reply(runId: string, requestId: string, message: string): Promise<unknown>;
  status(runId: string): Promise<unknown>;
  repair?(
    runId: string,
    problems: readonly { path: string; message: string }[],
    output: string,
  ): Promise<{ runId: string }>;
}

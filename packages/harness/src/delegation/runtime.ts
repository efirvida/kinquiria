import type { ReportThinking } from "@gentle-science/core";

export type Posture = "scout" | "worker" | "writer" | "verifier" | "critic" | "judge";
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
  | { status: "failed"; runId: string; reason: string }
) & { panelId?: string };
export interface SubagentRuntime {
  launch(request: LaunchRequest): Promise<{ runId: string }>;
  wait(runId: string): Promise<RunResult>;
  reply(runId: string, requestId: string, message: string): Promise<unknown>;
  status(runId: string): Promise<unknown>;
}

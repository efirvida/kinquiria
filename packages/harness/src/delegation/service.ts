import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type RevisionRef,
  type SubagentReport,
  type ThinkingRaised,
  validateCriticReport,
  validateJudgeReport,
  validateScoutReport,
  validateVerifierReport,
  validateWorkerReport,
  validateWriterReport,
} from "@gentle-science/core";
import type { LaunchRequest, Posture, RunResult, SubagentRuntime, Thinking } from "./runtime.js";

const validators = {
  scout: validateScoutReport,
  worker: validateWorkerReport,
  writer: validateWriterReport,
  verifier: validateVerifierReport,
  critic: validateCriticReport,
  judge: validateJudgeReport,
};
export const THINKING_LEVELS: readonly Thinking[] = ["low", "medium", "high"];
export function thinkingCeiling(value = process.env.GS_MAX_THINKING ?? "medium"): Thinking {
  if (!THINKING_LEVELS.includes(value as Thinking))
    throw new Error("GS_MAX_THINKING must be low, medium or high");
  return value as Thinking;
}
export function capThinking(level: Thinking, ceiling: Thinking): Thinking {
  if (!THINKING_LEVELS.includes(level)) throw new Error("thinking must be low, medium or high");
  return THINKING_LEVELS[
    Math.min(THINKING_LEVELS.indexOf(level), THINKING_LEVELS.indexOf(ceiling))
  ] as Thinking;
}
interface PanelRequest {
  posture: "verifier" | "critic";
  brief: string;
  subjects: readonly RevisionRef[];
  models: readonly string[];
  cwd: string;
}
interface PanelState {
  request: PanelRequest;
  runs: string[];
  files: string[];
  judgeRun?: string;
  completed?: RunResult;
}
export class DelegationService {
  private runs = new Map<string, { posture: Posture; auditPath?: string }>();
  private panels = new Map<string, PanelState>();
  constructor(
    private runtime: SubagentRuntime,
    private options: { ceiling: Thinking; artifactDir?: string },
  ) {}
  private directory(): string {
    return this.options.artifactDir ?? mkdtempSync(join(tmpdir(), "gs-delegation-"));
  }

  async delegate(request: LaunchRequest): Promise<RunResult | { runId: string }> {
    if (!Object.hasOwn(validators, request.posture)) throw new Error("unknown posture");
    if (!request.brief.trim() || Buffer.byteLength(request.brief) > 16000)
      throw new Error("brief must be 1–16000 bytes");
    const dir = this.directory();
    const token = randomUUID();
    const auditPath = ["worker", "writer", "verifier", "critic"].includes(request.posture)
      ? join(dir, `${token}.thinking.jsonl`)
      : undefined;
    const run = await this.runtime.launch({
      ...request,
      context: "fresh",
      thinking: capThinking(request.thinking, this.options.ceiling),
      ceiling: this.options.ceiling,
      reportPath: join(dir, `${token}.report.json`),
      ...(auditPath ? { auditPath } : {}),
    });
    this.runs.set(run.runId, { posture: request.posture, ...(auditPath ? { auditPath } : {}) });
    return request.background ? run : this.wait(run.runId);
  }

  async wait(runId: string): Promise<RunResult> {
    const panel = this.panels.get(runId);
    if (panel) return this.waitPanel(runId, panel);
    const run = this.runs.get(runId);
    if (!run) throw new Error("unknown owned run id");
    const result = await this.runtime.wait(runId);
    if (result.status !== "completed") return result;
    if (typeof result.report !== "object" || result.report === null)
      throw new Error("invalid child report");
    // Child assertions and runtime launch metadata are not escalation evidence.
    const report = { ...result.report } as Record<string, unknown>;
    delete report.thinkingRaised;
    if (run.auditPath) {
      let audit: ThinkingRaised[] = [];
      try {
        if (statSync(run.auditPath).size > 8000) throw new Error("oversized thinking audit");
        audit = readFileSync(run.auditPath, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      if (audit.length) report.thinkingRaised = audit;
    }
    const problems = validators[run.posture](report);
    if (problems.length)
      throw new Error(`invalid ${run.posture} report: ${JSON.stringify(problems)}`);
    return { status: "completed", report: report as unknown as SubagentReport };
  }

  async reply(runId: string, requestId: string, message: string): Promise<unknown> {
    if (!this.runs.has(runId)) throw new Error("unknown owned run id");
    if (!message.trim() || message.length > 4000)
      throw new Error("reply must be 1–4000 characters");
    return this.runtime.reply(runId, requestId, message);
  }

  async panel(request: PanelRequest): Promise<RunResult> {
    if (request.models.length < 2 || request.models.length > 4)
      throw new Error("panel needs 2 to 4 models");
    if (!["verifier", "critic"].includes(request.posture))
      throw new Error("panel posture must be verifier or critic");
    if (!request.subjects.length || request.subjects.some((s) => !s.id || !s.kind || !s.revision))
      throw new Error("panel needs pinned subject revision refs");
    const brief = `${request.brief}\nSubjects: ${JSON.stringify(request.subjects)}`;
    const runs = await Promise.all(
      request.models.map((model) =>
        this.delegate({
          posture: request.posture,
          brief,
          model,
          thinking: "medium",
          context: "fresh",
          background: true,
          cwd: request.cwd,
        }),
      ),
    );
    const panelId = `panel-${randomUUID()}`;
    const state: PanelState = {
      request,
      runs: runs.map((run) => (run as { runId: string }).runId),
      files: [],
    };
    this.panels.set(panelId, state);
    return this.waitPanel(panelId, state);
  }

  private async waitPanel(panelId: string, state: PanelState): Promise<RunResult> {
    if (state.completed) return state.completed;
    const dir = this.directory();
    if (!state.judgeRun) {
      const results = await Promise.all(state.runs.map((run) => this.wait(run)));
      const unfinished = results.find((r) => r.status !== "completed");
      if (unfinished) return { ...unfinished, panelId };
      for (const [index, result] of results.entries()) {
        if (result.status !== "completed") continue;
        const report = result.report as {
          judgements: { subject: RevisionRef }[];
          separation: { exposure: string; contextSeparated: boolean };
        };
        if (!report.separation.contextSeparated || report.separation.exposure !== "blind")
          throw new Error("panel review did not remain blind");
        const same = (a: RevisionRef, b: RevisionRef) =>
          a.kind === b.kind && a.id === b.id && a.revision === b.revision;
        for (const j of report.judgements)
          if (!state.request.subjects.some((s) => same(s, j.subject)))
            throw new Error("panel report has an unrequested subject revision");
        for (const s of state.request.subjects)
          if (!report.judgements.some((j) => same(s, j.subject)))
            throw new Error("panel report omitted a subject revision");
        const file = join(dir, `${randomUUID()}.R${index + 1}.json`);
        writeFileSync(file, JSON.stringify(report, null, 2), { flag: "wx", mode: 0o600 });
        state.files.push(file);
      }
      const launched = await this.delegate({
        posture: "judge",
        brief: `Compare these blind reviewer reports by file, R1 through R${state.files.length} in order: ${JSON.stringify(state.files)}. Map every subject/dimension, agreements, attributed disagreements, possible correlated error and limitations. No verdict.`,
        thinking: "medium",
        context: "fresh",
        background: true,
        cwd: state.request.cwd,
      });
      state.judgeRun = (launched as { runId: string }).runId;
    }
    const judged = await this.wait(state.judgeRun);
    if (judged.status !== "completed") return { ...judged, panelId };
    const judgeFile = join(dir, `${randomUUID()}.judge.json`);
    writeFileSync(judgeFile, JSON.stringify(judged.report, null, 2), { flag: "wx", mode: 0o600 });
    const full: RunResult = {
      status: "completed",
      report: judged.report,
      exposure: "blind",
      files: [...state.files, judgeFile],
      reviewers: state.request.models.map((model, i) => ({ id: `R${i + 1}`, model })),
    };
    if (Buffer.byteLength(JSON.stringify(full)) > 6000)
      full.report = "Map exceeds inline budget; read judge file.";
    state.completed = full;
    return full;
  }
}

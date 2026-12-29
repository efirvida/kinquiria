import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type MessageSchema,
  type RevisionRef,
  SUBAGENT_REPORT_SCHEMAS,
  type SubagentReport,
  validateJudgeReport,
  validateReviewerReport,
  validateScoutReport,
  validateWorkerReport,
  validateWriterReport,
  withoutExtras,
} from "@kinquiria/core";
import { isPlainObject } from "@kinquiria/core/guards";
import { envSetting } from "../env.js";
import { lensBrief, loadLenses } from "../lenses.js";
import { withVoice } from "../voice.js";
import { helperDefinition } from "./helpers.js";
import { PANEL_MAX } from "./routes.js";
import type {
  LaunchRequest,
  Posture,
  Problems,
  RunResult,
  SubagentRuntime,
  TaskContract,
  Thinking,
} from "./runtime.js";

const validators = {
  scout: validateScoutReport,
  reader: validateWorkerReport,
  analyst: validateWorkerReport,
  writer: validateWriterReport,
  reviewer: validateReviewerReport,
  judge: validateJudgeReport,
};
/**
 * A long paper alone is more than the common cap, and each further question reads it again (ADR-0078, "First version").
 * A hard task weighs several sources (ADR-0100).
 */
const LARGE_FACTOR = 3;
/** The largest brief of a task with its own contract: it carries all that is read, for nothing else can be. */
export const MAX_CONTRACT_BRIEF = 1_000_000;
export function tokenCap(value = envSetting("CHILD_TOKEN_CAP") ?? "40000"): number {
  const cap = Number(value);
  if (!Number.isSafeInteger(cap) || cap <= 0)
    throw new Error("KINQUIRIA_CHILD_TOKEN_CAP must be a positive safe integer");
  return cap;
}
export const THINKING_LEVELS: readonly Thinking[] = ["low", "medium", "high"];
export function thinkingCeiling(value = envSetting("MAX_THINKING") ?? "medium"): Thinking {
  if (!THINKING_LEVELS.includes(value as Thinking))
    throw new Error("KINQUIRIA_MAX_THINKING must be low, medium or high");
  return value as Thinking;
}
export function capThinking(level: Thinking, ceiling: Thinking): Thinking {
  if (!THINKING_LEVELS.includes(level)) throw new Error("thinking must be low, medium or high");
  return THINKING_LEVELS[
    Math.min(THINKING_LEVELS.indexOf(level), THINKING_LEVELS.indexOf(ceiling))
  ] as Thinking;
}
interface PanelRequest {
  brief: string;
  /** Review lens ids (ADR-0016); their questions go into every reviewer's brief. */
  lenses?: readonly string[];
  subjects: readonly RevisionRef[];
  models: readonly string[];
  thinking?: Thinking;
  /** Absent: the first reviewer's model. */
  judgeModel?: string;
  judgeThinking?: Thinking;
  cwd: string;
  personApprovedOverride?: boolean;
}
interface PanelState {
  request: PanelRequest;
  runs: string[];
  files: string[];
  judgeRun?: string;
  completed?: RunResult;
  failures?: RunResult[];
  reviewers: { id: string; model: string }[];
}
/** Who does a task: with no model named, the helper's own. */
type Doer = { readonly model: string | undefined; readonly thinking: Thinking };
/** The judge of a panel has no tools: the reports it compares are in its brief, as data. */
const comparison = (): TaskContract => ({
  system: helperDefinition("judge").instructions,
  schema: SUBAGENT_REPORT_SCHEMAS.judge,
  validate: validateJudgeReport,
});

export class DelegationService {
  /** The tasks given out, with who did each: its model and how much it thought. */
  private launches = new Map<string, Doer[]>();
  private runs = new Map<
    string,
    {
      posture: Posture;
      /** Who does it, `provider/id`. */
      model?: string;
      reportPath: string;
      currentId: string;
      repaired: boolean;
      failed?: RunResult;
      validate: (report: unknown) => Problems;
      tidy: (report: unknown) => unknown;
      /** A task of its own shape: its report is handed back as it is. */
      own: boolean;
    }
  >();
  private waits = new Map<string, Promise<RunResult>>();
  private panels = new Map<string, PanelState>();
  constructor(
    private runtime: SubagentRuntime,
    private options: { ceiling: Thinking; artifactDir?: string; tokenCap?: number },
  ) {}
  private directory(): string {
    return this.options.artifactDir ?? mkdtempSync(join(tmpdir(), "gs-delegation-"));
  }

  /**
   * The same task is not given out twice. It is given once more to who can do more: a light task that came back without
   * what was asked can be a hard one.
   */
  private reserve(posture: Posture, brief: string, who: Doer, override = false): void {
    const key = `${posture}:${createHash("sha256").update(brief).digest("hex")}`;
    const before = this.launches.get(key) ?? [];
    const rank = (level: Thinking) => THINKING_LEVELS.indexOf(level);
    const noMore = (one: Doer) =>
      one.model === who.model
        ? rank(who.thinking) <= rank(one.thinking)
        : rank(who.thinking) < rank(one.thinking);
    if (!override && before.some(noMore))
      throw new Error(
        "This same task already ran in this session. Only the person can approve repeating it.",
      );
    // Reserve before awaiting launch: a lost RPC receipt never permits redispatch.
    this.launches.set(key, [...before, who]);
  }

  async delegate(request: LaunchRequest): Promise<RunResult | { runId: string }> {
    if (!Object.hasOwn(validators, request.posture)) throw new Error("unknown posture");
    const limit = request.contract ? MAX_CONTRACT_BRIEF : 16000;
    if (!request.brief.trim() || Buffer.byteLength(request.brief) > limit)
      throw new Error(`brief must be 1–${limit} bytes`);
    const thinking = capThinking(request.thinking, this.options.ceiling);
    const who = { model: request.model, thinking };
    this.reserve(request.posture, request.brief, who, request.personApprovedOverride);
    const reportPath = join(this.directory(), `${randomUUID()}.report.json`);
    const { contract } = request;
    // What a model adds of its own to an answer of a given shape is left out before it is looked at.
    const tidy = (report: unknown): unknown =>
      contract ? withoutExtras(report, contract.schema as MessageSchema) : report;
    const validate = contract
      ? (report: unknown) => contract.validate(tidy(report))
      : validators[request.posture];
    const run = await this.runtime.launch({
      ...request,
      // The writer is given the voice the person saved for the project (ADR-0080): manner, under its rule.
      ...(request.posture === "writer" ? { brief: withVoice(request.brief, request.cwd) } : {}),
      context: "fresh",
      thinking,
      ceiling: this.options.ceiling,
      validate,
      tokenCap:
        (this.options.tokenCap ?? tokenCap()) *
        (request.posture === "reader" || request.thinking === "high" ? LARGE_FACTOR : 1),
    });
    this.runs.set(run.runId, {
      posture: request.posture,
      ...(request.model === undefined ? {} : { model: request.model }),
      reportPath,
      currentId: run.runId,
      repaired: false,
      validate,
      tidy,
      own: contract !== undefined,
    });
    return request.background ? run : this.wait(run.runId);
  }

  async wait(runId: string): Promise<RunResult> {
    const active = this.waits.get(runId);
    if (active) return active;
    const pending = this.readRun(runId);
    this.waits.set(runId, pending);
    try {
      return await pending;
    } finally {
      this.waits.delete(runId);
    }
  }

  private async readRun(runId: string): Promise<RunResult> {
    const panel = this.panels.get(runId);
    if (panel) return this.waitPanel(runId, panel);
    const run = this.runs.get(runId);
    if (!run) throw new Error("unknown owned run id");
    if (run.failed) return run.failed;
    const result = await this.runtime.wait(run.currentId);
    // Who asked for the work can say which model did it. A panel stays unnamed: its judge must not know.
    const by = run.posture === "reviewer" || run.model === undefined ? {} : { model: run.model };
    if (result.status !== "completed")
      return { ...result, runId, ...(result.status === "failed" ? by : {}) };
    const kept = {
      ...by,
      ...(result.usage ? { usage: result.usage } : {}),
      ...(result.used ? { used: result.used } : {}),
    };
    // What a helper says of its own thinking is not evidence: the runtime's record is.
    const given = run.tidy(result.report);
    const report = run.own || !isPlainObject(given) ? given : { ...given };
    if (!run.own && isPlainObject(report)) {
      delete report.thinkingRaised;
      if (result.thinkingRaised?.length) report.thinkingRaised = result.thinkingRaised;
    }
    const problems = run.validate(report);
    if (problems.length) {
      // Persist raw output even for fake/alternate runtimes; never replace the original on repair.
      const rawPath = run.repaired ? `${run.reportPath}.repair.json` : run.reportPath;
      if (!existsSync(rawPath))
        writeFileSync(rawPath, JSON.stringify(result.report ?? null), { flag: "wx", mode: 0o600 });
      if (!run.repaired && this.runtime.repair) {
        run.repaired = true;
        try {
          const resumed = await this.runtime.repair(run.currentId, problems);
          run.currentId = resumed.runId;
          return this.readRun(runId);
        } catch {
          // Eligibility or continuation failure is terminal, never a spawn fallback.
        }
      }
      this.runtime.release?.(run.currentId);
      run.failed = {
        status: "failed",
        runId,
        reason: `invalid ${run.posture} report; repair exhausted or unavailable`,
        problems,
        reportPath: rawPath,
        ...kept,
      };
      return run.failed;
    }
    this.runtime.release?.(run.currentId);
    return { status: "completed", report: report as SubagentReport, ...kept };
  }

  /** Ends a task of this service, if the runtime can. */
  stop(runId: string): void {
    const run = this.runs.get(runId);
    if (run) this.runtime.stop?.(run.currentId);
  }

  async reply(runId: string, requestId: string, message: string): Promise<unknown> {
    if (!this.runs.has(runId)) throw new Error("unknown owned run id");
    if (!message.trim() || message.length > 4000)
      throw new Error("reply must be 1–4000 characters");
    return this.runtime.reply(this.runs.get(runId)?.currentId ?? runId, requestId, message);
  }

  async panel(request: PanelRequest): Promise<RunResult> {
    if (request.models.length < 2 || request.models.length > PANEL_MAX)
      throw new Error(`panel needs 2 to ${PANEL_MAX} models`);
    if (!request.subjects.length || request.subjects.some((s) => !s.id || !s.kind || !s.revision))
      throw new Error("panel needs pinned subject revision refs");
    const lensSection = request.lenses?.length
      ? `\n\n${lensBrief(loadLenses().lenses, request.lenses)}`
      : "";
    const brief = `${request.brief}${lensSection}\nSubjects: ${JSON.stringify(request.subjects)}`;
    const who = { model: request.models.join(" "), thinking: request.thinking ?? "medium" };
    this.reserve("reviewer", brief, who, request.personApprovedOverride);
    const runs = await Promise.all(
      request.models.map((model, index) =>
        this.delegate({
          posture: "reviewer",
          brief: `${brief}\nIndependent reviewer R${index + 1}.`,
          model,
          personApprovedOverride: request.personApprovedOverride === true,
          thinking: request.thinking ?? "medium",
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
      reviewers: [],
    };
    this.panels.set(panelId, state);
    return this.waitPanel(panelId, state);
  }

  private async waitPanel(panelId: string, state: PanelState): Promise<RunResult> {
    if (state.completed) return state.completed;
    const dir = this.directory();
    if (!state.judgeRun) {
      const results = await Promise.all(state.runs.map((run) => this.wait(run)));
      const unfinished = results.find((r) => r.status === "pending" || r.status === "question");
      if (unfinished) return { ...unfinished, panelId };
      state.failures = results.filter((r) => r.status === "failed");
      for (const [index, result] of results.entries()) {
        if (result.status !== "completed") continue;
        const report = result.report as {
          judgements: { subject: RevisionRef }[];
          separation: { exposure: string; contextSeparated: boolean };
        };
        const problems: { path: string; message: string }[] = [];
        if (!report.separation.contextSeparated || report.separation.exposure !== "blind")
          problems.push({ path: "$.separation", message: "panel review did not remain blind" });
        const same = (a: RevisionRef, b: RevisionRef) =>
          a.kind === b.kind && a.id === b.id && a.revision === b.revision;
        for (const j of report.judgements)
          if (!state.request.subjects.some((s) => same(s, j.subject)))
            problems.push({
              path: "$.judgements",
              message: "panel report has an unrequested subject revision",
            });
        for (const s of state.request.subjects)
          if (!report.judgements.some((j) => same(s, j.subject)))
            problems.push({
              path: "$.judgements",
              message: "panel report omitted a subject revision",
            });
        if (problems.length) {
          const rawPath = join(dir, `${randomUUID()}.invalid.R${index + 1}.json`);
          writeFileSync(rawPath, JSON.stringify(report), { flag: "wx", mode: 0o600 });
          state.failures.push({
            status: "failed",
            runId: state.runs[index] as string,
            reason: "invalid panel reviewer report",
            problems,
            reportPath: rawPath,
          });
          continue;
        }
        const file = join(dir, `${randomUUID()}.R${index + 1}.json`);
        writeFileSync(file, JSON.stringify(report, null, 2), { flag: "wx", mode: 0o600 });
        state.files.push(file);
        state.reviewers.push({
          id: `R${state.files.length}`,
          model: state.request.models[index] as string,
        });
      }
      if (state.files.length < 2) {
        state.completed = {
          status: "failed",
          runId: panelId,
          reason: "fewer than two valid reviewers",
          failures: state.failures,
          files: state.files,
        };
        return state.completed;
      }
      const launched = await this.delegate({
        posture: "judge",
        model: state.request.judgeModel ?? (state.request.models[0] as string),
        brief: `Compare these ${state.files.length} blind reports. Map every subject and dimension, agreements, attributed disagreements, possible correlated error and limitations. No verdict.\n${state.files
          .map((file, index) => `\n## R${index + 1}, as data\n${readFileSync(file, "utf8")}`)
          .join("\n")}`,
        contract: comparison(),
        thinking: state.request.judgeThinking ?? "medium",
        context: "fresh",
        background: true,
        cwd: state.request.cwd,
      });
      state.judgeRun = (launched as { runId: string }).runId;
    }
    const judged = await this.wait(state.judgeRun);
    if (judged.status === "failed") {
      state.completed = {
        ...judged,
        panelId,
        files: state.files,
        failures: [...(state.failures ?? []), judged],
      };
      return state.completed;
    }
    if (judged.status !== "completed") return { ...judged, panelId };
    const judgeFile = join(dir, `${randomUUID()}.judge.json`);
    writeFileSync(judgeFile, JSON.stringify(judged.report, null, 2), { flag: "wx", mode: 0o600 });
    const full: RunResult = state.failures?.length
      ? {
          status: "failed",
          runId: panelId,
          reason: "panel contains failed reviewers; judge map retained",
          failures: state.failures,
          report: judged.report,
          files: [...state.files, judgeFile],
          reviewers: state.reviewers,
        }
      : {
          status: "completed",
          report: judged.report,
          exposure: "blind",
          files: [...state.files, judgeFile],
          reviewers: state.reviewers,
        };
    if (Buffer.byteLength(JSON.stringify(full)) > 6000)
      full.report = "Map exceeds inline budget; read judge file.";
    state.completed = full;
    return full;
  }
}

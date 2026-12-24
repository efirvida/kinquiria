/**
 * Whether a reference was retracted: when it was last asked, what each source says, and what the person decided
 * (ADR-0020 decisions 3 and 4, ADR-0010).
 *
 * WHERE IT LIVES: `library/retraction-checks/RC-nnnn.json`, one append-only record for the references asked about
 * together, and `library/retraction-decisions/RD-nnnn.json`, one per decision of a person. A database's own claim about a
 * work it gave (`DescriptorRecord.fields.retracted`) counts as a statement too.
 *
 * WHAT IT NEVER DOES: mark a work by itself. A report waits for the person; the mark is their decision. A reference
 * nobody was asked about is "not checked", which is not "not retracted".
 */
import { Counters, idsOnDisk } from "./admission.js";
import { commitRecordFile } from "./record-commit.js";
import type { DescriptorRecord } from "./records.js";

export const RETRACTION_CHECK_DIRECTORY = "library/retraction-checks";
export const RETRACTION_DECISION_DIRECTORY = "library/retraction-decisions";

/** What one source answered about one reference. A source that could not be reached leaves no answer. */
export interface RetractionAnswer {
  readonly sourceId: string;
  /** `crossref`, `openalex`: the id its descriptors use. */
  readonly provider: string;
  readonly reported: boolean;
  /** The day of the retraction, `YYYY-MM-DD`, when the source states it. */
  readonly on?: string;
  /** The DOI of the notice, when the source states it. */
  readonly notice?: string;
}

export interface RetractionCheckRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly actor: { readonly id: string };
  readonly ts: string;
  readonly answers: readonly RetractionAnswer[];
  /** The references asked about that no source knows (any more): they read "not checked", never "not retracted". */
  readonly unknown?: readonly string[];
}

export interface RetractionDecisionRecord {
  readonly recordVersion: 1;
  readonly id: string;
  readonly sourceId: string;
  readonly decision: "accepted" | "rejected";
  /** Why, in the person's words. A rejection always has one. */
  readonly reason?: string;
  /** The sources that reported it when the person decided. One that reports it later is a new question. */
  readonly reportedBy: readonly string[];
  readonly actor: { readonly id: string };
  readonly ts: string;
}

type Problem = { path: string; message: string };

function recordProblems(value: unknown): Problem[] {
  const record = value as Record<string, unknown> | null;
  if (typeof record !== "object" || record === null)
    return [{ path: "", message: "must be an object" }];
  const problems: Problem[] = [];
  if (record.recordVersion !== 1) problems.push({ path: "recordVersion", message: "must be 1" });
  for (const key of ["id", "ts"])
    if (typeof record[key] !== "string" || record[key] === "")
      problems.push({ path: key, message: "must be a non-empty string" });
  const actor = record.actor as { id?: unknown } | undefined;
  if (typeof actor?.id !== "string" || actor.id === "")
    problems.push({ path: "actor.id", message: "must be a non-empty string" });
  return problems;
}

export function validateRetractionCheckRecord(value: unknown): readonly Problem[] {
  const problems = recordProblems(value);
  const { answers, unknown = [] } = (value ?? {}) as Partial<RetractionCheckRecord>;
  if (!Array.isArray(unknown) || unknown.some((id) => typeof id !== "string"))
    problems.push({ path: "unknown", message: "must be a list of sources" });
  if (!Array.isArray(answers) || answers.length + unknown.length === 0)
    problems.push({ path: "answers", message: "must say something about at least one source" });
  else
    answers.forEach((answer: Partial<RetractionAnswer>, index) => {
      if (typeof answer?.sourceId !== "string" || typeof answer.provider !== "string")
        problems.push({ path: `answers[${index}]`, message: "must name a source and a provider" });
      if (typeof answer?.reported !== "boolean")
        problems.push({ path: `answers[${index}].reported`, message: "must be true or false" });
    });
  return problems;
}

export function validateRetractionDecisionRecord(value: unknown): readonly Problem[] {
  const problems = recordProblems(value);
  const record = value as Partial<RetractionDecisionRecord> | null;
  if (typeof record?.sourceId !== "string" || record.sourceId === "")
    problems.push({ path: "sourceId", message: "must be a non-empty string" });
  if (record?.decision !== "accepted" && record?.decision !== "rejected")
    problems.push({ path: "decision", message: "must be accepted or rejected" });
  if (record?.decision === "rejected" && (record.reason ?? "").trim() === "")
    problems.push({ path: "reason", message: "a rejection says why" });
  if (!Array.isArray(record?.reportedBy))
    problems.push({ path: "reportedBy", message: "must be a list" });
  return problems;
}

/** Everything known about the retraction of one reference. Absent when nobody was ever asked about it. */
export interface RetractionStanding {
  readonly reported: boolean;
  /** The sources that say what `reported` says. */
  readonly by: readonly string[];
  /** When a report exists: the sources that were asked and do not say so. */
  readonly silent: readonly string[];
  /** The last time one of them was asked. */
  readonly asOf: string;
  readonly on?: string;
  readonly notice?: string;
  /** The person's last decision. */
  readonly decision?: RetractionDecisionRecord;
  /** A report the person has not decided about. */
  readonly pending: boolean;
}

export interface RetractionState {
  readonly descriptors?: readonly DescriptorRecord[];
  readonly retractionChecks?: readonly RetractionCheckRecord[];
  readonly retractionDecisions?: readonly RetractionDecisionRecord[];
}

/** The standing of every reference somebody was asked about, or a person decided about, by its id. */
export function retractionStandings(
  state: RetractionState,
): ReadonlyMap<string, RetractionStanding> {
  type Stated = Omit<RetractionAnswer, "sourceId"> & { readonly asOf: string };
  const stated = new Map<string, Map<string, Stated>>();
  // The last answer of each source is the one in force, but one that stops reporting has not taken its report back.
  const say = (sourceId: string, answer: Stated) => {
    const of = stated.get(sourceId) ?? new Map<string, Stated>();
    stated.set(sourceId, of);
    const before = of.get(answer.provider);
    if (before?.reported === true && !answer.reported) return;
    if (before === undefined || before.asOf <= answer.asOf) of.set(answer.provider, answer);
  };
  for (const { sourceId, provider, asOf, fields } of state.descriptors ?? [])
    if (typeof fields.retracted === "boolean")
      say(sourceId, { provider, reported: fields.retracted, asOf });
  for (const { ts, answers, unknown = [] } of state.retractionChecks ?? []) {
    for (const { sourceId, ...answer } of answers) say(sourceId, { ...answer, asOf: ts });
    for (const sourceId of unknown)
      for (const [provider, { reported }] of stated.get(sourceId) ?? [])
        if (!reported) stated.get(sourceId)?.delete(provider);
  }
  const decided = new Map((state.retractionDecisions ?? []).map((one) => [one.sourceId, one]));

  const standings = new Map<string, RetractionStanding>();
  for (const sourceId of new Set([...stated.keys(), ...decided.keys()])) {
    const all = [...(stated.get(sourceId)?.values() ?? [])];
    const decision = decided.get(sourceId);
    if (all.length === 0 && decision === undefined) continue;
    const reporting = all.filter((one) => one.reported);
    const reported = reporting.length > 0;
    const saying = reported ? reporting : all;
    const names = (list: readonly Stated[]) => list.map((one) => one.provider).sort();
    const on = reporting.find((one) => one.on !== undefined)?.on;
    const notice = reporting.find((one) => one.notice !== undefined)?.notice;
    standings.set(sourceId, {
      reported,
      by: names(saying),
      silent: reported ? names(all.filter((one) => !one.reported)) : [],
      asOf:
        saying
          .map((one) => one.asOf)
          .sort()
          .at(-1) ?? "",
      ...(on === undefined ? {} : { on }),
      ...(notice === undefined ? {} : { notice }),
      ...(decision === undefined ? {} : { decision }),
      pending:
        reported &&
        decision?.decision !== "accepted" &&
        reporting.some((one) => decision?.reportedBy.includes(one.provider) !== true),
    });
  }
  return standings;
}

/** The references a person accepted as retracted. */
export const retractedSourceIds = (state: RetractionState): ReadonlySet<string> =>
  new Set(
    [...retractionStandings(state)]
      .filter(([, standing]) => standing.decision?.decision === "accepted")
      .map(([sourceId]) => sourceId),
  );

interface Written {
  readonly accepted: boolean;
  readonly problems: readonly string[];
}

const invalidOf = (problems: readonly Problem[]): Written => ({
  accepted: false,
  problems: problems.map((problem) => `${problem.path} ${problem.message}`),
});

const nextId = (root: string, directory: string, prefix: string): string => {
  const counters = new Counters();
  counters.seed(prefix, idsOnDisk(root, directory));
  return counters.next(prefix);
};

/** Keep what the sources answered about the references asked together. */
export async function recordRetractionCheck(
  root: string,
  draft: {
    readonly answers: readonly RetractionAnswer[];
    readonly unknown?: readonly string[];
    readonly actor: { readonly id: string };
    readonly ts: string;
  },
): Promise<Written> {
  const id = nextId(root, RETRACTION_CHECK_DIRECTORY, "RC");
  const record: RetractionCheckRecord = {
    recordVersion: 1,
    id,
    actor: { id: draft.actor.id },
    ts: draft.ts,
    answers: draft.answers,
    ...((draft.unknown ?? []).length === 0 ? {} : { unknown: draft.unknown }),
  };
  const invalid = validateRetractionCheckRecord(record);
  if (invalid.length > 0) return invalidOf(invalid);
  const sourceIds = [
    ...new Set([...record.answers.map((answer) => answer.sourceId), ...(record.unknown ?? [])]),
  ];
  return commitRecordFile(root, {
    path: `${RETRACTION_CHECK_DIRECTORY}/${id}.json`,
    record,
    sourceIds,
    actor: record.actor,
    instrument: "library.retraction-check.v1",
    capabilityVersion: "library.adr0020",
    note: `${sourceIds.length} references checked for a retraction (${id})`,
  });
}

/** Keep a person's decision about a report. */
export async function recordRetractionDecision(
  root: string,
  draft: Omit<RetractionDecisionRecord, "recordVersion" | "id">,
): Promise<Written> {
  const id = nextId(root, RETRACTION_DECISION_DIRECTORY, "RD");
  const reason = draft.reason?.trim();
  const record: RetractionDecisionRecord = {
    recordVersion: 1,
    id,
    sourceId: draft.sourceId,
    decision: draft.decision,
    ...(reason === undefined || reason === "" ? {} : { reason }),
    reportedBy: [...draft.reportedBy],
    actor: { id: draft.actor.id },
    ts: draft.ts,
  };
  const invalid = validateRetractionDecisionRecord(record);
  if (invalid.length > 0) return invalidOf(invalid);
  return commitRecordFile(root, {
    path: `${RETRACTION_DECISION_DIRECTORY}/${id}.json`,
    record,
    sourceIds: [record.sourceId],
    actor: record.actor,
    instrument: "library.retraction-decision.v1",
    capabilityVersion: "library.adr0020",
    note: `retraction of ${record.sourceId} ${record.decision} by a person (${id})`,
  });
}

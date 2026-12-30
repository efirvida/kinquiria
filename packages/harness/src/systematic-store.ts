/**
 * What a systematic review keeps (ADR-0019): a protocol with its versions, the decisions of each stage, the values
 * read from each included work, and nothing else. The flow is counted from these every time it is asked for.
 *
 * A decision is Discover's judgment with what a review adds to it (the criterion, the words, the protocol version):
 * one record and one way of writing it (`judge`), in a folder of the review beside Discover's own. A model's decision
 * is a proposal and never closes a work: only a person's does.
 *
 * Not the reviews of the panel of reviewers (`review-store.ts`, ADR-0079), which read a text of the project.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { personActorId } from "@kinquiria/core/person";
import {
  allJudgments,
  type Judgment,
  type JudgmentRecord,
  type JudgmentScope,
  judge,
  markJudgment,
  nextSystematicId,
  type RunRecord,
  readJudgment,
  readRun,
  readWork,
  storeFiles,
  systematicFolder,
  systematicRoot,
  type Verdict,
} from "./discover-store.js";

export const OUTCOMES = ["include", "exclude", "unclear"] as const;
/** A decision as the review says it. It is kept as Discover's verdict, which is the same three answers. */
export type Outcome = (typeof OUTCOMES)[number];
export type Stage = JudgmentScope["stage"];
export const STAGES: readonly Stage[] = ["abstract", "full"];
const VERDICT: Record<Outcome, Verdict> = {
  include: "relevant",
  exclude: "not_relevant",
  unclear: "unclear",
};
export const outcomeOf = (verdict: Verdict): Outcome =>
  verdict === "relevant" ? "include" : verdict === "not_relevant" ? "exclude" : "unclear";

export interface Criterion {
  /** `I1`, `E3`: what a decision and the flow name. It is never given to another criterion. */
  readonly id: string;
  readonly kind: "include" | "exclude";
  readonly text: string;
}
export const FIELD_KINDS = ["text", "number", "choice"] as const;
export interface ExtractField {
  /** `F1`. */
  readonly id: string;
  readonly name: string;
  readonly kind: (typeof FIELD_KINDS)[number];
  readonly definition?: string;
  /** What the value is one of, for a `choice`. */
  readonly choices?: readonly string[];
}
/** Who decides: the person alone, or the person with the agent as second reader. Two people need collaboration. */
export type Readers = "one" | "agent";
export interface ProtocolSearch {
  readonly query: string;
  readonly providers: readonly string[];
  readonly yearFrom?: number;
  readonly yearTo?: number;
}
export interface ProtocolText {
  readonly question: string;
  readonly criteria: readonly Criterion[];
  readonly fields: readonly ExtractField[];
  readonly readers: Readers;
  readonly search: ProtocolSearch;
}
export interface Protocol extends ProtocolText {
  readonly version: number;
  readonly ts: string;
  readonly by: string;
}
export interface SystematicReview {
  readonly id: string;
  readonly name: string;
  readonly created: string;
  /** The searches whose works are screened, in the order they were run. */
  readonly runIds: readonly string[];
  /** The works a person added that came from no search of the review, in the order they were added. */
  readonly added?: readonly AddedWork[];
}
/** Where a work that no search found was heard of: the references of other works, somebody, or another place. */
export const ELSEWHERE = ["references", "person", "other"] as const;
export type Elsewhere = (typeof ELSEWHERE)[number];
export interface AddedWork {
  readonly key: string;
  readonly from: Elsewhere;
  readonly ts: string;
  readonly by: string;
}

const reviewFile = (workspace: string, id: string) =>
  join(systematicFolder(workspace, id), "review.json");
const protocolFile = (workspace: string, id: string, version: number) =>
  join(systematicFolder(workspace, id), "protocol", `v${String(version).padStart(4, "0")}.json`);

function checkProtocol(text: ProtocolText): void {
  if (text.question.trim() === "") throw new Error("The review needs its question.");
  const ids = [...text.criteria.map(({ id }) => id), ...text.fields.map(({ id }) => id)];
  if (new Set(ids).size !== ids.length) throw new Error("Two parts of the protocol share an id.");
  for (const { id, kind, text: words } of text.criteria) {
    if (!new RegExp(`^${kind === "include" ? "I" : "E"}[1-9]\\d*$`).test(id))
      throw new Error(`${id} is not the id of a reason to ${kind}.`);
    if (words.trim() === "") throw new Error(`${id} says nothing.`);
  }
  for (const { id, name, kind, choices } of text.fields) {
    if (!/^F[1-9]\d*$/.test(id)) throw new Error(`${id} is not the id of a value.`);
    if (name.trim() === "") throw new Error(`${id} has no name.`);
    if (kind === "choice" && (choices ?? []).length < 2)
      throw new Error(`${name} needs at least two answers to choose from.`);
  }
}

export function readSystematic(workspace: string, id: string): SystematicReview | undefined {
  return storeFiles.read<SystematicReview>(reviewFile(workspace, id));
}
/** The reviews of the project, the oldest first. A folder with no record is an id that was claimed and never written. */
export function listSystematic(workspace: string): SystematicReview[] {
  const folder = systematicRoot(workspace);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => /^V-\d{4,}$/.test(name))
    .sort()
    .flatMap((id) => readSystematic(workspace, id) ?? []);
}

export function readProtocols(workspace: string, id: string): Protocol[] {
  return storeFiles
    .list<Protocol>(join(systematicFolder(workspace, id), "protocol"))
    .sort((a, b) => a.version - b.version);
}
export function currentProtocol(workspace: string, id: string): Protocol {
  const last = readProtocols(workspace, id).at(-1);
  if (last === undefined) throw new Error(`review ${id} has no protocol`);
  return last;
}

/** A change is a new version: the decisions made with an earlier one keep saying so. */
export function saveProtocol(
  workspace: string,
  id: string,
  text: ProtocolText,
  context: { readonly by: string; readonly now: Date },
): Protocol {
  checkProtocol(text);
  const earlier = readProtocols(workspace, id);
  // An id that a version used stays that criterion's: a decision that names E2 must not change its meaning.
  for (const one of earlier.flatMap(({ criteria }) => criteria)) {
    const now = text.criteria.find(({ id: other }) => other === one.id);
    if (now !== undefined && now.kind !== one.kind)
      throw new Error(`${one.id} was a reason to ${one.kind}: give the new one another id.`);
  }
  const protocol: Protocol = {
    ...text,
    version: (earlier.at(-1)?.version ?? 0) + 1,
    ts: context.now.toISOString(),
    by: context.by,
  };
  storeFiles.write(protocolFile(workspace, id, protocol.version), protocol);
  return protocol;
}

export function createSystematic(
  workspace: string,
  input: { readonly name: string; readonly protocol: ProtocolText },
  context: { readonly by: string; readonly now: Date },
): SystematicReview {
  if (input.name.trim() === "") throw new Error("The review needs a name.");
  checkProtocol(input.protocol);
  const id = nextSystematicId(workspace);
  const review: SystematicReview = {
    id,
    name: input.name.trim(),
    created: context.now.toISOString(),
    runIds: [],
  };
  storeFiles.write(reviewFile(workspace, id), review);
  saveProtocol(workspace, id, input.protocol, context);
  return review;
}

/** A search whose works join the review. The ones it already had keep their decisions. */
export function attachRun(workspace: string, id: string, runId: string): SystematicReview {
  const review = readSystematic(workspace, id);
  if (review === undefined) throw new Error(`no review ${id}`);
  if (readRun(workspace, runId) === undefined) throw new Error(`unknown run: ${runId}`);
  if (review.runIds.includes(runId)) return review;
  const next = { ...review, runIds: [...review.runIds, runId] };
  storeFiles.write(reviewFile(workspace, id), next);
  return next;
}

/** Works that no search of the review found join it, to be screened as the others. Returns the ones it did not have. */
export function addWorks(
  workspace: string,
  id: string,
  keys: readonly string[],
  from: Elsewhere,
  context: { readonly by: string; readonly now: Date },
): readonly string[] {
  const review = readSystematic(workspace, id);
  if (review === undefined) throw new Error(`no review ${id}`);
  const has = new Set(reviewKeys(workspace, review));
  const fresh = [...new Set(keys)].filter((key) => !has.has(key));
  for (const key of fresh)
    if (readWork(workspace, key) === undefined) throw new Error(`unknown work: ${key}`);
  if (fresh.length > 0)
    storeFiles.write(reviewFile(workspace, id), {
      ...review,
      added: [
        ...(review.added ?? []),
        ...fresh.map((key) => ({ key, from, ts: context.now.toISOString(), by: context.by })),
      ],
    });
  return fresh;
}

const runsOf = (workspace: string, review: SystematicReview): RunRecord[] =>
  review.runIds.flatMap((runId) => readRun(workspace, runId) ?? []);
const searchedKeys = (workspace: string, review: SystematicReview): Set<string> =>
  new Set(runsOf(workspace, review).flatMap(({ keys }) => keys));
/** The works of a review, each once, in the order they were first found; those of no search are last. */
export function reviewKeys(workspace: string, review: SystematicReview): string[] {
  const added = (review.added ?? []).map(({ key }) => key);
  return [...new Set([...searchedKeys(workspace, review), ...added])];
}
/** The added works that no search of the review has found, also not one run after they were added. */
export function elsewhereOf(workspace: string, review: SystematicReview): readonly AddedWork[] {
  if (review.added === undefined) return [];
  const searched = searchedKeys(workspace, review);
  return review.added.filter(({ key }) => !searched.has(key));
}

// ---- decisions ----

export type Standing = Outcome | "todo" | "conflict";
const disagree = ({ person, agent }: JudgmentRecord): boolean =>
  person !== undefined &&
  agent !== undefined &&
  agent.verdict !== person.verdict &&
  agent.ts > person.ts;
/**
 * Where a work stands in a stage. Only a person closes it. The two decided differently when the agent read after the
 * person, without seeing that decision, and said something else: that is a disagreement until the person settles it.
 * A person who decides after the agent's proposal has seen it, and the proposal is counted as changed.
 */
export function standing(record: JudgmentRecord | undefined): Standing {
  if (record?.settled !== undefined) return outcomeOf(record.settled.verdict);
  if (record?.person === undefined) return "todo";
  return disagree(record) ? "conflict" : outcomeOf(record.person.verdict);
}
/** Whether the person decided on it with a version of the protocol before the one there is now. */
export const decidedEarlier = (record: JudgmentRecord | undefined, version: number): boolean =>
  record?.person !== undefined && (record.person.version ?? 1) < version;
/** The agent's proposal that still waits for the person: none once it was rejected or the person decided. */
export const suggestion = (record: JudgmentRecord | undefined): Judgment | undefined =>
  record?.person === undefined && record?.rejected !== true ? record?.agent : undefined;

export interface NewDecision {
  readonly outcome: Outcome;
  /** An exclusion says which reason of the protocol decided. */
  readonly criterion?: string | undefined;
  /** The words that show it. An exclusion needs them. */
  readonly quote?: string | undefined;
  /** Where the words are, when the text was read in full. */
  readonly page?: number | undefined;
  readonly found?: boolean | undefined;
  readonly reason?: string | undefined;
}
export type Reader =
  | { readonly by: "person" }
  | {
      readonly by: "agent";
      readonly model: string;
      readonly promptVersion?: string;
      readonly packet?: NonNullable<Judgment["packet"]>;
    };

export function decide(
  workspace: string,
  id: string,
  stage: Stage,
  key: string,
  decision: NewDecision,
  reader: Reader,
  now: Date,
): JudgmentRecord {
  const review = readSystematic(workspace, id);
  if (review === undefined) throw new Error(`no review ${id}`);
  if (!reviewKeys(workspace, review).includes(key))
    throw new Error("That work is not one of this review.");
  const protocol = currentProtocol(workspace, id);
  const quote = decision.quote?.trim() ?? "";
  if (decision.outcome === "exclude") {
    const criterion = protocol.criteria.find((one) => one.id === decision.criterion);
    if (criterion?.kind !== "exclude")
      throw new Error("An exclusion names one of the reasons to exclude of the protocol.");
    if (quote === "") throw new Error("An exclusion needs the sentence that shows it.");
  }
  if (
    stage === "full" &&
    standing(readJudgment(workspace, key, { review: id, stage: "abstract" })) !== "include"
  )
    throw new Error("Only a work that was included by its title and abstract is read in full.");
  return judge(
    workspace,
    key,
    {
      verdict: VERDICT[decision.outcome],
      ...reader,
      ...(decision.reason === undefined ? {} : { reason: decision.reason }),
      ...(decision.outcome === "exclude" ? { criterion: decision.criterion as string } : {}),
      ...(quote === "" ? {} : { quote }),
      ...(decision.page === undefined ? {} : { page: decision.page }),
      ...(decision.found === undefined ? {} : { found: decision.found }),
      version: protocol.version,
      ts: now.toISOString(),
    },
    { review: id, stage },
  );
}

/** The person does not take the agent's proposal. It stays in the record and the work waits for the person. */
export function rejectSuggestion(workspace: string, id: string, stage: Stage, key: string): void {
  markJudgment(workspace, key, { review: id, stage }, { rejected: true });
}

/** The person ends a disagreement with a reason. Both decisions stay beside what was settled. */
export function settle(
  workspace: string,
  id: string,
  stage: Stage,
  key: string,
  outcome: "include" | "exclude",
  reason: string,
  now: Date,
): JudgmentRecord {
  const scope = { review: id, stage };
  const record = readJudgment(workspace, key, scope);
  if (record === undefined || standing(record) !== "conflict")
    throw new Error("There is no disagreement about that work.");
  if (reason.trim() === "") throw new Error("Say why: the reason stays with both decisions.");
  // The reason to exclude is the one that whoever excluded gave.
  const criterion = [record.person, record.agent].find(
    (one) => one?.verdict === "not_relevant",
  )?.criterion;
  return markJudgment(workspace, key, scope, {
    settled: {
      verdict: VERDICT[outcome],
      ...(outcome === "exclude" && criterion !== undefined ? { criterion } : {}),
      reason: reason.trim(),
      ts: now.toISOString(),
    },
  });
}

export const decisions = (workspace: string, id: string, stage: Stage) =>
  allJudgments(workspace, { review: id, stage });

// ---- values ----

export const CELL_STATES = ["proposed", "confirmed", "overridden", "not_reported"] as const;
export interface CellValue {
  readonly state: (typeof CELL_STATES)[number];
  readonly value?: string;
  /** The words the value was read from, and the page they are on. A value without them is not kept (ADR-0019). */
  readonly quote?: string;
  readonly page?: number;
  /** Whether the words were found on that page of the stored PDF. */
  readonly found?: boolean;
  readonly by: "person" | "agent";
  /** Which person, when it was one: `human:<name>`. Records made before 2026-12-28 do not say it. */
  readonly actor?: string;
  readonly model?: string;
  readonly version: number;
  readonly ts: string;
}
/** The agent's proposal and what the person did with it, beside each other as with the decisions. */
export interface CellRecord {
  readonly agent?: CellValue;
  readonly person?: CellValue;
}
export interface WorkCells {
  readonly key: string;
  readonly cells: Readonly<Record<string, CellRecord>>;
}
const cellsFile = (workspace: string, id: string, key: string) =>
  join(systematicFolder(workspace, id), "cells", storeFiles.nameOf(key));
export const readCells = (workspace: string, id: string, key: string): WorkCells =>
  storeFiles.read<WorkCells>(cellsFile(workspace, id, key)) ?? { key, cells: {} };
export const allCells = (workspace: string, id: string): Map<string, WorkCells> =>
  new Map(
    storeFiles
      .list<WorkCells>(join(systematicFolder(workspace, id), "cells"))
      .map((record) => [record.key, record]),
  );

export interface NewCell {
  readonly state: CellValue["state"];
  readonly value?: string | undefined;
  readonly quote?: string | undefined;
  readonly page?: number | undefined;
  readonly found?: boolean | undefined;
}
/** Why a value is not one that the protocol asks for; undefined when it is. */
export function valueProblem(
  asked: Protocol["fields"][number],
  value: string,
  quote: string,
): string | undefined {
  if (value === "") return "The value is empty.";
  if (quote === "") return "A value needs the sentence that shows it.";
  if (
    asked.kind === "number" &&
    !Number.isFinite(Number(value.replace("−", "-").replace(",", ".")))
  )
    return `${asked.name} is a number.`;
  if (asked.kind === "choice" && !(asked.choices ?? []).includes(value))
    return `${asked.name} is one of: ${(asked.choices ?? []).join(", ")}.`;
  return undefined;
}

export function setCell(
  workspace: string,
  id: string,
  key: string,
  field: string,
  cell: NewCell,
  by: { readonly by: "person" } | { readonly by: "agent"; readonly model: string },
  now: Date,
): WorkCells {
  const protocol = currentProtocol(workspace, id);
  const asked = protocol.fields.find((one) => one.id === field);
  if (asked === undefined) throw new Error(`The protocol asks for no value ${field}.`);
  // The agent reads the values when it reads the text; they are shown once a person includes the work.
  const stage = by.by === "agent" ? "abstract" : "full";
  if (standing(readJudgment(workspace, key, { review: id, stage })) !== "include")
    throw new Error("Values are read from the works that were included.");
  const earlier = readCells(workspace, id, key);
  const slot = earlier.cells[field] ?? {};
  const stamp = {
    version: protocol.version,
    ts: now.toISOString(),
    ...(by.by === "person" ? { actor: personActorId() } : {}),
  };
  let next: CellValue;
  if (cell.state === "confirmed") {
    // Confirming is saying that the agent's value is right: the value and its words are the agent's.
    if (by.by !== "person" || slot.agent?.state !== "proposed")
      throw new Error("There is no suggested value to confirm.");
    const { value, quote, page, found } = slot.agent;
    next = {
      state: "confirmed",
      ...(value === undefined ? {} : { value }),
      ...(quote === undefined ? {} : { quote }),
      ...(page === undefined ? {} : { page }),
      ...(found === undefined ? {} : { found }),
      by: "person",
      ...stamp,
    };
  } else if (cell.state === "not_reported") {
    next = { state: "not_reported", ...by, ...stamp };
  } else {
    const value = cell.value?.trim() ?? "";
    const quote = cell.quote?.trim() ?? "";
    const problem = valueProblem(asked, value, quote);
    if (problem !== undefined) throw new Error(problem);
    if ((cell.state === "proposed") !== (by.by === "agent"))
      throw new Error("The agent proposes a value; a person changes it.");
    next = {
      state: cell.state,
      value,
      quote,
      ...(cell.page === undefined ? {} : { page: cell.page }),
      ...(cell.found === undefined ? {} : { found: cell.found }),
      ...by,
      ...stamp,
    };
  }
  const record: WorkCells = {
    key,
    cells: { ...earlier.cells, [field]: { ...slot, [by.by]: next } },
  };
  storeFiles.write(cellsFile(workspace, id, key), record);
  return record;
}

/** What a cell shows: the person's, else what the agent proposes. `invalid` when its words are not on the page. */
export type CellShown = "proposed" | "confirmed" | "changed" | "none" | "invalid";
export function shownCell(
  record: CellRecord | undefined,
): (CellValue & { readonly shown: CellShown }) | undefined {
  const value = record?.person ?? record?.agent;
  if (value === undefined) return undefined;
  const shown: CellShown =
    value.state === "not_reported"
      ? "none"
      : value.found === false
        ? "invalid"
        : value.state === "overridden"
          ? "changed"
          : value.state;
  return { ...value, shown };
}

// ---- the flow ----

export interface StageCounts {
  readonly todo: number;
  readonly conflict: number;
  readonly unclear: number;
  readonly include: number;
  readonly exclude: number;
  /** The exclusions by the reason that decided, in the order of the protocol. */
  readonly excludedBy: readonly { readonly criterion: string; readonly count: number }[];
}
export interface Flow {
  /** When its search was last run. */
  readonly searched?: string;
  /** Records the sources sent, before the same work found twice was counted once. */
  readonly found: number;
  readonly bySource: readonly { readonly provider: string; readonly kept: number }[];
  /** A source that says it has more than it gave: the rest were not read. */
  readonly notRead: readonly {
    readonly provider: string;
    readonly returned: number;
    readonly total: number;
  }[];
  /** A source that did not answer. */
  readonly silent: readonly { readonly provider: string; readonly detail?: string }[];
  readonly different: number;
  readonly twice: number;
  /** Of the different works, those that came from no search, by where they were heard of. */
  readonly elsewhere: readonly { readonly from: Elsewhere; readonly count: number }[];
  readonly abstract: StageCounts;
  /** Included by title and abstract, whose text could not be read. */
  readonly noText: number;
  readonly full: StageCounts;
  /** What the agent did as a reader, in both stages: its decisions, and those the person did not take. */
  readonly agent: { readonly decisions: number; readonly changed: number };
}

/** The reason an exclusion counts under: what was settled, else the person's. */
export const excludedFor = (record: JudgmentRecord | undefined): string =>
  record?.settled?.criterion ?? record?.person?.criterion ?? record?.agent?.criterion ?? "";

function count(
  keys: readonly string[],
  records: ReadonlyMap<string, JudgmentRecord>,
  protocol: Protocol,
): StageCounts {
  const counts = { todo: 0, conflict: 0, unclear: 0, include: 0, exclude: 0 };
  const by = new Map<string, number>();
  for (const key of keys) {
    const record = records.get(key);
    const where = standing(record);
    counts[where] += 1;
    if (where === "exclude") by.set(excludedFor(record), (by.get(excludedFor(record)) ?? 0) + 1);
  }
  const order = protocol.criteria.map(({ id }) => id);
  const excludedBy = [...by]
    .map(([criterion, n]) => ({ criterion, count: n }))
    .sort((a, b) => order.indexOf(a.criterion) - order.indexOf(b.criterion));
  return { ...counts, excludedBy };
}

/** The works of a stage: every work by title and abstract; in full, the ones included before whose text can be read. */
export function stageKeys(
  workspace: string,
  review: SystematicReview,
  stage: Stage,
  hasText: (key: string) => boolean,
): { readonly keys: string[]; readonly noText: string[] } {
  const all = reviewKeys(workspace, review);
  if (stage === "abstract") return { keys: all, noText: [] };
  const first = decisions(workspace, review.id, "abstract");
  const included = all.filter((key) => standing(first.get(key)) === "include");
  return {
    keys: included.filter((key) => hasText(key)),
    noText: included.filter((key) => !hasText(key)),
  };
}

/**
 * Whether the agent has still to read a work. As second reader it reads every one, also those the person decided, without
 * seeing that decision.
 */
export const waitsForAgent = (record: JudgmentRecord | undefined, readers: Readers): boolean =>
  record?.agent === undefined && (readers === "agent" || record?.person === undefined);

/** Whether the person took what the agent said about a work. */
const changed = ({ person, agent, rejected, settled }: JudgmentRecord): boolean =>
  rejected === true ||
  (settled !== undefined
    ? settled.verdict !== agent?.verdict
    : person !== undefined && person.verdict !== agent?.verdict);

export function flowOf(
  workspace: string,
  review: SystematicReview,
  hasText: (key: string) => boolean,
): Flow {
  const protocol = currentProtocol(workspace, review.id);
  const runs = runsOf(workspace, review);
  const coverage = runs.flatMap(({ queries }) => queries.flatMap((query) => query.coverage));
  const kept = new Map<string, number>();
  for (const { provider, kept: n } of coverage)
    if (n !== undefined) kept.set(provider, (kept.get(provider) ?? 0) + n);
  const full = stageKeys(workspace, review, "full", hasText);
  const abstract = decisions(workspace, review.id, "abstract");
  const read = decisions(workspace, review.id, "full");
  const different = reviewKeys(workspace, review);
  const added = elsewhereOf(workspace, review);
  // What the databases gave in each search, before the same work from two of them, or twice from one, became one.
  const found = runs.reduce(
    (sum, { hits, queries }) =>
      sum +
      Math.max(
        hits,
        queries.reduce(
          (all, query) => all + query.coverage.reduce((n, { kept: k }) => n + (k ?? 0), 0),
          0,
        ),
      ),
    0,
  );
  const pairs = [...abstract.values(), ...read.values()].filter((one) => one.agent !== undefined);
  const last = runs
    .map(({ ts }) => ts)
    .sort()
    .at(-1);
  return {
    ...(last === undefined ? {} : { searched: last }),
    found,
    bySource: [...kept].map(([provider, n]) => ({ provider, kept: n })),
    notRead: coverage.flatMap(({ provider, returned, total }) =>
      returned !== undefined && total !== undefined && total > returned
        ? [{ provider, returned, total }]
        : [],
    ),
    silent: coverage.flatMap(({ provider, returned, detail }) =>
      returned === undefined ? [{ provider, ...(detail === undefined ? {} : { detail }) }] : [],
    ),
    different: different.length,
    twice: Math.max(0, found - (different.length - added.length)),
    elsewhere: ELSEWHERE.flatMap((from) => {
      const count = added.filter((one) => one.from === from).length;
      return count === 0 ? [] : [{ from, count }];
    }),
    abstract: count(different, abstract, protocol),
    noText: full.noText.length,
    full: count(full.keys, read, protocol),
    agent: { decisions: pairs.length, changed: pairs.filter(changed).length },
  };
}

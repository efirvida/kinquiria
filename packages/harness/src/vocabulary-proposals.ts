/**
 * Proposals to bind keyword forms into one concept, waiting for a person (ADR-0011, ADR-0030 decision 10).
 *
 * A procedure, a model or a note tag may only suggest; the suggestion is a line in an append-only
 * file of one library (the `workspace` argument is its root), `<library root>/vocabulary/proposals.jsonl`
 * (ADR-0038), and binds nothing. Only a person's `acceptProposal`
 * reaches the concept store (`bindForms`), with `approvedBy` recorded. A rejected or split proposal
 * stays in the file, and proposing the same set of forms again finds it instead of asking twice.
 * State is folded from the lines; nothing is edited or deleted.
 */
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { workspacePath } from "./pdf.js";
import { bindForms, listConcepts, unbindForm, type VocabularyConcept } from "./vocabulary.js";
import { printedLabel } from "./vocabulary-matches.js";

export const PROPOSALS_FILE = "vocabulary/proposals.jsonl";

/** Where a proposal came from. Named, never silent: a person sees why it exists. */
export const PROPOSAL_ORIGINS = [
  "normal-form-variant",
  "acronym",
  "similarity",
  "agent",
  "note-tag",
  "vocabulary",
] as const;
export type ProposalOrigin = (typeof PROPOSAL_ORIGINS)[number];
export type ProposalState = "pending" | "accepted" | "rejected" | "split" | "withdrawn";
/** What a decision model reported; only a model proposal has one. */
export type ProposalVerdict = "unstable" | "cannot-tell";

export interface ProposalExample {
  readonly ref: string;
  readonly title: string;
  readonly year?: number;
}

export const DECISION_OUTCOMES = [
  "same_concept",
  "related_not_same",
  "different",
  "cannot_tell",
] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];

/** What a decision model answered, and what it saw: one probe per order in which the two labels were shown. */
export interface ProposalDecision {
  readonly outcome: DecisionOutcome;
  /** What the model was given: "titles only", "with abstract". */
  readonly packet: string;
  readonly probes: readonly { readonly shownFirst: string; readonly outcome: DecisionOutcome }[];
}

/** The controlled vocabulary behind a proposal of that origin. */
export interface ProposalVocabulary {
  readonly name: string;
  /** The code of the subject in it. */
  readonly code?: string;
  /** The form that is the name of the subject and no keyword of the library yet: accepting writes it as one. */
  readonly adds?: string;
}

export interface ProposeInput {
  /** Normal forms that would be one concept. */
  readonly forms: readonly string[];
  /** The label the concept would carry; a person may change it on accepting. */
  readonly preferredLabel: string;
  readonly origin: ProposalOrigin;
  /** Short text a person can judge by. */
  readonly evidence: string;
  /** The deterministic procedure, when there is one. */
  readonly procedure?: string;
  /** The model, when the proposal is not deterministic. */
  readonly model?: string;
  readonly proposedBy: string;
  readonly ts: string;
  /** Printed label of each form, in the order of `forms`. */
  readonly labels?: readonly string[];
  /** Sources per form, in the order of `forms`. */
  readonly sourceCounts?: readonly number[];
  /** Sources that use both (all) of the forms. */
  readonly inBoth?: number;
  readonly examples?: readonly ProposalExample[];
  /** Derived from `decision` when there is one: probes that disagree are unstable, an abstention cannot tell. */
  readonly verdict?: ProposalVerdict;
  /** Only a decision model's proposal has one. */
  readonly decision?: ProposalDecision;
  /** What an agent read before proposing, when it has no decision: "titles only", "with abstract". */
  readonly packet?: string;
  /** Only a proposal of origin `vocabulary` has one. */
  readonly vocabulary?: ProposalVocabulary;
}

type Facts = Omit<ProposeInput, "forms" | "ts">;
type ProposalEvent =
  | ({
      readonly type: "proposal.proposed";
      readonly proposalId: string;
      readonly forms: readonly string[];
      readonly ts: string;
    } & Facts)
  | {
      readonly type: "proposal.accepted";
      readonly proposalId: string;
      readonly conceptId: string;
      readonly preferredLabel: string;
      /** The forms accepting put in the concept; the others were there already. */
      readonly added?: readonly string[];
      readonly approvedBy: string;
      readonly ts: string;
    }
  /** The person undid the decision: the proposal waits again. */
  | {
      readonly type: "proposal.reopened";
      readonly proposalId: string;
      readonly approvedBy: string;
      readonly ts: string;
    }
  | {
      readonly type: "proposal.rejected" | "proposal.split";
      readonly proposalId: string;
      readonly reason?: string;
      readonly approvedBy: string;
      readonly ts: string;
    }
  | {
      readonly type: "proposal.withdrawn";
      readonly proposalId: string;
      readonly reason: string;
      readonly by: string;
      readonly ts: string;
    };

export interface Proposal extends Facts {
  readonly id: string;
  readonly kind: "same-concept";
  /** Normal forms, in the order the proposer gave them. */
  readonly forms: readonly string[];
  readonly ts: string;
  readonly state: ProposalState;
  /** Who decided (a person) or withdrew it (a procedure). */
  readonly decidedBy?: string;
  readonly decidedTs?: string;
  readonly reason?: string;
  /** The concept an accepted proposal produced or joined. */
  readonly conceptId?: string;
  /** The forms accepting put in that concept. */
  readonly added?: readonly string[];
}

const pathOf = (workspace: string) => workspacePath(workspace, PROPOSALS_FILE);

function readEvents(workspace: string): ProposalEvent[] {
  const path = pathOf(workspace);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as ProposalEvent); // Corrupt storage must never read as empty.
}

const keyOf = (forms: readonly string[]) => forms.join("\u0000");

function fold(events: readonly ProposalEvent[]): Proposal[] {
  const proposals = new Map<string, Proposal>();
  for (const event of events) {
    if (event.type === "proposal.proposed") {
      const { type: _type, proposalId, ...rest } = event;
      proposals.set(proposalId, {
        ...rest,
        id: proposalId,
        kind: "same-concept",
        state: "pending",
      });
      continue;
    }
    const target = proposals.get(event.proposalId);
    if (target === undefined) continue;
    const decided = { decidedTs: event.ts };
    if (event.type === "proposal.accepted")
      proposals.set(target.id, {
        ...target,
        ...decided,
        state: "accepted",
        decidedBy: event.approvedBy,
        conceptId: event.conceptId,
        preferredLabel: event.preferredLabel,
        ...(event.added === undefined ? {} : { added: event.added }),
      });
    else if (event.type === "proposal.reopened") {
      const {
        decidedBy: _by,
        decidedTs: _ts,
        reason: _reason,
        conceptId: _concept,
        added: _added,
        ...waiting
      } = target;
      proposals.set(target.id, { ...waiting, state: "pending" });
    } else if (event.type === "proposal.withdrawn")
      proposals.set(target.id, {
        ...target,
        ...decided,
        state: "withdrawn",
        decidedBy: event.by,
        reason: event.reason,
      });
    else
      proposals.set(target.id, {
        ...target,
        ...decided,
        state: event.type === "proposal.rejected" ? "rejected" : "split",
        decidedBy: event.approvedBy,
        ...(event.reason === undefined ? {} : { reason: event.reason }),
      });
  }
  return [...proposals.values()];
}

/** Every proposal ever made, with its current state, oldest first. */
export function listVocabularyProposals(workspace: string): Proposal[] {
  return fold(readEvents(workspace));
}

async function locked<T>(workspace: string, work: () => Promise<T> | T): Promise<T> {
  const lock = workspacePath(workspace, "vocabulary/proposals.lock");
  mkdirSync(join(lock, ".."), { recursive: true });
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("the proposals are busy; try again");
      await setTimeout(10);
    }
  }
  try {
    return await work();
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

function append(workspace: string, event: ProposalEvent): void {
  mkdirSync(join(pathOf(workspace), ".."), { recursive: true });
  appendFileSync(pathOf(workspace), `${JSON.stringify(event)}\n`, { mode: 0o600 });
}

function requireApproval(approvedBy: string): void {
  if (approvedBy.trim() === "")
    throw new Error("approvedBy: a decision needs the name of the person who makes it");
}

function nextId(events: readonly ProposalEvent[]): string {
  const highest = events
    .filter((event) => event.type === "proposal.proposed")
    .reduce((top, event) => Math.max(top, Number(event.proposalId.slice(2))), 0);
  return `P-${String(highest + 1).padStart(4, "0")}`;
}

export interface ProposeOutcome {
  readonly proposalId: string;
  /** False when the same forms were already proposed (pending or decided). */
  readonly created: boolean;
}

function verdictOf(input: ProposeInput): ProposalVerdict | undefined {
  const { decision } = input;
  if (decision === undefined) return input.verdict;
  if (input.origin !== "agent") throw new Error("decision: only an agent proposal has probes");
  if (decision.probes.length === 0) throw new Error("decision: at least one probe is needed");
  for (const outcome of [decision.outcome, ...decision.probes.map((probe) => probe.outcome)])
    if (!DECISION_OUTCOMES.includes(outcome))
      throw new Error(`outcome: expected one of ${DECISION_OUTCOMES.join(", ")}`);
  if (
    decision.outcome === "cannot_tell" ||
    decision.probes.some((probe) => probe.outcome === "cannot_tell")
  )
    return "cannot-tell";
  return new Set(decision.probes.map((probe) => probe.outcome)).size > 1 ? "unstable" : undefined;
}

/** Suggest that these forms are one concept. The same set of forms is never proposed twice. */
export async function proposeSameConcept(
  workspace: string,
  input: ProposeInput,
): Promise<ProposeOutcome> {
  // The forms keep the order the proposer gave (it is the order a person reads the pair in); identity ignores order.
  const forms = [...new Set(input.forms.map((form) => form.trim()).filter((form) => form !== ""))];
  if (forms.length < 2) throw new Error("a proposal binds at least two forms");
  const key = keyOf([...forms].sort());
  const at = (form: string) => input.forms.findIndex((raw) => raw.trim() === form);
  const labels =
    input.labels === undefined ? undefined : forms.map((form) => input.labels?.[at(form)] ?? form);
  const sourceCounts =
    input.sourceCounts === undefined
      ? undefined
      : forms.map((form) => input.sourceCounts?.[at(form)] ?? 0);
  if (!PROPOSAL_ORIGINS.includes(input.origin))
    throw new Error(`origin: expected one of ${PROPOSAL_ORIGINS.join(", ")}`);
  if (input.evidence.trim() === "") throw new Error("evidence: a proposal says why");
  if (input.proposedBy.trim() === "")
    throw new Error("proposedBy: a proposal names who or what made it");
  if (input.preferredLabel.trim() === "")
    throw new Error("preferredLabel: a proposal suggests a label");
  if (input.origin === "agent" && (input.model ?? "").trim() === "")
    throw new Error("model: an agent proposal names its model");
  if ((input.origin === "vocabulary") !== (input.vocabulary !== undefined))
    throw new Error("vocabulary: a proposal of a vocabulary names it, and only that one does");
  const verdict = verdictOf(input);
  return await locked(workspace, () => {
    const events = readEvents(workspace);
    const existing = fold(events).find((proposal) => keyOf([...proposal.forms].sort()) === key);
    if (existing !== undefined) return { proposalId: existing.id, created: false };
    const proposalId = nextId(events);
    const {
      forms: _forms,
      verdict: _verdict,
      labels: _labels,
      sourceCounts: _counts,
      ...facts
    } = input;
    append(workspace, {
      ...facts,
      ...(verdict === undefined ? {} : { verdict }),
      ...(labels === undefined ? {} : { labels }),
      ...(sourceCounts === undefined ? {} : { sourceCounts }),
      type: "proposal.proposed",
      proposalId,
      forms,
    });
    return { proposalId, created: true };
  });
}

function pending(workspace: string, proposalId: string, doing: string): Proposal {
  const proposal = listVocabularyProposals(workspace).find((p) => p.id === proposalId);
  if (proposal === undefined) throw new Error(`proposal ${proposalId} does not exist`);
  if (proposal.state !== "pending")
    throw new Error(`proposal ${proposalId} is already ${proposal.state}; it cannot be ${doing}`);
  return proposal;
}

export interface AcceptInput {
  readonly proposalId: string;
  /** Overrides the suggested label. */
  readonly preferredLabel?: string;
  readonly approvedBy: string;
  readonly ts: string;
}

/** A person approves: the forms are bound in the concept store, then the decision is recorded. */
export async function acceptProposal(
  workspace: string,
  input: AcceptInput,
): Promise<{ readonly conceptId: string; readonly created: boolean }> {
  requireApproval(input.approvedBy);
  return await locked(workspace, async () => {
    const proposal = pending(workspace, input.proposalId, "accepted");
    const preferredLabel = (input.preferredLabel ?? "").trim() || proposal.preferredLabel;
    const held = new Set(listConcepts(workspace).flatMap((concept) => concept.forms));
    const outcome = await bindForms(workspace, {
      preferredLabel,
      forms: proposal.forms,
      approvedBy: input.approvedBy,
      ts: input.ts,
    });
    append(workspace, {
      type: "proposal.accepted",
      proposalId: proposal.id,
      conceptId: outcome.conceptId,
      preferredLabel,
      added: proposal.forms.filter((form) => !held.has(form)),
      approvedBy: input.approvedBy,
      ts: input.ts,
    });
    return { conceptId: outcome.conceptId, created: outcome.created };
  });
}

/** A person undoes a decision: the proposal waits again, and the forms that accepting bound leave the concept. */
export async function reopenProposal(
  workspace: string,
  input: { proposalId: string; approvedBy: string; ts: string },
): Promise<void> {
  requireApproval(input.approvedBy);
  await locked(workspace, async () => {
    const proposal = listVocabularyProposals(workspace).find((p) => p.id === input.proposalId);
    if (proposal === undefined) throw new Error(`proposal ${input.proposalId} does not exist`);
    if (proposal.state === "pending" || proposal.state === "withdrawn")
      throw new Error(`proposal ${input.proposalId} has no decision to undo`);
    if (proposal.state === "accepted")
      for (const form of proposal.added ?? proposal.forms) {
        // The person may have edited the term since: only what is still in it leaves it.
        const concept = listConcepts(workspace).find((c) => c.id === proposal.conceptId);
        if (concept?.forms.includes(form))
          await unbindForm(workspace, {
            conceptId: concept.id,
            form,
            approvedBy: input.approvedBy,
            ts: input.ts,
          });
      }
    append(workspace, { type: "proposal.reopened", ...input });
  });
}

async function decide(
  workspace: string,
  type: "proposal.rejected" | "proposal.split",
  input: { proposalId: string; reason?: string; approvedBy: string; ts: string },
): Promise<void> {
  requireApproval(input.approvedBy);
  const reason = (input.reason ?? "").trim();
  await locked(workspace, () => {
    const proposal = listVocabularyProposals(workspace).find((p) => p.id === input.proposalId);
    if (proposal === undefined) throw new Error(`proposal ${input.proposalId} does not exist`);
    if (proposal.state !== "pending")
      throw new Error(`proposal ${input.proposalId} is already ${proposal.state}`);
    append(workspace, {
      type,
      proposalId: input.proposalId,
      ...(reason === "" ? {} : { reason }),
      approvedBy: input.approvedBy,
      ts: input.ts,
    });
  });
}

/** A person says no. The proposal stays in the file as rejected and is not proposed again. */
export const rejectProposal = (
  workspace: string,
  input: { proposalId: string; reason?: string; approvedBy: string; ts: string },
) => decide(workspace, "proposal.rejected", input);

/** A person keeps the labels apart and records why. */
export const splitProposal = (
  workspace: string,
  input: { proposalId: string; reason?: string; approvedBy: string; ts: string },
) => decide(workspace, "proposal.split", input);

/** A procedure retires a pending proposal that no longer asks anything (its forms are already one concept). */
export async function withdrawProposal(
  workspace: string,
  input: { proposalId: string; reason: string; by: string; ts: string },
): Promise<void> {
  await locked(workspace, () => {
    pending(workspace, input.proposalId, "withdrawn");
    append(workspace, { type: "proposal.withdrawn", ...input });
  });
}

/**
 * Why accepting would be refused: the forms already belong to more than one concept, and a
 * label belongs to at most one. Forms that touch a single concept are not blocked: accepting extends it.
 */
export function blockedBy(
  proposal: Pick<Proposal, "forms">,
  concepts: readonly VocabularyConcept[],
):
  | { readonly form: string; readonly conceptId: string; readonly conceptLabel: string }
  | undefined {
  const touched = concepts.filter((concept) =>
    concept.forms.some((form) => proposal.forms.includes(form)),
  );
  if (touched.length < 2) return undefined;
  const first = touched[0];
  const form = proposal.forms.find((f) => first?.forms.includes(f));
  return first === undefined || form === undefined
    ? undefined
    : { form, conceptId: first.id, conceptLabel: first.preferredLabel };
}

// ---------------------------------------------------------------------------------------------
// The deterministic generator. It is conservative on purpose: a false proposal costs a person's
// attention, a missed one costs nothing (it can still be bound by hand in the Keywords view).
// ---------------------------------------------------------------------------------------------

export interface KeywordGroupInput {
  readonly normalForm: string;
  readonly sourceCount: number;
  readonly labels: readonly { readonly label: string; readonly sourceCount: number }[];
  /** Qualified refs of the sources that print one of the labels; lets the generator count sources in both. */
  readonly sources?: Iterable<string>;
}

export interface ProposalDraft extends Omit<ProposeInput, "proposedBy" | "ts" | "procedure"> {
  readonly procedure: string;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "under",
  "with",
]);
const tokensOf = (form: string) => form.split(" ").filter((word) => word !== "");
const isNumber = (word: string) => /^\d/.test(word);

/** One edit apart where the edit is a dropped or added letter, a swap of neighbours, or s for z (-ise/-ize). */
export function isSpellingVariant(left: string, right: string): boolean {
  if (left === right || Math.min(left.length, right.length) < 5) return false;
  if (left.length === right.length) {
    let first = -1;
    let count = 0;
    for (let i = 0; i < left.length; i++) {
      if (left[i] === right[i]) continue;
      if (first < 0) first = i;
      count++;
    }
    if (count === 1)
      return (
        (left[first] === "s" && right[first] === "z") ||
        (left[first] === "z" && right[first] === "s")
      );
    return (
      count === 2 &&
      left[first] === right[first + 1] &&
      left[first + 1] === right[first] &&
      left.slice(first + 2) === right.slice(first + 2)
    );
  }
  if (Math.abs(left.length - right.length) !== 1) return false;
  const [short, long] = left.length < right.length ? [left, right] : [right, left];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  return short.slice(i) === long.slice(i + 1);
}

/** The edit distance between two words (insert, delete, replace, swap of neighbours), or `limit + 1` when over it. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    const row: number[] = [];
    for (let j = 0; j <= b.length; j++) {
      if (i === 0 || j === 0) {
        row.push(i + j);
        continue;
      }
      const up = rows[i - 1] as number[];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        (up[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (up[j - 1] as number) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        best = Math.min(best, ((rows[i - 2] as number[])[j - 2] as number) + 1);
      row.push(best);
    }
    rows.push(row);
  }
  return Math.min((rows[a.length] as number[])[b.length] as number, limit + 1);
}

/** Two long words (8 letters or more) that are one or two edits apart: more than a typo's worth of room is too loose. */
export function isNearLongWord(left: string, right: string): boolean {
  if (left === right || Math.min(left.length, right.length) < 8) return false;
  return editDistance(left, right, 2) <= 2;
}

/** Beginnings that set two words against each other: interspecific and intraspecific are never one word misspelt. */
const CONTRASTS: readonly (readonly string[])[] = [
  ["inter", "intra", "extra"],
  ["endo", "ecto", "exo"],
  ["hyper", "hypo"],
  ["micro", "macro", "meso", "nano", "pico"],
  ["pre", "post", "pro"],
  ["homo", "hetero"],
  ["mono", "poly", "di", "tri"],
  ["max", "min"],
  ["in", "de", "ex", "im", "em", "e"],
  ["ab", "ad"],
  ["af", "ef"],
  ["mat", "pat"],
  ["over", "under"],
  ["pro", "eu"],
];
/** Beginnings that deny the word they are put before: vertebrates and invertebrates. */
const DENIALS = ["in", "im", "il", "ir", "un", "non", "an", "a", "dis", "anti"] as const;

/** Two words that look alike and say different things, most often opposite ones. */
export function areContrasted(left: string, right: string): boolean {
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  // "aesthetic" is another spelling of "esthetic", not its denial.
  if (DENIALS.some((no) => long === no + short && !(no === "a" && short.startsWith("e"))))
    return true;
  return CONTRASTS.some((group) => {
    const rests = (word: string) =>
      group.flatMap((start) =>
        word.startsWith(start) ? [{ start, rest: word.slice(start.length) }] : [],
      );
    return rests(left).some((a) =>
      rests(right).some((b) => a.start !== b.start && a.rest === b.rest && a.rest.length > 3),
    );
  });
}

/** maximal and maximum, optimal and optimum: one word in two endings. */
const sameSuperlative = (left: string, right: string): boolean => {
  const stem = (word: string) => /^(maxim|minim|optim)(al|um)$/.exec(word)?.[1];
  return left !== right && stem(left) !== undefined && stem(left) === stem(right);
};

/** The group more sources print; a tie goes to the form that sorts first, so the input order never matters. */
const moreUsed = (a: KeywordGroupInput, b: KeywordGroupInput) =>
  a.sourceCount !== b.sourceCount ? a.sourceCount > b.sourceCount : a.normalForm < b.normalForm;
const initialsOf = (words: readonly string[]) => words.map((word) => word[0]).join("");

/**
 * Propose that groups are one concept, from their normal forms alone (no model, no network):
 *
 * - `acronym`: a lone token of 3 to 6 letters that is not a stop word, equal to the initials of
 *   another group's words (all of them, or without stop words). FEM and finite element method.
 *   A last word that is itself an abbreviation is kept whole: eDNA and environmental DNA.
 * - `normal-form-variant`: same words, one of them a spelling variant of the other's (see
 *   `isSpellingVariant`). glass fibre and glass fiber.
 * - `normal-form-variant` also covers one long word (8 letters or more) that differs by up to two letters.
 *   Words that only look alike are left alone (see `areContrasted`): ectothermy and endothermy.
 * - `similarity` also covers the same words in another order (cohesive zone model and zone cohesive model).
 * - `similarity`: one group is the other with a single leading word dropped, and the remainder
 *   keeps at least two words, none of them a number. wind turbine blade and turbine blade.
 *   Not when several groups end in the same words: basal, field and resting metabolic rate are kinds of metabolic
 *   rate, and a kind does not mean the same as the whole.
 *
 * Nothing else is compared. The order of the input does not change the output.
 */
export function proposeFromKeywordGroups(groups: readonly KeywordGroupInput[]): ProposalDraft[] {
  const byForm = new Map(groups.map((group) => [group.normalForm, group]));
  const drafts = new Map<string, ProposalDraft>();
  const sourceSets = new Map<string, ReadonlySet<string>>();
  const sourcesOf = (group: KeywordGroupInput) => {
    let set = sourceSets.get(group.normalForm);
    if (set === undefined && group.sources !== undefined) {
      set = new Set(group.sources);
      sourceSets.set(group.normalForm, set);
    }
    return set;
  };
  const printed = printedLabel;
  const add = (
    origin: "acronym" | "normal-form-variant" | "similarity",
    procedure: string,
    evidence: (a: string, b: string) => string,
    keepLabelOf: KeywordGroupInput,
    other: KeywordGroupInput,
  ) => {
    const [first, second] = [keepLabelOf, other].sort((a, b) =>
      a.normalForm < b.normalForm ? -1 : 1,
    ) as [KeywordGroupInput, KeywordGroupInput];
    const key = keyOf([first.normalForm, second.normalForm]);
    if (drafts.has(key)) return;
    const left = sourcesOf(first);
    const right = sourcesOf(second);
    const inBoth =
      left === undefined || right === undefined
        ? undefined
        : [...left].filter((ref) => right.has(ref)).length;
    drafts.set(key, {
      forms: [first.normalForm, second.normalForm],
      preferredLabel: printed(keepLabelOf),
      origin,
      evidence: evidence(printed(first), printed(second)),
      procedure,
      labels: [printed(first), printed(second)],
      sourceCounts: [first.sourceCount, second.sourceCount],
      ...(inBoth === undefined ? {} : { inBoth }),
    });
  };

  // Acronyms: index the expansions by their initials.
  const expansions = new Map<string, KeywordGroupInput[]>();
  for (const group of groups) {
    const words = tokensOf(group.normalForm);
    if (words.length < 2 || words.some(isNumber)) continue;
    const abbreviated = /\s[A-Z]{2,5}$/.test(printed(group)) ? words.at(-1) : undefined;
    for (const initials of new Set([
      ...(words.length < 3
        ? []
        : [initialsOf(words), initialsOf(words.filter((word) => !STOP_WORDS.has(word)))]),
      ...(abbreviated === undefined ? [] : [initialsOf(words.slice(0, -1)) + abbreviated]),
    ])) {
      const list = expansions.get(initials) ?? [];
      list.push(group);
      expansions.set(initials, list);
    }
  }
  for (const group of groups) {
    const form = group.normalForm;
    if (!/^[a-z]{3,6}$/.test(form) || STOP_WORDS.has(form)) continue;
    for (const expansion of expansions.get(form) ?? [])
      add(
        "acronym",
        "initials of the words",
        (a, b) => `“${a}” spells the initials of “${b}”`,
        expansion,
        group,
      );
  }

  // Spelling variants: groups that differ in exactly one word, found through the other words.
  const buckets = new Map<string, KeywordGroupInput[]>();
  for (const group of groups) {
    const words = tokensOf(group.normalForm);
    if (words.some(isNumber)) continue;
    for (let i = 0; i < words.length; i++) {
      const key = `${i}|${words.map((word, at) => (at === i ? "*" : word)).join(" ")}`;
      const list = buckets.get(key) ?? [];
      list.push(group);
      buckets.set(key, list);
    }
  }
  for (const [key, list] of buckets) {
    if (list.length < 2) continue;
    const at = Number(key.slice(0, key.indexOf("|")));
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]] as [KeywordGroupInput, KeywordGroupInput];
        const wordA = tokensOf(a.normalForm)[at] ?? "";
        const wordB = tokensOf(b.normalForm)[at] ?? "";
        if (areContrasted(wordA, wordB)) continue;
        if (sameSuperlative(wordA, wordB))
          add(
            "normal-form-variant",
            "one word in two endings",
            () => "one word in two endings",
            moreUsed(a, b) ? a : b,
            moreUsed(a, b) ? b : a,
          );
        else if (isSpellingVariant(wordA, wordB))
          add(
            "normal-form-variant",
            "one word differs by a letter",
            () => "one word differs by a letter",
            moreUsed(a, b) ? a : b,
            moreUsed(a, b) ? b : a,
          );
        else if (isNearLongWord(wordA, wordB))
          add(
            "normal-form-variant",
            "one long word differs by up to two letters",
            () => "one long word differs by up to two letters",
            moreUsed(a, b) ? a : b,
            moreUsed(a, b) ? b : a,
          );
      }
  }

  // The same words in another order: groups whose sorted words are equal.
  const byWords = new Map<string, KeywordGroupInput[]>();
  for (const group of groups) {
    const words = tokensOf(group.normalForm);
    if (words.length < 2 || words.some(isNumber)) continue;
    const key = [...words].sort().join(" ");
    const list = byWords.get(key) ?? [];
    list.push(group);
    byWords.set(key, list);
  }
  for (const list of byWords.values())
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]] as [KeywordGroupInput, KeywordGroupInput];
        add(
          "similarity",
          "same words in another order",
          (x, y) => `“${x}” and “${y}” have the same words in another order`,
          moreUsed(a, b) ? a : b,
          moreUsed(a, b) ? b : a,
        );
      }

  // Leading modifier dropped, unless there are several: then each names a kind.
  const kinds = new Map<string, number>();
  for (const group of groups) {
    const rest = tokensOf(group.normalForm).slice(1).join(" ");
    kinds.set(rest, (kinds.get(rest) ?? 0) + 1);
  }
  for (const group of groups) {
    const words = tokensOf(group.normalForm);
    if (words.length < 3 || isNumber(words[0] ?? "")) continue;
    const rest = words.slice(1);
    if (rest.some(isNumber)) continue;
    const shorter = byForm.get(rest.join(" "));
    if (shorter !== undefined && kinds.get(rest.join(" ")) === 1)
      add(
        "similarity",
        "leading word dropped",
        () => "the same words without the first",
        shorter,
        group,
      );
  }

  return [...drafts.values()].sort((a, b) => (keyOf(a.forms) < keyOf(b.forms) ? -1 : 1));
}

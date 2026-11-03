/**
 * Variants of a keyword proposed by a model (ADR-0011 decision 4, ADR-0012, ADR-0030 decision 10).
 *
 * Two paths, both only propose: `proposeKeywordVariants` is the core of the agent's tool (it read the
 * sources and says why two or more keyword forms of the library are one concept), and
 * `proposePairByDecision` asks a decision model to judge a pair in both label orders. Each writes an
 * `agent` proposal into the review queue that names the model and what it was shown; neither binds
 * anything. Only a person's `acceptProposal` does.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { LibraryCatalog, readLibraryManifest, sourceViews } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { assertLedgerTree, workspacePath } from "./pdf.js";
import { assertLibraryWritable } from "./project-libraries.js";
import {
  DECISION_OUTCOMES,
  type DecisionOutcome,
  type ProposalDecision,
  type ProposalExample,
  type ProposalVerdict,
  type ProposeOutcome,
  proposeSameConcept,
} from "./vocabulary-proposals.js";

/** What the model was shown. Matches the review queue's wording. */
export const VARIANT_PACKETS = ["titles only", "with abstract"] as const;
export type VariantPacket = (typeof VARIANT_PACKETS)[number];

/** One source of the library with the keywords it prints. */
export interface KeywordSource {
  readonly qualifiedRef: string;
  readonly title: string;
  readonly year?: number;
  readonly keywords: readonly string[];
}

const EXAMPLES = 3;
const MAX_EXAMPLES = 5;
const MAX_FORMS = 12;

const attributed = (model: string) => `agent:${model.trim()}`;

function requireModel(model: string): void {
  if (model.trim() === "") throw new Error("model: an agent proposal names its model");
}
function requirePacket(packet: string): asserts packet is VariantPacket {
  if (!VARIANT_PACKETS.includes(packet as VariantPacket))
    throw new Error(`packet: expected one of ${VARIANT_PACKETS.join(", ")}`);
}

interface Group {
  readonly form: string;
  readonly labels: Map<string, number>;
  readonly refs: Set<string>;
}

/** Group the sources' printed keywords by normal form; the forms are what a proposal is about. */
function groupsOf(sources: readonly KeywordSource[]): Map<string, Group> {
  const groups = new Map<string, Group>();
  for (const source of sources)
    for (const label of source.keywords) {
      const form = normalizeKeyword(label);
      if (form === "") continue;
      const group = groups.get(form) ?? { form, labels: new Map(), refs: new Set() };
      groups.set(form, group);
      group.labels.set(
        label,
        (group.labels.get(label) ?? 0) + (group.refs.has(source.qualifiedRef) ? 0 : 1),
      );
      group.refs.add(source.qualifiedRef);
    }
  return groups;
}

const printed = (group: Group): string =>
  [...group.labels].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? group.form;

interface Resolved {
  readonly forms: string[];
  readonly labels: string[];
  readonly sourceCounts: number[];
  readonly inBoth: number;
  readonly both: string[];
  readonly preferredLabel: string;
}

/** The forms of the labels, each of which must be a keyword some source of the library prints. */
function resolve(labels: readonly string[], sources: readonly KeywordSource[]): Resolved {
  if (labels.length > MAX_FORMS) throw new Error(`labels: at most ${MAX_FORMS} at once`);
  const groups = groupsOf(sources);
  const forms = [
    ...new Set(labels.map((label) => normalizeKeyword(label)).filter((f) => f !== "")),
  ];
  if (forms.length < 2) throw new Error("labels: a proposal needs at least two different forms");
  const found = forms.map((form) => {
    const group = groups.get(form);
    if (group === undefined) {
      const label = labels.find((l) => normalizeKeyword(l) === form) ?? form;
      throw new Error(`labels: “${label}” is not a keyword of this library`);
    }
    return group;
  });
  const both = [...(found[0]?.refs ?? [])]
    .filter((ref) => found.every((g) => g.refs.has(ref)))
    .sort();
  const lead = [...found].sort(
    (a, b) => b.refs.size - a.refs.size || (a.form < b.form ? -1 : 1),
  )[0];
  return {
    forms,
    labels: found.map(printed),
    sourceCounts: found.map((g) => g.refs.size),
    inBoth: both.length,
    both,
    preferredLabel: lead === undefined ? (forms[0] ?? "") : printed(lead),
  };
}

function examplesOf(
  resolved: Resolved,
  chosen: readonly string[],
  sources: readonly KeywordSource[],
): ProposalExample[] {
  const byRef = new Map(sources.map((source) => [source.qualifiedRef, source]));
  for (const ref of chosen)
    if (!byRef.has(ref)) throw new Error(`refs: ${ref} is not a source of this library`);
  const rest = [
    ...new Set(
      resolved.forms.flatMap((form) =>
        sources
          .filter((s) => s.keywords.some((k) => normalizeKeyword(k) === form))
          .map((s) => s.qualifiedRef),
      ),
    ),
  ].sort();
  const order = [...new Set([...chosen, ...resolved.both, ...rest])];
  const limit = Math.max(EXAMPLES, Math.min(chosen.length, MAX_EXAMPLES));
  return order.slice(0, limit).flatMap((ref) => {
    const source = byRef.get(ref);
    return source === undefined
      ? []
      : [{ ref, title: source.title, ...(source.year === undefined ? {} : { year: source.year }) }];
  });
}

export interface VariantsRequest {
  /** Printed labels of two or more keyword forms of the library. */
  readonly labels: readonly string[];
  /** Suggested label; the more used one when absent. A person may change it on accepting. */
  readonly preferredLabel?: string;
  /** The sentence a person can judge by. */
  readonly evidence: string;
  /** What the agent read. */
  readonly packet: string;
  /** Qualified refs of the sources that show it, shown first as examples. */
  readonly refs?: readonly string[];
  readonly model: string;
}

/** Record that the agent found these keyword forms to be one concept. Proposing a known set finds the old proposal. */
export async function proposeKeywordVariants(
  workspace: string,
  request: VariantsRequest,
  sources: readonly KeywordSource[],
  now: () => Date,
): Promise<ProposeOutcome> {
  requireModel(request.model);
  requirePacket(request.packet);
  if (request.evidence.trim() === "") throw new Error("evidence: a proposal says why");
  const resolved = resolve(request.labels, sources);
  const examples = examplesOf(resolved, request.refs ?? [], sources);
  return await proposeSameConcept(workspace, {
    forms: resolved.forms,
    preferredLabel: request.preferredLabel?.trim() || resolved.preferredLabel,
    origin: "agent",
    evidence: request.evidence.trim(),
    model: request.model.trim(),
    proposedBy: attributed(request.model),
    ts: now().toISOString(),
    labels: resolved.labels,
    sourceCounts: resolved.sourceCounts,
    inBoth: resolved.inBoth,
    examples,
    packet: request.packet,
  });
}

/** The sources of one library of this workspace with the keywords they print. */
export function readKeywordSources(workspace: string, libraryRoot: string): KeywordSource[] {
  const root = workspacePath(workspace, libraryRoot);
  assertLedgerTree(workspace, root);
  if (!existsSync(join(root, "library"))) throw new Error("an existing library is required");
  const id = readLibraryManifest(root)?.id;
  if (id === undefined) throw new Error("an existing library is required");
  return sourceViews(LibraryCatalog.open(root), id).map((view) => ({
    qualifiedRef: view.qualifiedRef,
    title: view.title,
    ...(view.year === undefined ? {} : { year: view.year }),
    keywords: view.keywords,
  }));
}

/**
 * The agent's tool: propose, in one library of the session's project, that keyword forms are one
 * concept. The proposal is stored in that library (ADR-0038), so a read-only library refuses it.
 * The model is the session's own (the host tells it), never a claim of the agent.
 */
export async function proposeVariantsInLibrary(
  request: Omit<VariantsRequest, "model"> & {
    readonly workspace: string;
    readonly libraryRoot: string;
  },
  context: { readonly model?: string; readonly now?: () => Date },
): Promise<ProposeOutcome> {
  const { workspace, libraryRoot, ...rest } = request;
  if (context.model === undefined || context.model.trim() === "")
    throw new Error("model: this session does not know which model is working");
  const root = workspacePath(workspace, libraryRoot);
  assertLibraryWritable(workspace, root);
  return await proposeKeywordVariants(
    root,
    { ...rest, model: context.model },
    readKeywordSources(workspace, libraryRoot),
    context.now ?? (() => new Date()),
  );
}

// ---------------------------------------------------------------------------------------------
// The decision model: one pair, judged in both label orders.
// ---------------------------------------------------------------------------------------------

/** The model-call port. The host binds it to a real model; tests bind a fake. */
export interface DecisionPort {
  judge(input: {
    first: string;
    second: string;
    packet: string;
    context: string;
  }): Promise<{ readonly outcome: DecisionOutcome; readonly reason?: string }>;
}

export interface PairJudgement {
  readonly decision: ProposalDecision;
  readonly verdict?: ProposalVerdict;
  /** A stable same_concept, an instability that touches same_concept, or an abstention goes to a person. */
  readonly propose: boolean;
  readonly reason?: string;
}

export interface PairRequest {
  readonly labels: readonly [string, string];
  /** What the model is given: "titles only", "with abstract". */
  readonly packet: string;
  /** The text of the packet (titles, abstracts) the port shows the model. */
  readonly context: string;
}

/** Ask in both orders. Outcomes that differ are unstable; cannot_tell is an answer, not an error. */
export async function probeSameConcept(
  port: DecisionPort,
  pair: PairRequest,
): Promise<PairJudgement> {
  const [a, b] = pair.labels;
  const probes: { shownFirst: string; outcome: DecisionOutcome }[] = [];
  let reason: string | undefined;
  for (const [first, second] of [
    [a, b],
    [b, a],
  ] as const) {
    const answer = await port.judge({ first, second, packet: pair.packet, context: pair.context });
    if (!DECISION_OUTCOMES.includes(answer.outcome))
      throw new Error(`outcome: expected one of ${DECISION_OUTCOMES.join(", ")}`);
    probes.push({ shownFirst: first, outcome: answer.outcome });
    reason ??= answer.reason;
  }
  const outcomes = probes.map((probe) => probe.outcome);
  const first = outcomes[0] ?? "cannot_tell";
  const decision: ProposalDecision = { outcome: first, packet: pair.packet, probes };
  const verdict: ProposalVerdict | undefined = outcomes.includes("cannot_tell")
    ? "cannot-tell"
    : new Set(outcomes).size > 1
      ? "unstable"
      : undefined;
  const propose = verdict === "cannot-tell" || outcomes.includes("same_concept");
  return {
    decision: verdict === "cannot-tell" ? { ...decision, outcome: "cannot_tell" } : decision,
    ...(verdict === undefined ? {} : { verdict }),
    propose,
    ...(reason === undefined ? {} : { reason }),
  };
}

export interface PairDecisionRequest extends PairRequest {
  readonly model: string;
}

/** Judge a pair of keyword forms of the library and queue what a person should look at. */
export async function proposePairByDecision(
  workspace: string,
  port: DecisionPort,
  request: PairDecisionRequest,
  sources: readonly KeywordSource[],
  now: () => Date,
): Promise<{
  readonly recorded: boolean;
  readonly judgement: PairJudgement;
  readonly proposalId?: string;
}> {
  requireModel(request.model);
  requirePacket(request.packet);
  const resolved = resolve(request.labels, sources);
  const judgement = await probeSameConcept(port, request);
  if (!judgement.propose) return { recorded: false, judgement };
  const { decision } = judgement;
  const evidence =
    judgement.reason?.trim() ||
    (judgement.verdict === "unstable"
      ? `The outcome changed when the order of the labels was swapped (${decision.probes.map((p) => p.outcome).join(" → ")})`
      : judgement.verdict === "cannot-tell"
        ? "The model could not tell whether the two labels are one concept"
        : `The model judged the two labels to be one concept in both orders (${request.packet})`);
  const outcome = await proposeSameConcept(workspace, {
    forms: resolved.forms,
    preferredLabel: resolved.preferredLabel,
    origin: "agent",
    evidence,
    model: request.model.trim(),
    proposedBy: attributed(request.model),
    ts: now().toISOString(),
    labels: resolved.labels,
    sourceCounts: resolved.sourceCounts,
    inBoth: resolved.inBoth,
    examples: examplesOf(resolved, [], sources),
    decision,
  });
  return { recorded: outcome.created, judgement, proposalId: outcome.proposalId };
}

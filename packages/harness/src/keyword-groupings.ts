/**
 * Preferred terms proposed by an agent for a whole library (ADR-0011 decision 4, ADR-0038).
 *
 * The agent judges each group of keyword labels in two orders (the stability probe of
 * `probeSameConcept`) and reports both answers. A stable same-concept answer is queued as a pending
 * `agent` proposal; an answer that changes with the order is queued labelled `unstable`, an
 * abstention `cannot-tell`; a stable "not the same" is declined. Nothing here writes a binding:
 * a person accepts in the review queue.
 */
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { type KeywordSource, readKeywordSources } from "./keyword-variants.js";
import { workspacePath } from "./pdf.js";
import { assertLibraryWritable } from "./project-libraries.js";
import {
  DECISION_OUTCOMES,
  type DecisionOutcome,
  proposeSameConcept,
} from "./vocabulary-proposals.js";

export const MAX_GROUPS = 30;
const MAX_LABELS = 12;
const PACKETS = ["titles only", "with abstract"];

export interface GroupingInput {
  readonly preferredLabel: string;
  readonly labels: readonly string[];
  readonly evidence: string;
  readonly packet: string;
  /** One answer per order in which two of the labels were shown first; two orders are required. */
  readonly probes: readonly { readonly shownFirst: string; readonly outcome: DecisionOutcome }[];
}

export interface GroupingOutcome {
  readonly recorded: readonly { readonly proposalId: string; readonly created: boolean }[];
  /** Judged not the same in both orders: not queued. */
  readonly declined: readonly string[];
  readonly rejected: readonly { readonly labels: readonly string[]; readonly reason: string }[];
}

export async function proposeKeywordGroupings(
  root: string,
  request: { readonly model: string; readonly groups: readonly GroupingInput[] },
  sources: readonly KeywordSource[],
  now: () => Date,
): Promise<GroupingOutcome> {
  const model = request.model.trim();
  if (model === "") throw new Error("model: an agent proposal names its model");
  if (request.groups.length > MAX_GROUPS) throw new Error(`groups: at most ${MAX_GROUPS} at once`);
  const printed = new Map<string, { label: string; refs: Set<string> }>();
  for (const source of sources)
    for (const label of source.keywords) {
      const form = normalizeKeyword(label);
      if (form === "") continue;
      const entry = printed.get(form) ?? { label, refs: new Set() };
      entry.refs.add(source.qualifiedRef);
      printed.set(form, entry);
    }
  const recorded: { proposalId: string; created: boolean }[] = [];
  const declined: string[] = [];
  const rejected: { labels: readonly string[]; reason: string }[] = [];
  for (const group of request.groups) {
    const refuse = (reason: string) => rejected.push({ labels: group.labels, reason });
    const forms = [...new Set((group.labels ?? []).map((l) => normalizeKeyword(l)))].filter(
      (f) => f !== "",
    );
    const missing = (group.labels ?? []).find((l) => !printed.has(normalizeKeyword(l)));
    const shown = new Set((group.probes ?? []).map((p) => normalizeKeyword(p.shownFirst)));
    if (forms.length < 2 || forms.length > MAX_LABELS)
      refuse("labels: two to twelve different keywords");
    else if (missing !== undefined) refuse(`“${missing}” is not a keyword of this library`);
    else if (typeof group.evidence !== "string" || group.evidence.trim() === "")
      refuse("evidence: a proposal says why");
    else if (!PACKETS.includes(group.packet))
      refuse(`packet: expected one of ${PACKETS.join(", ")}`);
    else if (typeof group.preferredLabel !== "string" || group.preferredLabel.trim() === "")
      refuse("preferredLabel: a proposal suggests a label");
    else if (
      group.probes.length < 2 ||
      shown.size < 2 ||
      ![...shown].every((form) => forms.includes(form)) ||
      group.probes.some((p) => !DECISION_OUTCOMES.includes(p.outcome))
    )
      refuse("probes: the answers in two different orders are required");
    else {
      const outcomes = group.probes.map((p) => p.outcome);
      const queue = outcomes.includes("cannot_tell") || outcomes.includes("same_concept");
      if (!queue) {
        declined.push(group.preferredLabel);
        continue;
      }
      recorded.push(
        await proposeSameConcept(root, {
          forms,
          preferredLabel: group.preferredLabel.trim(),
          origin: "agent",
          evidence: group.evidence.trim(),
          model,
          proposedBy: `agent:${model}`,
          ts: now().toISOString(),
          labels: forms.map((f) => printed.get(f)?.label ?? f),
          sourceCounts: forms.map((f) => printed.get(f)?.refs.size ?? 0),
          packet: group.packet,
          decision: {
            outcome: outcomes[0] ?? "cannot_tell",
            packet: group.packet,
            probes: group.probes.map((p) => ({ shownFirst: p.shownFirst, outcome: p.outcome })),
          },
        }),
      );
    }
  }
  return { recorded, declined, rejected };
}

/** The agent's tool: propose preferred terms in one library of the session's project. */
export async function groupKeywordsInLibrary(
  request: {
    readonly workspace: string;
    readonly libraryRoot: string;
    readonly groups: readonly GroupingInput[];
  },
  context: { readonly model?: string; readonly now?: () => Date },
): Promise<GroupingOutcome> {
  if (context.model === undefined || context.model.trim() === "")
    throw new Error("model: this session does not know which model is working");
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLibraryWritable(request.workspace, root);
  return await proposeKeywordGroupings(
    root,
    { model: context.model, groups: request.groups },
    readKeywordSources(request.workspace, request.libraryRoot),
    context.now ?? (() => new Date()),
  );
}

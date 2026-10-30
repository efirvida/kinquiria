import type { Methods } from "@kinquiria/workbench-server/protocol";

export type ProposalView = Methods["vocabulary.proposals.list"]["result"]["proposals"][number];
export type QueueCounts = Methods["vocabulary.proposals.list"]["result"]["counts"];

/** Rows shown before "Show more" (the mockup shows 7 of the pairs). */
export const PAGE = 7;

export type QueueFilter =
  | "all"
  | "same-concept"
  | "inferred"
  | "imports"
  | "unstable"
  | "cannot-tell";

/** Decided and withdrawn proposals stay in the file as history; the queue holds what waits for a person. */
export const pendingOf = (proposals: readonly ProposalView[]): ProposalView[] =>
  proposals.filter((proposal) => proposal.state === "pending");

/** Inferred keywords and vocabulary imports have no source of proposals yet, so those filters count none. */
export function filterCounts(pending: readonly ProposalView[]): Record<QueueFilter, number> {
  return {
    all: pending.length,
    "same-concept": pending.filter((p) => p.kind === "same-concept").length,
    inferred: 0,
    imports: 0,
    unstable: pending.filter((p) => p.verdict === "unstable").length,
    "cannot-tell": pending.filter((p) => p.verdict === "cannot-tell").length,
  };
}

export function applyFilter(pending: readonly ProposalView[], filter: QueueFilter): ProposalView[] {
  switch (filter) {
    case "all":
    case "same-concept":
      return [...pending];
    case "inferred":
    case "imports":
      return [];
    case "unstable":
      return pending.filter((p) => p.verdict === "unstable");
    case "cannot-tell":
      return pending.filter((p) => p.verdict === "cannot-tell");
  }
}

/** The queue summary: a bold count and its word. */
export const summaryParts = (counts: QueueCounts): [string, string][] => [
  [String(counts.pending), "pending"],
  [String(counts.unstable), "unstable"],
  [String(counts.cannotTell), "cannot tell"],
  [String(counts.blocked), "blocked by rule"],
];

export const queueStatus = (counts: QueueCounts): string =>
  `${counts.pending} pending · ${counts.unstable} unstable · ${counts.cannotTell} cannot tell`;

/** "11 and 14 sources, 4 in both"; nothing when the counts were not recorded. */
export function sourcesPhrase(proposal: ProposalView): string | undefined {
  if (proposal.sourceCounts.length === 0) return undefined;
  const counts = proposal.sourceCounts.join(" and ");
  if (proposal.inBoth === undefined) return `${counts} sources`;
  return `${counts} sources, ${proposal.inBoth === 0 ? "none" : proposal.inBoth} in both`;
}

const ORIGIN_TEXT = {
  "normal-form-variant": "spelling variant",
  acronym: "acronym",
  similarity: "similar words",
  "note-tag": "note tag",
} as const;

/** Where a proposal came from, always in words. */
export function originTag(proposal: ProposalView): { text: string; agent: boolean } {
  if (proposal.decision !== undefined) return { text: "decision model · selection", agent: true };
  if (proposal.origin === "agent")
    return { text: `agent · ${proposal.model ?? "model"}`, agent: true };
  return { text: ORIGIN_TEXT[proposal.origin], agent: false };
}

export interface RuleLine {
  readonly text: string;
  readonly concept?: { readonly id: string; readonly label: string };
  readonly after?: string;
}

/** What accepting does to each form: nothing yet bound, an existing concept extended, or a conflict. */
export function ruleLines(proposal: ProposalView): RuleLine[] {
  const unbound = proposal.rules.filter((rule) => rule.conceptId === undefined);
  const concepts = new Set(
    proposal.rules.flatMap((rule) => (rule.conceptId === undefined ? [] : [rule.conceptId])),
  );
  const quoted = (labels: readonly string[]) => labels.map((label) => `‘${label}’`).join(", ");
  return proposal.rules.map((rule): RuleLine => {
    if (rule.conceptId === undefined || rule.conceptLabel === undefined)
      return { text: `‘${rule.label}’ is not bound to any concept.` };
    const concept = { id: rule.conceptId, label: rule.conceptLabel };
    if (concepts.size > 1)
      return {
        text: `‘${rule.label}’ is bound to `,
        concept,
        after: "; a label belongs to at most one concept.",
      };
    if (unbound.length === 0) return { text: `‘${rule.label}’ is bound to `, concept, after: "." };
    return {
      text: `‘${rule.label}’ is bound to `,
      concept,
      after: ` only; accepting binds ${quoted(unbound.map((u) => u.label))} to it as well.`,
    };
  });
}

/**
 * Keep the selected proposal while it is pending. Otherwise open the one that most needs a person:
 * the first whose answer flipped, then the first a model could not tell, then the first.
 */
export function reconcileSelection(
  selected: string | undefined,
  pending: readonly ProposalView[],
): string | undefined {
  if (selected !== undefined && pending.some((p) => p.id === selected)) return selected;
  return (
    pending.find((p) => p.verdict === "unstable") ??
    pending.find((p) => p.verdict === "cannot-tell") ??
    pending[0]
  )?.id;
}

/** Do the probes of a decision model agree across the orders in which the labels were shown? */
export function stability(
  proposal: ProposalView,
): { stable: boolean; orders: number; outcomes: string[] } | undefined {
  const { decision } = proposal;
  if (decision === undefined) return undefined;
  const outcomes = [...new Set(decision.probes.map((probe) => probe.outcome))];
  return { stable: outcomes.length === 1, orders: decision.probes.length, outcomes };
}

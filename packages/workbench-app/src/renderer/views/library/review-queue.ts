import type { Methods } from "@kinquiria/workbench-server/protocol";

export type ProposalView = Methods["vocabulary.proposals.list"]["result"]["proposals"][number];
export type QueueCounts = Methods["vocabulary.proposals.list"]["result"]["counts"];

/** Rows shown before "Show more" (the mockup shows 7 of the pairs). */
export const PAGE = 7;

export type QueueFilter =
  | "all"
  | "same-concept"
  | "inferred"
  | "themes"
  | "imports"
  | "unstable"
  | "cannot-tell";

/** Decided and withdrawn proposals stay in the file as history; the queue holds what waits for a person. */
export const pendingOf = (proposals: readonly ProposalView[]): ProposalView[] =>
  proposals.filter((proposal) => proposal.state === "pending");

/**
 * Inferred keywords and proposed themes (counted by the caller) join All and the pending total; the pair filters are
 * counted from the proposals alone. Proposed themes and vocabulary imports are listed by their own groups, so their
 * filters show no proposal rows.
 */
export function filterCounts(
  pending: readonly ProposalView[],
  inferred = 0,
  themes = 0,
): Record<QueueFilter, number> {
  return {
    all: pending.length + inferred + themes,
    "same-concept": pending.filter((p) => p.kind === "same-concept").length,
    inferred,
    themes,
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
    case "themes":
    case "imports":
      return [];
    case "unstable":
      return pending.filter((p) => p.verdict === "unstable");
    case "cannot-tell":
      return pending.filter((p) => p.verdict === "cannot-tell");
  }
}

/** What waits for a person: the pending proposals, the inferred keywords and the proposed themes. */
export const waitingOf = (counts: QueueCounts, inferred = 0, themes = 0): number =>
  counts.pending + inferred + themes;

/** The queue summary: a bold count and its word. */
export const summaryParts = (counts: QueueCounts, inferred = 0, themes = 0): [string, string][] => [
  [String(waitingOf(counts, inferred, themes)), "pending"],
  [String(counts.unstable), "unstable"],
  [String(counts.cannotTell), "cannot tell"],
  [String(counts.blocked), "blocked by rule"],
];

export const queueStatus = (counts: QueueCounts, inferred = 0, themes = 0): string =>
  `${waitingOf(counts, inferred, themes)} pending · ${counts.unstable} unstable · ${counts.cannotTell} cannot tell`;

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

/** An inferred keyword the agent proposed for a source, as read in one field of it (not a server record yet). */
export interface InferredView {
  readonly id: string;
  readonly libraryId: string;
  readonly label: string;
  readonly normalForm: string;
  readonly ref: string;
  readonly field: string;
  readonly quote: string;
  readonly model: string;
  readonly ts: string;
  readonly state: "pending" | "accepted" | "rejected";
}

/** The sources an inferred keyword is read in, one ground per source field. */
export interface InferredGround {
  readonly id: string;
  readonly ref: string;
  readonly field: string;
  readonly quote: string;
}

/** One keyword of one library, proposed for one or more sources: a decision takes the keyword for all of them. */
export interface InferredGroup {
  readonly key: string;
  readonly libraryId: string;
  readonly normalForm: string;
  readonly label: string;
  readonly model: string;
  readonly grounds: readonly InferredGround[];
}

/** Pending inferred keywords grouped per keyword and library, in the order they first appear. */
export function inferredGroups(views: readonly InferredView[]): InferredGroup[] {
  const groups = new Map<string, { first: InferredView; grounds: InferredGround[] }>();
  for (const view of views) {
    if (view.state !== "pending") continue;
    const key = `${view.libraryId}\u0000${view.normalForm}`;
    const ground = { id: view.id, ref: view.ref, field: view.field, quote: view.quote };
    const held = groups.get(key);
    if (held === undefined) groups.set(key, { first: view, grounds: [ground] });
    else held.grounds.push(ground);
  }
  return [...groups.entries()].map(([key, { first, grounds }]) => ({
    key,
    libraryId: first.libraryId,
    normalForm: first.normalForm,
    label: first.label,
    model: first.model,
    grounds,
  }));
}

/** The fields a group was checked against, in words: "abstract", "abstract and title". */
export function fieldsPhrase(group: InferredGroup): string {
  const fields = [...new Set(group.grounds.map((ground) => ground.field))];
  if (fields.length < 2) return fields.join("");
  return `${fields.slice(0, -1).join(", ")} and ${fields.at(-1)}`;
}

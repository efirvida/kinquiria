import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { ThemeProposalView } from "./taxonomy";

export type ProposalView = Methods["vocabulary.proposals.list"]["result"]["proposals"][number];
export type InferredView = Methods["keywords.infer.list"]["result"]["proposals"][number];

/** What the queue holds: two words that mean the same, a keyword the agent read in a reference, a new theme. */
export type QueueKind = "same" | "keyword" | "theme";
/** The Filters menu: any of the kinds switched on, and any of the two flags. */
export type QueueFilter = QueueKind | "unsure" | "blocked";
export type QueueState = "waiting" | "accepted" | "rejected" | "apart";
/** Why a suggestion needs a second look. */
export type QueueFlag = "unsure" | "cannot-tell" | "blocked";

/** The references a keyword is read in, one ground per field. */
export interface InferredGround {
  readonly id: string;
  readonly ref: string;
  readonly field: string;
  readonly quote: string;
}
/** One keyword of one library, suggested for one or more references: a decision takes the keyword for all of them. */
export interface InferredGroup {
  readonly libraryId: string;
  readonly normalForm: string;
  readonly label: string;
  readonly model: string;
  readonly grounds: readonly InferredGround[];
}

interface Common {
  readonly id: string;
  readonly state: QueueState;
  readonly decidedBy?: string | undefined;
  readonly decidedTs?: string | undefined;
  readonly flag?: QueueFlag | undefined;
}
export type QueueItem = Common &
  (
    | { readonly kind: "same"; readonly pair: ProposalView }
    | { readonly kind: "keyword"; readonly keyword: InferredGroup }
    | { readonly kind: "theme"; readonly theme: ThemeProposalView }
  );

/** What a suggestion is about, as the person wrote or a reference printed it. */
export const titleOf = (item: QueueItem): string =>
  item.kind === "same"
    ? item.pair.labels.join(" = ")
    : item.kind === "keyword"
      ? item.keyword.label
      : item.theme.name;

/** Suggested keywords, one entry per keyword and library, in the order they first appear. A withdrawn one is not kept. */
function keywordItems(views: readonly InferredView[]): QueueItem[] {
  const groups = new Map<string, { first: InferredView; grounds: InferredGround[] }>();
  for (const view of views) {
    const key = `${view.libraryId}\u0000${view.normalForm}\u0000${view.state}`;
    const ground = { id: view.id, ref: view.ref, field: view.field, quote: view.quote };
    const held = groups.get(key);
    if (held === undefined) groups.set(key, { first: view, grounds: [ground] });
    else held.grounds.push(ground);
  }
  return [...groups.values()].map(({ first, grounds }) => ({
    id: first.id,
    kind: "keyword",
    state: first.state === "pending" ? "waiting" : first.state,
    decidedBy: first.decidedBy,
    keyword: {
      libraryId: first.libraryId,
      normalForm: first.normalForm,
      label: first.label,
      model: first.model,
      grounds,
    },
  }));
}

const PAIR_STATE = {
  pending: "waiting",
  accepted: "accepted",
  rejected: "rejected",
  split: "apart",
} as const;

/** Every suggestion of the queue, in its groups' order. What a procedure withdrew asks nothing and is left out. */
export function queueItems(
  pairs: readonly ProposalView[],
  keywords: readonly InferredView[],
  themes: readonly ThemeProposalView[],
): QueueItem[] {
  return [
    ...pairs.flatMap((pair): QueueItem[] =>
      pair.state === "withdrawn"
        ? []
        : [
            {
              id: pair.id,
              kind: "same",
              pair,
              state: PAIR_STATE[pair.state],
              decidedBy: pair.decidedBy,
              decidedTs: pair.decidedTs,
              flag:
                pair.blocked !== undefined
                  ? "blocked"
                  : pair.verdict === "unstable"
                    ? "unsure"
                    : pair.verdict,
            },
          ],
    ),
    ...keywordItems(keywords),
    ...themes.map(
      (theme): QueueItem => ({
        id: theme.id,
        kind: "theme",
        theme,
        state: theme.state === "pending" ? "waiting" : theme.state,
        decidedBy: theme.decidedBy,
        decidedTs: theme.decidedTs,
      }),
    ),
  ];
}

export function passes(item: QueueItem, filters: ReadonlySet<QueueFilter>): boolean {
  const kinds = (["same", "keyword", "theme"] as const).filter((kind) => filters.has(kind));
  if (kinds.length > 0 && !kinds.includes(item.kind)) return false;
  const unsure = item.flag === "unsure" || item.flag === "cannot-tell";
  const flags = filters.has("unsure") || filters.has("blocked");
  return (
    !flags ||
    (filters.has("unsure") && unsure) ||
    (filters.has("blocked") && item.flag === "blocked")
  );
}

/** "11 and 14 references, 4 have both"; nothing when the counts were not recorded. */
export function countsPhrase(pair: ProposalView): string | undefined {
  if (pair.sourceCounts.length === 0) return undefined;
  const counts = new Intl.ListFormat(i18n.locale).format(pair.sourceCounts.map(String));
  const { inBoth } = pair;
  if (inBoth === undefined) return i18n._(msg`${{ counts }} references`);
  if (inBoth === 0) return i18n._(msg`${{ counts }} references, none has both`);
  return i18n._(
    msg`${{ counts }} references, ${plural({ inBoth }, { one: "# has both", other: "# have both" })}`,
  );
}

/** Where a pair comes from when no model made it: "from their spelling". */
export function pairOrigin(pair: ProposalView): string | undefined {
  switch (pair.origin) {
    case "agent":
      return undefined;
    case "similarity":
      return i18n._(msg`from similar words`);
    case "note-tag":
      return i18n._(msg`from a tag of your notes`);
    default:
      return i18n._(msg`from their spelling`);
  }
}

/** What accepting a pair does: a new preferred term, or the words it adds to the one that has some of them. */
export function pairEffect(pair: ProposalView): string {
  const owner = pair.rules.find((rule) => rule.conceptLabel !== undefined)?.conceptLabel;
  if (owner === undefined)
    return i18n._(
      msg`Makes one preferred term with these words. Your references keep the words their authors printed.`,
    );
  const words = new Intl.ListFormat(i18n.locale).format(
    pair.rules.flatMap((rule) => (rule.conceptId === undefined ? [`“${rule.label}”`] : [])),
  );
  return i18n._(
    msg`Adds ${{ words }} to the preferred term ${{ owner }}. Your references keep the words their authors printed.`,
  );
}

/** Whether the two words join a preferred term that exists: its name stays, so there is no word to choose. */
export const joinsTerm = (pair: ProposalView): boolean =>
  pair.rules.some((rule) => rule.conceptId !== undefined);

/** A new selection after the list changed: the one selected, else the next that waits, else the first shown. */
export function nextOf(
  shown: readonly QueueItem[],
  selected: string | undefined,
): QueueItem | undefined {
  return (
    shown.find((item) => item.id === selected) ??
    shown.find((item) => item.state === "waiting") ??
    shown[0]
  );
}

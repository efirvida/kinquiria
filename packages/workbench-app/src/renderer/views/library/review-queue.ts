import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { ThemeProposalView } from "./theme-tree";

export type ProposalView = Methods["vocabulary.proposals.list"]["result"]["proposals"][number];
export type InferredView = Methods["keywords.infer.list"]["result"]["proposals"][number];
export type TagView = Methods["notes.tags.list"]["result"]["proposals"][number];

export type PeopleView = Methods["library.people.list"]["result"]["proposals"][number];

/** What the queue holds: two words that mean the same, a keyword the agent read in a reference, a new theme, a subject of a vocabulary, authors that may be one person. */
export type QueueKind = "same" | "keyword" | "theme" | "import" | "person";
/** The groups of the queue, in their order. */
export const QUEUE_KINDS: readonly QueueKind[] = ["same", "keyword", "theme", "import", "person"];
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
  /** It is a tag of the person's notes and no agent read it anywhere: how many notes have it. */
  readonly notes?: number;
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
    /** The subject a keyword belongs to in a controlled vocabulary: its name joins the preferred terms. */
    | { readonly kind: "import"; readonly pair: ProposalView }
    | { readonly kind: "keyword"; readonly keyword: InferredGroup }
    | { readonly kind: "theme"; readonly theme: ThemeProposalView }
    | { readonly kind: "person"; readonly people: PeopleView }
  );

/** What a suggestion is about, as the person wrote or a reference printed it. */
export const titleOf = (item: QueueItem): string =>
  item.kind === "same"
    ? item.pair.labels.join(" = ")
    : item.kind === "import"
      ? subjectOf(item.pair).name
      : item.kind === "keyword"
        ? item.keyword.label
        : item.kind === "person"
          ? item.people.names.map(({ name }) => name).join(" = ")
          : item.theme.name;

/** The subject of an `import` suggestion, and the keyword of the library that is another name of it. */
export const subjectOf = (pair: ProposalView) => ({
  name: pair.preferredLabel,
  word: pair.labels.find((_, at) => pair.forms[at] !== pair.vocabulary?.adds) ?? "",
  references: Math.max(0, ...pair.sourceCounts),
  /** The preferred term that has the keyword already. */
  term: pair.rules.find((rule) => rule.conceptLabel !== undefined)?.conceptLabel,
});

/** Suggestions, one entry per keyword and library, in the order they first appear. A withdrawn one is not kept. */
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
  people: readonly PeopleView[] = [],
  tags: readonly TagView[] = [],
): QueueItem[] {
  return [
    ...pairs.flatMap((pair): QueueItem[] =>
      pair.state === "withdrawn"
        ? []
        : [
            {
              id: pair.id,
              kind: pair.vocabulary?.adds === undefined ? "same" : "import",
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
    ...tags.map(
      ({ id, libraryId, normalForm, label, notes, state, decidedBy, decidedTs }): QueueItem => ({
        id,
        kind: "keyword",
        state: state === "pending" ? "waiting" : state,
        decidedBy,
        decidedTs,
        keyword: { libraryId, normalForm, label, model: "", grounds: [], notes },
      }),
    ),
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
    ...people.map(
      (group): QueueItem => ({
        id: group.id,
        kind: "person",
        people: group,
        state: group.state === "pending" ? "waiting" : group.state,
        decidedBy: group.decidedBy,
        decidedTs: group.decidedTs,
      }),
    ),
  ];
}

export function passes(item: QueueItem, filters: ReadonlySet<QueueFilter>): boolean {
  const kinds = QUEUE_KINDS.filter((kind) => filters.has(kind));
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

/** "5 and 2 references": the works that print each name. */
export function peoplePhrase({ names, references }: PeopleView): string {
  if (names.length < 2)
    return i18n._(msg`${plural({ references }, { one: "# reference", other: "# references" })}`);
  const counts = new Intl.ListFormat(i18n.locale).format(
    names.map((name) => String(name.references)),
  );
  return i18n._(msg`${{ counts }} references`);
}

/** Why the names may be one person: what the works print, and which of the names has an ORCID. */
export function peopleReason({
  sameOrcid,
  sameOpenAlex,
  coauthors,
  affiliation,
  names,
}: PeopleView): string {
  if (sameOrcid) return i18n._(msg`Their works give the same ORCID.`);
  const said = [
    names.length === 1 ? i18n._(msg`The same name.`) : i18n._(msg`Same surname and initial.`),
  ];
  if (coauthors.length > 0) {
    const count = coauthors.length;
    const list = new Intl.ListFormat(i18n.locale).format(coauthors);
    said.push(
      i18n._(
        msg`${plural({ count }, { one: "# co-author", other: "# co-authors" })} in common: ${{ list }}.`,
      ),
    );
  }
  if (sameOpenAlex) said.push(i18n._(msg`The same author number in OpenAlex.`));
  if (affiliation !== undefined) said.push(i18n._(msg`The same affiliation: ${{ affiliation }}.`));
  if (names.length > 1 && names.filter(({ orcid }) => orcid).length === 1)
    said.push(i18n._(msg`Only one of them has an ORCID.`));
  return said.join(" ");
}

/** What accepting does: one author in the counts, and nothing else. */
export const peopleEffect = ({ references }: PeopleView): string =>
  i18n._(
    msg`Counts their ${plural({ references }, { one: "# reference", other: "# references" })} as one author’s in Bibliometrics. The names stay as printed, and you can undo it.`,
  );

/** Where a pair comes from when no model made it: "from their spelling". */
export function pairOrigin(pair: ProposalView): string | undefined {
  switch (pair.origin) {
    case "agent":
      return undefined;
    case "similarity":
      return i18n._(msg`from similar words`);
    case "note-tag":
      return i18n._(msg`from a tag of your notes`);
    case "vocabulary":
      return i18n._(msg`from ${{ vocabulary: pair.vocabulary?.name ?? "" }}`);
    default:
      return i18n._(msg`from their spelling`);
  }
}

/** The suggestion is a tag of the person's own notes. */
export const ofNotes = (item: QueueItem): boolean =>
  item.kind === "keyword" && item.keyword.notes !== undefined;

/** Where a suggestion that no agent made comes from. */
export const originOf = (item: QueueItem): string | undefined =>
  "pair" in item
    ? pairOrigin(item.pair)
    : item.kind === "person"
      ? i18n._(msg`from similar names`)
      : ofNotes(item)
        ? i18n._(msg`from a tag of your notes`)
        : undefined;

/** Why a pair was suggested, in words; what a model or a procedure wrote is shown as it is. */
/** What the comparison of words says, which is written in English in the record (`harness`, proposeFromKeywordGroups). */
const COMPARED: Record<string, MessageDescriptor> = {
  "one word in two endings": msg`It is one word in two endings.`,
  "one word differs by a letter": msg`One word differs by a letter.`,
  "one long word differs by up to two letters": msg`One long word differs by up to two letters.`,
  "the same words without the first": msg`They are the same words without the first.`,
};
function comparison(said: string): string {
  const whole = COMPARED[said];
  if (whole !== undefined) return i18n._(whole);
  const initials = /^“(.+)” spells the initials of “(.+)”$/.exec(said);
  if (initials !== null)
    return i18n._(msg`“${{ short: initials[1] }}” has the initials of “${{ long: initials[2] }}”.`);
  return / have the same words in another order$/.test(said)
    ? i18n._(msg`They have the same words in another order.`)
    : said;
}

export function pairReason(pair: ProposalView): string {
  if (pair.vocabulary === undefined) return comparison(pair.evidence);
  const { name: vocabulary, code, adds } = pair.vocabulary;
  if (adds === undefined) return i18n._(msg`${{ vocabulary }} lists them as names of one subject.`);
  const { word, references } = subjectOf(pair);
  const other = i18n._(
    msg`“${{ word }}” is another name of it, in ${plural({ references }, { one: "# reference", other: "# references" })}.`,
  );
  return code === undefined ? other : `${i18n._(msg`Subject ${{ code }}.`)} ${other}`;
}

/** What accepting a pair does: a new preferred term, or the words it adds to the one that has some of them. */
export function pairEffect(pair: ProposalView): string {
  const { term: owner, word } = subjectOf(pair);
  if (pair.vocabulary?.adds !== undefined)
    return owner === undefined
      ? i18n._(
          msg`Adds the subject as a preferred term, with “${{ word }}” as its variant. Your references keep their own keywords.`,
        )
      : i18n._(msg`Adds one variant to the term. Nothing else changes.`);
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

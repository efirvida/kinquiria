import {
  type ConceptView,
  conceptByForm,
  conceptTotals,
  type KeywordGroupView,
  // @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
} from "./keywords.ts";
import type { ProjectState } from "./project-selection.ts";

/** One keyword of a row: a variant of a preferred term, or the keyword itself. */
export interface KeywordMember {
  readonly form: string;
  /** What to show for it: a label as printed or written, never text derived from the (stemmed) normal form. */
  readonly label: string;
  readonly count: number;
  /** Documents that carry it per origin. Only the extracted ones are stored today. */
  readonly extracted: number;
  readonly inferred: number;
  readonly manual: number;
  /** The labels as the sources print them. */
  readonly printed: readonly string[];
  /** A person wrote it: it can exist before any document carries it. */
  readonly written: boolean;
}

/** Stable selection IDs are independent of aliases and member-form spelling. */
export interface KeywordListRow extends KeywordGroupView {
  readonly id: string;
  readonly forms: readonly string[];
  /** What to show as the row's name: the preferred term, or the keyword's most used label. */
  readonly label: string;
  readonly concept?: ConceptView;
  readonly kind: "term" | "keyword";
  readonly members: readonly KeywordMember[];
  readonly extracted: number;
  readonly inferred: number;
  readonly manual: number;
  readonly written: boolean;
}

/** What `keywords.provenance` says about one keyword: its documents counted per origin, and who asserted it. */
export interface KeywordProvenance {
  readonly normalForm: string;
  /** The library the row belongs to and what the project selected or cites there (ADR-0038); set by the server. */
  readonly libraryId?: string;
  readonly inProject?: ProjectState;
  /** Every library that holds the keyword, added when rows of several libraries are counted once. */
  readonly libraries?: readonly { readonly libraryId: string; readonly inProject?: ProjectState }[];
  readonly documentCount: number;
  readonly extracted: number;
  readonly inferred: number;
  readonly manual: number;
  readonly forms: readonly {
    readonly label: string;
    readonly documentCount?: number;
    readonly extracted?: number;
    readonly inferred?: number;
    readonly manual?: number;
  }[];
  readonly assertions: readonly {
    readonly origin: "manual" | "inferred";
    readonly by: string;
    readonly ts: string;
    readonly label?: string;
  }[];
}
/**
 * `keywords.provenance` answers one row per library and keyword when no library is asked for (ADR-0038); the list
 * counts a keyword once, with its documents summed over the libraries.
 */
export function provenanceIndex(rows: readonly KeywordProvenance[]): ProvenanceIndex {
  const merged = new Map<string, KeywordProvenance>();
  for (const row of rows) {
    const held = merged.get(row.normalForm);
    const libraries =
      row.libraryId === undefined
        ? []
        : [
            {
              libraryId: row.libraryId,
              ...(row.inProject === undefined ? {} : { inProject: row.inProject }),
            },
          ];
    merged.set(
      row.normalForm,
      held === undefined
        ? { ...row, libraries }
        : {
            normalForm: row.normalForm,
            libraries: [...(held.libraries ?? []), ...libraries],
            documentCount: held.documentCount + row.documentCount,
            extracted: held.extracted + row.extracted,
            inferred: held.inferred + row.inferred,
            manual: held.manual + row.manual,
            forms: [...held.forms, ...row.forms],
            assertions: [...held.assertions, ...row.assertions],
          },
    );
  }
  return merged;
}
export type ProvenanceIndex = ReadonlyMap<string, KeywordProvenance>;

/** The label to show for a form: the one most sources print, else one the provenance knows, else the form itself. */
export function labelOf(
  form: string,
  group: KeywordGroupView | undefined,
  provenance: KeywordProvenance | undefined,
): string {
  const printed = [...(group?.labels ?? [])].sort(
    (a, b) => b.sourceCount - a.sourceCount || (a.label < b.label ? -1 : 1),
  );
  return (
    printed[0]?.label ?? provenance?.forms[0]?.label ?? provenance?.assertions[0]?.label ?? form
  );
}

const memberOf = (
  form: string,
  group: KeywordGroupView | undefined,
  provenance: KeywordProvenance | undefined,
): KeywordMember => ({
  form,
  label: labelOf(form, group, provenance),
  count: provenance?.documentCount ?? group?.sourceCount ?? 0,
  // Without the provenance method the source records still declare their keywords, so those documents are extracted.
  extracted: provenance?.extracted ?? group?.sourceCount ?? 0,
  inferred: provenance?.inferred ?? 0,
  manual: provenance?.manual ?? 0,
  printed: group?.labels.map(({ label }) => label) ?? [],
  written: provenance?.assertions.some((event) => event.origin === "manual") ?? false,
});

/** A keyword only the provenance method knows (written by a person, or inferred): a group with no source labels. */
const bareGroup = (provenance: KeywordProvenance): KeywordGroupView => ({
  normalForm: provenance.normalForm,
  sourceCount: provenance.documentCount,
  // No source prints it, so there are no printed labels to list.
  labels: [],
  sources: new Set(),
});

const sumOf = (
  members: readonly KeywordMember[],
  key: "extracted" | "inferred" | "manual" | "count",
) => members.reduce((total, member) => total + member[key], 0);

/** One preferred term per bound set of variants, plus ungrouped keywords. Project scope also includes terms with no documents. */
export function keywordGroupList(
  groups: readonly KeywordGroupView[],
  concepts: readonly ConceptView[],
  options: { readonly includeEmpty?: boolean; readonly provenance?: ProvenanceIndex } = {},
): KeywordListRow[] {
  const provenance = options.provenance;
  const lookup = conceptByForm(concepts);
  const all = [
    ...groups,
    ...[...(provenance?.values() ?? [])]
      .filter((row) => !groups.some((group) => group.normalForm === row.normalForm))
      .map(bareGroup),
  ];
  const byForm = new Map(all.map((group) => [group.normalForm, group] as const));
  const seen = new Set<string>();
  const rows: KeywordListRow[] = [];
  const appendConcept = (concept: ConceptView) => {
    if (seen.has(concept.id)) return;
    seen.add(concept.id);
    const held = conceptTotals(concept, all);
    const sources = new Set(held.groups.flatMap((member) => [...member.sources]));
    const members = concept.forms.map((form) =>
      memberOf(form, byForm.get(form), provenance?.get(form)),
    );
    rows.push({
      id: `group:${concept.id}`,
      kind: "term",
      label: concept.preferredLabel,
      normalForm: concept.preferredLabel,
      concept,
      forms: concept.forms,
      labels: [],
      sources,
      // A document that carries two variants counts once among the extracted ones; the other origins are summed.
      sourceCount:
        provenance === undefined
          ? sources.size
          : sumOf(members, "count") - (sumOf(members, "extracted") - sources.size),
      members,
      extracted: sources.size,
      inferred: sumOf(members, "inferred"),
      manual: sumOf(members, "manual"),
      written: members.some((member) => member.written),
    });
  };
  for (const group of all) {
    const concept = lookup.get(group.normalForm);
    if (concept === undefined) {
      const member = memberOf(group.normalForm, group, provenance?.get(group.normalForm));
      rows.push({
        ...group,
        label: member.label,
        sourceCount: member.count,
        id: group.normalForm,
        kind: "keyword",
        forms: [group.normalForm],
        members: [member],
        extracted: member.extracted,
        inferred: member.inferred,
        manual: member.manual,
        written: member.written,
      });
    } else {
      appendConcept(concept);
    }
  }
  if (options.includeEmpty) for (const concept of concepts) appendConcept(concept);
  return rows.sort(
    (a, b) =>
      b.sourceCount - a.sourceCount ||
      (a.normalForm < b.normalForm ? -1 : a.normalForm > b.normalForm ? 1 : 0),
  );
}

/** The keywords the term editor can pick: every keyword of the scope and every variant of a preferred term. */
export function keywordOptions(
  groups: readonly KeywordGroupView[],
  concepts: readonly ConceptView[],
  provenance?: ProvenanceIndex,
): { readonly form: string; readonly label: string; readonly count: number }[] {
  const byForm = new Map(groups.map((group) => [group.normalForm, group] as const));
  const counts = new Map(groups.map((group) => [group.normalForm, group.sourceCount] as const));
  for (const row of provenance?.values() ?? []) counts.set(row.normalForm, row.documentCount);
  for (const concept of concepts)
    for (const form of concept.forms) if (!counts.has(form)) counts.set(form, 0);
  return [...counts]
    .map(([form, count]) => ({
      form,
      label: labelOf(form, byForm.get(form), provenance?.get(form)),
      count,
    }))
    .sort((a, b) => b.count - a.count || (a.form < b.form ? -1 : a.form > b.form ? 1 : 0));
}

/** The entries of the Filter menu (keywords.html `#kt-filter-menu`). */
export type KeywordFilter =
  | "extracted"
  | "inferred"
  | "manual"
  | "loose"
  | "pending"
  | "selected"
  | "cited";

/** What the filters and the search box need to know about a row beyond the row itself. */
export interface RowFacts {
  /** The project selected it. */
  readonly selected: boolean;
  /** The places that cite it. */
  readonly cited: number;
  /** A proposal waits in the review queue for one of its keywords. */
  readonly pending: boolean;
}

const fold = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ");

/** keywords.html `matches`: the search finds the name and every variant, with accents and dashes ignored. */
export function rowMatches(
  row: KeywordListRow,
  query: string,
  filters: ReadonlySet<KeywordFilter>,
  facts: RowFacts,
): boolean {
  const wanted = fold(query);
  if (
    wanted !== "" &&
    ![row.label, ...row.members.flatMap((member) => [member.label, member.form])].some((text) =>
      fold(text).includes(wanted),
    )
  )
    return false;
  // Given by the authors, the agent or the person: any of the ones switched on; the other filters all have to hold.
  const given = {
    extracted: row.extracted > 0,
    inferred: row.inferred > 0,
    manual: row.manual > 0 || row.written,
  };
  const wantedOrigins = (["extracted", "inferred", "manual"] as const).filter((key) =>
    filters.has(key),
  );
  if (wantedOrigins.length > 0 && !wantedOrigins.some((key) => given[key])) return false;
  if (filters.has("loose") && row.kind === "term") return false;
  if (filters.has("pending") && !facts.pending) return false;
  if (filters.has("selected") && !facts.selected) return false;
  if (filters.has("cited") && facts.cited === 0) return false;
  return true;
}

/** The row a theme's entry names: a normal form, a variant or a preferred term's id. */
export const rowOfEntry = (
  rows: readonly KeywordListRow[],
  entry: string,
): KeywordListRow | undefined =>
  rows.find(
    (row) => row.concept?.id === entry || row.normalForm === entry || row.forms.includes(entry),
  );

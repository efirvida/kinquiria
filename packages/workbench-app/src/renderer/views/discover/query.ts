import type { Methods } from "@kinquiria/workbench-server/protocol";

type QueryNode = Extract<Methods["discover.parse"]["result"], { ok: true }>["query"];

/**
 * What a term is, and so where it is searched. `title`, `abstract` and `author` are the fields of the typed query
 * (packages/discovery/src/query.ts QUERY_FIELDS); the others search anywhere in the title and abstract.
 */
export type TermKind = "concept" | "keyword" | "theme" | "author" | "free" | "title" | "abstract";
export interface Term {
  name: string;
  kind: TermKind;
  /** A preferred term's other forms. */
  labels?: readonly string[];
  /** A theme's keywords: it searches those, never its own name. */
  members?: readonly string[];
  conceptId?: string;
}
/** A set of alternatives (OR), joined to the group before it by `join`; `not` leaves out works with any of its terms. */
export interface Group {
  join: "AND" | "OR";
  not: boolean;
  terms: readonly Term[];
}
export type Expansion = "none" | "normal-form" | "concepts";

const FIELD: Partial<Record<TermKind, string>> = {
  title: "title:",
  abstract: "abstract:",
  author: "author:",
};

/** A bare word stays bare; text with spaces, brackets, quotes or a colon, or an operator word, is quoted. */
function quote(text: string): string {
  if (text.includes('"')) throw new Error("A query term cannot contain a double quote.");
  return /^[^\s()":]+$/.test(text) && !/^(AND|OR|NOT)$/.test(text) ? text : `"${text}"`;
}

/** The texts one term sends: a theme its keywords, a preferred term its labels when Expansion is concepts. */
function textsOf(term: Term, expansion: Expansion): string[] {
  return term.kind === "theme"
    ? [...(term.members ?? [])]
    : expansion === "concepts"
      ? [term.name, ...(term.labels ?? [])]
      : [term.name];
}

/** The distinct `field:text` a group sends, as plain text: nothing here can fail. */
function groupKeys(group: Group, expansion: Expansion): { field: string; text: string }[] {
  const seen = new Set<string>();
  return group.terms
    .flatMap((term) =>
      textsOf(term, expansion).map((text) => ({ field: FIELD[term.kind] ?? "", text })),
    )
    .filter(({ field, text }) => !seen.has(field + text) && !!seen.add(field + text));
}

function groupTexts(group: Group, expansion: Expansion): string[] {
  return groupKeys(group, expansion).map(({ field, text }) => `${field}${quote(text)}`);
}

/** Only syntax goes to discover.parse/search; scope is sent in the protocol's separate fields. */
export function typedQuery(groups: readonly Group[], expansion: Expansion): string {
  const shown = groups.filter((g) => g.terms.length);
  const positives = shown.filter((g) => !g.not);
  const negatives = shown.filter((g) => g.not);
  const body = (group: Group) => {
    const texts = groupTexts(group, expansion);
    return texts.length > 1 ? `(${texts.join(" OR ")})` : (texts[0] as string);
  };
  const lines = positives.map((g, i) => `${i ? `${g.join} ` : ""}${body(g)}`);
  // AND binds tighter than OR and NOT tighter than both: leaving works out of an OR chain needs the chain in brackets.
  if (negatives.length && positives.some((g, i) => i > 0 && g.join === "OR")) {
    lines[0] = `(${lines[0]}`;
    lines[lines.length - 1] = `${lines[lines.length - 1]})`;
  }
  return [...lines, ...negatives.map((g) => `NOT ${body(g)}`)].join("\n");
}

/**
 * The line under Expansion: concepts of the vocabulary in the query, and the distinct labels the typed query sends
 * for them. A label shared by two terms of one OR group is sent once, as typedQuery does.
 */
export function expansionCounts(
  groups: readonly Group[],
  expansion: Expansion,
): { concepts: number; labels: number } {
  let concepts = 0;
  let labels = 0;
  for (const group of groups) {
    for (const term of group.terms) if (term.kind === "concept") concepts += 1;
    labels += groupKeys(group, expansion).length;
  }
  return { concepts, labels };
}

/** Where a new group goes: after the groups to search, before the groups left out. */
function positiveEnd(groups: readonly Group[]): number {
  let at = groups.length;
  while (at > 0 && groups[at - 1]?.not) at -= 1;
  return at;
}

/** A term joins the group `target` (when that is a group to search), or starts a new group joined by AND. */
export function addTerm(groups: readonly Group[], term: Term, target?: number): Group[] {
  const into = target === undefined ? undefined : groups[target];
  if (into && !into.not)
    return groups.map((g, i) => (i === target ? { ...g, terms: [...g.terms, term] } : g));
  const next = [...groups];
  next.splice(positiveEnd(groups), 0, { join: "AND", not: false, terms: [term] });
  return next;
}

export function removeTerm(groups: readonly Group[], row: number, index: number): Group[] {
  return groups
    .map((g, n) => (n === row ? { ...g, terms: g.terms.filter((_, i) => i !== index) } : g))
    .filter((g) => g.terms.length);
}

/** NOT moves a term into the left-out group, and back out into a group of its own. */
export function toggleNot(groups: readonly Group[], row: number, index: number): Group[] {
  const group = groups[row];
  const term = group?.terms[index];
  if (!group || !term) return [...groups];
  const rest = removeTerm(groups, row, index);
  if (group.not) {
    const next = [...rest];
    next.splice(positiveEnd(rest), 0, { join: "AND", not: false, terms: [term] });
    return next;
  }
  const left = rest.findIndex((g) => g.not);
  if (left < 0) return [...rest, { join: "AND", not: true, terms: [term] }];
  return rest.map((g, i) => (i === left ? { ...g, terms: [...g.terms, term] } : g));
}

/** The word between a group and the one before it. */
export function flipJoin(groups: readonly Group[], row: number): Group[] {
  return groups.map((g, i) => (i === row ? { ...g, join: g.join === "AND" ? "OR" : "AND" } : g));
}

/** A plan is loaded only if its tree can be represented without changing its boolean meaning. */
export function fromQuery(node: QueryNode, concepts: readonly Term[] = []): Group[] {
  const rows = node.kind === "and" ? node.items : [node];
  return rows.map((row) => {
    const not = row.kind === "not";
    const item = row.kind === "not" ? row.item : row;
    const terms = item.kind === "or" ? item.items : [item];
    return {
      join: "AND" as const,
      not,
      terms: terms.map((term): Term => {
        if (term.kind !== "phrase" && term.kind !== "term")
          throw new Error(
            `Cannot load this plan: ${term.kind === "not" && item.kind === "or" ? "negation inside an OR group" : "nested logic inside a group"} cannot be shown in the concept builder without changing the query.`,
          );
        if (term.field) return { name: term.value, kind: term.field };
        const concept = concepts.find(
          (c) => c.name === term.value || c.labels?.includes(term.value),
        );
        return concept?.conceptId
          ? { name: term.value, kind: "concept", conceptId: concept.conceptId }
          : { name: term.value, kind: "free" };
      }),
    };
  });
}

// ---------- The one field that adds terms ----------

/** What the field offers, in this order: the kinds that come from the library, then the text as typed. */
export const SUGGESTION_KINDS = [
  { kind: "concept", heading: "Preferred terms", chip: "Preferred term", icon: "layers" },
  { kind: "keyword", heading: "Keywords", chip: "Keyword", icon: "tag" },
  { kind: "theme", heading: "Themes", chip: "Theme", icon: "list-tree" },
  { kind: "author", heading: "Authors", chip: "Author", icon: "user" },
] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number]["kind"];
/** The text as typed, searched anywhere or in one field the typed query has. */
export const AS_TYPED = [
  { kind: "free", chip: "anywhere in the title and abstract" },
  { kind: "title", chip: "title only" },
  { kind: "abstract", chip: "abstract only" },
  { kind: "author", chip: "author name as typed" },
] as const;
export const PER_KIND = 3;

/** One form the field can suggest (the reference editor's Suggestable). */
export interface Suggestable {
  readonly form: string;
  readonly count?: number;
  readonly term?: boolean;
  readonly variants?: readonly string[];
}
/**
 * The reference editor's matching (views/library/keyword-suggest.ts): handed in, so this file stays free of imports
 * and the node tests can load it.
 */
export interface Matcher {
  suggestFor<T extends Suggestable>(
    items: readonly T[],
    typed: string,
    options: { readonly held: readonly string[]; readonly cap?: number },
  ): { shown: T[]; more: number };
  matchedVariants(item: Suggestable, typed: string): string[];
}

export interface Candidate extends Suggestable {
  /** A theme's keywords. */
  readonly members?: readonly string[];
  readonly conceptId?: string;
}
export type Candidates = Record<SuggestionKind, readonly Candidate[]>;
export interface SuggestionRow {
  readonly kind: TermKind;
  readonly chip: string;
  readonly icon?: string;
  /** What the row says: the form of a candidate, or the text as typed. */
  readonly label: string;
  /** Variants that matched the typed text. */
  readonly variants: readonly string[];
  readonly count?: number;
  readonly keywords?: number;
  readonly term: Term;
}
export interface SuggestionGroup {
  readonly heading: string;
  readonly rows: readonly SuggestionRow[];
}

/** Rows grouped by kind, best first inside each kind (the reference editor's matching), then the text as typed. */
export function suggestionsFor(
  candidates: Candidates,
  typed: string,
  matcher: Matcher,
): { groups: SuggestionGroup[]; more: number } {
  const text = typed.trim();
  if (!text) return { groups: [], more: 0 };
  let more = 0;
  const groups: SuggestionGroup[] = [];
  for (const spec of SUGGESTION_KINDS) {
    const found = matcher.suggestFor(candidates[spec.kind], text, { held: [], cap: PER_KIND });
    more += found.more;
    if (!found.shown.length) continue;
    groups.push({
      heading: spec.heading,
      rows: found.shown.map((item) => ({
        kind: spec.kind,
        chip: spec.chip,
        icon: spec.icon,
        label: item.form,
        variants: matcher.matchedVariants(item, text),
        ...(item.count === undefined ? {} : { count: item.count }),
        ...(spec.kind === "theme" ? { keywords: item.members?.length ?? 0 } : {}),
        term: termOf(spec.kind, item),
      })),
    });
  }
  groups.push({
    heading: "As typed",
    rows: AS_TYPED.map((spec) => ({
      kind: spec.kind,
      chip: spec.chip,
      label: `“${text}”`,
      variants: [],
      term: { name: text, kind: spec.kind },
    })),
  });
  return { groups, more };
}

function termOf(kind: SuggestionKind, item: Candidate): Term {
  if (kind === "theme") return { name: item.form, kind, members: item.members ?? [] };
  if (kind === "concept")
    return {
      name: item.form,
      kind,
      labels: item.variants ?? [],
      ...(item.conceptId ? { conceptId: item.conceptId } : {}),
    };
  return { name: item.form, kind };
}

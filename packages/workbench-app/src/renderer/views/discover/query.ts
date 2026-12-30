import type { Methods } from "@kinquiria/workbench-server/protocol";

type QueryNode = Extract<Methods["discover.parse"]["result"], { ok: true }>["query"];

/** A field of the typed query (packages/discovery/src/query.ts QUERY_FIELDS); without one, title and abstract. */
export type Field = "title" | "abstract" | "author";
/** What a term is, and so what it searches and where: a field is searched for the word alone, as it is written. */
export type TermKind = "concept" | "keyword" | "theme" | "free" | Field;
export interface Term {
  readonly name: string;
  readonly kind: TermKind;
  /** The other forms of a preferred term, and those of the keywords of a theme: its synonyms. */
  readonly labels?: readonly string[];
  /** The keywords of a theme and of the themes below it: it searches those, never its own name. */
  readonly members?: readonly string[];
  /** What it is in the vocabulary of each library that has it: a search that is saved cites them (ADR-0038 decision 5). */
  readonly cites?: readonly string[];
  /** The words the person unticked. */
  readonly off?: readonly string[];
}
/** A set of alternatives (OR), joined to the group before it by `join`; `not` leaves out works with any of its terms. */
export interface Group {
  readonly join: "AND" | "OR";
  readonly not: boolean;
  readonly terms: readonly Term[];
}
export type Expansion = "none" | "concepts";

const EMPTY: Group = { join: "AND", not: false, terms: [] };
/** A builder with nothing in it: one concept to fill. */
export const BLANK: readonly Group[] = [EMPTY];

export const fieldOf = (term: Term): Field | undefined =>
  term.kind === "title" || term.kind === "abstract" || term.kind === "author"
    ? term.kind
    : undefined;

/** A bare word stays bare; text with spaces, brackets, quotes or a colon, or an operator word, is quoted. */
function quote(text: string): string {
  return /^[^\s()":]+$/.test(text) && !/^(AND|OR|NOT)$/.test(text)
    ? text
    : `"${text.replaceAll('"', "")}"`;
}

/** Every word a term can search: with the synonyms, when Expansion asks for them. */
export function wordsOf(term: Term, expansion: Expansion): string[] {
  const own = term.kind === "theme" ? (term.members ?? []) : [term.name];
  const more = expansion === "concepts" && fieldOf(term) === undefined ? (term.labels ?? []) : [];
  const seen = new Set<string>();
  return [...own, ...more].filter((word) => {
    const known = seen.has(word.toLowerCase());
    seen.add(word.toLowerCase());
    return !known;
  });
}
/** The words it does search: without the ones the person unticked. */
export const sentBy = (term: Term, expansion: Expansion): string[] =>
  wordsOf(term, expansion).filter((word) => !term.off?.includes(word));

function textsOf(group: Group, expansion: Expansion): string[] {
  return [
    ...new Set(
      group.terms.flatMap((term) => {
        const field = fieldOf(term);
        return sentBy(term, expansion).map(
          (word) => `${field === undefined ? "" : `${field}:`}${quote(word)}`,
        );
      }),
    ),
  ];
}

/** The search as the typed query says it. Years, sources and limits travel apart. */
export function typedQuery(groups: readonly Group[], expansion: Expansion): string {
  const said = groups
    .map((group) => ({ ...group, texts: textsOf(group, expansion) }))
    .filter(({ texts }) => texts.length > 0);
  const body = ({ texts }: { texts: string[] }) =>
    texts.length > 1 ? `(${texts.join(" OR ")})` : (texts[0] as string);
  const lines = said
    .filter((group) => !group.not)
    .map((group, i) => `${i ? `${group.join} ` : ""}${body(group)}`);
  const left = said.filter((group) => group.not).map((group) => `NOT ${body(group)}`);
  // AND binds tighter than OR and NOT tighter than both: leaving works out of an OR chain needs the chain in brackets.
  if (left.length > 0 && lines.some((line) => line.startsWith("OR "))) {
    lines[0] = `(${lines[0]}`;
    lines[lines.length - 1] += ")";
  }
  return [...lines, ...left].join("\n");
}

/** What of the vocabulary the search was made with. */
export const citesOf = (groups: readonly Group[]): string[] => [
  ...new Set(groups.flatMap(({ terms }) => terms.flatMap(({ cites = [] }) => cites))),
];

/** Both words join the concepts: then the order they are read in changes what is found. */
export function mixesJoins(groups: readonly Group[]): boolean {
  const joins = new Set(groups.slice(1).flatMap((group) => (group.not ? [] : [group.join])));
  return joins.size > 1;
}

// ---------- What a person does with the rows ----------

/** Rows with terms, at least one of them to search for; the first one follows nothing. */
function tidy(groups: readonly Group[]): Group[] {
  const rows = groups.filter((group) => group.terms.length > 0);
  const all = rows.some((group) => !group.not) ? rows : [EMPTY, ...rows];
  return all.map((group, i) => (i === 0 ? { ...group, join: "AND" } : group));
}
/** Where a new concept goes: before what is left out. */
const endOf = (groups: readonly Group[]): number => {
  const at = groups.findIndex((group) => group.not);
  return at < 0 ? groups.length : at;
};
const insert = (groups: readonly Group[], added: readonly Group[]): Group[] => [
  ...groups.slice(0, endOf(groups)),
  ...added,
  ...groups.slice(endOf(groups)),
];
const mapTerms = (
  groups: readonly Group[],
  row: number,
  change: (terms: readonly Term[]) => readonly Term[],
): Group[] =>
  groups.map((group, i) => (i === row ? { ...group, terms: change(group.terms) } : group));

export const addTerm = (groups: readonly Group[], row: number, term: Term): Group[] =>
  mapTerms(groups, row, (terms) => [...terms, term]);
export const removeTerm = (groups: readonly Group[], row: number, index: number): Group[] =>
  tidy(mapTerms(groups, row, (terms) => terms.filter((_, i) => i !== index)));
export const replaceTerm = (
  groups: readonly Group[],
  row: number,
  index: number,
  term: Term,
): Group[] => mapTerms(groups, row, (terms) => terms.map((now, i) => (i === index ? term : now)));

/** A row to fill, joined as the rows before it are; returns where it is. */
export function addConcept(groups: readonly Group[]): { groups: Group[]; at: number } {
  const second = groups[1];
  const join = second && !second.not ? second.join : "AND";
  return { groups: insert(groups, [{ ...EMPTY, join }]), at: endOf(groups) };
}
export const addLeaveOut = (groups: readonly Group[]): Group[] => [
  ...groups,
  { ...EMPTY, not: true },
];
export function dropGroup(groups: readonly Group[], row: number): Group[] {
  const rest = groups.filter((_, i) => i !== row);
  const all = rest.some((group) => !group.not) ? rest : [EMPTY, ...rest];
  return all.map((group, i) => (i === 0 ? { ...group, join: "AND" } : group));
}
/** The word between a concept and the one before it. */
export const flipJoin = (groups: readonly Group[], row: number): Group[] =>
  groups.map((group, i) =>
    i === row ? { ...group, join: group.join === "AND" ? "OR" : "AND" } : group,
  );

/** What was chosen together enters as one concept (or), as a concept each (and), or is left out. */
export function take(
  groups: readonly Group[],
  terms: readonly Term[],
  how: "one" | "each" | "not",
): Group[] {
  if (terms.length === 0) return [...groups];
  const rows = groups.filter((group) => group.terms.length > 0);
  if (how === "not") {
    const at = rows.findIndex((group) => group.not);
    return tidy(
      at < 0
        ? [...rows, { ...EMPTY, not: true, terms }]
        : mapTerms(rows, at, (now) => [...now, ...terms]),
    );
  }
  const added = how === "each" ? terms.map((term) => [term]) : [terms];
  return tidy(
    insert(
      rows,
      added.map((of) => ({ ...EMPTY, terms: of })),
    ),
  );
}

/** A term goes to what is left out, or back to a concept of its own. */
export function toggleNot(groups: readonly Group[], row: number, index: number): Group[] {
  const group = groups[row];
  const term = group?.terms[index];
  if (group === undefined || term === undefined) return [...groups];
  return take(removeTerm(groups, row, index), [term], group.not ? "one" : "not");
}

/** Ticks or unticks one word. The last one stays: a term that searches nothing would say nothing. */
export function setWord(term: Term, word: string, on: boolean, expansion: Expansion): Term {
  const off = new Set(term.off ?? []);
  if (on) off.delete(word);
  else off.add(word);
  const next = { ...term, off: [...off] };
  return sentBy(next, expansion).length === 0 ? term : next;
}

// ---------- From a typed query to rows ----------

const termOf = (node: QueryNode): Term | undefined =>
  node.kind === "term" || node.kind === "phrase"
    ? { name: node.value, kind: node.field ?? "free" }
    : undefined;
/** One term, or alternatives of single terms. */
function alternatives(node: QueryNode): Term[] | undefined {
  const terms = (node.kind === "or" ? node.items : [node]).map(termOf);
  return terms.every((term) => term !== undefined) ? (terms as Term[]) : undefined;
}
const conjuncts = (node: QueryNode): readonly QueryNode[] =>
  node.kind === "and" ? node.items.flatMap(conjuncts) : [node];

/**
 * The rows that say exactly what the query says, or undefined when it is too nested for them: `and` before `or`, as the
 * typed query reads them, and what is left out applies to all of it.
 */
export function fromQuery(node: QueryNode): Group[] | undefined {
  const parts = conjuncts(node);
  const rows: { join: Group["join"]; not: boolean; terms: Term[] | undefined }[] = [];
  const searched = parts.filter((part) => part.kind !== "not");
  const [only] = searched;
  if (searched.length === 1 && only?.kind === "or" && alternatives(only) === undefined)
    for (const item of only.items)
      conjuncts(item).forEach((part, i) => {
        rows.push({ join: i === 0 ? "OR" : "AND", not: false, terms: alternatives(part) });
      });
  else
    for (const part of searched) rows.push({ join: "AND", not: false, terms: alternatives(part) });
  for (const part of parts)
    if (part.kind === "not") rows.push({ join: "AND", not: true, terms: alternatives(part.item) });
  return rows.some((row) => row.terms === undefined) ? undefined : tidy(rows as Group[]);
}

// ---------- The person's vocabulary ----------

/** What is ticked together or sent from another page is one concept: any of it will do. */
export const conceptOf = (terms: readonly Term[]): Group[] => [{ ...EMPTY, terms }];

/** What the vocabulary knows under a name: a keyword or a preferred term, and a theme. */
export interface Lookup {
  entry(name: string): Term | undefined;
  theme(name: string): Term | undefined;
}
/** A term with what the vocabulary says of it now. A word typed by hand that is in the vocabulary is that keyword. */
export function identify(term: Term, vocabulary: Lookup): Term {
  if (fieldOf(term) !== undefined) return term;
  const known = term.kind === "theme" ? vocabulary.theme(term.name) : vocabulary.entry(term.name);
  return known === undefined
    ? term
    : { ...known, name: term.name, ...(term.off === undefined ? {} : { off: term.off }) };
}
/** A word as it was typed or pasted: a keyword or a preferred term, a theme, or the word itself. */
export const typedTerm = (text: string, vocabulary: Lookup): Term => {
  const name = text.trim().replaceAll('"', "");
  return vocabulary.entry(name) ?? vocabulary.theme(name) ?? { name, kind: "free" };
};

/** One name the field can suggest, with what it adds to the search. */
export interface Candidate {
  readonly form: string;
  readonly variants?: readonly string[];
  readonly term: Term;
}
/** How many names the field offers before the text as it was typed. */
export const SUGGESTED = 4;

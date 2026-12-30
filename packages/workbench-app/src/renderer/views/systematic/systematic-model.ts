import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Review = Methods["systematic.get"]["result"];
export type Protocol = Review["protocol"];
export type Criterion = Protocol["criteria"][number];
export type Field = Protocol["fields"][number];
export type Counts = Review["abstract"];
export type Stage = Methods["systematic.works"]["params"]["stage"];
export type Standing = WorkRow["standing"];
/** What the list shows: the works that stand somewhere, or those decided with an earlier version of the protocol. */
export type Show = Methods["systematic.works"]["params"]["show"];
export type WorkRow = Methods["systematic.works"]["result"]["rows"][number];
export type Said = NonNullable<WorkRow["person"]>;
export type Outcome = Said["outcome"];
export type Values = Methods["systematic.values"]["result"];
export type ValueRow = Values["rows"][number];
export type Cell = ValueRow["cells"][string];
export type CellShown = Cell["shown"];
export type Flow = Methods["systematic.flow"]["result"];
export type FlowPart = Methods["systematic.flow.works"]["params"]["part"];
export type FlowWork = Methods["systematic.flow.works"]["result"]["works"][number];

/** Where a work can stand, in the order the list offers them (reviews.html, Show). */
export const SHOWN: readonly Standing[] = ["todo", "conflict", "unclear", "include", "exclude"];
export const OUTCOMES: readonly Outcome[] = ["include", "exclude", "unclear"];
/** The states of a value the table can be narrowed to. */
export const CELL_FILTERS = ["proposed", "invalid", "none"] as const;

/** Works the person closed by title and abstract: those that wait and those in disagreement are not. */
export const decided = ({ total, abstract }: Pick<Review, "total" | "abstract">): number =>
  total - abstract.todo - abstract.conflict;

/** The works of the second stage: those included by title and abstract whose text can be read. */
export const readInFull = ({ todo, conflict, unclear, include, exclude }: Counts): number =>
  todo + conflict + unclear + include + exclude;

/** The agent's proposal that still waits for the person. */
export const suggestionOf = (row: WorkRow): Said | undefined =>
  row.suggested ? row.agent : undefined;

/** The reason to exclude and the words that stand for a work that is excluded: what was settled, else the person's. */
export function exclusionOf(
  row: WorkRow,
): { criterion?: string | undefined; said?: Said | undefined } | undefined {
  if (row.standing !== "exclude") return undefined;
  if (row.settled === undefined) return { criterion: row.person?.criterion, said: row.person };
  const by = [row.person, row.agent].find((one) => one?.outcome === "exclude");
  return { criterion: row.settled.criterion ?? by?.criterion, said: by };
}

/** The work the list goes to once `key` leaves it: the one after, else the first; none when it was alone. */
export function nextKey(rows: readonly { key: string }[], key: string): string | undefined {
  const at = rows.findIndex((row) => row.key === key);
  const next = rows[at + 1] ?? rows[0];
  return next === undefined || next.key === key ? undefined : next.key;
}

/** The id of a new part of the protocol: an id is never given twice, so it follows the highest. */
export function nextId(prefix: "I" | "E" | "F", ids: readonly string[]): string {
  const highest = ids
    .filter((id) => new RegExp(`^${prefix}\\d+$`).test(id))
    .reduce((most, id) => Math.max(most, Number(id.slice(1))), 0);
  return `${prefix}${highest + 1}`;
}

/** `taken`: the ids that earlier versions gave to parts that are no longer there. */
export function withCriterion(
  protocol: Protocol,
  kind: Criterion["kind"],
  text: string,
  taken: readonly string[] = [],
): Protocol {
  const words = text.trim();
  if (words === "") return protocol;
  const id = nextId(kind === "include" ? "I" : "E", [
    ...taken,
    ...protocol.criteria.map((one) => one.id),
  ]);
  // The reasons to include are read before the reasons to exclude, each kind in the order it was written.
  const criteria = [...protocol.criteria, { id, kind, text: words }];
  return {
    ...protocol,
    criteria: [
      ...criteria.filter((one) => one.kind === "include"),
      ...criteria.filter((one) => one.kind === "exclude"),
    ],
  };
}

/** A value added by its name is a text until its protocol says otherwise. */
export function withField(
  protocol: Protocol,
  name: string,
  taken: readonly string[] = [],
): Protocol {
  const words = name.trim();
  if (words === "") return protocol;
  const id = nextId("F", [...taken, ...protocol.fields.map((one) => one.id)]);
  return { ...protocol, fields: [...protocol.fields, { id, name: words, kind: "text" }] };
}

/** The protocol with a part changed, or taken out when nothing is given for it. */
export const withPart = (protocol: Protocol, id: string, change: object | undefined): Protocol => {
  const of = <T extends { readonly id: string }>(rows: readonly T[]): T[] =>
    rows.flatMap((one) =>
      one.id !== id ? [one] : change === undefined ? [] : [{ ...one, ...change }],
    );
  return { ...protocol, criteria: of(protocol.criteria), fields: of(protocol.fields) };
};

/** What was left empty is taken out, and a value keeps answers only when it is one of several. */
export const tidy = (protocol: Protocol): Protocol => ({
  ...protocol,
  criteria: protocol.criteria.filter(({ text }) => text.trim() !== ""),
  fields: protocol.fields
    .filter(({ name }) => name.trim() !== "")
    .map(({ choices, definition, ...one }) => ({
      ...one,
      ...(definition === undefined || definition.trim() === "" ? {} : { definition }),
      ...(one.kind === "choice" ? { choices: choices ?? [] } : {}),
    })),
});

export const EMPTY_PROTOCOL: Protocol = {
  question: "",
  criteria: [],
  fields: [],
  readers: "agent",
  search: { query: "", providers: [] },
};

/** The text before, inside and after the first place `quote` is written in `text`; the whole text when it is not there. */
export function marked(text: string, quote: string | undefined): readonly [string, string, string] {
  const at = quote === undefined || quote === "" ? -1 : text.indexOf(quote);
  return at < 0 || quote === undefined
    ? [text, "", ""]
    : [text.slice(0, at), quote, text.slice(at + quote.length)];
}

/** How many values of the table are in each state. */
export function cellCounts(rows: readonly ValueRow[]): Record<CellShown, number> {
  const counts: Record<CellShown, number> = {
    proposed: 0,
    confirmed: 0,
    changed: 0,
    none: 0,
    invalid: 0,
  };
  for (const row of rows) for (const cell of Object.values(row.cells)) counts[cell.shown]++;
  return counts;
}

/** The cell an arrow key goes to from `at` (row, column), or nothing at an edge of the table. */
export function movedCell(
  at: readonly [number, number],
  key: string,
  rows: number,
  columns: number,
): readonly [number, number] | undefined {
  const by = (
    { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] } as Record<
      string,
      readonly [number, number]
    >
  )[key];
  if (by === undefined) return undefined;
  const to = [at[0] + by[0], at[1] + by[1]] as const;
  return to[0] < 0 || to[0] >= rows || to[1] < 0 || to[1] >= columns ? undefined : to;
}

/** "no fatigue loading": a reason as it reads after a number. A word written in capitals keeps them. */
export const afterNumber = (text: string): string =>
  /^\p{Lu}(\p{Ll}|\s|$)/u.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;

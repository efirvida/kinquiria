// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { groupByTies } from "./note-groups.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { kindOfNote, type NoteEntry, type NoteKind } from "./note-list.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { normalForm } from "./note-tags.ts";

/** Why two notes are joined: one links to the other, both carry a keyword or a tag of the person's own, both are on one thing. */
export type TieKind = "link" | "vocabulary" | "free" | "anchor";
export const TIE_KINDS: readonly TieKind[] = ["link", "vocabulary", "free", "anchor"];

export interface NoteTie {
  readonly key: string;
  readonly kind: TieKind;
  /** A `link` goes from `a` to `b`. */
  readonly a: string;
  readonly b: string;
  /** The keywords or the tags both carry. */
  readonly shared: readonly string[];
}

/** The project's vocabulary as the graph reads it: its keywords, and its themes with the keywords each includes. */
export interface Vocabulary {
  readonly keywords: readonly { readonly label: string }[];
  readonly themes: readonly { readonly label: string; readonly includes?: readonly string[] }[];
}

const wordsOf = ({ keywords, themes }: Vocabulary): Set<string> =>
  new Set([...keywords, ...themes].map(({ label }) => normalForm(label)));

/** The one thing a note is on, when it is on one: a source, a notebook or a file, a web page. */
const anchorOf = ({ place }: NoteEntry): string | undefined => {
  if (place === undefined) return undefined;
  if (place.ref !== undefined) return `ref ${place.ref}`;
  if (place.file !== undefined) return `file ${place.file}`;
  return place.url === undefined ? undefined : `url ${place.url}`;
};

/** Every tie between two notes, each with its reason. Notes are compared pair by pair, in the order given. */
export function tiesOf(notes: readonly NoteEntry[], vocabulary: Vocabulary): NoteTie[] {
  const known = wordsOf(vocabulary);
  const own = new Set(notes.map(({ path }) => path));
  const ties: NoteTie[] = [];
  const add = (kind: TieKind, a: string, b: string, shared: readonly string[] = []) =>
    ties.push({ key: `${kind} ${a} ${b}`, kind, a, b, shared });
  for (const { path, links } of notes)
    for (const to of links) if (to !== path && own.has(to)) add("link", path, to);
  const forms = notes.map(({ tags }) => new Map(tags.map((tag) => [normalForm(tag), tag])));
  notes.forEach((a, i) => {
    notes.slice(i + 1).forEach((b, offset) => {
      const theirs = forms[i + 1 + offset];
      const shared = [...(forms[i] ?? [])].filter(([form]) => theirs?.has(form));
      for (const kind of ["vocabulary", "free"] as const) {
        const words = shared.filter(([form]) => known.has(form) === (kind === "vocabulary"));
        if (words.length > 0)
          add(
            kind,
            a.path,
            b.path,
            words.map(([, label]) => label),
          );
      }
      const place = anchorOf(a);
      if (place !== undefined && place === anchorOf(b)) add("anchor", a.path, b.path);
    });
  });
  return ties;
}

export type GroupBy = "connections" | "keyword" | "theme" | "tag" | "belongs";

/** What a group is, without its words: the view says them in the person's language. */
export type GroupName =
  | { readonly kind: "number"; readonly number: number }
  /** Several notes that nothing joins. */
  | { readonly kind: "alone" }
  | { readonly kind: "label"; readonly label: string }
  | { readonly kind: "belongs"; readonly to: NoteKind }
  | { readonly kind: "none"; readonly by: "keyword" | "theme" | "tag" };

export interface NoteGroups {
  readonly names: readonly GroupName[];
  readonly groupOf: ReadonlyMap<string, number>;
}

/** The resolutions of "Smaller groups", 1 to 5; the middle one is the method's own. */
const RESOLUTIONS = [0.4, 0.7, 1, 1.5, 2.2] as const;
export const DETAIL = { min: 1, max: RESOLUTIONS.length, start: 3 } as const;

/** Groups by a name each note is given; the largest first. */
function named(
  notes: readonly NoteEntry[],
  nameOf: (note: NoteEntry) => { readonly key: string; readonly name: GroupName },
): NoteGroups {
  const found = new Map<string, { name: GroupName; paths: string[] }>();
  for (const note of notes) {
    const { key, name } = nameOf(note);
    const held = found.get(key) ?? { name, paths: [] };
    held.paths.push(note.path);
    found.set(key, held);
  }
  // A group of what has no name is last.
  const last = ({ name }: { name: GroupName }) => Number(name.kind === "none");
  const groups = [...found.values()].sort(
    (a, b) => last(a) - last(b) || b.paths.length - a.paths.length,
  );
  return {
    names: groups.map(({ name }) => name),
    groupOf: new Map(groups.flatMap(({ paths }, i) => paths.map((path) => [path, i] as const))),
  };
}

export function groupNotes(
  notes: readonly NoteEntry[],
  ties: readonly NoteTie[],
  vocabulary: Vocabulary,
  by: GroupBy,
  detail: number = DETAIL.start,
): NoteGroups {
  if (by === "belongs")
    return named(notes, (note) => {
      const to = kindOfNote(note);
      return { key: to, name: { kind: "belongs", to } };
    });
  if (by === "connections") {
    const tied = new Set(ties.flatMap(({ a, b }) => [a, b]));
    const joined = notes.filter(({ path }) => tied.has(path)).map(({ path }) => path);
    const alone = notes.filter(({ path }) => !tied.has(path));
    const groups = groupByTies(
      joined,
      ties.map(({ a, b }) => ({ a, b, weight: 1 })),
      RESOLUTIONS[detail - 1] ?? 1,
    );
    const count = new Set(groups.values()).size;
    return {
      names: [
        ...Array.from({ length: count }, (_, i) => ({ kind: "number", number: i + 1 }) as const),
        ...(alone.length === 0
          ? []
          : [
              alone.length === 1
                ? ({ kind: "number", number: count + 1 } as const)
                : ({ kind: "alone" } as const),
            ]),
      ],
      groupOf: new Map([...groups, ...alone.map(({ path }) => [path, count] as const)]),
    };
  }
  const known = wordsOf(vocabulary);
  const counts = new Map<string, number>();
  for (const { tags } of notes)
    for (const tag of new Set(tags.map(normalForm))) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  /** Of the words a note could be grouped under, the one most notes carry, so that groups are few. */
  const most = (labels: readonly string[]) =>
    [...labels].sort(
      (a, b) =>
        (counts.get(normalForm(b)) ?? 0) - (counts.get(normalForm(a)) ?? 0) || a.localeCompare(b),
    )[0];
  const themes = vocabulary.themes.map(({ label, includes = [] }) => ({
    label,
    words: new Set([label, ...includes].map(normalForm)),
  }));
  return named(notes, (note) => {
    const label =
      by === "theme"
        ? themes
            .map((theme) => ({
              label: theme.label,
              hits: note.tags.filter((tag) => theme.words.has(normalForm(tag))).length,
            }))
            .filter(({ hits }) => hits > 0)
            .sort((a, b) => b.hits - a.hits || a.label.localeCompare(b.label))[0]?.label
        : most(note.tags.filter((tag) => known.has(normalForm(tag)) === (by === "keyword")));
    return label === undefined
      ? { key: "", name: { kind: "none", by } }
      : { key: normalForm(label), name: { kind: "label", label } };
  });
}

/** How many notes each note is joined to. */
export function tieCounts(ties: readonly NoteTie[]): Map<string, number> {
  const near = new Map<string, Set<string>>();
  for (const { a, b } of ties)
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const)
      near.set(from, (near.get(from) ?? new Set()).add(to));
  return new Map([...near].map(([path, others]) => [path, others.size]));
}

/** Why a note is joined to others, one line for each tie: a link has a direction, the rest have none. */
export interface Reason {
  readonly key: string;
  readonly kind: TieKind | "linked-from";
  readonly other: string;
  readonly shared: readonly string[];
}
export const reasonsOf = (path: string, ties: readonly NoteTie[]): Reason[] =>
  ties
    .filter(({ a, b }) => a === path || b === path)
    .map(({ key, kind, a, b, shared }) => ({
      key,
      kind: kind === "link" && b === path ? "linked-from" : kind,
      other: a === path ? b : a,
      shared,
    }));

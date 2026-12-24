import type { Methods } from "@kinquiria/workbench-server/protocol";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { normalForm } from "./note-tags.ts";

export type NoteEntry = Methods["notes.list"]["result"]["notes"][number];

/** What a note belongs to. A note on a claim is not a kind yet: nothing makes one (ADR-0063). */
export type NoteKind = "free" | "source" | "cell" | "file" | "link";

export const kindOfNote = ({ origin, place }: Pick<NoteEntry, "origin" | "place">): NoteKind =>
  origin !== "free"
    ? origin
    : place?.url !== undefined
      ? "link"
      : place?.file !== undefined
        ? "file"
        : "free";

export type SortKey = "title" | "used" | "when";
export type Period = "any" | "today" | "week" | "month";

export interface NoteFilter {
  readonly text: string;
  readonly tags: ReadonlySet<string>;
  readonly kind: "" | NoteKind;
  readonly by: "" | NoteEntry["by"];
  readonly when: Period;
}
export const NO_FILTER: NoteFilter = { text: "", tags: new Set(), kind: "", by: "", when: "any" };

/** How many of the panel's filters are on; the search box is not one of them. */
export const filtersOn = ({ tags, kind, by, when }: NoteFilter): number =>
  tags.size + Number(kind !== "") + Number(by !== "") + Number(when !== "any");

/** Since when a note counts as updated in the period: midnight today, this Monday, the first of this month. */
export function startOf(period: Period, now: Date): number {
  if (period === "any") return Number.NEGATIVE_INFINITY;
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "week") day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  if (period === "month") day.setDate(1);
  return day.getTime();
}

const byTitle = (a: NoteEntry, b: NoteEntry) => a.title.localeCompare(b.title);
const ORDER: Record<SortKey, (a: NoteEntry, b: NoteEntry) => number> = {
  title: byTitle,
  used: (a, b) => b.uses - a.uses || byTitle(a, b),
  when: (a, b) => Date.parse(b.updated) - Date.parse(a.updated) || byTitle(a, b),
};

/** The notes that hold the words searched and pass every filter, in the order asked. */
export function shownNotes(
  notes: readonly NoteEntry[],
  filter: NoteFilter,
  sort: SortKey,
  now = new Date(),
): NoteEntry[] {
  const words = normalForm(filter.text);
  const since = startOf(filter.when, now);
  const wanted = [...filter.tags].map(normalForm);
  return notes
    .filter((note) => {
      if (filter.kind !== "" && kindOfNote(note) !== filter.kind) return false;
      if (filter.by !== "" && note.by !== filter.by) return false;
      if (Date.parse(note.updated) < since) return false;
      const own = note.tags.map(normalForm);
      if (!wanted.every((tag) => own.includes(tag))) return false;
      return (
        words === "" ||
        normalForm([note.title, note.text, note.place?.label ?? "", ...note.tags].join(" ")).includes(
          words,
        )
      );
    })
    .sort(ORDER[sort]);
}

/** Every tag of the notes with how many carry it, most used first. Tags that differ only in form are one. */
export function tagCounts(
  notes: readonly NoteEntry[],
): readonly { readonly label: string; readonly count: number }[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const { tags } of notes)
    for (const label of tags) {
      const held = counts.get(normalForm(label));
      if (held === undefined) counts.set(normalForm(label), { label, count: 1 });
      else held.count += 1;
    }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

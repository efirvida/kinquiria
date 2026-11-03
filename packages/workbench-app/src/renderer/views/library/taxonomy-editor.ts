import { normalizeKeyword } from "@kinquiria/library/keywords";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { KeywordPickerItem } from "./KeywordPicker";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { nameOfPerson, type ThemeView } from "./taxonomy.ts";

export type AssignmentRow = Methods["taxonomy.theme.assignments"]["result"]["assignments"][number];
export type ReservedRoute = "none" | "other" | "unclear";
export const RESERVED_ROUTES: readonly ReservedRoute[] = ["none", "other", "unclear"];

const CONCEPT_ID = /^c-\d+$/;

/**
 * One entry per line: trimmed, empties dropped, repeats dropped. The assigner compares an entry with a concept id or
 * a keyword normal form, so a line that is not a concept id is stored as its normal form ("Spectrum Loading" is
 * "spectrum loading"); a line with no letters or digits is kept as typed.
 */
export function parseEntries(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const typed = line.trim();
    if (typed === "") continue;
    const entry = CONCEPT_ID.test(typed) ? typed : normalizeKeyword(typed) || typed;
    if (seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
  }
  return out;
}

export const entriesText = (entries: readonly string[]) => entries.join("\n");

/** The themes that may be a parent of `id`: not a reserved route, not the theme itself nor anything below it. */
export function parentChoices(themes: readonly ThemeView[], id: string | undefined): ThemeView[] {
  const below = new Set<string>();
  if (id !== undefined) {
    below.add(id);
    for (let grew = true; grew; ) {
      grew = false;
      for (const theme of themes)
        if (theme.parentId !== undefined && below.has(theme.parentId) && !below.has(theme.id)) {
          below.add(theme.id);
          grew = true;
        }
    }
  }
  return themes.filter((theme) => !theme.reserved && !below.has(theme.id));
}

/** The theme editor's draft: Includes and Excludes are the entries the picker chose (keyword forms or concept ids). */
export interface EditorDraft {
  readonly label: string;
  readonly parentId: string | undefined;
  readonly definition: string;
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
}

/** The first thing wrong with a draft, in words; nothing when it can be saved. */
export function validateDraft(
  draft: EditorDraft,
  themes: readonly ThemeView[],
  id: string | undefined,
): string | undefined {
  const label = draft.label.trim();
  if (label === "") return "A theme needs a name.";
  if (draft.definition.trim() === "") return "A theme needs a definition.";
  if (draft.parentId !== undefined) {
    const parent = themes.find((theme) => theme.id === draft.parentId);
    if (parent === undefined || parent.reserved)
      return "The parent must be one of the themes, not a reserved route.";
    if (id !== undefined && !parentChoices(themes, id).some((t) => t.id === draft.parentId))
      return "A theme cannot sit under itself or under one of its own sub-themes.";
  }
  const key = (text: string) => text.trim().toLowerCase();
  const twin = themes.find(
    (theme) =>
      !theme.reserved &&
      theme.id !== id &&
      theme.parentId === draft.parentId &&
      key(theme.label) === key(label),
  );
  if (twin !== undefined) return `There is already a theme named “${twin.label}” at this level.`;
  return undefined;
}

/** The params of taxonomy.theme.save for a draft. */
export function saveParams(
  draft: EditorDraft,
  id: string | undefined,
): Methods["taxonomy.theme.save"]["params"] {
  return {
    theme: {
      label: draft.label.trim(),
      definition: draft.definition.trim(),
      includes: [...new Set(draft.includes)],
      excludes: [...new Set(draft.excludes)],
      ...(id === undefined ? {} : { id }),
      ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
    },
  };
}

/** "Okonkwo 2019" from the first author's surname and the year; what is not recorded is left out. */
export function authorYear(
  firstAuthor: string | undefined,
  year: number | string | undefined,
): string {
  const surname = firstAuthor?.trim().split(/\s+/).at(-1) ?? "";
  const when = year === undefined ? "" : `${year}`;
  return [surname, when].filter((part) => part !== "").join(" ");
}

/** The picker's items for a library's keywords: a preferred term is one item (its concept id, marked a term). */
export function pickerItems(
  groups: readonly {
    readonly normalForm: string;
    readonly label: string;
    readonly sourceCount: number;
    readonly concept?: { readonly id: string };
  }[],
): KeywordPickerItem[] {
  return groups.map((group): KeywordPickerItem => {
    const concept = group.concept;
    return concept === undefined
      ? { form: group.normalForm, label: group.label, count: group.sourceCount }
      : { form: concept.id, label: group.label, count: group.sourceCount, term: true };
  });
}

export interface RowView {
  readonly tag: "tag" | "tag tag-solid";
  readonly icon: "sparkle" | "user";
  readonly label: "Proposed" | "Confirmed";
  readonly tagTitle: string;
  readonly meta: string;
  readonly confirmTitle: string | undefined;
}

/** How a source row of a theme reads: the tag, the line under the title and the title of Confirm (none when confirmed). */
export function rowView(row: AssignmentRow): RowView {
  const who = authorYear(row.firstAuthor, row.year);
  const lead = who === "" ? "" : `${who} · `;
  if (row.state === "confirmed")
    return {
      tag: "tag tag-solid",
      icon: "user",
      label: "Confirmed",
      tagTitle: "Confirmed by a person",
      meta: `${lead}confirmed by ${nameOfPerson(row.by)}`,
      confirmTitle: undefined,
    };
  return {
    tag: "tag",
    icon: "sparkle",
    label: "Proposed",
    tagTitle: "Proposed by a rule, not yet confirmed by a person",
    meta: `${lead}proposed by ${row.origin}`,
    confirmTitle: "Confirm this source in the theme. Only a person can confirm.",
  };
}

/** Where Override can move a source: every theme but its own, then the reserved routes. */
export function moveChoices(
  themes: readonly ThemeView[],
  from: string,
): { value: string; label: string }[] {
  return [
    ...themes
      .filter((theme) => !theme.reserved && theme.id !== from)
      .map((theme) => ({ value: theme.id, label: theme.label })),
    ...RESERVED_ROUTES.map((route) => ({ value: route, label: route })),
  ];
}

const ORDER: Record<AssignmentRow["state"], number> = {
  proposed: 0,
  confirmed: 1,
};
/** What waits for a person first: proposed, then confirmed; the server's order within each. */
export const byState = (rows: readonly AssignmentRow[]): AssignmentRow[] =>
  rows
    .map((row, at) => ({ row, at }))
    .sort((a, b) => ORDER[a.row.state] - ORDER[b.row.state] || a.at - b.at)
    .map(({ row }) => row);

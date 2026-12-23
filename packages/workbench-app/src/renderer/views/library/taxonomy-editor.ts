import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { KeywordPickerItem } from "./KeywordPicker";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { nameOfPerson, type ThemeView } from "./taxonomy.ts";

export type AssignmentRow = Methods["taxonomy.theme.assignments"]["result"]["assignments"][number];
export type ReservedRoute = "none" | "other" | "unclear";
export const RESERVED_ROUTES: readonly ReservedRoute[] = ["none", "other", "unclear"];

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
  if (label === "") return i18n._(msg`A theme needs a name.`);
  if (draft.definition.trim() === "") return i18n._(msg`A theme needs a definition.`);
  if (draft.parentId !== undefined) {
    const parent = themes.find((theme) => theme.id === draft.parentId);
    if (parent === undefined || parent.reserved)
      return i18n._(msg`The parent must be one of the themes.`);
    if (id !== undefined && !parentChoices(themes, id).some((t) => t.id === draft.parentId))
      return i18n._(msg`A theme cannot sit under itself or under one of the themes below it.`);
  }
  const key = (text: string) => text.trim().toLowerCase();
  const twin = themes.find(
    (theme) =>
      !theme.reserved &&
      theme.id !== id &&
      theme.parentId === draft.parentId &&
      key(theme.label) === key(label),
  );
  if (twin !== undefined)
    return i18n._(msg`There is already a theme named “${{ name: twin.label }}” at this level.`);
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

/** The line under a reference of a theme: its citation, and why it is there. */
export function whyHere(row: AssignmentRow): string {
  const why =
    row.origin === "person"
      ? i18n._(msg`confirmed by ${{ who: nameOfPerson(row.by) }}`)
      : row.matches !== undefined
        ? i18n._(msg`has “${{ keyword: row.matches }}”`)
        : row.origin === "agent"
          ? i18n._(msg`suggested by the agent`)
          : i18n._(msg`had one of its keywords`);
  return [authorYear(row.firstAuthor, row.year), why].filter((part) => part !== "").join(" · ");
}

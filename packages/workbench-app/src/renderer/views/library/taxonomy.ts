import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { EditorDraft } from "./taxonomy-editor";

export type TaxonomyView = Methods["taxonomy.get"]["result"];
export type ThemeView = TaxonomyView["themes"][number];
/** One line of the taxonomy's log, newest first (`taxonomy.get` `history`). */
export type Change = TaxonomyView["history"][number];
/** One keyword or preferred term of a theme's Includes or Excludes, resolved by the server. */
export type IncludeForm = ThemeView["includeForms"][number];
/** A theme the agent proposed (`taxonomy.themes.list`). */
export type ThemeProposalView = Methods["taxonomy.themes.list"]["result"]["proposals"][number];

export interface TreeRow {
  readonly theme: ThemeView;
  readonly depth: number;
  /** Has children: drawn as a folder with a twisty. */
  readonly parent: boolean;
}

/** A tree row with whether a folded theme above it hides it. */
export interface TreeRowState extends TreeRow {
  readonly hidden: boolean;
}

/** The themes of the person depth first, a parent before its children; the reserved routes are kept apart. */
export function treeRows(themes: readonly ThemeView[]): { rows: TreeRow[]; reserved: ThemeView[] } {
  const own = themes.filter((theme) => !theme.reserved);
  const rows: TreeRow[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    for (const theme of own.filter((t) => t.parentId === parentId)) {
      rows.push({ theme, depth, parent: own.some((t) => t.parentId === theme.id) });
      walk(theme.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return { rows, reserved: themes.filter((theme) => theme.reserved) };
}

/** Folding a theme hides every row below it, and only those; a row under a folded theme stays folded with it. */
export function foldRows(rows: readonly TreeRow[], folded: ReadonlySet<string>): TreeRowState[] {
  let under: number | undefined;
  return rows.map((row) => {
    if (under !== undefined && row.depth <= under) under = undefined;
    const hidden = under !== undefined;
    if (!hidden && folded.has(row.theme.id)) under = row.depth;
    return { ...row, hidden };
  });
}

/** From the top parent down to the theme; empty when the theme is not there. */
export function pathOf(themes: readonly ThemeView[], id: string): ThemeView[] {
  const path: ThemeView[] = [];
  for (let at = themes.find((t) => t.id === id); at !== undefined && path.length < 10; ) {
    path.unshift(at);
    const parentId = at.parentId;
    at = parentId === undefined ? undefined : themes.find((t) => t.id === parentId);
  }
  return path;
}

/**
 * The entries of one side (Includes or Excludes) as the server resolved them, in the theme's own order. An entry the
 * server did not resolve is a keyword with no source counted yet.
 */
export function formsOf(theme: ThemeView, side: "includes" | "excludes"): IncludeForm[] {
  const resolved = side === "includes" ? theme.includeForms : theme.excludeForms;
  const raw = side === "includes" ? theme.includes : theme.excludes;
  return raw.map(
    (entry) =>
      resolved.find((form) => form.entry === entry) ?? {
        entry,
        kind: "keyword",
        label: entry,
        sources: 0,
      },
  );
}

/** The recorded approver without its kind prefix. */
export const nameOfPerson = (by: string) =>
  by.startsWith("human:") ? by.slice("human:".length) : by;
export const dayOf = (ts: string) => ts.slice(0, 10);

/** A keyword's label where the taxonomy knows it, else the entry itself. */
function labelOfEntry(themes: readonly ThemeView[], entry: string): string {
  for (const theme of themes)
    for (const form of [...theme.includeForms, ...theme.excludeForms])
      if (form.entry === entry) return form.label;
  return entry;
}

const list = (words: readonly string[]) => new Intl.ListFormat(i18n.locale).format([...words]);

function themeLabel(themes: readonly ThemeView[], id: string): string {
  return themes.find((theme) => theme.id === id)?.label ?? id;
}

/** What a list of keywords gained and lost, in words. */
function listChange(
  side: "includes" | "excludes",
  before: readonly string[],
  after: readonly string[],
  themes: readonly ThemeView[],
): string[] {
  const named = (entries: readonly string[], others: readonly string[]) =>
    list(
      entries
        .filter((entry) => !others.includes(entry))
        .map((entry) => labelOfEntry(themes, entry)),
    );
  const gained = named(after, before);
  const lost = named(before, after);
  const includes = side === "includes";
  return [
    ...(gained === ""
      ? []
      : [includes ? i18n._(msg`includes ${{ gained }}`) : i18n._(msg`excludes ${{ gained }}`)]),
    ...(lost === ""
      ? []
      : [
          includes
            ? i18n._(msg`no longer includes ${{ lost }}`)
            : i18n._(msg`no longer excludes ${{ lost }}`),
        ]),
  ];
}

/** One line of the history: the theme it is about, and what happened to it, in words. */
export function historyLine(
  change: Change,
  themes: readonly ThemeView[],
): { readonly theme: string; readonly what: string } {
  const { before, after, title } = change;
  const theme = after?.label ?? before?.label ?? themeLabel(themes, change.themeId);
  const count = change.count ?? 1;
  const many = () =>
    title ?? i18n._(plural({ count }, { one: "# reference", other: "# references" }));
  const what = (): string => {
    switch (change.kind) {
      case "taxonomy.assign.added":
        return i18n._(msg`${{ added: many() }} added by hand`);
      case "taxonomy.assign.confirmed":
        return i18n._(msg`${{ confirmed: many() }} confirmed`);
      case "taxonomy.assign.moved": {
        const moved = many();
        return change.fromThemeId === undefined
          ? i18n._(msg`${{ moved }} moved here`)
          : i18n._(
              msg`${{ moved }} moved here from ${{ from: themeLabel(themes, change.fromThemeId) }}`,
            );
      }
      case "taxonomy.theme.deleted":
        return i18n._(msg`deleted`);
      case "taxonomy.theme.moved":
        return /down/i.test(change.what) ? i18n._(msg`moved down`) : i18n._(msg`moved up`);
      case "taxonomy.theme.saved": {
        if (after === undefined) return change.what;
        if (before === undefined)
          return after.parentId === undefined
            ? i18n._(msg`added`)
            : i18n._(msg`added under ${{ parent: themeLabel(themes, after.parentId) }}`);
        const details = [
          ...(before.label === after.label
            ? []
            : [i18n._(msg`renamed from ${{ old: before.label }}`)]),
          ...(before.parentId === after.parentId
            ? []
            : [
                after.parentId === undefined
                  ? i18n._(msg`moved to the top level`)
                  : i18n._(msg`moved under ${{ parent: themeLabel(themes, after.parentId) }}`),
              ]),
          ...(before.definition === after.definition ? [] : [i18n._(msg`definition changed`)]),
          ...listChange("includes", before.includes, after.includes, themes),
          ...listChange("excludes", before.excludes, after.excludes, themes),
        ];
        return details.length === 0 ? i18n._(msg`edited`) : list(details);
      }
    }
  };
  return { theme, what: what() };
}

/**
 * A proposal's keywords as the editor picks them: a keyword that is a variant of a preferred term is the term (its
 * concept id), once; a form nothing knows stays as it is.
 */
export function pickerEntries(
  forms: readonly string[],
  groups: readonly {
    readonly normalForm: string;
    readonly forms?: readonly string[];
    readonly concept?: { readonly id: string };
  }[],
): string[] {
  const entries = forms.map((form) => {
    const group = groups.find((g) => g.normalForm === form || (g.forms ?? []).includes(form));
    return group?.concept?.id ?? form;
  });
  return [...new Set(entries)];
}

/** The theme editor's draft from an agent's proposal. */
export function proposalDraft(
  proposal: ThemeProposalView,
  groups: Parameters<typeof pickerEntries>[1],
): EditorDraft {
  return {
    label: proposal.name,
    parentId: proposal.parentThemeId,
    definition: proposal.definition,
    includes: pickerEntries(proposal.includes, groups),
    excludes: pickerEntries(proposal.excludes ?? [], groups),
  };
}

export type AskOutcome =
  | { readonly state: "started"; readonly taskId: string }
  | { readonly state: "unavailable"; readonly reason: string }
  | { readonly state: "failed"; readonly reason: string };

const connect = () => i18n._(msg`Connect a model in Settings › Models.`);

const codeOf = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

/** The server's message without its code prefix ("agent_unavailable: ..."). */
const wordsOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^[a-z_]+: /, "");

/** Asks the agent for theme proposals; the outcome says what to show, in words. */
export async function askThemes(
  ask: (params: {
    readonly libraryId?: string;
    readonly withoutTheme?: boolean;
  }) => Promise<{ readonly taskId: string }>,
  params: Parameters<typeof ask>[0],
): Promise<AskOutcome> {
  try {
    const started = await ask(params);
    return { state: "started", taskId: started.taskId };
  } catch (error) {
    if (codeOf(error) === "agent_unavailable")
      return {
        state: "unavailable",
        reason: `${wordsOf(error).replace(/\.?$/, ".")} ${connect()}`,
      };
    return { state: "failed", reason: wordsOf(error) };
  }
}

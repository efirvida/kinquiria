import { useLingui } from "@lingui/react/macro";
import { useMemo } from "react";
import { useRequest } from "../../bridge/bridge";
import type { MenuItem } from "../../ui/ContextMenu";
import { Icon, type IconName } from "../../ui/Icon";
import { MenuButton } from "../../ui/MenuButton";
import { inProject } from "./project-selection";
import { isReadOnly, type Location, nameOf } from "./types";

/** Where the vocabulary shown comes from (ADR-0038): this project, one library, or all of them. */
export type VocabularyScope =
  | { readonly kind: "project" }
  | { readonly kind: "library"; readonly id: string }
  | { readonly kind: "all" };

/** The library a scope reads: null for every library. */
export const scopeLibrary = (scope: VocabularyScope): string | null =>
  scope.kind === "library" ? scope.id : null;

const same = (a: VocabularyScope, b: VocabularyScope) =>
  a.kind === b.kind && scopeLibrary(a) === scopeLibrary(b);

/**
 * The keywords each choice holds, each term counted once with its variants. What is on screen is counted by the page
 * itself (`shown`); the others come from the origins of the keywords, which name their library.
 */
function useCounts(path: readonly Location[]) {
  const origins = useRequest("keywords.provenance", {});
  return useMemo(() => {
    const rows = origins.data?.keywords;
    if (rows === undefined) return undefined;
    const counts = new Map(path.map((location) => [location.id, new Set<string>()]));
    const all = new Set<string>();
    const project = new Set<string>();
    for (const row of rows) {
      if (row.libraryId !== undefined) counts.get(row.libraryId)?.add(row.normalForm);
      all.add(row.normalForm);
      if (row.inProject !== undefined && inProject(row.inProject)) project.add(row.normalForm);
    }
    return { of: (id: string) => counts.get(id)?.size, all: all.size, project: project.size };
  }, [origins.data, path]);
}

/** One menu button for every vocabulary page (keyword-scope.js). `project: false`: the page has no view of a project. */
export function VocabularyScopeMenu({
  path,
  value,
  onChange,
  project = true,
  shown,
}: {
  path: readonly Location[];
  value: VocabularyScope;
  onChange(scope: VocabularyScope): void;
  project?: boolean;
  /** How many the page counts in the chosen scope. */
  shown?: number | undefined;
}) {
  const { t, i18n } = useLingui();
  const counts = useCounts(path);
  const number = (count: number | undefined) =>
    count === undefined ? {} : { hint: count.toLocaleString(i18n.locale) };
  const libraries: readonly (MenuItem & { scope: VocabularyScope })[] = path.map((location) => ({
    label: nameOf(location),
    icon: isReadOnly(location) ? "lock" : "library",
    scope: { kind: "library", id: location.id },
    ...(isReadOnly(location) ? { meta: t`Read-only` } : {}),
    ...number(project ? counts?.of(location.id) : undefined),
  }));
  const rows: readonly (MenuItem & { scope: VocabularyScope })[] = [
    ...(project
      ? [
          {
            label: t`This project`,
            icon: "pin" as const,
            scope: { kind: "project" } as const,
            ...number(counts?.project),
          },
        ]
      : []),
    ...libraries,
    // The themes of two libraries are never merged (ADR-0038 decision 2), and one library is already "all".
    ...(project && path.length > 1
      ? [
          {
            label: t`All libraries`,
            icon: "library" as const,
            scope: { kind: "all" } as const,
            ...number(counts?.all),
          },
        ]
      : []),
  ];
  const on = rows.find((row) => same(row.scope, value)) ?? rows.at(-1);
  return (
    <MenuButton
      id="kt-scope-button"
      className="btn btn-sm"
      label={on?.label ?? ""}
      menuLabel={t`Show from`}
      items={rows.map(({ scope, ...row }) => ({
        ...row,
        ...(row.label === on?.label ? number(shown) : {}),
        mark: "radio" as const,
        on: row.label === on?.label,
        run: () => onChange(scope),
      }))}
    >
      <Icon name={(on?.icon ?? "library") as IconName} />
      {on?.label}
      <Icon name="chevron-down" size="sm" />
    </MenuButton>
  );
}

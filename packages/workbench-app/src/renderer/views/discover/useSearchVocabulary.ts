import { useMemo } from "react";
import { usePerLibrary } from "../../bridge/usePerLibrary";
import type { BuildTerm } from "../../route";
import { buildTermOf, refText } from "../library/KeywordDetails";
import { rowOfEntry } from "../library/keyword-group-list";
import { inProject, type ProjectRef, themeRef } from "../library/project-selection";
import { themeBuildTerm } from "../library/theme-parts";
import type { ThemeView } from "../library/theme-tree";
import type { Location } from "../library/types";
import type { Vocabulary } from "../library/useVocabulary";
import type { Candidate, Lookup, Term } from "./query";
import type { VocabularyTheme, VocabularyWord } from "./vocabulary-tree";

const termOf = (
  { name, kind, labels, members }: BuildTerm,
  refs: readonly (ProjectRef | undefined)[] = [],
): Term => ({
  name,
  kind,
  cites: refs.flatMap((ref) => (ref === undefined ? [] : [refText(ref)])),
  ...(labels === undefined ? {} : { labels }),
  ...(members === undefined ? {} : { members }),
});

/** The person's vocabulary as a search uses it: what each name means, what the field suggests, and the tree beside it. */
export function useSearchVocabulary(
  path: readonly Location[],
  everything: Vocabulary,
  active: boolean,
) {
  const taxonomies = usePerLibrary("taxonomy.get", path, active);
  const authors = usePerLibrary("library.bibliometrics", path, active);
  const { rows, projectRows, projectItems } = everything;
  const words = useMemo(() => {
    const inUse = new Set(projectRows.map(({ id }) => id));
    return rows.map(
      (row): VocabularyWord => ({
        id: row.id,
        term: termOf(buildTermOf(row), projectItems.get(row.id)?.refs),
        inProject: inUse.has(row.id),
      }),
    );
  }, [rows, projectRows, projectItems]);
  const themes = useMemo(() => {
    const byId = new Map(words.map((word) => [word.id, word]));
    // Each library's themes by themselves (ADR-0038 decision 2), in the order of the project.
    const views = path.flatMap(({ id }) => taxonomies.read.get(id) ?? []);
    return views.flatMap(({ themes: all, libraryId }) => {
      const own = all.filter((theme) => !theme.reserved);
      const of = (theme: ThemeView): VocabularyTheme => ({
        id: `${libraryId}:${theme.id}`,
        term: termOf(themeBuildTerm(theme, own, everything), [themeRef(libraryId, theme.id)]),
        inProject: theme.inProject !== undefined && inProject(theme.inProject),
        words: theme.includeForms.map(
          ({ entry, label }) =>
            byId.get(rowOfEntry(rows, entry)?.id ?? "") ?? {
              id: entry,
              term: { name: label, kind: "keyword" },
              inProject: false,
            },
        ),
        below: own.filter((child) => child.parentId === theme.id).map(of),
      });
      return own.filter((theme) => theme.parentId === undefined).map(of);
    });
  }, [path, taxonomies.read, words, rows, everything]);
  const lookup = useMemo((): Lookup => {
    const entries = new Map(words.map(({ term }) => [term.name.toLowerCase(), term]));
    const named = new Map<string, Term>();
    const walk = (theme: VocabularyTheme) => {
      const key = theme.term.name.toLowerCase();
      if (!named.has(key)) named.set(key, theme.term);
      theme.below.forEach(walk);
    };
    themes.forEach(walk);
    return {
      entry: (name) => entries.get(name.toLowerCase()),
      theme: (name) => named.get(name.toLowerCase()),
    };
  }, [words, themes]);
  const candidates = useMemo(() => {
    const list: Candidate[] = [];
    const walk = (theme: VocabularyTheme) => {
      list.push({ form: theme.term.name, term: theme.term });
      theme.below.forEach(walk);
    };
    themes.forEach(walk);
    for (const { term } of words)
      list.push({
        form: term.name,
        term,
        ...(term.labels === undefined ? {} : { variants: term.labels }),
      });
    const names = [...authors.read.values()].flatMap(({ byAuthor }) =>
      byAuthor.rows.map(({ label, key }) => label ?? key),
    );
    for (const name of new Set(names)) list.push({ form: name, term: { name, kind: "author" } });
    return list;
  }, [words, themes, authors.read]);
  return {
    loading: everything.loading,
    /** What could not be read: the search can still be written by hand. */
    errors: [
      everything.error,
      everything.conceptsError,
      ...taxonomies.errors.values(),
      ...authors.errors.values(),
    ].filter((error) => error !== undefined),
    words,
    themes,
    lookup,
    candidates,
  };
}
export type SearchVocabulary = ReturnType<typeof useSearchVocabulary>;

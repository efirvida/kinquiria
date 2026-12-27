import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { go, type Route, themeTarget } from "../../route";
import { Icon } from "../../ui/Icon";
import { Keywords, KeywordsDetails, useKeywordList } from "./Keywords";
import type { KeywordListRow } from "./keyword-group-list";
import type { AgentContext } from "./LibraryAgent";
import { LibraryDock, type LibraryDockTab } from "./LibraryDock";
import { ReviewQueueDetails, ReviewQueueMain, useDecisions, useWordToKeep } from "./ReviewQueue";
import { titleOf } from "./review-queue";
import { TaxonomyDetails, TaxonomyMain, useTaxonomy } from "./Taxonomy";
import { ThemePage } from "./ThemePage";
import type { ThemeView } from "./theme-tree";
import type { Location } from "./types";
import type { ReviewQueue } from "./useReviewQueue";
import { useVocabulary, type Vocabulary } from "./useVocabulary";
import { useVocabularyMap, VocabularyMapMain } from "./VocabularyMap";
import { VocabularyMapDetails } from "./VocabularyMapPanels";
import {
  migrationPending,
  useVocabularyMigration,
  VocabularyMigrationBanner,
} from "./VocabularyMigration";
import { scopeLibrary, type VocabularyScope, VocabularyScopeMenu } from "./VocabularyScope";
import { SayLine, SpeechProvider } from "./vocabulary-ui";

export const VOCABULARY_ROUTES = [
  "keywords",
  "review-queue",
  "taxonomy",
  "theme",
  "vocabulary-map",
] as const;
export type VocabularyRoute = (typeof VOCABULARY_ROUTES)[number];
export const isVocabularyRoute = (route: Route): route is VocabularyRoute =>
  (VOCABULARY_ROUTES as readonly string[]).includes(route);

interface PagesProps {
  route: VocabularyRoute;
  path: readonly Location[];
  /** The library open in the side panel; null for every library. */
  libraryId: string | null;
  /** Every library of the project, as the side panel counts them. */
  everything: Vocabulary;
  queue: ReviewQueue;
  /** Why the libraries could not be read. */
  failure: string | undefined;
  onFullTexts(): void;
}

/**
 * Keywords, Review queue, Taxonomy, the page of a theme and the map. They share the library they show, what is selected and
 * the message of the last change, so going from one to another keeps the person's place.
 */
export function VocabularyPages(props: PagesProps) {
  return (
    <SpeechProvider>
      <Pages {...props} />
    </SpeechProvider>
  );
}

function Pages({ route, path, libraryId, everything, queue, failure, onFullTexts }: PagesProps) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState<VocabularyScope>();
  const [dock, setDock] = useState<LibraryDockTab>("reference");
  const only = path.length === 1 ? path[0]?.id : undefined;
  // Until the person chooses: what this project uses, when it uses something; else the library.
  const wide: VocabularyScope =
    (libraryId ?? only) === undefined
      ? { kind: "all" }
      : { kind: "library", id: (libraryId ?? only) as string };
  const scope: VocabularyScope | undefined =
    chosen ??
    (everything.loading
      ? undefined
      : everything.projectRows.length > 0 && libraryId === null
        ? { kind: "project" }
        : wide);
  // A library chosen in the side panel is the one these pages open on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the library of the side panel changed
  useEffect(() => setChosen(undefined), [libraryId]);

  const own = scope?.kind === "library" ? scope.id : undefined;
  // The themes belong to one library: the one chosen, or the one the project writes to.
  const themesLibrary =
    route === "theme" ? themeTarget(window.location.hash)?.libraryId : (own ?? libraryId ?? only);
  const taxonomy = useTaxonomy(route === "taxonomy", path, themesLibrary);
  const themed = route === "taxonomy" || route === "theme";
  const themesOf = taxonomy.view?.libraryId;
  const wanted = themed ? themesOf : scope === undefined ? undefined : scopeLibrary(scope);
  const separate = useVocabulary(path, wanted === null ? undefined : wanted);
  const vocabulary = wanted === null ? everything : separate;
  const list = useKeywordList(vocabulary, scope);
  const map = useVocabularyMap(
    route === "vocabulary-map",
    vocabulary,
    taxonomy.view,
    scope?.kind === "project",
  );
  const migration = useVocabularyMigration(route === "keywords");
  const decisions = useDecisions(queue);
  const word = useWordToKeep();

  // A keyword sent from Taxonomy or the map can be outside what the list shows: then the list opens on its library.
  const show = (page: "keywords" | "map", row: KeywordListRow) => {
    const library = vocabulary.libraryId;
    if (scope?.kind === "project" && !vocabulary.projectRows.some(({ id }) => id === row.id))
      setChosen(library === null ? { kind: "all" } : { kind: "library", id: library });
    else if (themed && library !== null) setChosen({ kind: "library", id: library });
    setDock("reference");
    if (page === "map") {
      map.select(row.id);
      go("vocabulary-map");
      return;
    }
    list.clear();
    list.select({ selected: [row.id], anchor: row.id, primary: row.id });
    go("keywords");
  };
  const showTheme = (theme: ThemeView) => {
    if (themesOf !== undefined) setChosen({ kind: "library", id: themesOf });
    setDock("reference");
    map.selectTheme(theme.id);
    go("vocabulary-map");
  };
  const themeId = route === "theme" ? themeTarget(window.location.hash)?.themeId : undefined;
  const pickTheme = useRef(taxonomy.select);
  pickTheme.current = taxonomy.select;
  // Details of the page of a theme, and Taxonomy on the way back, show that theme.
  useEffect(() => {
    if (themeId !== undefined) pickTheme.current(themeId);
  }, [themeId]);

  const about = useAbout(route, { taxonomy, list, map, queue });
  const label = {
    keywords: t`Keywords`,
    "review-queue": t`Review queue`,
    taxonomy: t`Taxonomy`,
    theme: t`Theme`,
    "vocabulary-map": t`Vocabulary map`,
  }[route];
  const dockTab = {
    keywords: { id: "keyword", icon: "tag" },
    "review-queue": { id: "review", icon: "inbox", label: t`Review` },
    taxonomy: { id: "theme", icon: "list-tree" },
    theme: { id: "details", icon: "list-tree" },
    "vocabulary-map": { id: "details", icon: "tag" },
  } as const;
  const shown = scope ?? wide;
  return (
    <>
      <main className={route === "keywords" ? "main keywords-view" : "main"} aria-label={label}>
        {failure !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {failure}
          </p>
        )}
        {route === "keywords" ? (
          <Keywords
            path={path}
            vocabulary={vocabulary}
            scope={shown}
            onScope={setChosen}
            list={list}
            banner={<VocabularyMigrationBanner model={migration} libraries={path} />}
            old={migrationPending(migration)}
          />
        ) : route === "review-queue" ? (
          <ReviewQueueMain
            queue={queue}
            path={path}
            decisions={decisions}
            word={word}
            without={everything.index?.withoutKeywords ?? 0}
          />
        ) : route === "taxonomy" ? (
          <TaxonomyMain
            taxonomy={taxonomy}
            path={path}
            scope={shown}
            onScope={setChosen}
            vocabulary={vocabulary}
          />
        ) : route === "theme" ? (
          <ThemePage
            key={themeId}
            themeId={themeId}
            state={taxonomy}
            vocabulary={vocabulary}
            onMap={showTheme}
            onFullTexts={onFullTexts}
          />
        ) : (
          <VocabularyMapMain
            model={map}
            scope={
              <VocabularyScopeMenu
                path={path}
                value={shown}
                onChange={setChosen}
                shown={map.loading ? undefined : map.total}
              />
            }
          />
        )}
        <SayLine />
      </main>
      <LibraryDock
        tab={dock}
        onTab={setDock}
        about={about}
        className="keyword-dock"
        {...dockTab[route]}
      >
        {route === "keywords" ? (
          <KeywordsDetails vocabulary={vocabulary} list={list} onShow={show} />
        ) : route === "review-queue" ? (
          <ReviewQueueDetails queue={queue} path={path} decisions={decisions} word={word} />
        ) : route === "vocabulary-map" ? (
          <VocabularyMapDetails model={map} libraryId={taxonomy.view?.libraryId} onShow={show} />
        ) : (
          <TaxonomyDetails
            taxonomy={taxonomy}
            vocabulary={vocabulary}
            onShow={show}
            onMap={showTheme}
            onPage={route === "theme"}
          />
        )}
      </LibraryDock>
    </>
  );
}

/** What the agent is told the question is about: what is selected on the page. */
function useAbout(
  route: VocabularyRoute,
  {
    taxonomy,
    list,
    map,
    queue,
  }: {
    taxonomy: ReturnType<typeof useTaxonomy>;
    list: ReturnType<typeof useKeywordList>;
    map: ReturnType<typeof useVocabularyMap>;
    queue: ReviewQueue;
  },
): AgentContext | undefined {
  // The agent is told in English, whatever the language of the app: it is not a sentence for the person.
  const context = (kind: string, name: string | undefined): AgentContext | undefined =>
    name === undefined ? undefined : { shown: name, told: `About the ${kind} "${name}":` };
  switch (route) {
    case "keywords":
      return context("keyword", list.rows.find((row) => row.id === list.selection.primary)?.label);
    case "review-queue":
      return context("suggestion in the review queue", queue.current && titleOf(queue.current));
    case "vocabulary-map":
      return map.selectedHub === undefined
        ? context("keyword", map.selected?.label)
        : context("theme", map.selectedHub.label);
    default:
      return context("theme", taxonomy.theme?.label);
  }
}

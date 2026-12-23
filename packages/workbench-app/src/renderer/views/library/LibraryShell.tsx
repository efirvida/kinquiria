import { Trans, useLingui } from "@lingui/react/macro";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { go, HREF, type Route, takePendingReference, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { AgentPanel } from "../discover/AgentPanel";
import { DiscoverContainer, type DiscoverHandle } from "../discover/DiscoverContainer";
import { ResultPanel } from "../discover/ResultPanel";
import { DiscoverSelectionProvider } from "../discover/selection";
import type { Found } from "../discover/types";
import { useSearchProgress } from "../discover/useSearchProgress";
import { sameTarget, useOpenPdfs } from "../reader/openPdfs";
import { PdfTab } from "../reader/PdfTab";
import { readerHref } from "../reader/target";
import { AddReference } from "./AddReference";
import { Bibliometrics } from "./Bibliometrics";
import { BibliometricsDetails } from "./BibliometricsDock";
import { activeLibrary } from "./bibliometrics";
import { CompleteLibrary } from "./CompleteLibrary";
import { ImportDetails, ImportMain } from "./FolderImport";
import { ImportsDock, ImportsMain, useImportsInbox } from "./ImportsInbox";
import { KeywordDock, type KeywordScreenState, Keywords } from "./Keywords";
import { buildKeywordIndex, collectKeywordSources } from "./keywords";
import type { AgentContext } from "./LibraryAgent";
import { LibraryContainer } from "./LibraryContainer";
import { DockScroll, LibraryDock, type LibraryDockTab } from "./LibraryDock";
import { LibraryDetails, LibraryManager } from "./LibraryManager";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { inboxCounts } from "./library-import";
import { ReferenceBody } from "./ReferenceDock";
import { ReviewQueueDock, ReviewQueueMain, useReviewQueue } from "./ReviewQueue";
import { EMPTY_SELECTION, type Selection } from "./selection";
import { TaxonomyDock, TaxonomyMain, useTaxonomy } from "./Taxonomy";
import { ALL_LIBRARIES, isWritable, type Location, nameOf, type SourceDetail } from "./types";
import { useBibImport } from "./useBibImport";
import { useBibliometrics } from "./useBibliometrics";
import { useFolderImport } from "./useFolderImport";
import { useLibraryManager } from "./useLibraryManager";
import { useReferenceActions } from "./useReferenceActions";
import { useVocabularyMap, VocabularyMapDock, VocabularyMapMain } from "./VocabularyMap";
import {
  migrationPending,
  migrationUnknown,
  useVocabularyMigration,
  VocabularyMigrationArchived,
  VocabularyMigrationDock,
  VocabularyMigrationMain,
} from "./VocabularyMigration";

// The reader brings pdf.js (and its worker); it loads only when someone opens a PDF, so the Library stays light.
const ReaderShell = lazy(() => import("../reader/ReaderShell"));

/** The views of the references, then the page a menu opened: it is a tab only while it is on screen. */
function useViewTabs(route: Route): readonly TabSpec<Route>[] {
  const { t } = useLingui();
  const views: TabSpec<Route>[] = [
    { id: "library", label: t`References`, icon: "book-open" },
    { id: "bibliometrics", label: t`Bibliometrics`, icon: "bar-chart" },
  ];
  if (route === "manage") views.push({ id: "manage", label: t`Libraries`, icon: "library" });
  if (route === "import") views.push({ id: "import", label: t`Import`, icon: "folder-open" });
  return views;
}

type DiscoverTab = "agent" | "result" | "review" | "claim";
const DISCOVER_DOCK: readonly TabSpec<DiscoverTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "result", label: "Result", icon: "file-text" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/** The Library activity: side panel, tabs, dock. It owns what the screens share. */
export function LibraryShell() {
  const { t } = useLingui();
  const route = useRoute();
  const pdfs = useOpenPdfs();
  // The width of the dock in the Library mockups.
  useDockDefault(380);
  const libraries = useRequest("library.libraries", {});
  useEvent("library.changed", libraries.reload);
  const [libraryId, setLibraryId] = useState<string | null>(null);
  // The document kind chosen under a library (Bibliometrics' key); it belongs to that library only.
  const [workKind, setWorkKind] = useState<string>();
  // A reference another view sent here (a wikilink on a map) is opened and selected from the start.
  const [asked] = useState(takePendingReference);
  const [discoverBusy, setDiscoverBusy] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | undefined>(asked);
  const open = (ref: string) => {
    setSelected(ref);
    setDock("reference");
  };
  // Asked for while the Library is the page on screen: the search box.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` only sets state
  useEffect(() => {
    const onReference = () => {
      const ref = takePendingReference();
      if (ref === undefined) return;
      open(ref);
    };
    window.addEventListener("kinquiria-reference", onReference);
    return () => window.removeEventListener("kinquiria-reference", onReference);
  }, []);
  const [discoverSelected, setDiscoverSelected] = useState<string>();
  const [discoverWorks, setDiscoverWorks] = useState<readonly Found[]>([]);
  const discoverRef = useRef<DiscoverHandle>(null);
  const [dockTab, setDockTab] = useState<DiscoverTab>("result");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dock, setDock] = useState<LibraryDockTab>("reference");
  const [about, setAbout] = useState<AgentContext>();
  const [dialog, setDialog] = useState<"add" | "complete">();
  const actions = useReferenceActions();
  const [keywordState, setKeywordState] = useState<KeywordScreenState>({ loading: true });
  const [keywordSelection, setKeywordSelection] = useState<Selection>(EMPTY_SELECTION);
  const queue = useReviewQueue();
  const inbox = useImportsInbox();
  const taxonomy = useTaxonomy(route === "taxonomy");
  const concepts = useRequest("vocabulary.concepts.list", {});
  useEvent("vocabulary.changed", concepts.reload);
  const [sessionId, setSessionId] = useState<string>();
  const runs = useRequest("discover.runs", {});
  const providers = useRequest("discover.providers", {});
  useEvent("discover.changed", runs.reload);
  useEvent("agent.state", runs.reload);
  const newest = runs.data?.runs.slice().sort((a, b) => b.ts.localeCompare(a.ts))[0];
  const run = useRequest("discover.run", newest ? { runId: newest.id } : null);
  useEvent("discover.changed", run.reload);
  useEvent("agent.state", run.reload);
  useSearchProgress(() => {
    runs.reload();
    run.reload();
  });
  const openDetails = () => {
    setDockTab("agent");
    setDetailsOpen(true);
  };
  const selectDiscover = (key: string) => {
    setDiscoverSelected(key);
    setDockTab("result");
  };
  const providerNames = new Map(
    providers.data?.providers.map((provider) => [provider.id, provider.name]),
  );

  const path = libraries.data?.path ?? [];
  // `null` is the ADR-0013 cross-library References scope; an explicit id selects one path entry.
  const scopeLocation = libraryId === null ? undefined : activeLibrary(path, libraryId);
  // With one library in the path "every library" is that library, and the mockups name it.
  const onlyLibrary = libraryId === null && path.length === 1 ? path[0] : undefined;
  const keywordScopeName =
    onlyLibrary !== undefined
      ? nameOf(onlyLibrary)
      : scopeLocation === undefined
        ? ALL_LIBRARIES
        : nameOf(scopeLocation);
  const vocabularyMap = useVocabularyMap(
    route === "vocabulary-map",
    path,
    scopeLocation?.id ?? null,
  );
  // The theme count of the Taxonomy row: the same rule as the Taxonomy status item (reserved routes are not themes).
  const themeList = useRequest("taxonomy.get", {});
  useEvent("taxonomy.changed", themeList.reload);
  useEvent("vocabulary.changed", themeList.reload);
  const taxonomyCount = themeList.data?.themes.filter((theme) => !theme.reserved).length;
  // The number of the Keywords row: the keyword groups in the scope, on every Library page (the Keywords screen counts the same).
  const keywordCount = useKeywordGroupCount(path, scopeLocation?.id ?? null);
  // While the project still holds legacy vocabulary, Keywords shows the move instead of the list (ADR-0038 decision 6);
  // the plan is asked on every Library page because the side panel's Keywords count depends on it too.
  const migration = useVocabularyMigration(true);
  const migrating = migrationPending(migration);
  const migrationWaiting = migrationUnknown(migration);
  const waitingDocuments =
    inbox.error === undefined && inbox.loaded ? inboxCounts(inbox.documents).waiting : undefined;
  const bib = useBibImport(path);
  const bibliometrics = useBibliometrics(route === "bibliometrics", path, () =>
    setDock("reference"),
  );
  const manager = useLibraryManager(libraries.data, libraries.reload);
  const folderImport = useFolderImport(route === "import", path, inbox);
  const askAbout = ({ qualifiedRef, metadata }: SourceDetail) => {
    // What the agent is told is for it, not for the person: it is not translated.
    setAbout({
      shown: metadata.title,
      told: `About the reference ${qualifiedRef}, "${metadata.title}":`,
    });
    setDock("agent");
  };

  // A reference sent here from the documents to review arrives while this shell is already mounted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` is re-created every render; the effect runs when the route becomes the library.
  useEffect(() => {
    if (route !== "library") return;
    const ref = takePendingReference();
    if (ref !== undefined) open(ref);
  }, [route]);

  const discover = route === "discover";
  const mainLabel =
    {
      manage: t`Libraries`,
      import: t`Import`,
      imports: t`Documents to review`,
      discover: t`Discover`,
      keywords: t`Keywords`,
      "review-queue": t`Review queue`,
      taxonomy: t`Taxonomy`,
      "vocabulary-map": t`Vocabulary map`,
    }[route as string] ?? t`Library`;
  const failed = libraries.error !== undefined && libraries.data === undefined;
  let screen = null;
  if (libraries.data !== undefined) {
    switch (route) {
      case "library":
        screen = (
          <LibraryContainer
            path={path}
            libraryId={scopeLocation?.id ?? null}
            workKind={scopeLocation === undefined ? undefined : workKind}
            selected={selected}
            actions={actions}
            onSelect={setSelected}
            onComplete={() => setDialog("complete")}
            onAddReference={() => setDialog("add")}
            onImportBib={bib.start}
          />
        );
        break;
      case "bibliometrics":
        screen = (
          <Bibliometrics
            state={bibliometrics}
            onComplete={() => {
              // The answers show in References, where the dialog belongs.
              go("library");
              setDialog("complete");
            }}
          />
        );
        break;
      case "keywords":
        screen = migrationWaiting ? (
          <section className="keywords-view">
            <p role="status">
              <Trans>Loading keywords…</Trans>
            </p>
          </section>
        ) : migrating ? (
          <VocabularyMigrationMain model={migration} libraries={path} />
        ) : (
          <Keywords
            path={path}
            libraryId={scopeLocation?.id ?? null}
            selection={keywordSelection}
            onSelect={setKeywordSelection}
            onStateChange={setKeywordState}
            banner={<VocabularyMigrationArchived model={migration} />}
          />
        );
        break;
      case "review-queue":
        screen = <ReviewQueueMain queue={queue} />;
        break;
      case "taxonomy":
        screen = <TaxonomyMain state={taxonomy} />;
        break;
      case "vocabulary-map":
        screen = <VocabularyMapMain model={vocabularyMap} libraryName={keywordScopeName} />;
        break;
      case "manage":
        screen = (
          <div className="mgr">
            <LibraryManager manager={manager} />
          </div>
        );
        break;
      case "imports":
        screen = <ImportsMain inbox={inbox} path={path} bib={bib} />;
        break;
      case "import":
        screen = (
          <div className="imp">
            <ImportMain state={folderImport} inbox={inbox} path={path} />
          </div>
        );
        break;
      case "discover":
        screen = (
          <DiscoverContainer
            path={path}
            selected={discoverSelected}
            ref={discoverRef}
            onSelect={selectDiscover}
            onWorksChange={setDiscoverWorks}
            onBusyChange={setDiscoverBusy}
            onOpenDetails={openDetails}
            onSession={setSessionId}
          />
        );
        break;
    }
  }

  // The views strip (library.html, reader.html): the four Library views, then one closeable tab for each open PDF.
  // The PDF shown is the selected tab on the reader route; on every other route the PDFs are links back to their pages.
  const reading = route === "reader";
  const tabs = useViewTabs(route);
  const viewsNav = (
    <nav
      className="tabbar library-views"
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this nav as role=tablist (docs/design/mockups/library.html)
      role="tablist"
      aria-label={
        route === "review-queue" || route === "taxonomy" ? t`Open views` : t`Library views`
      }
      onKeyDown={(event) => {
        if (route === "review-queue" || route === "taxonomy") return;
        const links = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
        const index = links.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === "ArrowRight"
            ? (index + 1) % links.length
            : event.key === "ArrowLeft"
              ? (index + links.length - 1) % links.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? links.length - 1
                  : -1;
        if (next < 0) return;
        // SharedUI.rovingTabs (shared-ui.js): arrows, Home and End move focus only; Enter follows the real link.
        event.preventDefault();
        links.forEach((link, i) => {
          link.tabIndex = i === next ? 0 : -1;
        });
        links[next]?.focus();
      }}
    >
      {route === "review-queue" ? (
        <button
          className="tab"
          role="tab"
          type="button"
          id="tab-main-review-queue"
          aria-selected="true"
          aria-controls="panel-main-review-queue"
          tabIndex={0}
        >
          <Icon name="inbox" />
          Review queue · {keywordScopeName}
          <span
            className="tab-close"
            role="img"
            aria-label={`Close Review queue · ${keywordScopeName}`}
          >
            <Icon name="x" size="sm" />
          </span>
        </button>
      ) : route === "taxonomy" ? (
        <button
          className="tab"
          role="tab"
          type="button"
          id="tab-main-taxonomy"
          aria-selected="true"
          aria-controls="panel-main-taxonomy"
          tabIndex={0}
        >
          <Icon name="list-tree" />
          Taxonomy · {keywordScopeName}
          <span
            className="tab-close"
            role="img"
            aria-label={`Close Taxonomy · ${keywordScopeName}`}
          >
            <Icon name="x" size="sm" />
          </span>
        </button>
      ) : (
        <>
          {tabs.map((tab, index) => (
            <a
              key={tab.id}
              className="tab"
              role="tab"
              id={`tab-main-${tab.id}`}
              href={HREF[tab.id]}
              aria-label={tab.label}
              aria-selected={route === tab.id}
              aria-current={route === tab.id ? "page" : undefined}
              tabIndex={route === tab.id || (discover && index === 0) ? 0 : -1}
            >
              {tab.icon && <Icon name={tab.icon} />}
              {tab.label}
            </a>
          ))}
          {pdfs.tabs.map((target) => (
            <PdfTab
              key={readerHref(target)}
              target={target}
              selected={reading && pdfs.active !== undefined && sameTarget(pdfs.active, target)}
            />
          ))}
        </>
      )}
    </nav>
  );

  return (
    <DiscoverSelectionProvider
      value={{
        selected: discoverSelected,
        works: discoverWorks,
        busy: discoverBusy,
        onSelect: setDiscoverSelected,
      }}
    >
      <aside className="sidepanel" aria-label={t`Library side panel`}>
        <LibrarySwitcher
          path={path}
          selected={scopeLocation?.id ?? null}
          workKind={scopeLocation === undefined ? undefined : workKind}
          onAddReference={() => setDialog("add")}
          onImportBib={bib.start}
          waitingDocuments={waitingDocuments}
          keywordGroupCount={migrating || migrationWaiting ? undefined : keywordCount}
          pendingProposals={queue.counts?.pending}
          taxonomyCount={taxonomyCount}
          onSaved={(id) => {
            go("discover");
            // The Discover container is mounted after navigation from another Library route.
            requestAnimationFrame(() => {
              void discoverRef.current?.runSaved(id);
            });
          }}
          onSelect={(id, kind) => {
            // A library row opens References with that scope, from every Library page (library-sidepanel.js).
            // A library row clears only the type; a type row sets it.
            setLibraryId(id);
            setWorkKind(kind);
            if (route !== "library" && route !== "bibliometrics") go("library");
          }}
        />
      </aside>
      {route === "reader" && (
        <Suspense
          fallback={
            <main className="main literature-main" aria-label={t`Reader`}>
              {viewsNav}
              <p className="empty">
                <Trans>Loading…</Trans>
              </p>
            </main>
          }
        >
          <ReaderShell views={viewsNav} />
        </Suspense>
      )}
      {route !== "reader" && (
        <main
          className={`main literature-main${route === "bibliometrics" ? " bibliometrics" : route === "imports" ? " inbox" : ""}`}
          aria-label={mainLabel}
        >
          {route !== "imports" && route !== "vocabulary-map" && route !== "keywords" && viewsNav}
          {route === "bibliometrics" && failed && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {libraries.error}
            </p>
          )}
          {route === "bibliometrics" ? (
            screen
          ) : route === "imports" ? (
            <>
              {failed && (
                <p className="notice is-error" role="alert">
                  <Icon name="alert" />
                  {libraries.error}
                </p>
              )}
              {screen}
            </>
          ) : (
            <TabPanel
              prefix="main"
              id={route}
              className="tab-fill"
              focusable={route !== "library" && !discover}
            >
              {failed && (
                <p className="notice is-error" role="alert">
                  <Icon name="alert" />
                  {libraries.error}
                </p>
              )}
              {screen}
            </TabPanel>
          )}
        </main>
      )}
      {discover && (
        <aside className="dock discover-dock" aria-label={t`Dock`}>
          <Tabs<DiscoverTab>
            prefix=""
            label={t`Dock panels`}
            tabs={DISCOVER_DOCK}
            selected={dockTab}
            onSelect={setDockTab}
          />
          {DISCOVER_DOCK.map((tab) => (
            <div
              className="dock-body"
              role="tabpanel"
              id={`panel-${tab.id}`}
              aria-labelledby={`tab-${tab.id}`}
              hidden={dockTab !== tab.id}
              key={tab.id}
            >
              {tab.id === "result" && (
                <ResultPanel
                  handle={discoverRef.current}
                  canImport={path.some(isWritable)}
                  queries={newest?.queries.length ?? 0}
                  providerNames={providerNames}
                />
              )}
              {tab.id === "agent" && (
                <AgentPanel
                  data={run.data}
                  detailsOpen={detailsOpen}
                  onDetails={setDetailsOpen}
                  onLoad={(id, n) => {
                    void discoverRef.current?.loadQuery(id, n);
                  }}
                  sessionId={sessionId}
                  providerNames={providerNames}
                />
              )}
              {tab.id === "review" && (
                <Unavailable title="Review">
                  Comments and threads have no review sidecar server method.
                </Unavailable>
              )}
              {tab.id === "claim" && (
                <Unavailable title="Claim">Claim bindings have no server method.</Unavailable>
              )}
            </div>
          ))}
        </aside>
      )}
      {route === "imports" ? (
        <ImportsDock inbox={inbox} path={path} />
      ) : route === "vocabulary-map" ? (
        <VocabularyMapDock model={vocabularyMap} />
      ) : route === "keywords" || route === "review-queue" || route === "taxonomy" ? (
        route === "keywords" && (migrating || migrationWaiting) ? (
          migrating ? (
            <VocabularyMigrationDock />
          ) : (
            <aside className="dock keyword-dock" aria-label={t`Dock`} />
          )
        ) : route === "keywords" ? (
          <KeywordDock
            state={keywordState}
            selection={keywordSelection}
            onSelect={setKeywordSelection}
          />
        ) : route === "taxonomy" ? (
          <TaxonomyDock state={taxonomy} />
        ) : (
          <ReviewQueueDock queue={queue} />
        )
      ) : (
        !discover &&
        route !== "reader" && (
          <LibraryDock
            tab={dock}
            onTab={setDock}
            about={about}
            icon={route === "manage" ? "library" : "file-text"}
          >
            {route === "manage" ? (
              <LibraryDetails
                manager={manager}
                onOpen={(id) => {
                  setLibraryId(id);
                  setWorkKind(undefined);
                  go("library");
                }}
              />
            ) : route === "import" ? (
              <ImportDetails state={folderImport} inbox={inbox} path={path} />
            ) : route === "bibliometrics" ? (
              <BibliometricsDetails state={bibliometrics} />
            ) : (
              <DockScroll>
                <ReferenceBody qualifiedRef={selected} actions={actions} ask={askAbout} />
              </DockScroll>
            )}
          </LibraryDock>
        )
      )}
      {actions.dialogs}
      {dialog === "add" && (
        <AddReference
          path={path}
          libraryId={scopeLocation?.id ?? null}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === "complete" && (
        <CompleteLibrary
          libraryId={scopeLocation?.id ?? null}
          path={path}
          onClose={() => setDialog(undefined)}
        />
      )}
    </DiscoverSelectionProvider>
  );
}

/** The keyword groups of the scope, counted as the Keywords screen counts them; undefined until they are known. */
function useKeywordGroupCount(
  path: readonly Location[],
  libraryId: string | null,
): number | undefined {
  const bridge = useBridge();
  const [count, setCount] = useState<number>();
  const [revision, setRevision] = useState(0);
  useEvent("project.changed", () => setRevision((value) => value + 1));
  useEvent("keywords.changed", () => setRevision((value) => value + 1));
  useEvent("library.changed", () => setRevision((value) => value + 1));
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey stands for path
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    const ids = path
      .filter((location) => location.status === "ok" || location.status === "unnamed")
      .map((location) => location.id);
    const scope = libraryId === null ? {} : { libraryId };
    setCount(undefined);
    void collectKeywordSources(bridge, scope, ids, controller.signal).then(
      (rows) => {
        if (current) setCount(buildKeywordIndex(rows).groups.length);
      },
      () => {
        if (current) setCount(undefined);
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [bridge, libraryId, pathKey, revision]);
  return count;
}

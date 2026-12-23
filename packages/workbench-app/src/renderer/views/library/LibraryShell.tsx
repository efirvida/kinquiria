import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { go, HREF, type Route, takePendingReference, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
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
import { Bibliometrics } from "./Bibliometrics";
import { activeLibrary } from "./bibliometrics";
import { ImportContainer } from "./ImportContainer";
import { ImportsDock, ImportsMain, useImportsInbox } from "./ImportsInbox";
import { KeywordDock, type KeywordScreenState, Keywords } from "./Keywords";
import { buildKeywordIndex, collectKeywordSources } from "./keywords";
import { LibraryContainer } from "./LibraryContainer";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { inboxCounts } from "./library-import";
import { ManagerContainer } from "./ManagerContainer";
import { ReferenceDock } from "./ReferenceDock";
import { ReferenceSummary } from "./ReferenceSummary";
import { ReviewQueueDock, ReviewQueueMain, useReviewQueue } from "./ReviewQueue";
import { EMPTY_SELECTION, type Selection } from "./selection";
import { TaxonomyDock, TaxonomyMain, useTaxonomy } from "./Taxonomy";
import { ALL_LIBRARIES, isWritable, type Location, nameOf } from "./types";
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

const TABS: readonly TabSpec<Route>[] = [
  { id: "library", label: "References", icon: "book-open" },
  { id: "bibliometrics", label: "Bibliometrics", icon: "bar-chart" },
  { id: "manage", label: "Libraries", icon: "library" },
  { id: "import", label: "Import", icon: "folder-open" },
];

type DiscoverTab = "agent" | "result" | "review" | "claim";
const DISCOVER_DOCK: readonly TabSpec<DiscoverTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "result", label: "Result", icon: "file-text" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

type LibraryDockTab = "agent" | "reference" | "review" | "claim";
const DOCK_TABS: readonly TabSpec<LibraryDockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "reference", label: "Reference", icon: "book-open" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

/** The Library activity: side panel, tabs, dock. It owns what the screens share. */
export function LibraryShell() {
  const route = useRoute();
  const pdfs = useOpenPdfs();
  const libraries = useRequest("library.libraries", {});
  useEvent("library.changed", libraries.reload);
  const [libraryId, setLibraryId] = useState<string | null>(null);
  // The document kind chosen under a library (Bibliometrics' key); it belongs to that library only.
  const [workKind, setWorkKind] = useState<string>();
  // A reference another view sent here (a wikilink on a map) is opened and selected from the start.
  const [asked] = useState(takePendingReference);
  const [discoverBusy, setDiscoverBusy] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | undefined>(asked);
  const [opened, setOpened] = useState<string | undefined>(asked);
  // Asked for while the Library is the page on screen: the search box.
  useEffect(() => {
    const onReference = () => {
      const ref = takePendingReference();
      if (ref === undefined) return;
      setSelected(ref);
      setOpened(ref);
    };
    window.addEventListener("kinquiria-reference", onReference);
    return () => window.removeEventListener("kinquiria-reference", onReference);
  }, []);
  const [discoverSelected, setDiscoverSelected] = useState<string>();
  const [discoverWorks, setDiscoverWorks] = useState<readonly Found[]>([]);
  const discoverRef = useRef<DiscoverHandle>(null);
  const [dockTab, setDockTab] = useState<DiscoverTab>("result");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [referenceTab, setReferenceTab] = useState<LibraryDockTab>("reference");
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
  // library.html and library-bibliometrics.html draw "<library> · N records" and "N without year".
  const yearsShown = route === "library" || route === "bibliometrics";
  const scopedYears = useRequest(
    "library.bibliometrics",
    yearsShown && scopeLocation?.status === "ok" ? { libraryId: scopeLocation.id } : null,
  );
  const projectYears = useRequest(
    "project.bibliometrics",
    yearsShown && scopeLocation === undefined ? {} : null,
  );
  useEvent("library.changed", scopedYears.reload);
  useEvent("library.changed", projectYears.reload);

  // library-manager.html and folder-import.html draw a dock with Agent and Reference only, and a shorter reference.
  const shorterDock = route === "manage" || route === "import";
  const dockTabs = shorterDock
    ? DOCK_TABS.filter((tab) => tab.id === "agent" || tab.id === "reference")
    : DOCK_TABS;
  const shownTab = dockTabs.some((tab) => tab.id === referenceTab) ? referenceTab : "reference";

  const open = (ref: string) => {
    setSelected(ref);
    setOpened(ref);
    setReferenceTab("reference");
  };
  const openFromElsewhere = (ref: string) => open(ref);
  // A reference sent here from the documents to review arrives while this shell is already mounted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` is re-created every render; the effect runs when the route becomes the library.
  useEffect(() => {
    if (route !== "library") return;
    const ref = takePendingReference();
    if (ref !== undefined) open(ref);
  }, [route]);

  const discover = route === "discover";
  const mainLabel =
    route === "manage"
      ? "Libraries"
      : route === "import"
        ? "Import"
        : route === "imports"
          ? "Documents to review"
          : discover
            ? "Discover"
            : route === "keywords"
              ? "Keywords"
              : route === "review-queue"
                ? "Review queue"
                : route === "taxonomy"
                  ? "Taxonomy"
                  : route === "vocabulary-map"
                    ? "Vocabulary map"
                    : "Library";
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
            onSelect={setSelected}
            onOpen={open}
          />
        );
        break;
      case "bibliometrics":
        screen = <Bibliometrics projectLibraries={path} onOpenReference={open} />;
        break;
      case "keywords":
        screen = migrationWaiting ? (
          <section className="keywords-view">
            <p role="status">Loading keywords…</p>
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
            <ManagerContainer libraries={libraries.data} reload={libraries.reload} />
          </div>
        );
        break;
      case "imports":
        screen = <ImportsMain inbox={inbox} path={path} />;
        break;
      case "import":
        screen = (
          <div className="imp">
            <ImportContainer path={path} onOpen={openFromElsewhere} />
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
  const viewsNav = (
    <nav
      className="tabbar library-views"
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this nav as role=tablist (docs/design/mockups/library.html)
      role="tablist"
      aria-label={route === "review-queue" || route === "taxonomy" ? "Open views" : "Library views"}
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
          {TABS.map((tab, index) => (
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
      <aside className="sidepanel" aria-label="Library side panel">
        <LibrarySwitcher
          path={path}
          selected={scopeLocation?.id ?? null}
          workKind={scopeLocation === undefined ? undefined : workKind}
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
            <main className="main literature-main" aria-label="Reader">
              {viewsNav}
              <p className="empty">Loading…</p>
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
        <aside className="dock discover-dock" aria-label="Dock">
          <Tabs<DiscoverTab>
            prefix=""
            label="Dock panels"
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
            <aside className="dock keyword-dock" aria-label="Dock" />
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
          <aside className="dock" aria-label="Dock">
            <Tabs<LibraryDockTab>
              prefix="dock"
              label="Dock panels"
              tabs={dockTabs}
              selected={shownTab}
              onSelect={setReferenceTab}
            />
            {dockTabs.map((tab) => (
              <div
                key={tab.id}
                className="dock-body"
                role="tabpanel"
                id={`panel-dock-${tab.id}`}
                aria-labelledby={`tab-dock-${tab.id}`}
                hidden={shownTab !== tab.id}
              >
                {tab.id === "reference" ? (
                  shorterDock ? (
                    <ReferenceSummary qualifiedRef={opened} />
                  ) : (
                    <ReferenceDock qualifiedRef={opened} />
                  )
                ) : (
                  <Unavailable title={tab.label}>
                    {tab.id === "agent"
                      ? "Reference-context agent sessions have no server method."
                      : tab.id === "review"
                        ? "Comments and threads have no review sidecar server method."
                        : "Claim bindings have no server method."}
                  </Unavailable>
                )}
              </div>
            ))}
          </aside>
        )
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

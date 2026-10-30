import { useEffect, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { go, HREF, type Route, takePendingReference, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import type { StatusItem } from "../../ui/StatusBar";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { AgentPanel } from "../discover/AgentPanel";
import { DiscoverContainer, type DiscoverHandle } from "../discover/DiscoverContainer";
import { ResultPanel } from "../discover/ResultPanel";
import { DiscoverSelectionProvider } from "../discover/selection";
import type { Found } from "../discover/types";
import { useSearchProgress } from "../discover/useSearchProgress";
import { Bibliometrics } from "./Bibliometrics";
import { activeLibrary } from "./bibliometrics";
import { ImportContainer } from "./ImportContainer";
import { KeywordDock, type KeywordScreenState, Keywords } from "./Keywords";
import { LibraryContainer } from "./LibraryContainer";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { ManagerContainer } from "./ManagerContainer";
import { ReferenceDock } from "./ReferenceDock";
import { ReviewQueueDock, ReviewQueueMain, useReviewQueue } from "./ReviewQueue";
import { queueStatus } from "./review-queue";
import { SameWorkContainer } from "./SameWorkContainer";
import { EMPTY_SELECTION, type Selection } from "./selection";
import { TaxonomyDock, TaxonomyMain, useTaxonomy } from "./Taxonomy";
import { statusItems } from "./taxonomy";
import { isWritable, nameOf, type SameWorkGroup } from "./types";

const TABS: readonly TabSpec<Route>[] = [
  { id: "library", label: "References", icon: "book-open" },
  { id: "bibliometrics", label: "Bibliometrics", icon: "bar-chart" },
  { id: "manage", label: "Libraries", icon: "library" },
  { id: "same-work", label: "Same work", icon: "copy" },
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
export function LibraryShell({ onStatus }: { onStatus(items: StatusItem[]): void }) {
  const route = useRoute();
  const libraries = useRequest("library.libraries", {});
  const sameWork = useRequest("library.sameWork", {});
  useEvent("library.changed", libraries.reload);
  useEvent("library.changed", sameWork.reload);
  const [libraryId, setLibraryId] = useState<string | null>(null);
  // A reference another view sent here (a wikilink on a map) is opened and selected from the start.
  const [asked] = useState(takePendingReference);
  const [discoverBusy, setDiscoverBusy] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | undefined>(asked);
  const [opened, setOpened] = useState<string | undefined>(asked);
  const [discoverSelected, setDiscoverSelected] = useState<string>();
  const [discoverWorks, setDiscoverWorks] = useState<readonly Found[]>([]);
  const discoverRef = useRef<DiscoverHandle>(null);
  const [dockTab, setDockTab] = useState<DiscoverTab>("result");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [referenceTab, setReferenceTab] = useState<LibraryDockTab>("reference");
  const [keywordState, setKeywordState] = useState<KeywordScreenState>({ loading: true });
  const [keywordSelection, setKeywordSelection] = useState<Selection>(EMPTY_SELECTION);
  const queue = useReviewQueue();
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
  const problems = path.filter((location) => location.status !== "ok");
  const summary =
    libraries.data === undefined
      ? undefined
      : [
          `${path.length} ${path.length === 1 ? "library" : "libraries"} in this path`,
          ...problems.map(
            (location) => `${nameOf(location)} is ${location.status.replace("_", " ")}`,
          ),
        ].join(" · ");
  const queueItem = {
    icon: "inbox",
    text: queue.counts === undefined ? "Loading proposals" : queueStatus(queue.counts),
    title: "Proposals waiting for a person",
  };
  const statusKey = JSON.stringify(
    route === "taxonomy"
      ? taxonomy.view === undefined
        ? [
            {
              icon: "list-tree",
              text: taxonomy.error ?? "Loading the taxonomy",
              title: taxonomy.error ?? "The project taxonomy is loading.",
            },
          ]
        : statusItems(taxonomy.view)
      : route === "review-queue"
        ? [
            queueItem,
            {
              icon: "tag",
              text:
                queue.groups === undefined
                  ? "Loading keyword groups"
                  : `${queue.groups} groups · ${concepts.data?.concepts.length ?? "—"} concepts`,
              title: "Keyword groups and concepts in the project",
            },
          ]
        : route === "keywords"
          ? [
              {
                icon: "tag",
                text: keywordState.loading
                  ? "Loading keyword groups"
                  : keywordState.error !== undefined
                    ? "Keyword groups unavailable"
                    : `${keywordState.index?.groups.length ?? 0} groups · ${keywordState.concepts?.length ?? "—"} concepts`,
                title: keywordState.loading
                  ? "Keyword groups are loading."
                  : (keywordState.error ??
                    "Keyword groups are deterministic normal forms of source labels; concepts are the bindings a person approved."),
              },
              queueItem,
            ]
          : route === "discover"
            ? [
                {
                  icon: "compass",
                  text: `${providers.data?.providers.filter((p) => p.keyState !== "missing").length ?? 0} providers · ${providers.data?.providers.filter((p) => p.keyState === "missing").length ?? 0} need a key`,
                  title: `${
                    providers.data?.providers
                      .filter((p) => p.keyState !== "missing")
                      .map((p) => p.name)
                      .join(", ") ?? ""
                  } are active. ${
                    providers.data?.providers
                      .filter((p) => p.keyState === "missing")
                      .map((p) => p.name)
                      .join(", ") ?? ""
                  } need a key.`,
                },
                {
                  icon: "target",
                  text: `Relevance: ${runs.data?.counts.byPerson ?? 0} by you · ${runs.data?.counts.byAgent ?? 0} agent`,
                  title: "Relevant results by who judged them",
                },
              ]
            : summary
              ? [{ icon: "library", text: summary, title: summary }]
              : [],
  );
  useEffect(() => onStatus(JSON.parse(statusKey)), [onStatus, statusKey]);

  const open = (ref: string) => {
    setSelected(ref);
    setOpened(ref);
    setReferenceTab("reference");
  };
  const openFromElsewhere = (ref: string) => open(ref);

  const discover = route === "discover";
  const mainLabel =
    route === "manage" || route === "same-work"
      ? "Libraries"
      : route === "import"
        ? "Import"
        : discover
          ? "Discover"
          : route === "keywords"
            ? "Keywords"
            : route === "review-queue"
              ? "Review queue"
              : route === "taxonomy"
                ? "Taxonomy"
                : "Library";
  // `null` is the ADR-0013 cross-library References scope; an explicit id selects one path entry.
  const scopeLocation = libraryId === null ? undefined : activeLibrary(path, libraryId);
  const keywordScopeName =
    scopeLocation === undefined ? "All libraries in the path" : nameOf(scopeLocation);
  const failed = libraries.error !== undefined && libraries.data === undefined;
  let screen = null;
  if (libraries.data !== undefined) {
    switch (route) {
      case "library":
        screen = (
          <LibraryContainer
            path={path}
            libraryId={scopeLocation?.id ?? null}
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
        screen = (
          <Keywords
            path={path}
            libraryId={scopeLocation?.id ?? null}
            selection={keywordSelection}
            onSelect={setKeywordSelection}
            onStateChange={setKeywordState}
          />
        );
        break;
      case "review-queue":
        screen = <ReviewQueueMain queue={queue} />;
        break;
      case "taxonomy":
        screen = <TaxonomyMain state={taxonomy} />;
        break;
      case "manage":
        screen = (
          <div className="mgr">
            <ManagerContainer libraries={libraries.data} reload={libraries.reload} />
          </div>
        );
        break;
      case "same-work":
        screen = (
          <div className="mgr">
            <SameWorkContainer
              groups={sameWork.data?.groups}
              error={sameWork.error}
              onOpen={openFromElsewhere}
            />
          </div>
        );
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
          keywordGroupCount={keywordState.index?.groups.length ?? queue.groups}
          pendingProposals={queue.counts?.pending}
          taxonomyVersion={taxonomy.view?.current}
          onSaved={(id) => {
            go("discover");
            // The Discover container is mounted after navigation from another Library route.
            requestAnimationFrame(() => {
              void discoverRef.current?.runSaved(id);
            });
          }}
          onSelect={(id) => {
            setLibraryId(id);
          }}
        />
      </aside>
      <main
        className={`main literature-main${route === "bibliometrics" ? " bibliometrics" : ""}`}
        aria-label={mainLabel}
      >
        <nav
          className="tabbar library-views"
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this nav as role=tablist (docs/design/mockups/library.html)
          role="tablist"
          aria-label={
            route === "keywords" || route === "review-queue" || route === "taxonomy"
              ? "Open views"
              : "Library views"
          }
          onKeyDown={(event) => {
            if (route === "keywords" || route === "review-queue" || route === "taxonomy") return;
            const links = Array.from(
              event.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="tab"]'),
            );
            const index = links.indexOf(document.activeElement as HTMLAnchorElement);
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
            const tab = TABS[next];
            if (next < 0 || tab === undefined) return;
            event.preventDefault();
            go(tab.id);
            links.forEach((link, i) => {
              link.tabIndex = i === next ? 0 : -1;
            });
            links[next]?.focus();
          }}
        >
          {route === "keywords" ? (
            <button
              className="tab"
              role="tab"
              type="button"
              id="tab-main-keywords"
              aria-selected="true"
              aria-controls="panel-main-keywords"
              tabIndex={0}
            >
              <Icon name="tag" />
              Keywords · {keywordScopeName}
              <span
                className="tab-close"
                role="img"
                aria-label={`Close Keywords · ${keywordScopeName}`}
              >
                <Icon name="x" size="sm" />
              </span>
            </button>
          ) : route === "review-queue" ? (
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
            TABS.map((tab, index) => {
              const count = sameWork.data?.groups.length;
              return (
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
                  <Icon name={tab.icon} />
                  {tab.label}
                  {tab.id === "same-work" && count !== undefined && count > 0 && (
                    <span
                      className="tab-count"
                      aria-hidden="true"
                      title={`${count} ${count === 1 ? "group shares" : "groups share"} an identifier`}
                    >
                      {count}
                    </span>
                  )}
                </a>
              );
            })
          )}
        </nav>
        {route === "bibliometrics" && failed && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {libraries.error}
          </p>
        )}
        {route === "bibliometrics" ? (
          screen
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
      {route === "keywords" || route === "review-queue" || route === "taxonomy" ? (
        route === "keywords" ? (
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
        !discover && (
          <aside className="dock" aria-label="Dock">
            <Tabs<LibraryDockTab>
              prefix="dock"
              label="Dock panels"
              tabs={DOCK_TABS}
              selected={referenceTab}
              onSelect={setReferenceTab}
            />
            {DOCK_TABS.map((tab) => (
              <div
                key={tab.id}
                className="dock-body"
                role="tabpanel"
                id={`panel-dock-${tab.id}`}
                aria-labelledby={`tab-dock-${tab.id}`}
                hidden={referenceTab !== tab.id}
              >
                {tab.id === "reference" ? (
                  <ReferenceDock qualifiedRef={opened} />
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

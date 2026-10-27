import { useEffect, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { go, type Route, takePendingReference, useRoute } from "../../route";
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
import { ImportContainer } from "./ImportContainer";
import { LibraryContainer } from "./LibraryContainer";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { ManagerContainer } from "./ManagerContainer";
import { ReferenceDock } from "./ReferenceDock";
import { SameWorkContainer } from "./SameWorkContainer";
import { isWritable, nameOf } from "./types";

const TABS: readonly TabSpec<Route>[] = [
  { id: "library", label: "References", icon: "library" },
  { id: "manage", label: "Libraries", icon: "sliders" },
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

const DOCK_TABS: readonly TabSpec<"reference">[] = [
  { id: "reference", label: "Reference", icon: "book-open" },
];

/** The Library activity: side panel, tabs, dock. It owns what the screens share. */
export function LibraryShell({ onStatus }: { onStatus(items: StatusItem[]): void }) {
  const route = useRoute();
  const libraries = useRequest("library.libraries", {});
  useEvent("library.changed", libraries.reload);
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
  const statusKey = JSON.stringify(
    route === "discover"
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
  };
  const openFromElsewhere = (ref: string) => {
    open(ref);
    go("library");
  };

  const discover = route === "discover";
  // The library the tab is about; with none readable the tab says only "Discover".
  const scopeLocation =
    path.find((location) => location.id === libraryId) ??
    path.find((location) => location.status === "ok");
  const scope = scopeLocation ? nameOf(scopeLocation) : "";
  const failed = libraries.error !== undefined && libraries.data === undefined;
  let screen = null;
  if (libraries.data !== undefined) {
    switch (route) {
      case "library":
        screen = (
          <LibraryContainer
            path={path}
            libraryId={libraryId}
            selected={selected}
            onSelect={setSelected}
            onOpen={open}
          />
        );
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
            <SameWorkContainer onOpen={openFromElsewhere} />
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
          selected={libraryId}
          onSaved={(id) => {
            go("discover");
            // The Discover container is mounted after navigation from another Library route.
            requestAnimationFrame(() => {
              void discoverRef.current?.runSaved(id);
            });
          }}
          onSelect={(id) => {
            setLibraryId(id);
            go("library");
          }}
        />
      </aside>
      <main className="main" aria-label={discover ? "Discover" : "Library"}>
        <Tabs
          prefix="main"
          label={discover ? "Open views" : "Library views"}
          tabs={
            discover
              ? [
                  {
                    id: "discover",
                    label: scope ? `Discover · ${scope}` : "Discover",
                    icon: "compass",
                    closeLabel: scope ? `Close Discover · ${scope}` : "Close Discover",
                  },
                ]
              : TABS
          }
          selected={route}
          onSelect={go}
          onClose={() => go("library")}
        />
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
      {!discover && (
        <aside className="dock" aria-label="Dock">
          <Tabs
            prefix="dock"
            label="Dock panels"
            tabs={DOCK_TABS}
            selected="reference"
            onSelect={() => undefined}
          />
          <div
            className="dock-body"
            role="tabpanel"
            id="panel-dock-reference"
            aria-labelledby="tab-dock-reference"
          >
            <ReferenceDock qualifiedRef={opened} />
          </div>
        </aside>
      )}
    </DiscoverSelectionProvider>
  );
}

import { useEffect, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { go, type Route, takePendingReference, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import { DiscoverContainer } from "../discover/DiscoverContainer";
import { DiscoverSelectionProvider } from "../discover/selection";
import type { Found } from "../discover/types";
import { ImportContainer } from "./ImportContainer";
import { LibraryContainer } from "./LibraryContainer";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { ManagerContainer } from "./ManagerContainer";
import { ReferenceDock } from "./ReferenceDock";
import { SameWorkContainer } from "./SameWorkContainer";
import { nameOf } from "./types";

const TABS: readonly TabSpec<Route>[] = [
  { id: "library", label: "References", icon: "library" },
  { id: "manage", label: "Libraries", icon: "sliders" },
  { id: "same-work", label: "Same work", icon: "copy" },
  { id: "import", label: "Import", icon: "folder-open" },
];

const DISCOVER_TABS: readonly TabSpec<Route>[] = [
  { id: "discover", label: "Discover", icon: "compass" },
];

const DOCK_TABS: readonly TabSpec<"reference">[] = [
  { id: "reference", label: "Reference", icon: "book-open" },
];

/** The Library activity: side panel, tabs, dock. It owns what the screens share. */
export function LibraryShell({ onStatus }: { onStatus(text: string | undefined): void }) {
  const route = useRoute();
  const libraries = useRequest("library.libraries", {});
  useEvent("library.changed", libraries.reload);
  const [libraryId, setLibraryId] = useState<string | null>(null);
  // A reference another view sent here (a wikilink on a map) is opened and selected from the start.
  const [asked] = useState(takePendingReference);
  const [selected, setSelected] = useState<string | undefined>(asked);
  const [opened, setOpened] = useState<string | undefined>(asked);
  const [discoverSelected, setDiscoverSelected] = useState<string>();
  const [discoverWorks, setDiscoverWorks] = useState<readonly Found[]>([]);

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
  useEffect(() => onStatus(summary), [onStatus, summary]);

  const open = (ref: string) => {
    setSelected(ref);
    setOpened(ref);
  };
  const openFromElsewhere = (ref: string) => {
    open(ref);
    go("library");
  };

  const discover = route === "discover";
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
            onSelect={setDiscoverSelected}
            onWorksChange={setDiscoverWorks}
          />
        );
        break;
    }
  }

  return (
    <DiscoverSelectionProvider
      value={{ selected: discoverSelected, works: discoverWorks, onSelect: setDiscoverSelected }}
    >
      <aside className="sidepanel" aria-label="Library side panel">
        <LibrarySwitcher
          path={path}
          selected={libraryId}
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
          tabs={discover ? DISCOVER_TABS : TABS}
          selected={route}
          onSelect={go}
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

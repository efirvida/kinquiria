import { useState } from "react";
import { Icon } from "../../ui/Icon";
import { TabPanel, type TabSpec, Tabs } from "../../ui/Tabs";
import type { Location } from "../library/types";
import { AskMode } from "./AskMode";
import { BuildMode } from "./BuildMode";
import { ImportReport, ImportSummary } from "./ImportReport";
import { SearchResults, SearchSummary } from "./SearchResults";
import { SourcesMode } from "./SourcesMode";
import { useBuild } from "./useBuild";
import { useSources } from "./useSources";

type Mode = "ask" | "sources" | "build";

const MODES: readonly TabSpec<Mode>[] = [
  { id: "ask", label: "Ask the agent", icon: "sparkle", hint: "Your research question" },
  { id: "sources", label: "From sources", icon: "network", hint: "A file you already have" },
  { id: "build", label: "Build the query", icon: "search", hint: "Keywords and logic" },
];

/** Discover: three ways to start, one results list. Offline it reports what could not run, never an empty list. */
export function DiscoverContainer({ path }: { path: readonly Location[] }) {
  const [mode, setMode] = useState<Mode>("ask");
  const build = useBuild();
  const sources = useSources(path);

  const results =
    mode === "build" ? (
      <>
        <div className="res-bar">
          <span className="res-line" role="status" aria-label="Summary">
            <span>
              <SearchSummary
                state={build.search}
                selected={build.selected.length}
                total={build.providers.length}
                noKey={build.providers.filter((provider) => provider.keyState === "missing").length}
              />
            </span>
          </span>
          <span className="res-line is-note">
            <Icon name="info" />
            <span>
              A search needs a network grant. Without one, each provider reports its status.
            </span>
          </span>
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
        <section className="table-scroll" aria-label="Search results" tabIndex={0}>
          <SearchResults state={build.search} providers={build.providers} />
        </section>
      </>
    ) : mode === "sources" ? (
      <>
        <div className="res-bar">
          <span className="res-line" role="status" aria-label="Summary">
            <span>
              <ImportSummary
                state={sources.state}
                writable={sources.destinations.length}
                libraries={path.length}
              />
            </span>
          </span>
          <span className="res-line is-note">
            <Icon name="info" />
            <span>Importing reads a file in the project and needs no network.</span>
          </span>
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
        <section className="table-scroll" aria-label="Import result" tabIndex={0}>
          {sources.state.state === "idle" && (
            <p className="empty">The report appears here after an import.</p>
          )}
          {sources.state.state === "running" && <p className="empty">Importing…</p>}
          {sources.state.state === "failed" && (
            <p className="notice is-error" role="alert">
              <Icon name="alert" />
              {sources.state.error}
            </p>
          )}
          {sources.state.state === "done" && (
            <ImportReport
              report={sources.state.report}
              file={sources.state.file}
              titles={sources.titles}
            />
          )}
        </section>
      </>
    ) : null;

  return (
    <div className="disc">
      <Tabs<Mode>
        look="modes"
        prefix="mode"
        label="How to search"
        tabs={MODES}
        selected={mode}
        onSelect={setMode}
      />
      <TabPanel prefix="mode" id={mode} className="disc-panel" focusable={false}>
        {mode === "ask" && <AskMode />}
        {mode === "build" && <BuildMode build={build} />}
        {mode === "sources" && <SourcesMode sources={sources} />}
      </TabPanel>
      {results}
    </div>
  );
}

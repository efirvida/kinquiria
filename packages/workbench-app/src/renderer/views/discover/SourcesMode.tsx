import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { nameOf } from "../library/types";
import { Notice, Segment, usePopover } from "./controls";
import { ImportReport } from "./ImportReport";
import type { Sources } from "./useSources";

/** Reused in the seed line and the results line: no second destination state or extra form region. */
export function DestinationChoice({ sources }: { sources: Sources }) {
  const menu = usePopover();
  return (
    <div className="destination-choice" ref={menu.root}>
      <button
        className="btn btn-ghost btn-sm lnk"
        type="button"
        ref={menu.button}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={() => menu.setOpen(!menu.open)}
      >
        change
      </button>
      {menu.open && (
        <div className="menu" role="menu" aria-label="Destination library">
          {sources.destinations.map((location) => (
            <button
              className="menu-item"
              type="button"
              role="menuitemradio"
              aria-checked={sources.destination === location.id}
              key={location.id}
              title={location.id}
              onClick={() => {
                sources.setDestination(location.id);
                menu.setOpen(false);
                menu.button.current?.focus();
              }}
            >
              <Icon name="library" />
              {nameOf(location)}
              <Icon name="check" className="check" />
            </button>
          ))}
          {!sources.destinations.length && (
            <p className="menu-note">No library in the path accepts imports.</p>
          )}
        </div>
      )}
    </div>
  );
}

export function SourcesMode({ sources }: { sources: Sources }) {
  const reason = !sources.canChoose
    ? "Native file choice is available only in the desktop app. Drop a project file path to import it here"
    : undefined;
  const drop = (data: DataTransfer) => {
    const uri = data
      .getData("text/uri-list")
      .split("\n")
      .find((line) => line && !line.startsWith("#"));
    const plain = data.getData("text/plain").trim();
    let path = plain;
    if (uri?.startsWith("file://")) {
      try {
        path = decodeURIComponent(new URL(uri).pathname);
      } catch {
        path = "";
      }
    }
    // Browsers expose a File's name, not its filesystem path. Never pretend that name is a project path.
    if (path) void sources.run(path);
    else if (sources.canChoose) void sources.choose();
  };
  return (
    <section className="src" aria-label="Import sources and expand them">
      <div className="src-top">
        {/* biome-ignore lint/a11y/useSemanticElements: retain the mockup's drop div group */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: retain the mockup's drop group; native dialog is an optional desktop pointer affordance */}
        <div
          className="drop"
          role="group"
          aria-label="Add sources"
          {...(reason ? unavailable(reason) : {})}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            drop(e.dataTransfer);
          }}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest("button, .menu") && sources.canChoose)
              void sources.choose();
          }}
        >
          <Icon name="upload" size="lg" />
          <p className="drop-t">Drop a .bib, RIS, CSL-JSON, PDFs or a folder</p>
          <button
            className="btn btn-sm"
            type="button"
            {...(reason ? unavailable(reason) : {})}
            onClick={() => {
              if (sources.canChoose) void sources.choose();
            }}
          >
            <Icon name="library" />
            Choose from library…
          </button>
        </div>
        {sources.state.state === "done" ? (
          <ImportReport
            report={sources.state.report}
            file={sources.state.file}
            ts={sources.state.ts}
          />
        ) : (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: retain the mockup's labelled report div
          <div className="report" aria-label="Import report">
            <p className="report-line">
              {sources.state.state === "running" ? "Importing…" : "No file imported yet."}
            </p>
            <Notice error={sources.state.state === "failed" ? sources.state.error : undefined} />
          </div>
        )}
      </div>
      <div className="expand">
        <div className="expand-head">
          <h2>Expand from your seeds</h2>
          <span className="grow" />
          <span className="meta">
            <b>{sources.seeds}</b> imported, accepted as seeds ·{" "}
            <DestinationChoice sources={sources} />
          </span>
        </div>
        <div className="expand-row">
          <span className="field-label">Direction</span>
          <Segment<"references" | "citations" | "both">
            label="Direction"
            values={[
              { value: "references", label: "References", icon: "arrow-left" },
              { value: "citations", label: "Citations", icon: "arrow-right" },
              { value: "both", label: "Both" },
            ]}
            value={sources.direction}
            onChange={sources.setDirection}
          />
          <span className="field-label">Depth</span>
          <Segment<number>
            label="Depth"
            values={[1, 2, 3].map((value) => ({ value, label: String(value) }))}
            value={sources.depth}
            onChange={sources.setDepth}
          />
          <label className="field-label" htmlFor="x-budget">
            Budget
          </label>
          <input
            className="input num"
            id="x-budget"
            value={sources.budget}
            onChange={(e) => sources.setBudget(e.target.value)}
            inputMode="numeric"
            aria-label="Request budget"
          />
          <span className="muted">requests</span>
          <span className="grow" />
          <button
            className="btn btn-primary"
            type="button"
            id="expand-go"
            disabled={!sources.destination}
            aria-busy={sources.expanding}
            onClick={() => void sources.expand()}
          >
            <Icon name="network" />
            Expand
          </button>
        </div>
        {sources.expansion && (
          <p className="frontier">
            <Icon name="history" />
            Last expansion:{" "}
            {sources.expansion.direction === "both"
              ? "both directions"
              : sources.expansion.direction}{" "}
            · depth {sources.expansion.depth} · {sources.expansion.used} of{" "}
            {sources.expansion.budget} requests · stopped: {sources.expansion.stoppedBy}
            {sources.expansion.stoppedBy === "offline"
              ? " — no network grant; nothing was sent."
              : ""}
          </p>
        )}
        <Notice error={sources.error ?? sources.seedError} />
      </div>
    </section>
  );
}

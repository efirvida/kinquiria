import { HREF, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import { isReadOnly, type Location, nameOf } from "./types";

const STATE: Record<
  Location["status"],
  { tone: Tone; icon: "check-circle" | "link-off" | "alert" | "info"; words: string }
> = {
  ok: { tone: "on", icon: "check-circle", words: "Ready" },
  missing: { tone: "warn", icon: "link-off", words: "Missing" },
  id_mismatch: { tone: "warn", icon: "alert", words: "Id mismatch" },
  unnamed: { tone: "off", icon: "info", words: "Unnamed" },
};

export function LibrarySwitcher({
  path,
  selected,
  onSelect,
}: {
  path: readonly Location[];
  selected: string | null;
  onSelect(id: string | null): void;
}) {
  const route = useRoute();
  const readable = path.filter((location) => location.status === "ok");
  const total = readable.reduce((sum, location) => sum + (location.sourceCount ?? 0), 0);
  return (
    <>
      <div className="panel-head">
        <h2 className="panel-title">Library</h2>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region */}
      <section className="panel-body" aria-label="Libraries in this project" tabIndex={0}>
        <div className="panel-section">
          <div className="section-label" id="libs-label">
            Libraries
          </div>
          <ul className="lib-list" aria-labelledby="libs-label">
            <li>
              <button
                className="lib-row"
                type="button"
                aria-current={selected === null}
                onClick={() => onSelect(null)}
              >
                <span className="lib-line">
                  <Icon name="layers" />
                  <span className="lib-name">All libraries in the path</span>
                  <span
                    className="lib-count"
                    title={`${total} sources in the ${readable.length} readable libraries`}
                  >
                    {total}
                  </span>
                </span>
                <span className="lib-sub">
                  {path.length} in path order, {readable.length} readable
                </span>
              </button>
            </li>
            {path.map((location) => {
              const state = STATE[location.status];
              return (
                <li key={location.id}>
                  <button
                    className="lib-row"
                    type="button"
                    aria-current={selected === location.id}
                    title={`${nameOf(location)} · id ${location.id}`}
                    onClick={() => onSelect(location.id)}
                  >
                    <span className="lib-line">
                      <Icon name="library" />
                      <span className="lib-name">{nameOf(location)}</span>
                      <span className="lib-count">{location.sourceCount ?? "—"}</span>
                    </span>
                    <span className="lib-sub">
                      <StatusLabel tone={state.tone} icon={state.icon}>
                        {state.words}
                      </StatusLabel>
                      {isReadOnly(location) && (
                        <span className="lock" title="This project reads it and never writes to it">
                          <Icon name="lock" />
                          Read-only
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="panel-actions">
            <a className="btn btn-sm" href={HREF.manage}>
              <Icon name="sliders" />
              Manage libraries…
            </a>
          </div>
          <div className="panel-actions">
            <a className="btn btn-sm" href={HREF.import}>
              <Icon name="folder-open" />
              Import a folder of PDFs…
            </a>
          </div>
        </div>
        <div className="panel-section">
          <div className="section-label">Discover</div>
          <nav className="tree" aria-label="Discover">
            <a
              className="tree-row"
              href={HREF.discover}
              aria-current={route === "discover" ? "page" : undefined}
            >
              <Icon name="compass" />
              <span className="label">Search literature</span>
            </a>
          </nav>
        </div>
      </section>
    </>
  );
}

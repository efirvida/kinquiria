import { useEvent, useRequest } from "../../bridge/bridge";
import { HREF, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import { unavailable } from "../../ui/Unavailable";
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
  onSaved,
}: {
  path: readonly Location[];
  selected: string | null;
  onSelect(id: string | null): void;
  onSaved?(id: string): void;
}) {
  const route = useRoute();
  const saved = useRequest("discover.saved.list", {});
  useEvent("discover.changed", saved.reload);
  const readable = path.filter((location) => location.status === "ok");
  const total = readable.reduce((sum, location) => sum + (location.sourceCount ?? 0), 0);
  return (
    <>
      <div className="panel-head">
        <h2 className="panel-title">Library</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Add reference"
          {...unavailable("Adding one reference has no server method")}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="panel-body">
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
        <div className="panel-section">
          <div className="section-label">Vocabulary</div>
          <nav className="tree" aria-label="Vocabulary">
            {(
              [
                { name: "Keywords", icon: "tag" },
                { name: "Review queue", icon: "inbox" },
                { name: "Taxonomy", icon: "list-tree" },
                { name: "Keyword map", icon: "scatter" },
              ] as const
            ).map((item) => (
              <a
                key={item.name}
                className="tree-row"
                role="link"
                {...unavailable(`${item.name} view`)}
              >
                <Icon name={item.icon} />
                <span className="label">{item.name}</span>
              </a>
            ))}
          </nav>
        </div>
        <div className="panel-section">
          <div className="section-label">Saved searches</div>
          <ul className="tree" aria-label="Saved searches">
            {saved.data?.saved.map((item) => (
              <li key={item.id}>
                <button
                  className="tree-row saved-search"
                  type="button"
                  onClick={() => onSaved?.(item.id)}
                >
                  <Icon name="bookmark" />
                  <span className="label">{item.name}</span>
                  <span className="trail">
                    {item.newCount ? (
                      <span
                        className="chip chip-selected"
                        title={`${item.newCount} new results since the last visit`}
                      >
                        {item.newCount} new
                      </span>
                    ) : (
                      <span className="badge-count">{item.count ?? 0}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

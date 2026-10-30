import { Fragment, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { go, HREF, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import { StatusLabel, type Tone } from "../../ui/StatusLabel";
import { unavailable } from "../../ui/Unavailable";
import { isReadOnly, isWritable, type Location, nameOf } from "./types";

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
  keywordGroupCount,
  pendingProposals,
  taxonomyVersion,
}: {
  path: readonly Location[];
  selected: string | null;
  onSelect(id: string | null): void;
  onSaved?(id: string): void;
  keywordGroupCount?: number | undefined;
  /** Proposals waiting for a person in the project's vocabulary queue. */
  pendingProposals?: number | undefined;
  taxonomyVersion?: number | undefined;
}) {
  const route = useRoute();
  const importView = route === "import";
  const registryView = route === "manage" || route === "same-work";
  const contextPanel = importView || registryView;
  const [addOpen, setAddOpen] = useState(true);
  const saved = useRequest("discover.saved.list", {});
  useEvent("discover.changed", saved.reload);
  const analytical =
    route === "library" ||
    route === "bibliometrics" ||
    route === "keywords" ||
    route === "discover";
  const active = path.find((location) => location.id === selected);
  const contextActive =
    path.find((location) => location.id === selected && isWritable(location)) ??
    (contextPanel ? path.find(isWritable) : undefined);
  const contextId = contextActive?.id;
  const collections = useRequest(
    "library.bibliometrics",
    analytical && active?.status === "ok" ? { libraryId: active.id } : null,
  );
  useEvent("library.changed", collections.reload);
  const collectionIds =
    collections.data?.libraryId === selected ? collections.data.choices.collections : [];
  const aggregateCount = path.every((location) => location.sourceCount !== undefined)
    ? path.reduce((total, location) => total + (location.sourceCount ?? 0), 0)
    : undefined;
  const pathCount = path.some((location) => location.sourceCount !== undefined)
    ? path.reduce((total, location) => total + (location.sourceCount ?? 0), 0)
    : undefined;
  const readableCount = path.filter((location) => location.status === "ok").length;
  return (
    <>
      <div className="panel-head">
        <h2 className="panel-title">Library</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={contextPanel ? "Add to the library" : "Add reference"}
          aria-expanded={importView ? addOpen : undefined}
          aria-controls={importView ? "add-menu" : undefined}
          onClick={importView ? () => setAddOpen((open) => !open) : undefined}
          {...(importView ? {} : unavailable("Adding one reference has no server method"))}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div
        className="panel-body"
        {...(importView
          ? { role: "region", "aria-label": "Libraries and add menu", tabIndex: 0 }
          : registryView
            ? { role: "region", "aria-label": "Libraries in this project", tabIndex: 0 }
            : {})}
      >
        {importView && (
          <div className="panel-section" hidden={!addOpen}>
            <div className="section-label" id="add-label">
              Add to the library
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this menu group as role=group (docs/design/mockups/library.html) */}
            <div className="tree" id="add-menu" role="group" aria-labelledby="add-label">
              <button
                className="tree-row"
                type="button"
                {...unavailable("Adding a reference has no server method")}
              >
                <Icon name="plus" />
                <span className="label">Add a reference…</span>
              </button>
              <button
                className="tree-row"
                type="button"
                {...unavailable("BibTeX file import has no server method")}
              >
                <Icon name="upload" />
                <span className="label">Import a .bib file…</span>
              </button>
              <button
                className="tree-row"
                type="button"
                aria-current="true"
                onClick={() => go("import")}
              >
                <Icon name="folder-open" />
                <span className="label">Import a folder of PDFs…</span>
              </button>
            </div>
          </div>
        )}
        <div className="panel-section">
          <div className="section-label" id="libs-label">
            Libraries
          </div>
          {analytical ? (
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this list as role=tree (docs/design/mockups/library.html)
            <ul className="tree" role="tree" aria-label="Libraries and collections">
              <li
                className="tree-row"
                role="treeitem"
                aria-level={1}
                aria-selected={selected === null}
                tabIndex={selected === null ? 0 : -1}
                onClick={() => onSelect(null)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(null);
                  }
                  if (
                    event.key === "ArrowDown" ||
                    event.key === "ArrowUp" ||
                    event.key === "Home" ||
                    event.key === "End"
                  ) {
                    event.preventDefault();
                    const items = Array.from(
                      event.currentTarget.parentElement!.querySelectorAll<HTMLElement>(
                        '[role="treeitem"]',
                      ),
                    );
                    const index = items.indexOf(event.currentTarget);
                    const next =
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? items.length - 1
                          : Math.max(
                              0,
                              Math.min(
                                items.length - 1,
                                index + (event.key === "ArrowDown" ? 1 : -1),
                              ),
                            );
                    items.forEach((item, i) => {
                      item.tabIndex = i === next ? 0 : -1;
                    });
                    items[next]?.focus();
                  }
                }}
              >
                <span className="twisty-gap" />
                <Icon name="library" />
                <span className="label">All libraries in the path</span>
                <span className="trail">
                  <span className="badge-count">{aggregateCount ?? "—"}</span>
                </span>
              </li>
              {path.map((location) => (
                <Fragment key={location.id}>
                  <li
                    className="tree-row"
                    role="treeitem"
                    aria-level={1}
                    aria-expanded={location.id === selected}
                    aria-selected={location.id === selected}
                    tabIndex={location.id === selected ? 0 : -1}
                    {...(location.status === "ok"
                      ? {}
                      : unavailable(`${nameOf(location)}: ${STATE[location.status].words}`))}
                    onClick={() => {
                      if (location.status === "ok") onSelect(location.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (location.status === "ok") onSelect(location.id);
                      }
                      if (
                        event.key === "ArrowDown" ||
                        event.key === "ArrowUp" ||
                        event.key === "Home" ||
                        event.key === "End"
                      ) {
                        event.preventDefault();
                        const items = Array.from(
                          event.currentTarget.parentElement!.querySelectorAll<HTMLElement>(
                            '[role="treeitem"]',
                          ),
                        );
                        const index = items.indexOf(event.currentTarget);
                        const next =
                          event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? items.length - 1
                              : Math.max(
                                  0,
                                  Math.min(
                                    items.length - 1,
                                    index + (event.key === "ArrowDown" ? 1 : -1),
                                  ),
                                );
                        items.forEach((item, i) => {
                          item.tabIndex = i === next ? 0 : -1;
                        });
                        items[next]?.focus();
                      }
                    }}
                  >
                    <Icon
                      name={location.id === selected ? "chevron-down" : "chevron-right"}
                      className="twisty"
                    />
                    <Icon name="library" />
                    <span className="label">{nameOf(location)}</span>
                    <span className="trail">
                      {isReadOnly(location) && <Icon name="lock" />}
                      <span className="badge-count">{location.sourceCount ?? "—"}</span>
                    </span>
                  </li>
                  {location.id === selected &&
                    collectionIds.map((id) => (
                      <li
                        key={id}
                        className="tree-row literature-collection"
                        role="treeitem"
                        aria-level={2}
                        tabIndex={0}
                        {...unavailable(
                          `Collection ${id}: collection names and sidebar scoping have no server method`,
                        )}
                      >
                        <span className="twisty-gap" />
                        <Icon name="folder" />
                        <span className="label">{id}</span>
                      </li>
                    ))}
                </Fragment>
              ))}
            </ul>
          ) : (
            <>
              <ul className="lib-list" aria-labelledby="libs-label">
                <li>
                  <button
                    className="lib-row"
                    type="button"
                    aria-disabled="true"
                    aria-describedby="library-context-unavailable"
                  >
                    <span className="lib-line">
                      <Icon name="layers" />
                      <span className="lib-name">All libraries in the path</span>
                      <span className="lib-count">{pathCount ?? "—"}</span>
                    </span>
                    <span className="lib-sub">
                      {path.length} in path order, {readableCount} readable
                    </span>
                  </button>
                </li>
                {path.map((location) => {
                  const state = STATE[location.status];
                  const reason =
                    location.status !== "ok"
                      ? `${nameOf(location)}: ${state.words}`
                      : isReadOnly(location)
                        ? `${nameOf(location)} is read-only`
                        : undefined;
                  return (
                    <li key={location.id}>
                      <button
                        className="lib-row"
                        type="button"
                        aria-current={contextId === location.id ? "true" : undefined}
                        title={`${nameOf(location)} · id ${location.id}`}
                        {...(reason === undefined ? {} : unavailable(reason))}
                        onClick={() => {
                          if (isWritable(location)) onSelect(location.id);
                        }}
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
                            <span
                              className="lock"
                              title="This project reads it and never writes to it"
                            >
                              <Icon name="lock" />
                              Read-only
                            </span>
                          )}
                          {importView && contextId === location.id && isWritable(location) && (
                            <span className="lock">Import destination</span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="meta" id="library-context-unavailable">
                Other library contexts are unavailable in this mockup. Switching context keeps the
                active functional view; it never opens another tab.
                {registryView ? " Registry and Same work show project-wide library metadata." : ""}
              </p>
            </>
          )}
          {registryView && (
            <div className="panel-actions">
              <button className="btn btn-sm" type="button" onClick={() => go("manage")}>
                <Icon name="sliders" />
                Manage libraries…
              </button>
            </div>
          )}
        </div>
        {!contextPanel && (
          <>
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
                    { name: "Keywords", icon: "tag", route: "keywords" },
                    { name: "Review queue", icon: "inbox", route: "review-queue" },
                    { name: "Taxonomy", icon: "list-tree", route: "taxonomy" },
                    { name: "Keyword map", icon: "scatter", route: null },
                  ] as const
                ).map((item) => (
                  <a
                    key={item.name}
                    className="tree-row"
                    href={item.route === null ? undefined : HREF[item.route]}
                    aria-current={route === item.route ? "page" : undefined}
                    {...(item.route === null
                      ? { role: "link", ...unavailable(`${item.name} view`) }
                      : {})}
                  >
                    <Icon name={item.icon} />
                    <span className="label">{item.name}</span>
                    {item.route === "review-queue" && pendingProposals !== undefined && (
                      <span className="trail">
                        <span
                          className="chip chip-selected"
                          title={`${pendingProposals} proposals pending a person`}
                        >
                          {pendingProposals}
                        </span>
                      </span>
                    )}
                    {item.route === "taxonomy" && taxonomyVersion !== undefined && (
                      <span className="trail">
                        <span className="badge-count" title="Current version">
                          v{taxonomyVersion}
                        </span>
                      </span>
                    )}
                    {item.route === "keywords" &&
                      (route === "keywords" || route === "review-queue") &&
                      keywordGroupCount !== undefined && (
                        <span className="trail">
                          <span
                            className="badge-count"
                            title={`${keywordGroupCount} keyword groups`}
                          >
                            {keywordGroupCount}
                          </span>
                        </span>
                      )}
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
          </>
        )}
      </div>
    </>
  );
}

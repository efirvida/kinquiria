import { Fragment, useCallback, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF, useRoute } from "../../route";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { useDismiss } from "../../ui/useDismiss";
import { kindLabel } from "./bibliometrics";
import { isReadOnly, isWritable, type Location, nameOf } from "./types";

const STATE: Record<Location["status"], string> = {
  ok: "Ready",
  missing: "Missing",
  id_mismatch: "Id mismatch",
  unnamed: "Unnamed",
};

/** The pages that draw the library tree's selection: those whose mockup has data-current="references". */
const REFERENCE_ROUTES: ReadonlySet<string> = new Set([
  "library",
  "bibliometrics",
  "manage",
  "import",
  "reader",
]);

/** Arrow keys, Home and End move the roving focus inside a tree; Enter and Space activate the row. */
function treeKeys(event: React.KeyboardEvent<HTMLElement>, activate: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    activate();
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const items = Array.from(
    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [],
  );
  const index = items.indexOf(event.currentTarget);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : Math.max(0, Math.min(items.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
  items.forEach((item, i) => {
    item.tabIndex = i === next ? 0 : -1;
  });
  items[next]?.focus();
}

export function LibrarySwitcher({
  path,
  selected,
  workKind,
  onSelect,
  onSaved,
  keywordGroupCount,
  pendingProposals,
  waitingDocuments,
  taxonomyCount,
}: {
  path: readonly Location[];
  selected: string | null;
  /** The document kind chosen under the selected library (Bibliometrics' key), or none. */
  workKind?: string | undefined;
  onSelect(id: string | null, workKind?: string): void;
  onSaved?(id: string): void;
  keywordGroupCount?: number | undefined;
  /** Proposals waiting for a person in the project's vocabulary queue. */
  pendingProposals?: number | undefined;
  /** Documents waiting for a person to add them to a library (the Imports section's count). */
  waitingDocuments?: number | undefined;
  /** Themes in the project's taxonomy (the number the Taxonomy row opens). */
  taxonomyCount?: number | undefined;
}) {
  const route = useRoute();
  const [addOpen, setAddOpen] = useState(false);
  const [addFailure, setAddFailure] = useState<string>();
  const bridge = useBridge();
  const addAnchor = useRef<HTMLDivElement>(null);
  const closeAdd = useCallback(() => setAddOpen(false), []);
  useDismiss(addOpen, addAnchor, closeAdd);
  // The .bib file goes to the library the side panel has selected, or else the first one that accepts imports.
  const destination =
    path.find((location) => location.id === selected && isWritable(location)) ??
    path.find(isWritable);
  // The menu stays open, so the reason or the report is read in it.
  const [addReport, setAddReport] = useState<string>();
  const importBib = async (libraryId: string) => {
    setAddFailure(undefined);
    setAddReport(undefined);
    // The file chooser exists only in the desktop app: the browser build says so in words.
    if (window.workbench === undefined) {
      setAddFailure("Importing a .bib file is not yet available here: it needs the desktop app");
      return;
    }
    try {
      const picked = await (
        bridge as unknown as {
          request(method: "dialog.chooseFile", params: object): Promise<string | null>;
        }
      ).request("dialog.chooseFile", {});
      if (picked === null) return;
      const done = await bridge.request("library.importFile", { path: picked, libraryId });
      const name = picked.split(/[\\/]/).pop() ?? picked;
      setAddReport(
        `${name}: ${done.entries} ${done.entries === 1 ? "entry" : "entries"}, ${done.identified} identified, ${done.alreadyInInbox} already in Documents to review, ${done.nothingRead} nothing read.`,
      );
    } catch (failure) {
      setAddFailure(messageOf(failure));
    }
  };
  const saved = useRequest("discover.saved.list", {});
  useEvent("discover.changed", saved.reload);
  const active = path.find((location) => location.id === selected);
  // The document kinds of the open library, counted as Bibliometrics counts them.
  const kinds = useRequest(
    "library.bibliometrics",
    active?.status === "ok" ? { libraryId: active.id } : null,
  );
  useEvent("library.changed", kinds.reload);
  const kindRows =
    kinds.data?.libraryId === selected
      ? kinds.data.byKind.rows.filter((row) => row.count > 0)
      : undefined;
  const aggregateCount = path.every((location) => location.sourceCount !== undefined)
    ? path.reduce((total, location) => total + (location.sourceCount ?? 0), 0)
    : undefined;
  const showSelection = REFERENCE_ROUTES.has(route);
  const rovingKey = !showSelection || selected === null ? "all" : `${selected}/${workKind ?? ""}`;
  return (
    <>
      <div className="panel-head">
        <h2 className="panel-title">Library</h2>
        <div className="menu-anchor" ref={addAnchor}>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="lib-add"
            aria-haspopup="menu"
            aria-expanded={addOpen}
            aria-controls="lib-add-menu"
            aria-label="Add to the library"
            title="Add to the library"
            onClick={() => setAddOpen((open) => !open)}
          >
            <Icon name="plus" />
          </button>
          <div
            className="menu"
            id="lib-add-menu"
            role="menu"
            aria-label="Add to the library"
            hidden={!addOpen}
          >
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              {...unavailable("Adding a reference has no server method")}
            >
              <Icon name="plus" />
              Add a reference…
            </button>
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              {...(destination === undefined
                ? unavailable("No library in the path accepts imports.")
                : {})}
              onClick={() => {
                if (destination !== undefined) void importBib(destination.id);
              }}
            >
              <Icon name="upload" />
              Import a .bib file…
            </button>
            <a
              className="menu-item"
              role="menuitem"
              href={HREF.import}
              onClick={() => setAddOpen(false)}
            >
              <Icon name="folder-open" />
              Import a folder of PDFs…
            </a>
            {addFailure !== undefined && (
              <p className="menu-note" role="alert">
                {addFailure}
              </p>
            )}
            {addReport !== undefined && (
              <p className="menu-note" role="status">
                {addReport}
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <div className="section-label" id="libs-label">
            Libraries
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this list as role=tree (docs/design/mockups/library-sidepanel.js) */}
          <ul className="tree" role="tree" aria-label="Libraries and collections">
            <li
              className="tree-row"
              role="treeitem"
              aria-level={1}
              aria-selected={showSelection && selected === null}
              tabIndex={rovingKey === "all" ? 0 : -1}
              onClick={() => onSelect(null)}
              onKeyDown={(event) => treeKeys(event, () => onSelect(null))}
            >
              <span className="twisty-gap" />
              <Icon name="library" />
              <span className="label">All libraries in the path</span>
              <span className="trail">
                <span className="badge-count">{aggregateCount ?? "—"}</span>
              </span>
            </li>
            {path.map((location) => {
              const open = location.id === selected;
              const activate = () => {
                if (location.status === "ok") onSelect(location.id);
              };
              return (
                <Fragment key={location.id}>
                  <li
                    className="tree-row"
                    role="treeitem"
                    aria-level={1}
                    aria-expanded={open}
                    aria-selected={showSelection && open && workKind === undefined}
                    tabIndex={rovingKey === `${location.id}/` ? 0 : -1}
                    {...(location.status === "ok"
                      ? {}
                      : unavailable(`${nameOf(location)}: ${STATE[location.status]}`))}
                    {...(isReadOnly(location) ? { title: "Read-only" } : {})}
                    onClick={activate}
                    onKeyDown={(event) => treeKeys(event, activate)}
                  >
                    <Icon name={open ? "chevron-down" : "chevron-right"} className="twisty" />
                    <Icon name="library" />
                    <span className="label">{nameOf(location)}</span>
                    <span className="trail">
                      {isReadOnly(location) && <Icon name="lock" />}
                      <span className="badge-count">{location.sourceCount ?? "—"}</span>
                    </span>
                  </li>
                  {open && location.status === "ok" && kindRows === undefined && (
                    <li
                      className="tree-row literature-collection"
                      role="treeitem"
                      aria-level={2}
                      tabIndex={-1}
                      aria-selected={false}
                      {...(kinds.error === undefined
                        ? unavailable("Document types")
                        : { "aria-disabled": true, title: kinds.error })}
                    >
                      <span className="twisty-gap" />
                      <Icon name="folder" />
                      <span className="label">
                        {kinds.error === undefined
                          ? "Loading document types…"
                          : "Document types unavailable"}
                      </span>
                    </li>
                  )}
                  {open &&
                    kindRows?.map((row) => {
                      const choose = () => onSelect(location.id, row.key);
                      return (
                        <li
                          key={row.key}
                          className="tree-row literature-collection"
                          role="treeitem"
                          aria-level={2}
                          aria-selected={showSelection && workKind === row.key}
                          tabIndex={rovingKey === `${location.id}/${row.key}` ? 0 : -1}
                          onClick={choose}
                          onKeyDown={(event) => treeKeys(event, choose)}
                        >
                          <span className="twisty-gap" />
                          <Icon name="folder" />
                          <span className="label">{kindLabel(row.key)}</span>
                          <span className="trail">
                            <span className="badge-count">{row.count}</span>
                          </span>
                        </li>
                      );
                    })}
                </Fragment>
              );
            })}
          </ul>
        </div>
        <div className="panel-section">
          <div className="section-label">Vocabulary</div>
          <nav className="tree" aria-label="Vocabulary">
            {(
              [
                { name: "Keywords", icon: "tag", route: "keywords" },
                { name: "Review queue", icon: "inbox", route: "review-queue" },
                { name: "Taxonomy", icon: "list-tree", route: "taxonomy" },
                { name: "Vocabulary map", icon: "scatter", route: "vocabulary-map" },
              ] as const
            ).map((item) => (
              <a
                key={item.name}
                className="tree-row"
                href={HREF[item.route]}
                aria-current={route === item.route ? "page" : undefined}
              >
                <Icon name={item.icon} />
                <span className="label">{item.name}</span>
                {item.route === "review-queue" && pendingProposals !== undefined && (
                  <span className="trail">
                    <span
                      className="chip chip-selected"
                      title={`${pendingProposals} ${pendingProposals === 1 ? "proposal waits" : "proposals wait"} for a person`}
                    >
                      {pendingProposals}
                    </span>
                  </span>
                )}
                {item.route === "taxonomy" && taxonomyCount !== undefined && (
                  <span className="trail">
                    <span
                      className="badge-count"
                      title={`${taxonomyCount} ${taxonomyCount === 1 ? "theme" : "themes"}`}
                    >
                      {taxonomyCount}
                    </span>
                  </span>
                )}
                {item.route === "keywords" && keywordGroupCount !== undefined && (
                  <span className="trail">
                    <span
                      className="badge-count"
                      title={`${keywordGroupCount} ${keywordGroupCount === 1 ? "keyword" : "keywords"}`}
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
          <div className="section-label">Imports</div>
          <nav className="tree" aria-label="Imports">
            <a
              className="tree-row"
              href={HREF.imports}
              aria-current={route === "imports" ? "page" : undefined}
            >
              <Icon name="file-text" />
              <span className="label">Documents to review</span>
              {waitingDocuments !== undefined && (
                <span className="trail">
                  <span
                    className="chip chip-selected"
                    title={
                      waitingDocuments === 1
                        ? "1 document waits for a person to add it to a library"
                        : `${waitingDocuments} documents wait for a person to add them to a library`
                    }
                  >
                    {waitingDocuments}
                  </span>
                </span>
              )}
            </a>
          </nav>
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

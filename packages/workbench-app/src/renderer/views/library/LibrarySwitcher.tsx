import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import {
  go,
  goImport,
  HREF,
  systematicHref,
  systematicPlace,
  useHash,
  useRoute,
} from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { kindLabel } from "./bibliometrics";
import { isReadOnly, type Location, nameOf } from "./types";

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

/** What waits for a person, as the teal chip of the side panel. */
const Waiting = ({ title, children }: { title: string; children: ReactNode }) => (
  <span className="chip chip-selected" title={title}>
    {children}
  </span>
);

/**
 * The Library side panel (docs/design/mockups/library-sidepanel.js), one for every page of the Library: Libraries,
 * Vocabulary, Imports, Discover, Saved searches, in the owner's order. Vocabulary, Imports and Saved searches are
 * folded and say in their title what waits; the one that holds the page on screen is open.
 */
export function LibrarySwitcher({
  path,
  selected,
  workKind,
  onSelect,
  onSaved,
  onAddReference,
  onImportBib,
  onZotero,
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
  onAddReference(): void;
  onImportBib(): void;
  onZotero(): void;
  keywordGroupCount?: number | undefined;
  /** Proposals waiting for a person in the project's vocabulary queue. */
  pendingProposals?: number | undefined;
  /** Documents waiting for a person to add them to a library (the Imports section's count). */
  waitingDocuments?: number | undefined;
  /** Themes in the project's taxonomy (the number the Taxonomy row opens). */
  taxonomyCount?: number | undefined;
}) {
  const { t, i18n } = useLingui();
  const route = useRoute();
  // The page of a theme is a page of the Taxonomy.
  const here = route === "theme" ? "taxonomy" : route;
  const saved = useRequest("discover.saved.list", {});
  useEvent("discover.changed", saved.reload);
  // The systematic reviews of the project: their section is there only when there is one (reviews.js).
  const reviews = useRequest("systematic.list", {});
  useEvent("systematic.changed", reviews.reload);
  useEvent("library.changed", reviews.reload);
  const place = systematicPlace(useHash());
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
  const number = (value: number | undefined) => (value === undefined ? "—" : i18n.number(value));
  // What the References table lists: a library that cannot be read adds nothing.
  const read = path.filter((location) => location.status === "ok");
  const aggregateCount = read.every((location) => location.sourceCount !== undefined)
    ? read.reduce((total, location) => total + (location.sourceCount ?? 0), 0)
    : undefined;
  const showSelection = REFERENCE_ROUTES.has(route);
  const rovingKey = !showSelection || selected === null ? "all" : `${selected}/${workKind ?? ""}`;
  const stateOf: Record<Location["status"], string> = {
    ok: t`Ready`,
    missing: t`Folder not found`,
    id_mismatch: t`The folder holds another library`,
    unnamed: t`Has no name yet`,
  };
  const add: readonly MenuRow[] = [
    { label: t`Add a reference…`, icon: "plus", run: onAddReference },
    { label: t`Import references (.bib, .ris)…`, icon: "upload", run: onImportBib },
    { label: t`Import from Zotero…`, icon: "book-open", run: onZotero },
    { label: t`Import a folder of PDFs…`, icon: "folder-open", run: () => goImport() },
    { label: t`Systematic review…`, icon: "list-checks", href: systematicHref("new") },
    "-",
    { label: t`Manage libraries…`, icon: "library", run: () => go("manage") },
  ];
  const proposals =
    pendingProposals === undefined || pendingProposals === 0 ? undefined : (
      <Waiting
        title={t`${plural(pendingProposals, { one: "# proposal waits for a person", other: "# proposals wait for a person" })}`}
      >
        {number(pendingProposals)}
      </Waiting>
    );
  const documents =
    waitingDocuments === undefined || waitingDocuments === 0 ? undefined : (
      <Waiting
        title={t`${plural(waitingDocuments, { one: "# document waits for a person to add it to a library", other: "# documents wait for a person to add them to a library" })}`}
      >
        {number(waitingDocuments)}
      </Waiting>
    );
  const news = (saved.data?.saved ?? []).reduce((total, item) => total + (item.newCount ?? 0), 0);
  const newResults = (n: number) => (
    <Waiting
      title={t`${plural(n, { one: "# new result since the last visit", other: "# new results since the last visit" })}`}
    >
      <Trans>{n} new</Trans>
    </Waiting>
  );
  const vocabulary = [
    {
      label: t`Keywords`,
      icon: "tag",
      route: "keywords",
      end: keywordGroupCount !== undefined && (
        <span
          className="badge-count"
          title={t`${plural(keywordGroupCount, { one: "# keyword", other: "# keywords" })}`}
        >
          {number(keywordGroupCount)}
        </span>
      ),
    },
    { label: t`Review queue`, icon: "inbox", route: "review-queue", end: proposals },
    {
      label: t`Taxonomy`,
      icon: "list-tree",
      route: "taxonomy",
      end: taxonomyCount !== undefined && (
        <span
          className="badge-count"
          title={t`${plural(taxonomyCount, { one: "# theme", other: "# themes" })}`}
        >
          {number(taxonomyCount)}
        </span>
      ),
    },
    { label: t`Vocabulary map`, icon: "scatter", route: "vocabulary-map", end: undefined },
  ] as const;
  const section = { className: "panel-section is-folded", summaryClass: "section-label" };
  return (
    <>
      <div className="panel-head">
        <h2 className="panel-title">
          <Trans>Library</Trans>
        </h2>
        <div className="menu-anchor">
          <MenuButton
            id="lib-add"
            name={t`Add to the library`}
            label={t`Add to the library`}
            rows={add}
          >
            <Icon name="plus" />
          </MenuButton>
        </div>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <div className="section-label">
            <Trans>Libraries</Trans>
          </div>
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this list as role=tree (docs/design/mockups/library-sidepanel.js) */}
          <ul className="tree" role="tree" aria-label={t`Libraries and collections`}>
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
              <span className="label">
                <Trans>All libraries</Trans>
              </span>
              <span className="trail">
                <span className="badge-count">{number(aggregateCount)}</span>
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
                      ? isReadOnly(location)
                        ? { title: t`Read-only` }
                        : {}
                      : { "aria-disabled": true, title: stateOf[location.status] })}
                    onClick={activate}
                    onKeyDown={(event) => treeKeys(event, activate)}
                  >
                    <Icon name={open ? "chevron-down" : "chevron-right"} className="twisty" />
                    <Icon name="library" />
                    <span className="label">{nameOf(location)}</span>
                    <span className="trail">
                      {isReadOnly(location) && <Icon name="lock" />}
                      <span className="badge-count">{number(location.sourceCount)}</span>
                    </span>
                  </li>
                  {open && location.status === "ok" && kindRows === undefined && (
                    <li
                      className="tree-row literature-collection"
                      role="treeitem"
                      aria-level={2}
                      tabIndex={-1}
                      aria-selected={false}
                      aria-disabled="true"
                      title={kinds.error}
                    >
                      <span className="twisty-gap" />
                      <Icon name="folder" />
                      <span className="label">
                        {kinds.error === undefined
                          ? t`Loading document types…`
                          : t`Document types unavailable`}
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
                            <span className="badge-count">{number(row.count)}</span>
                          </span>
                        </li>
                      );
                    })}
                </Fragment>
              );
            })}
          </ul>
        </div>
        <Fold
          {...section}
          label={t`Vocabulary`}
          end={proposals}
          opened={vocabulary.some((item) => item.route === here)}
        >
          <nav className="tree" aria-label={t`Vocabulary`}>
            {vocabulary.map((item) => (
              <a
                key={item.route}
                className="tree-row"
                href={HREF[item.route]}
                aria-current={here === item.route ? "page" : undefined}
              >
                <Icon name={item.icon} />
                <span className="label">{item.label}</span>
                {item.end !== undefined && item.end !== false && (
                  <span className="trail">{item.end}</span>
                )}
              </a>
            ))}
          </nav>
        </Fold>
        <Fold {...section} label={t`Imports`} end={documents} opened={route === "imports"}>
          <nav className="tree" aria-label={t`Imports`}>
            <a
              className="tree-row"
              href={HREF.imports}
              aria-current={route === "imports" ? "page" : undefined}
            >
              <Icon name="file-text" />
              <span className="label">
                <Trans>Documents to review</Trans>
              </span>
              {documents !== undefined && <span className="trail">{documents}</span>}
            </a>
          </nav>
        </Fold>
        {reviews.data !== undefined && reviews.data.reviews.length > 0 && (
          <Fold {...section} id="lib-reviews" label={t`Reviews`} opened={route === "systematic"}>
            <nav className="tree" aria-label={t`Reviews`}>
              {reviews.data.reviews.map(({ id, name, waiting }) => (
                <a
                  key={id}
                  className="tree-row"
                  href={systematicHref(id)}
                  aria-current={place?.id === id ? "page" : undefined}
                >
                  <Icon name="list-checks" />
                  <span className="label">{name}</span>
                  {waiting > 0 && (
                    <span className="trail">
                      <Waiting
                        title={t`${plural(waiting, { one: "# work waits for your decision", other: "# works wait for your decision" })}`}
                      >
                        {number(waiting)}
                      </Waiting>
                    </span>
                  )}
                </a>
              ))}
            </nav>
          </Fold>
        )}
        <div className="panel-section">
          <div className="section-label">
            <Trans>Discover</Trans>
          </div>
          <nav className="tree" aria-label={t`Discover`}>
            <a
              className="tree-row"
              href={HREF.discover}
              aria-current={route === "discover" ? "page" : undefined}
            >
              <Icon name="compass" />
              <span className="label">
                <Trans>Search literature</Trans>
              </span>
            </a>
          </nav>
        </div>
        <Fold
          {...section}
          label={t`Saved searches`}
          end={
            news > 0 ? (
              newResults(news)
            ) : (
              <span className="badge-count">{number(saved.data?.saved.length)}</span>
            )
          }
        >
          <ul className="tree" aria-label={t`Saved searches`}>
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
                      newResults(item.newCount)
                    ) : (
                      <span className="badge-count">{number(item.count ?? 0)}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Fold>
      </div>
    </>
  );
}

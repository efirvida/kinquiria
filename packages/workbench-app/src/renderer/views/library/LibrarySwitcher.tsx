import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useState } from "react";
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
import { Menu, MenuButton, type MenuRow } from "../../ui/Menu";
import { Tree, TreeRow, Twisty } from "../../ui/Tree";
import { kindLabel } from "./bibliometrics-data";
import { useLibraryRows } from "./LibraryManager";
import { isReadOnly, type Location, nameOf } from "./types";
import type { Program } from "./useBibImport";
import type { LibraryManagerState } from "./useLibraryManager";

/** The pages that draw the library tree's selection: those whose mockup has data-current="references". */
const REFERENCE_ROUTES: ReadonlySet<string> = new Set([
  "library",
  "bibliometrics",
  "manage",
  "import",
  "reader",
]);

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
  manager,
  workKind,
  onSelect,
  onSaved,
  onAddReference,
  onImportBib,
  onImportFrom,
  keywordGroupCount,
  pendingProposals,
  waitingDocuments,
  taxonomyCount,
  readingList,
  onReadingList,
}: {
  path: readonly Location[];
  selected: string | null;
  /** The document kind chosen under the selected library (Bibliometrics' key), or none. */
  workKind?: string | undefined;
  /** The libraries, for the right-click on one of them. */
  manager: LibraryManagerState;
  onSelect(id: string | null, workKind?: string): void;
  onSaved?(id: string): void;
  onAddReference(): void;
  onImportBib(): void;
  onImportFrom(program: Program): void;
  keywordGroupCount?: number | undefined;
  /** Proposals waiting for a person in the project's vocabulary queue. */
  pendingProposals?: number | undefined;
  /** Documents waiting for a person to add them to a library (the Imports section's count). */
  waitingDocuments?: number | undefined;
  /** The table shows what is to read. */
  readingList: boolean;
  onReadingList(): void;
  /** Themes in the project's taxonomy (the number the Taxonomy row opens). */
  taxonomyCount?: number | undefined;
}) {
  const { t, i18n } = useLingui();
  const route = useRoute();
  const rowsOf = useLibraryRows(manager, true);
  const [menuAt, setMenuAt] = useState<{
    location: Location;
    x: number;
    y: number;
    from: HTMLElement;
  }>();
  // The page of a theme is a page of the Taxonomy.
  const here = route === "theme" ? "taxonomy" : route;
  const saved = useRequest("discover.saved.list", {});
  useEvent("discover.changed", saved.reload);
  // The systematic reviews of the project: their section is there only when there is one (reviews.js).
  const reviews = useRequest("systematic.list", {});
  useEvent("systematic.changed", reviews.reload);
  useEvent("library.changed", reviews.reload);
  const reading = useRequest("reading.list", {});
  useEvent("reading.changed", reading.reload);
  const toRead = reading.data?.marks.filter(({ state }) => state === "to_read").length;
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
  const showSelection = REFERENCE_ROUTES.has(route) && !readingList;
  const stateOf: Record<Location["status"], string> = {
    ok: t`Ready`,
    missing: t`Folder not found`,
    id_mismatch: t`The folder holds another library`,
    unnamed: t`Has no name yet`,
  };
  const add: readonly MenuRow[] = [
    { label: t`Add a reference…`, icon: "plus", run: onAddReference },
    { label: t`Import references (.bib, .ris)…`, icon: "upload", run: onImportBib },
    { label: t`Import from Zotero…`, icon: "book-open", run: () => onImportFrom("zotero") },
    { label: t`Import from EndNote…`, icon: "book-open", run: () => onImportFrom("endnote") },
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
  const news = { new: 0, changed: 0 };
  for (const { newCount = 0, changedCount = 0 } of saved.data?.saved ?? []) {
    news.new += newCount;
    news.changed += changedCount;
  }
  const newResults = (n: number, changed: number) => (
    <Waiting title={t`Since the last visit`}>
      {n === 0 ? (
        <Trans>{changed} changed</Trans>
      ) : changed === 0 ? (
        <Trans>{n} new</Trans>
      ) : (
        <Trans>
          {n} new, {changed} changed
        </Trans>
      )}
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
    { label: t`Suggested keywords`, icon: "inbox", route: "review-queue", end: proposals },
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
            commands={t`Library`}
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
          <Tree label={t`Libraries`}>
            <TreeRow selected={showSelection && selected === null} onPick={() => onSelect(null)}>
              <Twisty open={undefined} />
              <Icon name="library" />
              <span className="label">
                <Trans>All libraries</Trans>
              </span>
              <span className="trail">
                <span className="badge-count">{number(aggregateCount)}</span>
              </span>
            </TreeRow>
            {path.map((location) => {
              const open = location.id === selected;
              return (
                <Fragment key={location.id}>
                  <TreeRow
                    open={open}
                    selected={showSelection && open && workKind === undefined}
                    {...(location.status === "ok"
                      ? isReadOnly(location)
                        ? { title: t`Read-only` }
                        : {}
                      : { "aria-disabled": true, title: stateOf[location.status] })}
                    onPick={() => {
                      if (location.status === "ok") onSelect(location.id);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      manager.select(location.id);
                      setMenuAt({
                        location,
                        x: event.clientX,
                        y: event.clientY,
                        from: event.currentTarget,
                      });
                    }}
                  >
                    <Twisty open={open} />
                    <Icon name="library" />
                    <span className="label">{nameOf(location)}</span>
                    <span className="trail">
                      {isReadOnly(location) && <Icon name="lock" />}
                      <span className="badge-count">{number(location.sourceCount)}</span>
                    </span>
                  </TreeRow>
                  {open && location.status === "ok" && kindRows === undefined && (
                    <TreeRow
                      className="literature-collection"
                      level={2}
                      selected={false}
                      aria-disabled="true"
                      title={kinds.error}
                      onPick={() => undefined}
                    >
                      <Twisty open={undefined} />
                      <Icon name="folder" />
                      <span className="label">
                        {kinds.error === undefined
                          ? t`Loading document types…`
                          : t`Document types unavailable`}
                      </span>
                    </TreeRow>
                  )}
                  {open &&
                    kindRows?.map((row) => (
                      <TreeRow
                        key={row.key}
                        className="literature-collection"
                        level={2}
                        selected={showSelection && workKind === row.key}
                        onPick={() => onSelect(location.id, row.key)}
                      >
                        <Twisty open={undefined} />
                        <Icon name="folder" />
                        <span className="label">{kindLabel(row.key)}</span>
                        <span className="trail">
                          <span className="badge-count">{number(row.count)}</span>
                        </span>
                      </TreeRow>
                    ))}
                </Fragment>
              );
            })}
          </Tree>
          {menuAt !== undefined && (
            <Menu
              label={t`This library`}
              at={menuAt}
              rows={rowsOf(menuAt.location)}
              onClose={(refocus) => {
                setMenuAt(undefined);
                if (refocus) menuAt.from.focus();
              }}
            />
          )}
          <nav className="tree" aria-label={t`To read, and themes`}>
            <a
              className="tree-row"
              href={HREF.library}
              aria-current={readingList ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                onReadingList();
              }}
            >
              <Icon name="bookmark" />
              <span className="label">
                <Trans>To read</Trans>
              </span>
              {toRead !== undefined && (
                <span className="trail">
                  <span
                    className="badge-count"
                    title={t`${plural(toRead, { one: "# reference to read", other: "# references to read" })}`}
                  >
                    {number(toRead)}
                  </span>
                </span>
              )}
            </a>
            <a
              className="tree-row"
              href={HREF.taxonomy}
              aria-current={here === "taxonomy" ? "page" : undefined}
            >
              <Icon name="list-tree" />
              <span className="label">
                <Trans>Themes</Trans>
              </span>
              {taxonomyCount !== undefined && (
                <span className="trail">
                  <span
                    className="badge-count"
                    title={t`${plural(taxonomyCount, { one: "# theme", other: "# themes" })}`}
                  >
                    {number(taxonomyCount)}
                  </span>
                </span>
              )}
            </a>
          </nav>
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
          <Fold
            {...section}
            id="lib-reviews"
            label={t`Systematic reviews`}
            opened={route === "systematic"}
          >
            <nav className="tree" aria-label={t`Systematic reviews`}>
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
            <a
              className="tree-row"
              href={systematicHref("new")}
              aria-current={place?.id === "new" ? "page" : undefined}
            >
              <Icon name="list-checks" />
              <span className="label">
                <Trans>Systematic review…</Trans>
              </span>
            </a>
          </nav>
        </div>
        <Fold
          {...section}
          label={t`Saved searches`}
          end={
            news.new + news.changed > 0 ? (
              newResults(news.new, news.changed)
            ) : (
              <span className="badge-count">{number(saved.data?.saved.length)}</span>
            )
          }
        >
          {saved.data?.saved.length === 0 && (
            <p className="empty">
              <Trans>
                Save a search among its results, and it can be repeated here for what is new.
              </Trans>
            </p>
          )}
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
                    {item.newCount || item.changedCount ? (
                      newResults(item.newCount ?? 0, item.changedCount ?? 0)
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

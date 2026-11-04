import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { panelId, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import { Unavailable, unavailableBecause } from "../../ui/Unavailable";
import { useDismiss } from "../../ui/useDismiss";
import { KeywordDock as KeywordPanel, KeywordTermEditor, Provenance } from "./KeywordDock";
import { KeywordScope, type KeywordScopeValue } from "./KeywordScope";
import {
  type KeywordFilter,
  type KeywordListRow,
  keywordGroupList,
  type ProvenanceIndex,
  provenanceIndex,
  rowMatches,
} from "./keyword-group-list";
import {
  buildKeywordIndex,
  type ConceptView,
  collectKeywordSources,
  type KeywordIndex,
} from "./keywords";
import { checkKeyword, checkLine, createKeyword, type KeywordCheck } from "./manual-keyword";
import { ProjectToggle } from "./ProjectToggle";
import { inProject, type ProjectItem } from "./project-selection";
import { EMPTY_SELECTION, move, pick, reconcile, type Selection } from "./selection";
import { termDraft } from "./term-editor";
import { isReadOnly, type Location, type SourceRow } from "./types";
import { projectItemsOf } from "./vocabulary-map";

export interface KeywordScreenState {
  readonly index?: KeywordIndex;
  readonly loading: boolean;
  readonly error?: string;
  /** The source rows the index was built from; absent while loading or when reading failed. */
  readonly sources?: readonly SourceRow[];
  /** The library's preferred terms (the protocol calls them concepts); absent while loading or when the list failed. */
  readonly concepts?: readonly ConceptView[];
  readonly conceptsError?: string;
  /** The origins of each keyword (`keywords.provenance`); absent until it has loaded. */
  readonly provenance?: ProvenanceIndex;
  /** The library the screen reads, or null for every library in the path. */
  readonly libraryId?: string | null;
  /** The name the screen shows for what it reads. */
  readonly scope?: string;
  /** Why nothing may be changed here, when the library is read-only. */
  readonly readOnly?: string;
  /** Every row of the scope (preferred terms and loose keywords), before the view's filters. */
  readonly rows?: readonly KeywordListRow[];
  /** The ids of the rows the list shows, in order: what a selection is made of. */
  readonly order?: readonly string[];
  /** What the project selects or cites, per row. */
  readonly projectItems?: ReadonlyMap<string, ProjectItem>;
}

type KeywordDockTab = "agent" | "keyword" | "review" | "claim";

const DOCK_TABS: readonly TabSpec<KeywordDockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "keyword", label: "Keyword", icon: "tag" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

const unavailableTitle = (reason: string) => `${reason} Not yet available.`;

/** The Filter menu, in the order and words of keywords.html. */
const FILTER_GROUPS: readonly {
  readonly note?: string;
  readonly items: readonly { readonly key: KeywordFilter; readonly label: string }[];
}[] = [
  {
    note: "Origin",
    items: [
      { key: "extracted", label: "Extracted from sources" },
      { key: "inferred", label: "Inferred by the agent" },
      { key: "manual", label: "Written by you" },
    ],
  },
  {
    items: [
      { key: "loose", label: "Not in a preferred term" },
      { key: "pending", label: "Has a pending proposal" },
    ],
  },
  {
    note: "In this project",
    items: [
      { key: "selected", label: "Selected by you" },
      { key: "cited", label: "Cited in the project" },
    ],
  },
];

export function Keywords({
  path,
  libraryId,
  selection,
  onSelect,
  onStateChange,
  banner,
}: {
  path: readonly Location[];
  libraryId: string | null;
  selection: Selection;
  onSelect(selection: Selection): void;
  onStateChange(state: KeywordScreenState): void;
  /** The archived-vocabulary banner, drawn above the toolbar once the project's old files were archived. */
  banner?: ReactNode;
}) {
  const bridge = useBridge();
  const [state, setState] = useState<KeywordScreenState>({ loading: true });
  const [filter, setFilter] = useState("");
  const [filters, setFilters] = useState<ReadonlySet<KeywordFilter>>(new Set());
  const [descending, setDescending] = useState(true);
  const [showVariants, setShowVariants] = useState(false);
  const [menu, setMenu] = useState<"filter" | "new">();
  const [dialog, setDialog] = useState<"term" | "keyword">();
  const [revision, setRevision] = useState(0);
  const [concepts, setConcepts] = useState<{
    readonly list?: readonly ConceptView[];
    readonly libraryId?: string;
    readonly error?: string;
  }>({});
  const [conceptRevision, setConceptRevision] = useState(0);
  // undefined until the rows arrive: then the view opens on the project's keywords when it has any (ADR-0038).
  const [scopeChoice, setScopeChoice] = useState<KeywordScopeValue>();
  const filterAnchor = useRef<HTMLDivElement>(null);
  const newAnchor = useRef<HTMLDivElement>(null);
  const rowsBody = useRef<HTMLTableSectionElement>(null);
  const origins = useRequest("keywords.provenance", libraryId === null ? {} : { libraryId });
  const proposals = useRequest(
    "vocabulary.proposals.list",
    libraryId === null ? { state: "pending" } : { state: "pending", libraryId },
  );
  const provenance = useMemo<ProvenanceIndex | undefined>(
    () => (origins.data === undefined ? undefined : provenanceIndex(origins.data.keywords)),
    [origins.data],
  );
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey stands for path
  const sourceLibraryIds = useMemo(
    () =>
      path
        .filter((location) => location.status === "ok" || location.status === "unnamed")
        .map((location) => location.id),
    [path, pathKey],
  );

  useEvent("project.changed", () => {
    setRevision((value) => value + 1);
    setConceptRevision((value) => value + 1);
  });
  useEvent("vocabulary.changed", () => setConceptRevision((value) => value + 1));
  useEvent("vocabulary.proposals.changed", proposals.reload);
  // The project's selection moved: the terms carry what the project selected, so read them again.
  useEvent("keywords.changed", () => {
    origins.reload();
    setConceptRevision((value) => value + 1);
  });
  useEvent("library.changed", origins.reload);
  useEvent("library.changed", ({ libraryId: changedId }) => {
    if (libraryId === null ? sourceLibraryIds.includes(changedId) : libraryId === changedId) {
      setRevision((value) => value + 1);
    }
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: another scope starts on its own default
  useEffect(() => setScopeChoice(undefined), [libraryId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey and revision are the triggers that reload the sources
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setState({ loading: true });
    const scope = libraryId === null ? {} : { libraryId };
    void collectKeywordSources(bridge, scope, sourceLibraryIds, controller.signal).then(
      (rows) => {
        if (!current) return;
        setState({ index: buildKeywordIndex(rows), sources: rows, loading: false });
      },
      (failure: unknown) => {
        if (!current || controller.signal.aborted) return;
        setState({ loading: false, error: messageOf(failure) });
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [bridge, libraryId, pathKey, revision, sourceLibraryIds]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: conceptRevision is the trigger that reloads the preferred terms
  useEffect(() => {
    let current = true;
    void bridge.request("vocabulary.concepts.list", libraryId === null ? {} : { libraryId }).then(
      (result) => {
        if (current)
          setConcepts({
            list: result.concepts,
            ...(result.libraryId === undefined ? {} : { libraryId: result.libraryId }),
          });
      },
      (failure: unknown) => {
        if (current) setConcepts({ error: messageOf(failure) });
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, conceptRevision, libraryId]);

  const location = path.find((item) => item.id === libraryId);
  // With one library in the path "every library" is that library, and the mockup names it (keywords.html).
  const only = libraryId === null && path.length === 1 ? path[0] : undefined;
  const scopeName =
    only !== undefined
      ? only.name || only.id
      : libraryId === null
        ? "All libraries in the path"
        : location?.name || location?.id || libraryId;
  const readOnly =
    location !== undefined && isReadOnly(location)
      ? `${scopeName} is read-only: this project reads it and never writes to it.`
      : undefined;

  // The library's keywords; a preferred term with no document appears only among the project's.
  const libraryRows = useMemo(
    () =>
      keywordGroupList(state.index?.groups ?? [], concepts.list ?? [], {
        includeEmpty: false,
        ...(provenance === undefined ? {} : { provenance }),
      }),
    [state.index, concepts.list, provenance],
  );
  const allRows = useMemo(
    () =>
      keywordGroupList(state.index?.groups ?? [], concepts.list ?? [], {
        includeEmpty: true,
        ...(provenance === undefined ? {} : { provenance }),
      }),
    [state.index, concepts.list, provenance],
  );
  const projectItems = useMemo(
    () => projectItemsOf(allRows, concepts.libraryId, provenance, libraryId),
    [allRows, concepts.libraryId, provenance, libraryId],
  );
  const inProjectRows = useMemo(
    () =>
      allRows.filter((row) => {
        const item = projectItems.get(row.id);
        return item !== undefined && inProject(item.state);
      }),
    [allRows, projectItems],
  );
  const loading =
    (state.index === undefined && state.error === undefined) ||
    (concepts.list === undefined && concepts.error === undefined);
  useEffect(() => {
    if (!loading && scopeChoice === undefined)
      setScopeChoice(inProjectRows.length > 0 ? "project" : "library");
  }, [loading, scopeChoice, inProjectRows.length]);
  const scope = scopeChoice ?? "library";

  // A form waits in a proposal of the review queue.
  const pendingForms = useMemo(() => {
    const held = new Map<string, number>();
    for (const proposal of proposals.data?.proposals ?? [])
      for (const form of proposal.forms) held.set(form, (held.get(form) ?? 0) + 1);
    return held;
  }, [proposals.data]);
  const pendingOf = (row: KeywordListRow) =>
    row.forms.reduce((total, form) => total + (pendingForms.get(form) ?? 0), 0);

  const scoped = scope === "project" ? inProjectRows : libraryRows;
  const visibleRows = useMemo(() => {
    const shown = scoped.filter((row) => {
      const item = projectItems.get(row.id);
      return rowMatches(row, filter, filters, {
        selected: item?.state.selected ?? false,
        cited: item?.state.cited.length ?? 0,
        pending: row.forms.some((form) => pendingForms.has(form)),
      });
    });
    return descending ? shown : [...shown].reverse();
  }, [scoped, projectItems, filter, filters, pendingForms, descending]);
  const order = useMemo(() => visibleRows.map((row) => row.id), [visibleRows]);
  const active = useMemo(() => reconcile(selection, order), [selection, order]);
  useEffect(() => {
    if (active !== selection && !loading) onSelect(active);
  }, [active, loading, onSelect, selection]);
  const selected = useMemo(() => new Set(active.selected), [active]);

  const screenState = useMemo<KeywordScreenState>(
    () => ({
      ...state,
      libraryId,
      scope: scopeName,
      ...(readOnly === undefined ? {} : { readOnly }),
      rows: allRows,
      order,
      projectItems,
      ...(provenance === undefined ? {} : { provenance }),
      ...(concepts.list === undefined ? {} : { concepts: concepts.list }),
      ...(concepts.error === undefined ? {} : { conceptsError: concepts.error }),
    }),
    [state, concepts, provenance, libraryId, scopeName, readOnly, allRows, order, projectItems],
  );
  useEffect(() => onStateChange(screenState), [onStateChange, screenState]);

  const close = () => setMenu(undefined);
  useDismiss(menu === "filter", filterAnchor, close);
  useDismiss(menu === "new", newAnchor, close);
  const toggleFilter = (key: KeywordFilter) => {
    setFilters((held) => {
      const next = new Set(held);
      if (!next.delete(key)) next.add(key);
      return next;
    });
    onSelect(EMPTY_SELECTION);
  };
  const omittedCount =
    libraryId === null
      ? path.filter((item) => item.status !== "ok" && item.status !== "unnamed").length
      : 0;
  const index = state.index;
  const termCount = libraryRows.filter((row) => row.kind === "term").length;

  return (
    <section className="keywords-view">
      {banner}
      <div className="toolbar kt-toolbar" role="toolbar" aria-label="Keyword filters">
        <KeywordScope
          library={libraryId === null && only === undefined ? "the path" : scopeName}
          total={loading ? undefined : libraryRows.length}
          inProject={loading ? undefined : inProjectRows.length}
          value={scope}
          onChange={(value) => {
            setScopeChoice(value);
            onSelect(EMPTY_SELECTION);
          }}
        />
        <div className="field">
          <Icon name="search" />
          <input
            className="input"
            type="search"
            placeholder="Filter keywords"
            aria-label="Filter keywords"
            value={filter}
            onChange={(event) => {
              setFilter(event.currentTarget.value);
              onSelect(EMPTY_SELECTION);
            }}
          />
        </div>
        <div className="kt-menu-anchor" ref={filterAnchor}>
          <button
            className={filters.size > 0 ? "btn btn-sm is-active" : "btn btn-sm"}
            type="button"
            id="kt-filter"
            aria-haspopup="menu"
            aria-expanded={menu === "filter"}
            aria-controls="kt-filter-menu"
            onClick={() => setMenu(menu === "filter" ? undefined : "filter")}
          >
            <Icon name="filter" />
            {filters.size > 0 ? `Filter · ${filters.size}` : "Filter"}
            <Icon name="chevron-down" />
          </button>
          <div
            className="menu kt-filter-menu"
            id="kt-filter-menu"
            role="menu"
            aria-label="Filter keywords by"
            hidden={menu !== "filter"}
          >
            {FILTER_GROUPS.map((group, at) => (
              <div key={group.note ?? at} className="menu-group">
                {at > 0 && <hr className="menu-sep" />}
                {group.note !== undefined && <p className="menu-note">{group.note}</p>}
                {group.items.map(({ key, label }) => (
                  <button
                    key={key}
                    className="menu-item"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={filters.has(key)}
                    data-filter={key}
                    onClick={() => toggleFilter(key)}
                  >
                    <span className="box">
                      <Icon name="check" />
                    </span>
                    {label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <label className="kt-switch">
          <button
            className="switch"
            type="button"
            role="switch"
            aria-checked={showVariants}
            id="kt-show-variants"
            onClick={() => setShowVariants(!showVariants)}
          />
          Show variants
        </label>
        <span className="grow" />
        <span className="meta tnum" id="keyword-count">
          {loading
            ? "Loading…"
            : state.error
              ? "Unavailable"
              : `${visibleRows.length} of ${scope === "project" ? inProjectRows.length : libraryRows.length}`}
        </span>
        <button
          className="btn btn-sm btn-ghost btn-icon"
          type="button"
          aria-label="Sort: documents"
          title="Sort: documents"
          onClick={() => setDescending((value) => !value)}
        >
          <Icon name="sort" />
        </button>
        <div className="menu-anchor" ref={newAnchor}>
          <button
            className="btn btn-sm btn-primary"
            type="button"
            id="kt-new"
            aria-haspopup="menu"
            aria-expanded={menu === "new"}
            aria-controls="kt-new-menu"
            onClick={() => setMenu(menu === "new" ? undefined : "new")}
          >
            <Icon name="plus" />
            New
            <Icon name="chevron-down" />
          </button>
          <div
            className="menu"
            id="kt-new-menu"
            role="menu"
            aria-label="New"
            hidden={menu !== "new"}
          >
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              id="new-term"
              {...(readOnly === undefined
                ? {}
                : { disabled: true, "aria-disabled": true, title: unavailableBecause(readOnly) })}
              onClick={() => {
                close();
                // The menu item is about to be hidden: the dialog's opener, and where focus returns, is the New button.
                document.getElementById("kt-new")?.focus();
                setDialog("term");
              }}
            >
              <Icon name="layers" />
              New preferred term…
            </button>
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              id="new-keyword"
              {...(readOnly === undefined
                ? {}
                : { disabled: true, "aria-disabled": true, title: unavailableBecause(readOnly) })}
              onClick={() => {
                close();
                // The menu item is about to be hidden: the dialog's opener, and where focus returns, is the New button.
                document.getElementById("kt-new")?.focus();
                setDialog("keyword");
              }}
            >
              <Icon name="tag" />
              New keyword…
            </button>
          </div>
        </div>
      </div>

      <div className="table-scroll">
        <table className="table" aria-label={`Keywords in ${scopeName}`}>
          <colgroup>
            <col />
            <col style={{ width: 96 }} />
            <col style={{ width: 240 }} />
            <col style={{ width: 112 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Keyword</th>
              <th scope="col" className="r">
                Documents
              </th>
              <th scope="col">Provenance</th>
              <th scope="col">Project</th>
            </tr>
          </thead>
          <tbody id="keyword-rows" ref={rowsBody}>
            {loading && (
              <tr>
                <td colSpan={4} role="status">
                  Loading keywords…
                </td>
              </tr>
            )}
            {!loading && state.error !== undefined && (
              <tr>
                <td colSpan={4} role="alert">
                  {state.error}
                </td>
              </tr>
            )}
            {!loading && state.error === undefined && scoped.length === 0 && (
              <tr>
                <td colSpan={4}>
                  {scope === "project"
                    ? "The project holds no keyword yet."
                    : "No keywords are recorded in this source set."}
                </td>
              </tr>
            )}
            {!loading &&
              state.error === undefined &&
              visibleRows.map((row) => (
                <KeywordRows
                  key={row.id}
                  row={row}
                  item={projectItems.get(row.id)}
                  pending={pendingOf(row)}
                  selected={selected.has(row.id)}
                  showVariants={showVariants}
                  onPick={(modifiers) => onSelect(pick(active, order, row.id, modifiers))}
                  onMove={(delta, extend) => {
                    const next = move(active, order, delta, extend);
                    onSelect(next);
                    const target = next.primary;
                    if (target !== undefined)
                      for (const element of rowsBody.current?.querySelectorAll<HTMLElement>(
                        "tr[data-id]",
                      ) ?? [])
                        if (element.dataset.id === target) element.focus();
                  }}
                />
              ))}
          </tbody>
        </table>
      </div>

      <div className="foot-denom">
        <span className="grow" id="kt-denom">
          <b>{loading ? "—" : libraryRows.length}</b> keywords, <b>{loading ? "—" : termCount}</b>{" "}
          of them preferred terms · <b>{loading ? "—" : inProjectRows.length}</b> in this project ·{" "}
          <b>{index?.labelCount ?? "—"}</b> labels as printed · <b>{index?.sourceCount ?? "—"}</b>{" "}
          sources, <b>{index?.withoutKeywords ?? "—"}</b> without keywords
        </span>
        {omittedCount > 0 && (
          <span className="tag tag-warn" role="status">
            {omittedCount} libraries unavailable; totals may be incomplete
          </span>
        )}
      </div>

      {dialog === "term" && (
        <KeywordTermEditor
          draft={termDraft([], concepts.list ?? [])}
          state={screenState}
          scope={scopeName}
          onCancel={() => setDialog(undefined)}
          onSaved={() => {
            setDialog(undefined);
            onSelect(EMPTY_SELECTION);
          }}
        />
      )}
      {dialog === "keyword" && (
        <NewKeyword
          libraryId={libraryId}
          onCancel={() => setDialog(undefined)}
          onCreated={() => {
            setDialog(undefined);
            onSelect(EMPTY_SELECTION);
          }}
        />
      )}
    </section>
  );
}

/** One keyword or preferred term; with Show variants on, a preferred term is followed by one row per variant. */
function KeywordRows({
  row,
  item,
  pending,
  selected,
  showVariants,
  onPick,
  onMove,
}: {
  row: KeywordListRow;
  item: ProjectItem | undefined;
  pending: number;
  selected: boolean;
  showVariants: boolean;
  onPick(modifiers: { toggle?: boolean; range?: boolean }): void;
  onMove(delta: 1 | -1, extend: boolean): void;
}) {
  const term = row.kind === "term";
  return (
    <>
      <tr
        data-id={row.id}
        aria-selected={selected}
        tabIndex={0}
        onClick={(event) =>
          onPick({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey })
        }
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onPick({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            onMove(event.key === "ArrowDown" ? 1 : -1, event.shiftKey);
          }
        }}
      >
        <td>
          <span className="cell-lead">
            <Icon name={term ? "layers" : "tag"} />
            <span className="cell-title" title={row.label}>
              {row.label}
            </span>
            {term && <span className="cell-meta">{row.members.length} variants</span>}
            {pending > 0 && (
              <span
                className="kt-pending"
                title={`${pending} ${pending === 1 ? "proposal waits" : "proposals wait"} in the review queue`}
              >
                <Icon name="clock" />
                pending
              </span>
            )}
          </span>
        </td>
        <td className="r tnum">{row.sourceCount}</td>
        <td>
          <Provenance row={row} />
        </td>
        <td>{item !== undefined && <ProjectToggle variant="cell" item={item} />}</td>
      </tr>
      {term &&
        showVariants &&
        row.members.map((member) => (
          <tr className="is-child" key={member.form}>
            <td>
              <span className="cell-lead">
                <Icon name="corner-down" />
                <span className="cell-title">{member.label}</span>
              </span>
            </td>
            <td className="r tnum">{member.count}</td>
            <td>
              <Provenance row={member} />
            </td>
            <td />
          </tr>
        ))}
    </>
  );
}

/** keywords.html `.keyword-scrim`: a keyword a person writes, checked against every keyword and preferred term first. */
function NewKeyword({
  libraryId,
  onCancel,
  onCreated,
}: {
  libraryId: string | null;
  onCancel(): void;
  onCreated(): void;
}) {
  const bridge = useBridge();
  const [label, setLabel] = useState("");
  const [check, setCheck] = useState<{ readonly typed: string; readonly result: KeywordCheck }>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const typed = label.trim();
    if (typed === "") return;
    let current = true;
    void checkKeyword((method, params) => bridge.request(method, params), typed, libraryId).then(
      (result) => current && setCheck({ typed, result }),
      (reason: unknown) => current && setFailure(messageOf(reason)),
    );
    return () => {
      current = false;
    };
  }, [bridge, label, libraryId]);
  const typed = label.trim();
  const answered = check !== undefined && check.typed === typed && typed !== "";
  const line = answered ? checkLine(check.result, typed) : undefined;
  const ok = answered && line?.tone === "ok";
  return (
    <Modal title="New keyword" className="kt-editor" onCancel={() => !busy && onCancel()}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!ok || busy) return;
          setBusy(true);
          setFailure(undefined);
          createKeyword((method, params) => bridge.request(method, params), typed, libraryId)
            .then(onCreated, (reason: unknown) => setFailure(messageOf(reason)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="dialog-field">
          <label className="field-label" htmlFor="keyword-name">
            Keyword
          </label>
          <input
            className="input"
            id="keyword-name"
            data-autofocus
            autoComplete="off"
            required
            disabled={busy}
            aria-invalid={typed !== "" && answered && !ok}
            aria-describedby="keyword-check"
            value={label}
            onChange={(event) => {
              setLabel(event.currentTarget.value);
              setFailure(undefined);
            }}
          />
          <p
            className={line === undefined ? "kt-check" : `kt-check is-${line.tone}`}
            id="keyword-check"
            aria-live="polite"
          >
            {line !== undefined && (
              <>
                <Icon name={line.tone === "ok" ? "check-circle" : "alert"} />
                {line.text}
              </>
            )}
          </p>
        </div>
        <p className="notice is-error" role="alert" hidden={failure === undefined}>
          {failure}
        </p>
        <p className="dialog-note">
          A keyword you write is marked as yours. It has no documents until you add it to a
          reference.
        </p>
        <div className="dialog-actions">
          <button
            className="btn"
            type="button"
            id="keyword-cancel"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={busy || !ok}>
            Add keyword
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function KeywordDock({
  state,
  selection,
  onSelect,
}: {
  state: KeywordScreenState;
  selection: Selection;
  onSelect(selection: Selection): void;
}) {
  const [tab, setTab] = useState<KeywordDockTab>("keyword");
  const [making, setMaking] = useState<boolean>(false);
  const rows = state.rows ?? [];
  const byId = new Map(rows.map((row) => [row.id, row] as const));
  const picked = selection.selected.flatMap((id) => byId.get(id) ?? []);
  const primary = byId.get(selection.primary ?? "") ?? picked[0];
  const items = picked.flatMap((row) => state.projectItems?.get(row.id) ?? []);

  return (
    <aside className="dock keyword-dock" aria-label="Dock">
      <Tabs<KeywordDockTab>
        prefix="keyword-dock"
        label="Dock panels"
        tabs={DOCK_TABS}
        selected={tab}
        onSelect={setTab}
      />
      {DOCK_TABS.map((item) => (
        <div
          key={item.id}
          className="dock-body"
          role="tabpanel"
          id={panelId("keyword-dock", item.id)}
          aria-labelledby={tabId("keyword-dock", item.id)}
          hidden={tab !== item.id}
        >
          {item.id === "keyword" ? (
            picked.length >= 2 ? (
              <div id="kd-multi">
                <div className="dock-head">
                  <h2>{picked.length} keywords selected</h2>
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    id="kd-clear"
                    onClick={() => onSelect(EMPTY_SELECTION)}
                  >
                    Clear selection
                  </button>
                </div>
                <div className="dock-scroll">
                  <section className="ref-sec" aria-labelledby="kd-multi-list">
                    <h3 className="ref-label" id="kd-multi-list">
                      Selected <span className="count">{picked.length}</span>
                    </h3>
                    <ul className="kt-list" id="kd-multi-rows">
                      {picked.map((row) => (
                        <li key={row.id}>
                          <span className="kt-li-main">
                            <span className="kt-li-name">
                              <Icon name={row.kind === "term" ? "layers" : "tag"} />
                              {row.label}
                            </span>
                          </span>
                          <span className="kt-count tnum">{row.sourceCount}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
                <div className="dock-foot">
                  {items.length > 0 && <ProjectToggle variant="bulk" items={items} />}
                  <button
                    className="btn btn-primary"
                    type="button"
                    id="bind-selection"
                    onClick={() => setMaking(true)}
                    {...(state.readOnly === undefined
                      ? {}
                      : { disabled: true, title: unavailableBecause(state.readOnly) })}
                  >
                    <Icon name="layers" />
                    Make a preferred term…
                  </button>
                </div>
                {making && (
                  <KeywordTermEditor
                    draft={termDraft(
                      picked.flatMap((row) => row.forms),
                      state.concepts ?? [],
                    )}
                    state={state}
                    scope={state.scope ?? "the project"}
                    onCancel={() => setMaking(false)}
                    onSaved={() => {
                      setMaking(false);
                      onSelect(EMPTY_SELECTION);
                    }}
                  />
                )}
              </div>
            ) : (
              <KeywordPanel
                state={state}
                group={primary}
                project={primary === undefined ? undefined : state.projectItems?.get(primary.id)}
              />
            )
          ) : item.id === "agent" ? (
            <AgentUnavailable />
          ) : (
            <Unavailable title={item.label}>
              {item.id === "review"
                ? "The mockup draws this tab without a panel. Proposals are reviewed in the review queue."
                : "Claim bindings have no server method."}
            </Unavailable>
          )}
        </div>
      ))}
    </aside>
  );
}

function AgentUnavailable() {
  return (
    <>
      <div className="dock-head">
        <h2>Vocabulary</h2>
        <span className="chip">Unavailable</span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Session options"
          aria-disabled="true"
          disabled
          title={unavailableTitle("Agent session options have no server method.")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll">
        <Unavailable title="Vocabulary agent">
          Agent sessions and proposal generation have no server method.
        </Unavailable>
      </div>
      <div className="composer">
        <div className="composer-box">
          <label className="sr-only" htmlFor="keyword-prompt">
            Message the agent
          </label>
          <textarea
            className="textarea"
            id="keyword-prompt"
            rows={2}
            placeholder="Message the agent. Type @ to mention a keyword, concept or reference."
            disabled
          />
          <div className="composer-bar">
            <label className="sr-only" htmlFor="keyword-model">
              Model
            </label>
            <select className="select" id="keyword-model" disabled>
              <option>Model unavailable</option>
            </select>
            <button
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              aria-disabled="true"
              disabled
              title={unavailableTitle("Agent messages cannot be sent without an agent service.")}
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        <p className="composer-hint">Agent messaging is not yet available.</p>
      </div>
    </>
  );
}

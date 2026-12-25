import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { discoverHref, goBuild, takePendingKeyword } from "../../route";
import { useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { buildTermOf, KeywordDetails, type KeywordPage, KeywordTermEditor } from "./KeywordDetails";
import { type KeywordFilter, type KeywordListRow, rowMatches } from "./keyword-group-list";
import { checkKeyword, checkLine, createKeyword, type KeywordCheck } from "./manual-keyword";
import { ProjectBulk, ProjectCell } from "./ProjectToggle";
import type { ProjectItem } from "./project-selection";
import { EMPTY_SELECTION, move, pick, reconcile, type Selection } from "./selection";
import { termDraft } from "./term-editor";
import type { Location } from "./types";
import type { Vocabulary } from "./useVocabulary";
import { type VocabularyScope, VocabularyScopeMenu } from "./VocabularyScope";
import {
  EmptyList,
  Origin,
  SuggestKeywords,
  useImportVocabulary,
  VocabularyDialog,
} from "./vocabulary-ui";

type Sort = "count" | "name";
type Dialog = "term" | "keyword" | "suggest";

/**
 * The list of keywords as the person left it, for the page and for its Details: what it shows, in what order, and what is
 * selected.
 */
export function useKeywordList(vocabulary: Vocabulary, scope: VocabularyScope | undefined) {
  const [filter, setFilter] = useState("");
  const [filters, setFilters] = useState<ReadonlySet<KeywordFilter>>(new Set());
  const [sort, setSort] = useState<Sort>("count");
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const proposals = useRequest("vocabulary.proposals.list", {
    state: "pending",
    ...(vocabulary.libraryId === null ? {} : { libraryId: vocabulary.libraryId }),
  });
  useEvent("vocabulary.proposals.changed", proposals.reload);
  // A form waits in a suggestion of the review queue.
  const pending = useMemo(() => {
    const held = new Map<string, number>();
    for (const proposal of proposals.data?.proposals ?? [])
      for (const form of proposal.forms) held.set(form, (held.get(form) ?? 0) + 1);
    return held;
  }, [proposals.data]);
  const { groups, projectRows, projectItems } = vocabulary;
  const from = scope?.kind === "project" ? projectRows : groups;
  const rows = useMemo(() => {
    const shown = from.filter((row) => {
      const item = projectItems.get(row.id);
      return rowMatches(row, filter, filters, {
        selected: item?.state.selected ?? false,
        cited: item?.state.cited.length ?? 0,
        pending: row.forms.some((form) => pending.has(form)),
      });
    });
    return sort === "name" ? shown.sort((a, b) => a.label.localeCompare(b.label)) : shown;
  }, [from, projectItems, filter, filters, pending, sort]);
  const order = useMemo(() => rows.map((row) => row.id), [rows]);
  // The first row is selected when nothing is, as when the page opens.
  const active = useMemo(() => reconcile(selection, order), [selection, order]);
  return {
    filter,
    filters,
    sort,
    setSort,
    /** Every row of the scope, before the filters. */
    from,
    rows,
    order,
    selection: active,
    select: setSelection,
    pendingOf: (row: KeywordListRow) =>
      row.forms.reduce((total, form) => total + (pending.get(form) ?? 0), 0),
    search(text: string) {
      setFilter(text);
      setSelection(EMPTY_SELECTION);
    },
    toggle(key: KeywordFilter) {
      const next = new Set(filters);
      if (!next.delete(key)) next.add(key);
      setFilters(next);
      setSelection(EMPTY_SELECTION);
    },
    clear() {
      setFilter("");
      setFilters(new Set());
    },
  };
}
export type KeywordList = ReturnType<typeof useKeywordList>;

/** The Filters menu, in the order and words of keywords.html. */
function useFilterRows(list: KeywordList): readonly MenuRow[] {
  const { t } = useLingui();
  const row = (key: KeywordFilter, label: string): MenuRow => ({
    label,
    stays: true,
    checked: list.filters.has(key),
    run: () => list.toggle(key),
  });
  return [
    { note: t`Given by` },
    row("extracted", t`The authors`),
    row("inferred", t`The agent`),
    row("manual", t`You`),
    "-",
    row("loose", t`Not in a preferred term`),
    row("pending", t`Waiting for review`),
    "-",
    row("selected", t`Chosen for this project`),
    row("cited", t`Cited in this project`),
  ];
}

/** keywords.html: the keywords and preferred terms of the project, of a library or of all of them. */
export function Keywords({
  path,
  vocabulary,
  scope,
  onScope,
  list,
  banner,
  old = false,
}: {
  path: readonly Location[];
  vocabulary: Vocabulary;
  scope: VocabularyScope;
  onScope(scope: VocabularyScope): void;
  list: KeywordList;
  /** Over the list: what an old project still has to do. */
  banner?: ReactNode;
  /** The project has terms from an earlier version that wait to be moved. */
  old?: boolean;
}) {
  const { t, i18n } = useLingui();
  const hasModel = useHasModel();
  const [showVariants, setShowVariants] = useState(false);
  // A word Discover asked to add opens the dialog with it.
  const [asked, setAsked] = useState(takePendingKeyword);
  const [dialog, setDialog] = useState<Dialog | undefined>(
    asked === undefined ? undefined : "keyword",
  );
  const body = useRef<HTMLTableSectionElement>(null);
  const filterRows = useFilterRows(list);
  const { loading, readOnly, index } = vocabulary;
  const error = vocabulary.error ?? vocabulary.conceptsError;
  const { rows, selection, from } = list;
  const without = index?.withoutKeywords ?? 0;
  const number = (count: number) => count.toLocaleString(i18n.locale);
  const omitted =
    vocabulary.libraryId === null
      ? path.filter((item) => item.status !== "ok" && item.status !== "unnamed").length
      : 0;
  // Another row can be selected from Taxonomy, the map or the side panel: it is brought into view.
  const { primary } = selection;
  useEffect(() => {
    if (primary === undefined || loading) return;
    const row = [...(body.current?.querySelectorAll<HTMLElement>("tr[data-id]") ?? [])].find(
      (element) => element.dataset.id === primary,
    );
    row?.scrollIntoView({ block: "nearest" });
  }, [primary, loading]);
  const sortRow = (label: string, key: Sort): MenuRow => ({
    label,
    radio: "end",
    checked: list.sort === key,
    run: () => list.setSort(key),
  });
  const imported = useImportVocabulary(path, vocabulary.libraryId);
  const terms = vocabulary.groups.filter((row) => row.kind === "term").length;

  return (
    <>
      <h1 className="sr-only">
        <Trans>Keywords</Trans>
      </h1>
      <div className="toolbar vt-toolbar" role="toolbar" aria-label={t`Keyword filters`}>
        <VocabularyScopeMenu
          path={path}
          value={scope}
          onChange={(next) => {
            onScope(next);
            list.select(EMPTY_SELECTION);
          }}
          shown={loading ? undefined : from.length}
        />
        <div className="field">
          <Icon name="search" />
          <input
            className="input"
            type="search"
            placeholder={t`Filter keywords`}
            aria-label={t`Filter keywords`}
            value={list.filter}
            onChange={(event) => list.search(event.currentTarget.value)}
          />
        </div>
        <MenuButton
          align="start"
          id="kt-filter"
          className={list.filters.size > 0 ? "btn btn-sm has-filters" : "btn btn-sm"}
          label={t`Filters`}
          rows={() => filterRows}
        >
          <Icon name="filter" />
          <span>{list.filters.size > 0 ? t`Filters · ${list.filters.size}` : t`Filters`}</span>
        </MenuButton>
        <span className="grow" />
        <MenuButton
          id="kt-new"
          className="btn btn-sm btn-primary"
          label={t`New`}
          disabled={readOnly}
          rows={[
            { label: t`New keyword…`, icon: "tag", run: () => setDialog("keyword") },
            { label: t`New preferred term…`, icon: "layers", run: () => setDialog("term") },
            "-",
            imported.row,
          ]}
        >
          <Icon name="plus" />
          <Trans>New</Trans>
          <Icon name="chevron-down" size="sm" />
        </MenuButton>
        <MenuButton
          id="kt-more"
          label={t`More`}
          rows={() => [
            {
              label: t`Show variants`,
              checked: showVariants,
              stays: true,
              run: () => setShowVariants(!showVariants),
            },
            "-",
            sortRow(t`Sort by references`, "count"),
            sortRow(t`Sort by name`, "name"),
            "-",
            {
              label: t`Suggest missing keywords…`,
              icon: "sparkle",
              agent: true,
              run: () => setDialog("suggest"),
              reason: readOnly,
            },
          ]}
        />
      </div>
      {readOnly !== undefined && (
        <p className="vt-locked" id="kt-locked">
          <Icon name="lock" />
          <span>
            <Trans>
              {readOnly}. You can choose its keywords for this project, but not change them.
            </Trans>
          </span>
        </p>
      )}
      {banner}
      <div className="table-scroll">
        {error !== undefined ? (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error}
          </p>
        ) : loading ? (
          <p className="vt-empty" role="status">
            <Trans>Loading keywords…</Trans>
          </p>
        ) : rows.length === 0 ? (
          from.length > 0 ? (
            <EmptyList action={{ label: t`Clear filters`, run: list.clear }}>
              <Trans>No keyword matches.</Trans>
            </EmptyList>
          ) : old ? (
            <EmptyList>
              <Trans>The old keywords and terms show here after you move them.</Trans>
            </EmptyList>
          ) : (
            <EmptyList
              action={
                readOnly === undefined && without > 0
                  ? {
                      label: t`Suggest keywords…`,
                      icon: "sparkle",
                      agent: true,
                      run: () => setDialog("suggest"),
                    }
                  : undefined
              }
            >
              {hasModel ? (
                <Trans>
                  Keywords come from your references: the ones their authors print, the ones the
                  agent suggests and you accept, and the ones you write.
                </Trans>
              ) : (
                <Trans>
                  Keywords come from your references: the ones their authors print, and the ones you
                  write.
                </Trans>
              )}
            </EmptyList>
          )
        ) : (
          <table className="table" aria-label={t`Keywords`}>
            <colgroup>
              <col />
              <col style={{ width: 100 }} />
              <col style={{ width: 260 }} />
              <col style={{ width: 112 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">
                  <Trans>Keyword</Trans>
                </th>
                <th scope="col" className="r">
                  <Trans>References</Trans>
                </th>
                <th scope="col">
                  <Trans>Given by</Trans>
                </th>
                <th scope="col">
                  <Trans>Project</Trans>
                </th>
              </tr>
            </thead>
            <tbody id="keyword-rows" ref={body}>
              {rows.map((row) => (
                <KeywordRow
                  key={row.id}
                  row={row}
                  item={vocabulary.projectItems.get(row.id)}
                  pending={list.pendingOf(row)}
                  selected={selection.selected.includes(row.id)}
                  current={selection.primary === row.id}
                  showVariants={showVariants}
                  onPick={(modifiers) =>
                    list.select(pick(selection, list.order, row.id, modifiers))
                  }
                  onMove={(delta, extend) => {
                    const next = move(selection, list.order, delta, extend);
                    list.select(next);
                    for (const element of body.current?.querySelectorAll<HTMLElement>(
                      "tr[data-id]",
                    ) ?? [])
                      if (element.dataset.id === next.primary) element.focus();
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="foot-denom" id="kt-denom" role="status">
        {!loading && error === undefined && (
          <span
            title={t`${number(terms)} preferred terms · ${number(index?.labelCount ?? 0)} spellings as printed`}
          >
            <Trans>
              <b>{number(rows.length)}</b> of{" "}
              {plural(from.length, { one: "# keyword", other: "# keywords" })} ·{" "}
              <b>{number(index?.sourceCount ?? 0)}</b> references, {number(without)} without
              keywords
            </Trans>
          </span>
        )}
        {omitted > 0 && (
          <span className="tag tag-warn">
            {t`${plural(omitted, { one: "# library is unavailable; the totals may be incomplete", other: "# libraries are unavailable; the totals may be incomplete" })}`}
          </span>
        )}
      </p>
      {dialog === "term" && (
        <KeywordTermEditor
          draft={termDraft([], vocabulary.concepts ?? [])}
          vocabulary={vocabulary}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === "keyword" && (
        <NewKeyword
          libraryId={vocabulary.libraryId}
          word={asked}
          onClose={() => {
            setDialog(undefined);
            setAsked(undefined);
          }}
        />
      )}
      {imported.dialog}
      {dialog === "suggest" && (
        <SuggestKeywords
          libraryId={vocabulary.libraryId}
          without={without}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}

/** One keyword or preferred term; with *Show variants*, a preferred term is followed by one row per variant. */
function KeywordRow({
  row,
  item,
  pending,
  selected,
  current,
  showVariants,
  onPick,
  onMove,
}: {
  row: KeywordListRow;
  item: ProjectItem | undefined;
  pending: number;
  selected: boolean;
  /** The one row Tab stops at. */
  current: boolean;
  showVariants: boolean;
  onPick(modifiers: { toggle?: boolean; range?: boolean }): void;
  onMove(delta: 1 | -1, extend: boolean): void;
}) {
  const { t } = useLingui();
  const term = row.kind === "term";
  return (
    <>
      <tr
        data-id={row.id}
        aria-selected={selected}
        tabIndex={current ? 0 : -1}
        onClick={(event) => {
          event.currentTarget.focus();
          onPick({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
        }}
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
            {term && (
              <span className="cell-meta">
                {t`${plural(row.members.length, { one: "# variant", other: "# variants" })}`}
              </span>
            )}
            {pending > 0 && (
              <span
                className="kt-pending"
                title={t`${plural(pending, { one: "# suggestion waits in the review queue", other: "# suggestions wait in the review queue" })}`}
              >
                <Icon name="clock" />
                <Trans>to review</Trans>
              </span>
            )}
          </span>
        </td>
        <td className="r tnum">{row.sourceCount}</td>
        <td>
          <Origin row={row} />
        </td>
        <td>{item !== undefined && <ProjectCell item={item} />}</td>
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
              <Origin row={member} />
            </td>
            <td />
          </tr>
        ))}
    </>
  );
}

/** A keyword a person writes, checked against every keyword and preferred term first. */
function NewKeyword({
  libraryId,
  word = "",
  onClose,
}: {
  libraryId: string | null;
  /** The word another page asked to add. */
  word?: string | undefined;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [label, setLabel] = useState(word);
  const [check, setCheck] = useState<{ readonly typed: string; readonly result: KeywordCheck }>();
  const [failure, setFailure] = useState<string>();
  const typed = label.trim();
  useEffect(() => {
    if (typed === "") return;
    let current = true;
    checkKeyword((method, params) => bridge.request(method, params), typed, libraryId).then(
      (result) => current && setCheck({ typed, result }),
      (reason: unknown) => current && setFailure(messageOf(reason)),
    );
    return () => {
      current = false;
    };
  }, [bridge, typed, libraryId]);
  const line = check !== undefined && check.typed === typed ? checkLine(check.result) : undefined;
  return (
    <VocabularyDialog
      title={t`New keyword`}
      note={t`It is marked as yours. Add it to references from their Details.`}
      ok={t`Add keyword`}
      disabled={line?.tone !== "ok"}
      onClose={onClose}
      onOk={() =>
        createKeyword((method, params) => bridge.request(method, params), typed, libraryId)
      }
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="keyword-name">
          <Trans>Keyword</Trans>
        </label>
        <input
          className="input"
          id="keyword-name"
          data-autofocus
          autoComplete="off"
          required
          aria-invalid={line?.tone === "error"}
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
          {failure}
        </p>
      </div>
    </VocabularyDialog>
  );
}

/** The Details of the Keywords page: the keyword selected, or what can be done with several. */
export function KeywordsDetails({
  vocabulary,
  list,
  onShow,
}: {
  vocabulary: Vocabulary;
  list: KeywordList;
  onShow(page: Exclude<KeywordPage, "taxonomy">, row: KeywordListRow): void;
}) {
  const { t } = useLingui();
  const [making, setMaking] = useState(false);
  const picked = list.rows.filter((row) => list.selection.selected.includes(row.id));
  const { readOnly } = vocabulary;
  if (vocabulary.loading || picked.length === 1)
    return (
      <KeywordDetails vocabulary={vocabulary} row={picked[0]} page="keywords" onShow={onShow} />
    );
  if (picked.length === 0)
    return (
      <div className="vt-empty" id="kd-none">
        <p>
          <Trans>
            Select a keyword to see its variants, its references and where it is used. Select
            several with Ctrl or Shift to join them.
          </Trans>
        </p>
      </div>
    );
  const items = picked.flatMap((row) => vocabulary.projectItems.get(row.id) ?? []);
  return (
    <div id="kd-multi">
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="kd-multi-title">
          <h2 className="ref-title" id="kd-multi-title">
            {t`${plural(picked.length, { one: "# keyword selected", other: "# keywords selected" })}`}
          </h2>
          <div className="ref-actions">
            <button
              className="btn btn-primary"
              type="button"
              id="bind-selection"
              aria-haspopup="dialog"
              disabled={readOnly !== undefined}
              title={readOnly}
              onClick={() => setMaking(true)}
            >
              <Icon name="layers" />
              <Trans>Make a preferred term…</Trans>
            </button>
          </div>
          <div className="ref-actions">
            <ProjectBulk items={items} />
            <a
              className="btn"
              id="kd-multi-search"
              href={discoverHref("build")}
              onClick={() => goBuild(picked.map(buildTermOf))}
            >
              <Trans>Search literature with them…</Trans>
            </a>
            <button
              className="btn btn-ghost"
              type="button"
              id="kd-clear"
              onClick={() => {
                const { primary } = list.selection;
                list.select(
                  primary === undefined ? EMPTY_SELECTION : { selected: [primary], primary },
                );
              }}
            >
              <Trans>Clear selection</Trans>
            </button>
          </div>
          <ul className="kt-list" id="kd-multi-rows">
            {picked.map((row) => (
              <li key={row.id}>
                <span className="kt-li-name">
                  <Icon name={row.kind === "term" ? "layers" : "tag"} />
                  {row.label}
                </span>
                <span className="kt-count tnum">{row.sourceCount}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {making && (
        <KeywordTermEditor
          draft={termDraft(
            picked.flatMap((row) => row.forms),
            vocabulary.concepts ?? [],
          )}
          vocabulary={vocabulary}
          onClose={() => setMaking(false)}
          onSaved={() => list.select(EMPTY_SELECTION)}
        />
      )}
    </div>
  );
}

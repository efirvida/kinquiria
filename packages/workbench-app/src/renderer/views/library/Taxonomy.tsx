import { normalizeKeyword } from "@kinquiria/library/keywords";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { goBuild, goClaim, HREF, PROBLEMS_OF, PROPOSED_PROBLEMS, themeHref } from "../../route";
import { useHasModel } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { LookForProblems } from "../ledger/ProblemDialogs";
import { KeywordDetails, NotesFold, useCopyLink } from "./KeywordDetails";
import { type KeywordListRow, rowOfEntry } from "./keyword-group-list";
import { ProjectCell } from "./ProjectToggle";
import { inProject, placeWord, singleItem, themeRef } from "./project-selection";
import { ThemeEditorModal } from "./ThemeEditorModal";
import {
  AddReferences,
  DeleteTheme,
  ReadDialog,
  SuggestThemes,
  ThemeHistory,
  ThemeReferences,
  themeBuildTerm,
  useAssignments,
  useFixedName,
  useTaxonomyView,
  useThemeProblems,
  useUndo,
} from "./theme-parts";
import {
  foldRows,
  formsOf,
  type IncludeForm,
  type TaxonomyView,
  type ThemeView,
  treeRows,
} from "./theme-tree";
import type { Location } from "./types";
import type { Vocabulary } from "./useVocabulary";
import { type VocabularyScope, VocabularyScopeMenu } from "./VocabularyScope";
import { EmptyList, useImportVocabulary, useSay } from "./vocabulary-ui";

type ThemeFilter = "due" | "problems" | "project" | "confirmed" | "keywords";
type Dialog = "new" | "suggest" | "history" | "help";
/** The group of the references that no theme has; folded with the themes. */
const REST = "\u0000rest";

/**
 * What the page of the themes and its Details share: the themes of one library, what is selected, folded and filtered.
 * The references that have a keyword of a theme are looked for when the page opens; only the person confirms them.
 */
export function useTaxonomy(
  active: boolean,
  path: readonly Location[],
  libraryId: string | undefined,
) {
  const bridge = useBridge();
  const { view, error, readOnly } = useTaxonomyView(path, libraryId);
  const [picked, setPicked] = useState<string>();
  const [keyword, setKeyword] = useState<string>();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set([REST]));
  const [filters, setFilters] = useState<ReadonlySet<ThemeFilter>>(new Set());
  const [search, setSearch] = useState("");
  const [runFailure, setRunFailure] = useState<string>();
  const running = useRef(false);
  const known = view !== undefined;
  useEffect(() => {
    if (!active || !known || readOnly !== undefined || running.current) return;
    running.current = true;
    bridge
      .request("taxonomy.assign.run", libraryId === undefined ? {} : { libraryId })
      .then(
        () => setRunFailure(undefined),
        (failure: unknown) => setRunFailure(messageOf(failure)),
      )
      .finally(() => {
        running.current = false;
      });
  }, [active, known, readOnly, bridge, libraryId]);
  const { rows, reserved } = treeRows(view?.themes ?? []);
  const problems = useThemeProblems(view?.libraryId);
  const theme = view?.themes.find((item) => item.id === picked && !item.reserved) ?? rows[0]?.theme;
  const toggle = <T,>(set: ReadonlySet<T>, key: T): ReadonlySet<T> => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };
  return {
    view,
    error: error ?? runFailure,
    readOnly,
    rows,
    reserved,
    theme,
    /** The entry of the theme whose keyword is in Details. */
    keyword,
    select(id: string, entry?: string) {
      setPicked(id);
      setKeyword(entry);
    },
    folded,
    fold: (id: string) => setFolded(toggle(folded, id)),
    foldAll: () =>
      setFolded(new Set([...rows.filter((row) => row.parent).map((row) => row.theme.id), REST])),
    unfoldAll: () => setFolded(new Set()),
    /** How many open problems the references of each theme state. */
    problems,
    filters,
    toggleFilter: (key: ThemeFilter) => setFilters(toggle(filters, key)),
    search,
    setSearch,
    clear() {
      setSearch("");
      setFilters(new Set());
    },
  };
}
export type Taxonomy = ReturnType<typeof useTaxonomy>;

const itemOf = (theme: ThemeView, view: TaxonomyView) =>
  singleItem(theme.label, themeRef(view.libraryId, theme.id), theme.inProject);

/** taxonomy.html: the themes of one library as a tree, with their references. */
export function TaxonomyMain({
  taxonomy,
  path,
  scope,
  onScope,
  vocabulary,
}: {
  taxonomy: Taxonomy;
  path: readonly Location[];
  scope: VocabularyScope;
  onScope(scope: VocabularyScope): void;
  vocabulary: Vocabulary;
}) {
  const { t, i18n } = useLingui();
  const hasModel = useHasModel();
  const fixedName = useFixedName();
  const [dialog, setDialog] = useState<Dialog>();
  const body = useRef<HTMLTableSectionElement>(null);
  const { view, filters, folded, problems, readOnly, theme: selected, keyword } = taxonomy;
  const confirmedOnly = filters.has("confirmed");
  const withKeywords = filters.has("keywords");
  const query = normalizeKeyword(taxonomy.search);
  const own = (theme: ThemeView): boolean =>
    (query === "" ||
      normalizeKeyword(theme.label).includes(query) ||
      theme.includeForms.some((form) => normalizeKeyword(form.label).includes(query))) &&
    (!filters.has("due") || theme.counts.proposed > 0) &&
    (!filters.has("problems") || problems.has(theme.id)) &&
    (!filters.has("project") || (theme.inProject !== undefined && inProject(theme.inProject)));
  // A theme above one that matches stays, so that the tree still says where it is.
  const shows = (theme: ThemeView): boolean =>
    own(theme) || (view?.themes ?? []).some((item) => item.parentId === theme.id && shows(item));
  const rows = foldRows(
    taxonomy.rows.filter((row) => shows(row.theme)),
    folded,
  );
  const filtering =
    query !== "" || filters.has("due") || filters.has("problems") || filters.has("project");
  const restOpen = !folded.has(REST);
  const summary = view?.summary;
  const number = (count: number) => count.toLocaleString(i18n.locale);

  // A key moves the selection, and the focus goes with it.
  const follow = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection moved
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    body.current?.querySelector<HTMLElement>('tr[aria-selected="true"]')?.focus();
  }, [selected?.id, keyword, folded]);
  const pick = (id: string, entry?: string) => {
    follow.current = true;
    taxonomy.select(id, entry);
  };
  const open = (theme: ThemeView) => {
    if (view?.libraryId !== undefined) window.location.hash = themeHref(view.libraryId, theme.id);
  };
  const order: { readonly id: string; readonly entry?: string }[] = rows
    .filter((row) => !row.hidden)
    .flatMap(({ theme }) => [
      { id: theme.id },
      ...(withKeywords ? theme.includes.map((entry) => ({ id: theme.id, entry })) : []),
    ]);
  const step = (id: string, entry: string | undefined, delta: 1 | -1) => {
    const at = order.findIndex((row) => row.id === id && row.entry === entry);
    const next = order[at + delta];
    if (next !== undefined) pick(next.id, next.entry);
  };
  const filter = (key: ThemeFilter, label: string): MenuRow => ({
    label,
    stays: true,
    checked: filters.has(key),
    run: () => taxonomy.toggleFilter(key),
  });
  const filterLabel = filters.size > 0 ? t`Filters · ${filters.size}` : t`Filters`;
  const twisty = (name: string, isOpen: boolean, toggle: () => void) => (
    <button
      className="twisty-btn"
      type="button"
      tabIndex={-1}
      aria-expanded={isOpen}
      aria-label={isOpen ? t`Fold ${name}` : t`Unfold ${name}`}
      onClick={(event) => {
        event.stopPropagation();
        toggle();
      }}
    >
      <Icon name={isOpen ? "chevron-down" : "chevron-right"} className="twisty" />
    </button>
  );
  const tips: Record<string, string> = {
    none: t`References you looked at that fit no theme. Always there: it cannot be edited or deleted.`,
    other: t`References about something else. Always there: it cannot be edited or deleted.`,
    unclear: t`References that need a closer look. Always there: it cannot be edited or deleted.`,
  };
  const outside = taxonomy.reserved.reduce(
    (sum, theme) => ({
      confirmed: sum.confirmed + theme.counts.confirmed,
      proposed: sum.proposed + theme.counts.proposed,
    }),
    { confirmed: 0, proposed: 0 },
  );
  /** What a row counts: with the themes inside while they are not on show, so that what waits in them is seen. */
  const countsOf = (theme: ThemeView): { confirmed: number; proposed: number } => {
    const { confirmed, proposed } = theme.counts;
    if (!folded.has(theme.id)) return { confirmed, proposed };
    const within = (id: string): ThemeView[] =>
      (view?.themes ?? [])
        .filter(({ parentId }) => parentId === id)
        .flatMap((one) => [one, ...within(one.id)]);
    return within(theme.id).reduce(
      (sum, { counts }) => ({
        confirmed: sum.confirmed + counts.confirmed,
        proposed: sum.proposed + counts.proposed,
      }),
      { confirmed, proposed },
    );
  };
  const none = view !== undefined && taxonomy.rows.length === 0;
  const imported = useImportVocabulary(path, view?.libraryId);

  return (
    <>
      <h1 className="sr-only">
        <Trans>Themes</Trans>
      </h1>
      <div className="toolbar vt-toolbar" role="toolbar" aria-label={t`Themes`}>
        <VocabularyScopeMenu
          path={path}
          value={view?.libraryId === undefined ? scope : { kind: "library", id: view.libraryId }}
          onChange={onScope}
          project={false}
        />
        <div className="field">
          <Icon name="search" />
          <input
            className="input"
            type="search"
            placeholder={t`Filter themes`}
            aria-label={t`Filter themes`}
            value={taxonomy.search}
            onChange={(event) => taxonomy.setSearch(event.currentTarget.value)}
          />
        </div>
        <MenuButton
          align="start"
          id="tx-filter"
          className={filters.size > 0 ? "btn btn-sm has-filters" : "btn btn-sm"}
          label={t`Filters`}
          rows={() => [
            filter("due", t`With references to confirm`),
            filter("problems", t`With open problems`),
            filter("project", t`In this project`),
            "-",
            filter("confirmed", t`Count confirmed only`),
            filter("keywords", t`Show keywords`),
          ]}
        >
          <Icon name="filter" />
          <span>{filterLabel}</span>
        </MenuButton>
        <span className="grow" />
        <button
          className="btn btn-sm btn-primary"
          type="button"
          id="th-new"
          aria-haspopup="dialog"
          disabled={view === undefined || readOnly !== undefined}
          title={readOnly}
          onClick={() => setDialog("new")}
        >
          <Icon name="plus" />
          <Trans>New theme</Trans>
        </button>
        <MenuButton
          commands={t`Vocabulary`}
          id="tx-more"
          label={t`More`}
          rows={() => [
            {
              label: t`Suggest themes…`,
              icon: "sparkle",
              agent: true,
              run: () => setDialog("suggest"),
              reason: readOnly,
            },
            imported.row,
            "-",
            { label: t`Fold all`, icon: "chevron-right", run: taxonomy.foldAll },
            { label: t`Unfold all`, icon: "chevron-down", run: taxonomy.unfoldAll },
            "-",
            {
              label: t`History…`,
              icon: "history",
              run: () => setDialog("history"),
            },
            { label: t`What is a theme?`, icon: "help-circle", run: () => setDialog("help") },
          ]}
        />
      </div>
      {readOnly !== undefined && (
        <p className="vt-locked" id="tx-locked">
          <Icon name="lock" />
          <span>
            <Trans>
              {readOnly}. You can choose its themes for this project, but not change them.
            </Trans>
          </span>
        </p>
      )}
      {taxonomy.error !== undefined && <Failure>{taxonomy.error}</Failure>}
      <div className="table-scroll">
        {view === undefined ? (
          taxonomy.error === undefined && (
            <p className="vt-empty" role="status">
              <Trans>Loading themes…</Trans>
            </p>
          )
        ) : none ? (
          <EmptyList
            action={
              readOnly === undefined
                ? {
                    label: t`Suggest themes…`,
                    icon: "sparkle",
                    agent: true,
                    run: () => setDialog("suggest"),
                  }
                : undefined
            }
          >
            {hasModel ? (
              <Trans>
                A theme is a subject you sort your references into. Write the first one, or let the
                agent suggest some from your keywords.
              </Trans>
            ) : (
              <Trans>
                A theme is a subject you sort your references into. Write the first one.
              </Trans>
            )}
          </EmptyList>
        ) : rows.length === 0 ? (
          <EmptyList action={{ label: t`Clear filters`, run: taxonomy.clear }}>
            <Trans>No theme matches.</Trans>
          </EmptyList>
        ) : (
          <table className="table thv" aria-label={t`Themes and their references`}>
            <colgroup>
              <col />
              <col style={{ width: 100 }} />
              <col style={{ width: 104 }} />
              <col style={{ width: 124 }} />
              <col style={{ width: 112 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">
                  <Trans>Theme</Trans>
                </th>
                <th scope="col" className="r" title={t`References you confirmed`}>
                  <Trans>References</Trans>
                </th>
                <th
                  scope="col"
                  className="r"
                  title={t`References that match the theme and wait for you`}
                >
                  <Trans>To confirm</Trans>
                </th>
                <th scope="col" className="r" title={t`Questions its references leave open`}>
                  <Trans>Open problems</Trans>
                </th>
                <th scope="col">
                  <Trans>Project</Trans>
                </th>
              </tr>
            </thead>
            <tbody id="tx-rows" ref={body}>
              {rows.map(({ theme, depth, parent, hidden }) => {
                if (hidden) return null;
                const current = theme.id === selected?.id;
                const on = current && keyword === undefined;
                const isOpen = !folded.has(theme.id);
                return (
                  <Fragment key={theme.id}>
                    <tr
                      data-theme-label={theme.label}
                      data-level={depth}
                      tabIndex={on ? 0 : -1}
                      aria-selected={on}
                      onClick={() => pick(theme.id)}
                      onDoubleClick={() => open(theme)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        const { key } = event;
                        if (key === "ArrowDown" || key === "ArrowUp") {
                          event.preventDefault();
                          step(theme.id, undefined, key === "ArrowDown" ? 1 : -1);
                        } else if (key === "Enter") {
                          event.preventDefault();
                          open(theme);
                        } else if (parent && key === (isOpen ? "ArrowLeft" : "ArrowRight")) {
                          event.preventDefault();
                          follow.current = true;
                          taxonomy.fold(theme.id);
                        }
                      }}
                    >
                      <td>
                        <span className="cell-lead" style={{ "--lvl": depth } as object}>
                          {parent ? (
                            twisty(theme.label, isOpen, () => taxonomy.fold(theme.id))
                          ) : (
                            <span className="twisty-gap" />
                          )}
                          <span className="cell-title" title={theme.label}>
                            {theme.label}
                          </span>
                        </span>
                      </td>
                      <td
                        className="r tnum"
                        title={parent && !isOpen ? t`With those of the themes inside` : undefined}
                      >
                        {countsOf(theme).confirmed}
                      </td>
                      <td className="r tnum">
                        {confirmedOnly || countsOf(theme).proposed === 0
                          ? ""
                          : countsOf(theme).proposed}
                      </td>
                      <td className="r tnum">{problems.get(theme.id)}</td>
                      <td>
                        <ProjectCell item={itemOf(theme, view)} />
                      </td>
                    </tr>
                    {withKeywords &&
                      formsOf(theme, "includes").map((form) => (
                        <KeywordRow
                          key={form.entry}
                          form={form}
                          depth={depth + 1}
                          row={rowOfEntry(vocabulary.rows, form.entry)}
                          vocabulary={vocabulary}
                          selected={current && keyword === form.entry}
                          onPick={() => pick(theme.id, form.entry)}
                          onStep={(delta) => step(theme.id, form.entry, delta)}
                        />
                      ))}
                  </Fragment>
                );
              })}
              {!filtering && (
                <>
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: the twisty is the keyboard's way to fold the group */}
                  <tr className="tx-rest" data-level={0} onClick={() => taxonomy.fold(REST)}>
                    <td>
                      <span className="cell-lead">
                        {twisty(t`Not in a theme`, restOpen, () => taxonomy.fold(REST))}
                        <span className="cell-title">
                          <Trans>Not in a theme</Trans>
                        </span>
                      </span>
                    </td>
                    <td className="r tnum">{outside.confirmed}</td>
                    <td className="r tnum">
                      {confirmedOnly || outside.proposed === 0 ? "" : outside.proposed}
                    </td>
                    <td />
                    <td />
                  </tr>
                  {restOpen && (
                    <>
                      {taxonomy.reserved.map((theme) => (
                        <tr className="tx-rest-row" key={theme.id}>
                          <td>
                            <span className="cell-lead" style={{ "--lvl": 1 } as object}>
                              <Icon name="lock" />
                              <span className="cell-title" title={tips[theme.id]}>
                                {fixedName(theme)}
                              </span>
                            </span>
                          </td>
                          <td className="r tnum">{theme.counts.confirmed}</td>
                          <td className="r tnum">
                            {confirmedOnly || theme.counts.proposed === 0
                              ? ""
                              : theme.counts.proposed}
                          </td>
                          <td />
                          <td />
                        </tr>
                      ))}
                      <RestRow
                        name={t`Not sorted yet`}
                        text={t`${plural(view.summary.notClassified, { one: "# reference", other: "# references" })}. No keyword of a theme matches`}
                      />
                      <RestRow
                        name={t`Not looked at`}
                        text={t`${plural(view.summary.notRun, { one: "# reference", other: "# references" })}. Added after the last check`}
                      />
                    </>
                  )}
                </>
              )}
            </tbody>
          </table>
        )}
      </div>
      <p className="foot-denom" id="tx-denom" role="status">
        {summary !== undefined &&
          (none ? (
            <span>
              <Trans>
                <b>{number(summary.sources)}</b> references, none in a theme
              </Trans>
            </span>
          ) : (
            <span
              title={t`A reference can be in several themes: ${number(summary.confirmedInMoreThanOneTheme)} are in more than one, so ${number(summary.confirmedInTheme)} references have ${number(summary.confirmedAssignments)} places`}
            >
              <Trans>
                <b>{number(summary.sources)}</b> references ·{" "}
                <b>{number(summary.confirmedInTheme)}</b> confirmed in a theme
              </Trans>
              {" · "}
              {!confirmedOnly && (
                <>
                  <Trans>
                    <b>{number(summary.proposedOnly)}</b> to confirm
                  </Trans>
                  {" · "}
                </>
              )}
              <Trans>
                <b>{number(summary.confirmedToReserved)}</b> set apart, not in a theme ·{" "}
                <b>{number(summary.notClassified)}</b> with no theme found ·{" "}
                <b>{number(summary.notRun)}</b> still to sort
              </Trans>
            </span>
          ))}
      </p>
      {view !== undefined && dialog === "new" && (
        <NewTheme
          view={view}
          vocabulary={vocabulary}
          onClose={() => setDialog(undefined)}
          onMade={(id) => taxonomy.select(id)}
        />
      )}
      {view !== undefined && dialog === "suggest" && (
        <SuggestThemes view={view} onClose={() => setDialog(undefined)} />
      )}
      {view !== undefined && dialog === "history" && (
        <ThemeHistory
          changes={view.history}
          themes={view.themes}
          onClose={() => setDialog(undefined)}
        />
      )}
      {imported.dialog}
      {dialog === "help" && (
        <ReadDialog title={t`What is a theme?`} onClose={() => setDialog(undefined)}>
          <p className="ref-line">
            <Trans>A theme is a subject you sort your references into.</Trans>
          </p>
          <p className="ref-line">
            <Trans>
              A reference is suggested for a theme when it has one of the keywords the theme
              includes, and none it excludes. You confirm it, or move it to another theme. A
              reference can be in several themes.
            </Trans>
          </p>
        </ReadDialog>
      )}
    </>
  );
}

const RestRow = ({ name, text }: { name: string; text: string }) => (
  <tr className="tx-rest-row">
    <td colSpan={3}>
      <span className="cell-lead" style={{ "--lvl": 1 } as object}>
        <span className="twisty-gap" />
        <span className="cell-title">{name}</span>
        <span className="cell-meta">{text}</span>
      </span>
    </td>
    <td />
    <td />
  </tr>
);

/** A keyword of a theme inside the tree. */
function KeywordRow({
  form,
  depth,
  row,
  vocabulary,
  selected,
  onPick,
  onStep,
}: {
  form: IncludeForm;
  depth: number;
  row: KeywordListRow | undefined;
  vocabulary: Vocabulary;
  selected: boolean;
  onPick(): void;
  onStep(delta: 1 | -1): void;
}) {
  const item = row === undefined ? undefined : vocabulary.projectItems.get(row.id);
  return (
    <tr
      className="th-kw-row"
      data-keyword={form.entry}
      tabIndex={selected ? 0 : -1}
      aria-selected={selected}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        onStep(event.key === "ArrowDown" ? 1 : -1);
      }}
    >
      <td>
        <span className="cell-lead" style={{ "--lvl": depth } as object}>
          <Icon name={form.kind === "concept" ? "layers" : "tag"} />
          <span className="cell-title">{row?.label ?? form.label}</span>
        </span>
      </td>
      <td className="r tnum">{row?.sourceCount ?? form.sources}</td>
      <td />
      <td />
      <td>{item !== undefined && <ProjectCell item={item} />}</td>
    </tr>
  );
}

/** *New theme*, with its message; the page of a theme edits with the same dialog. */
function NewTheme({
  view,
  vocabulary,
  onClose,
  onMade,
}: {
  view: TaxonomyView;
  vocabulary: Vocabulary;
  onClose(): void;
  onMade(id: string): void;
}) {
  return (
    <ThemeEditorModal
      view={view}
      theme={undefined}
      vocabulary={vocabulary}
      onCancel={onClose}
      onSaved={(id) => {
        onClose();
        onMade(id);
      }}
    />
  );
}

/** The project state of a theme, in the line of facts. */
function InProject({ theme }: { theme: ThemeView }) {
  const state = theme.inProject;
  if (state === undefined || !inProject(state)) return null;
  const place = state.cited[0];
  return (
    <span className="kt-line-in">
      <Icon name={state.selected ? "pin" : "link"} />
      {state.selected || place === undefined ? (
        <Trans>In this project</Trans>
      ) : (
        <Trans>
          In this project because it is cited in {placeWord(place.kind)} {place.label}
        </Trans>
      )}
    </span>
  );
}

/** Details of the Taxonomy: the theme selected, or a keyword of it with the way back. */
export function TaxonomyDetails({
  taxonomy,
  vocabulary,
  onShow,
  onMap,
  onPage = false,
}: {
  taxonomy: Taxonomy;
  vocabulary: Vocabulary;
  onShow(page: "keywords" | "map", row: KeywordListRow): void;
  /** Shows the theme on the map. */
  onMap(theme: ThemeView): void;
  /** Beside the page of the theme, which lists its references itself. */
  onPage?: boolean;
}) {
  const { view, theme, keyword } = taxonomy;
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (keyword !== undefined && document.activeElement === document.body) back.current?.focus();
  }, [keyword]);
  if (view === undefined || theme === undefined)
    return (
      <div className="vt-empty">
        <p>
          <Trans>Select a theme to see what it includes and its references.</Trans>
        </p>
      </div>
    );
  if (keyword !== undefined)
    return (
      <>
        <div id="kd-back">
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            id="kd-back-button"
            ref={back}
            onClick={() => taxonomy.select(theme.id)}
          >
            <Icon name="arrow-left" />
            {theme.label}
          </button>
        </div>
        <KeywordDetails
          vocabulary={vocabulary}
          row={rowOfEntry(vocabulary.rows, keyword)}
          page="taxonomy"
          onShow={onShow}
        />
      </>
    );
  return (
    <ThemeDetails
      key={theme.id}
      theme={theme}
      view={view}
      readOnly={taxonomy.readOnly}
      due={taxonomy.filters.has("due")}
      problems={taxonomy.problems.get(theme.id) ?? 0}
      vocabulary={vocabulary}
      onKeyword={(entry) => taxonomy.select(theme.id, entry)}
      onMap={onMap}
      onPage={onPage}
    />
  );
}

function ThemeDetails({
  theme,
  view,
  readOnly,
  due,
  problems,
  vocabulary,
  onKeyword,
  onMap,
  onPage,
}: {
  theme: ThemeView;
  view: TaxonomyView;
  readOnly: string | undefined;
  due: boolean;
  /** How many open problems its references state. */
  problems: number;
  vocabulary: Vocabulary;
  onKeyword(entry: string): void;
  onMap(theme: ThemeView): void;
  onPage: boolean;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say, fail } = useSay();
  const undo = useUndo(view.libraryId);
  const copyLink = useCopyLink();
  const [dialog, setDialog] = useState<ThemeDialog>();
  const held = useAssignments(view.libraryId, theme.id);
  const rows = held?.assignments ?? [];
  const parent = view.themes.find((item) => item.id === theme.parentId);
  const peers = view.themes.filter((item) => !item.reserved && item.parentId === theme.parentId);
  const at = peers.indexOf(theme);
  const { confirmed, proposed } = theme.counts;
  const empty = confirmed + proposed === 0;
  const close = () => setDialog(undefined);
  const move = (direction: "up" | "down") =>
    bridge
      .request("taxonomy.theme.move", {
        themeId: theme.id,
        direction,
        ...(view.libraryId === undefined ? {} : { libraryId: view.libraryId }),
      })
      .then(
        () =>
          say(
            direction === "up" ? t`${theme.label} moved up.` : t`${theme.label} moved down.`,
            undo(),
          ),
        fail,
      );
  const menu = (): readonly MenuRow[] => [
    ...(readOnly === undefined
      ? [
          { label: t`Add references…`, icon: "plus" as const, run: () => setDialog("add") },
          ...(at > 0
            ? [{ label: t`Move up`, icon: "arrow-up" as const, run: () => void move("up") }]
            : []),
          ...(at < peers.length - 1
            ? [{ label: t`Move down`, icon: "arrow-down" as const, run: () => void move("down") }]
            : []),
        ]
      : []),
    ...(readOnly === undefined ? ["-" as const] : []),
    {
      label: t`Search literature with it…`,
      icon: "search",
      run: () => goBuild([themeBuildTerm(theme, view.themes, vocabulary)]),
    },
    {
      label: t`Look for open problems…`,
      icon: "sparkle",
      agent: true,
      run: () => setDialog("look"),
    },
    { label: t`Show on the map`, icon: "scatter", run: () => onMap(theme) },
    ...copyLink(themeRef(view.libraryId, theme.id)),
    { label: t`History…`, icon: "history", run: () => setDialog("history") },
    ...(readOnly === undefined
      ? [
          "-" as const,
          {
            label: t`Delete theme…`,
            icon: "trash" as const,
            run: () => setDialog("delete"),
          },
        ]
      : []),
  ];
  const keywordsOf = (side: "includes" | "excludes", name: string): ReactNode => {
    const forms = formsOf(theme, side);
    if (forms.length === 0) return null;
    return (
      <>
        <h4 className="field-label">{name}</h4>
        <ul className="th-kw">
          {forms.map((form) => {
            const row = rowOfEntry(vocabulary.rows, form.entry);
            return (
              <li key={form.entry}>
                <button
                  className="th-kw-open"
                  type="button"
                  disabled={row === undefined && !vocabulary.loading}
                  onClick={() => onKeyword(form.entry)}
                >
                  <Icon name={form.kind === "concept" ? "layers" : "tag"} />
                  <span>{row?.label ?? form.label}</span>
                  <span className="kt-count tnum">{row?.sourceCount ?? form.sources}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );
  };
  return (
    <div className="dock-scroll ref-scroll" id="th-view">
      <section className="ref-sec" aria-labelledby="th-view-title">
        <div className="ref-kind">
          <span className="chip">
            <Icon name="list-tree" />
            <Trans>Theme</Trans>
          </span>
          {parent !== undefined && (
            <span className="meta trunc">
              <Trans>in {parent.label}</Trans>
            </span>
          )}
          <div className="menu-anchor kt-more-anchor">
            <MenuButton
              commands={t`This theme`}
              id="th-more"
              label={t`More about this theme`}
              title={t`More`}
              rows={menu}
            />
          </div>
        </div>
        <h2 className="ref-title" id="th-view-title">
          {theme.label}
        </h2>
        <p className="kt-line">
          <span>{t`${plural(confirmed, { one: "# reference", other: "# references" })}`}</span>
          {proposed > 0 && <span>{t`${proposed} to confirm`}</span>}
          {problems > 0 && view.libraryId !== undefined && (
            <a
              href={HREF.ledger}
              onClick={(event) => {
                event.preventDefault();
                goClaim(`${PROBLEMS_OF}${view.libraryId}:${theme.id}`);
              }}
            >
              {t`${plural(problems, { one: "# open problem", other: "# open problems" })}`}
            </a>
          )}
          <InProject theme={theme} />
        </p>
        <p className="ref-line">{theme.definition}</p>
        <div className="ref-actions">
          {!onPage && view.libraryId !== undefined && (
            <a className="btn btn-primary" href={themeHref(view.libraryId, theme.id)}>
              <Icon name="list-tree" />
              <Trans>Open theme</Trans>
            </a>
          )}
          <button
            className="btn"
            type="button"
            id="th-edit-open"
            aria-haspopup="dialog"
            disabled={readOnly !== undefined}
            title={readOnly}
            onClick={() => setDialog("edit")}
          >
            <Icon name="pencil" />
            <Trans>Edit…</Trans>
          </button>
        </div>
      </section>
      {empty ? (
        <p className="rq-note">
          <Icon name="info" />
          <span>
            <Trans>
              No reference has a keyword of this theme. Add keywords with Edit, or add references by
              hand.
            </Trans>
          </span>
        </p>
      ) : onPage ? null : (
        <>
          <Fold
            label={t`To confirm`}
            end={<span className="meta tnum">{proposed}</span>}
            opened={due}
          >
            {held !== undefined && (
              <ThemeReferences
                theme={theme}
                view={view}
                rows={rows}
                state="proposed"
                limit={3}
                readOnly={readOnly}
              />
            )}
          </Fold>
          <Fold label={t`Confirmed`} end={<span className="meta tnum">{confirmed}</span>}>
            {held !== undefined && (
              <ThemeReferences
                theme={theme}
                view={view}
                rows={rows}
                state="confirmed"
                readOnly={readOnly}
              />
            )}
          </Fold>
        </>
      )}
      <Fold
        label={t`Keywords`}
        end={
          <span className="meta tnum">
            {theme.excludes.length > 0
              ? t`${theme.includes.length} and ${theme.excludes.length} excluded`
              : theme.includes.length}
          </span>
        }
        opened={empty || onPage}
      >
        {keywordsOf("includes", t`Includes`)}
        {keywordsOf("excludes", t`Excludes`)}
        {theme.includes.length === 0 && (
          <p className="ref-line">
            <Trans>None yet.</Trans>
          </p>
        )}
      </Fold>
      <NotesFold names={[theme.label]} />
      <ThemeDialogs
        dialog={dialog}
        theme={theme}
        view={view}
        vocabulary={vocabulary}
        rows={rows}
        onClose={close}
      />
    </div>
  );
}

type ThemeDialog = "edit" | "add" | "delete" | "history" | "look";

/** The dialogs about one theme, for its Details and its page. */
export function ThemeDialogs({
  dialog,
  theme,
  view,
  vocabulary,
  rows,
  onClose,
}: {
  dialog: ThemeDialog | undefined;
  theme: ThemeView;
  view: TaxonomyView;
  vocabulary: Vocabulary;
  rows: Parameters<typeof AddReferences>[0]["rows"];
  onClose(): void;
}) {
  const { t } = useLingui();
  const { say } = useSay();
  const undo = useUndo(view.libraryId);
  switch (dialog) {
    case "edit":
      return (
        <ThemeEditorModal
          view={view}
          theme={theme}
          vocabulary={vocabulary}
          onCancel={onClose}
          onSaved={(_id, label) => {
            onClose();
            say(t`${label} saved.`, undo());
          }}
        />
      );
    case "add":
      return (
        <AddReferences
          theme={theme}
          view={view}
          vocabulary={vocabulary}
          rows={rows}
          onClose={onClose}
        />
      );
    case "look":
      return (
        <LookForProblems
          from={{ libraryId: view.libraryId, themeId: theme.id }}
          onCancel={onClose}
          // What it finds waits there, and the page says that it is looking.
          onDone={() => goClaim(PROPOSED_PROBLEMS)}
        />
      );
    case "delete":
      return <DeleteTheme theme={theme} view={view} onClose={onClose} />;
    case "history":
      return (
        <ThemeHistory
          changes={view.history.filter(
            (change) => change.themeId === theme.id || change.fromThemeId === theme.id,
          )}
          themes={view.themes}
          theme={theme}
          onClose={onClose}
        />
      );
    default:
      return null;
  }
}

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import {
  bannerText,
  dayOf,
  historyLine,
  type Mode,
  modeText,
  nameOfPerson,
  notesLines,
  pathOf,
  reassessmentTitle,
  type TaxonomyView,
  type ThemeView,
  type TreeRow,
  treeRows,
} from "./taxonomy";
import {
  type AssignmentRow,
  byState,
  type EditorDraft,
  entriesText,
  moveChoices,
  parentChoices,
  rowView,
  saveParams,
  validateDraft,
} from "./taxonomy-editor";

type DockTab = "agent" | "theme" | "review" | "claim";
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "theme", label: "Theme", icon: "list-tree" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];
const unavailableTitle = (feature: string) => `${feature}: not yet available`;

/** The theme editor in the dock: a theme being edited (creates the next version) or a new one. */
export type EditorTarget =
  | { readonly kind: "edit"; readonly themeId: string }
  | { readonly kind: "new" };

export interface TaxonomyState {
  readonly view: TaxonomyView | undefined;
  readonly error: string | undefined;
  readonly versionId: number | undefined;
  readonly setVersionId: (version: number | undefined) => void;
  readonly selectedId: string | undefined;
  readonly select: (id: string) => void;
  readonly dockTab: DockTab;
  readonly setDockTab: (tab: DockTab) => void;
  readonly editor: EditorTarget | undefined;
  readonly openEditor: (target: EditorTarget) => void;
  readonly closeEditor: () => void;
  readonly mode: Mode;
  readonly setMode: (mode: Mode) => void;
  readonly assignments: ReturnType<typeof useRequest<"taxonomy.theme.assignments">>["data"];
}

/**
 * The project's taxonomy. The Library shell owns it: the side panel and the status bar show its version, and
 * the main view and the dock share the selection. The deterministic assigner runs when the view opens (the
 * mockup draws no Run control); it only proposes, and only a person confirms.
 */
export function useTaxonomy(active: boolean): TaxonomyState {
  const bridge = useBridge();
  const [versionId, setVersionId] = useState<number>();
  const request = useRequest("taxonomy.get", versionId === undefined ? {} : { versionId });
  useEvent("taxonomy.changed", request.reload);
  useEvent("vocabulary.changed", request.reload);
  const [picked, setPicked] = useState<string>();
  const [dockTab, setDockTab] = useState<DockTab>("theme");
  const [editor, setEditor] = useState<EditorTarget>();
  const [mode, setMode] = useState<Mode>("all");
  const [runFailure, setRunFailure] = useState<string>();
  const running = useRef(false);
  const { reload } = request;
  useEffect(() => {
    if (!active || running.current) return;
    running.current = true;
    bridge
      .request("taxonomy.assign.run", {})
      .then(
        () => setRunFailure(undefined),
        (error: unknown) => setRunFailure(messageOf(error)),
      )
      .finally(() => {
        running.current = false;
        reload();
      });
  }, [active, bridge, reload]);
  const view = request.data;
  const rows = view === undefined ? [] : treeRows(view.themes).rows;
  const all = view?.themes ?? [];
  // Until a person picks one: the theme with the most assignments to reassess (the first on a tie), else the first theme.
  const neediest = rows.reduce<TreeRow | undefined>(
    (best, row) => (row.theme.counts.unstable > (best?.theme.counts.unstable ?? 0) ? row : best),
    undefined,
  );
  const selectedId = all.some((theme) => theme.id === picked)
    ? picked
    : (neediest ?? rows[0])?.theme.id;
  const assignments = useRequest(
    "taxonomy.theme.assignments",
    active && selectedId !== undefined && view?.selected !== undefined
      ? { themeId: selectedId, versionId: view.selected }
      : null,
  );
  useEvent("taxonomy.changed", assignments.reload);
  return {
    view,
    error: request.error ?? runFailure,
    versionId,
    setVersionId: useCallback((version) => {
      setEditor(undefined);
      setVersionId(version);
    }, []),
    selectedId,
    select: useCallback((id) => {
      setEditor(undefined);
      setPicked(id);
    }, []),
    dockTab,
    setDockTab,
    editor,
    openEditor: useCallback((target) => {
      setDockTab("theme");
      setEditor(target);
    }, []),
    closeEditor: useCallback(() => setEditor(undefined), []),
    mode,
    setMode,
    // The answer for the theme before this one stays until the new one arrives: it must not be shown, nor acted on.
    assignments: assignments.data?.themeId === selectedId ? assignments.data : undefined,
  };
}

const Trail = ({ theme, view }: { theme: ThemeView; view: TaxonomyView }) => (
  <span className="trail">
    {theme.counts.unstable > 0 && (
      <span
        className="tag tag-warn"
        title={reassessmentTitle(theme.counts.unstable, view.summary.reassessment)}
      >
        <Icon name="alert" />
        {theme.counts.unstable}
      </span>
    )}
    {theme.isNew && (
      <span className="tag tag-over" title={`Added in v${view.selected}`}>
        new
      </span>
    )}
  </span>
);

export function TaxonomyMain({ state }: { state: TaxonomyState }) {
  const { view, selectedId, select, mode, setMode } = state;
  const { rows, reserved } = treeRows(view?.themes ?? []);
  const summary = view?.summary;
  const banner = summary === undefined ? undefined : bannerText(summary.reassessment);
  const first = rows.find((row) => row.theme.counts.unstable > 0);
  const next = (view?.versions[0]?.version ?? 0) + 1;
  const diff = view?.diff;
  const notes = summary === undefined ? undefined : notesLines(summary);
  const onKey = (id: string) => (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(id);
    }
  };
  return (
    <section className="taxonomy-view">
      <div className="tx-head">
        <h2>Taxonomy</h2>
        <label className="sr-only" htmlFor="tx-version">
          Taxonomy version
        </label>
        <select
          className="select"
          id="tx-version"
          value={view?.selected ?? ""}
          disabled={view === undefined || view.versions.length === 0}
          onChange={(event) => state.setVersionId(Number(event.target.value))}
        >
          {view === undefined || view.versions.length === 0 ? (
            <option value="">No version yet</option>
          ) : (
            view.versions.map((version) => (
              <option key={version.version} value={version.version}>
                {`v${version.version}${version.current ? " · current" : version.status === "pending" ? " · proposed" : ""}`}
              </option>
            ))
          )}
        </select>
        <a
          className="btn btn-ghost btn-sm"
          role="link"
          {...unavailable(
            diff === undefined ? "Compare versions" : `Compare v${diff.from} with v${diff.to}`,
          )}
        >
          <Icon name="diff" />
          {diff === undefined ? "Diff versions" : `Diff v${diff.from} → v${diff.to}`}
        </a>
        <span className="grow" />
        <span className="meta">
          {view?.approvedBy === undefined || view.approvedTs === undefined
            ? (state.error ??
              (view === undefined ? "Loading the taxonomy" : "No version approved yet"))
            : `Approved by ${nameOfPerson(view.approvedBy)} · ${dayOf(view.approvedTs)}`}
        </span>
      </div>
      {banner !== undefined && (
        <aside className="callout is-warn tx-banner" aria-label="Reassessment">
          <Icon name="alert" />
          <p>
            <b>{banner}</b> They stay as they are until a person or a new run reviews them against v
            {view?.current}.
          </p>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => first && select(first.theme.id)}
          >
            Review them
          </button>
        </aside>
      )}
      <div className="tx-split">
        <section className="pane taxonomy-themes" aria-label="Themes">
          <div className="panel-head" style={{ paddingTop: 2 }}>
            <h3 className="panel-title">
              Themes{" "}
              <span className="faint" style={{ fontWeight: 400, letterSpacing: 0 }}>
                {rows.length}
              </span>
            </h3>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              id="th-new"
              aria-label="New theme"
              title={`New theme (creates v${next})`}
              onClick={() => state.openEditor({ kind: "new" })}
            >
              <Icon name="plus" />
            </button>
          </div>
          <div className="th-tree">
            {rows.length === 0 ? (
              <Unavailable title="Themes">
                {view === undefined
                  ? "The taxonomy is loading."
                  : "No taxonomy version has been approved in this project. New theme creates the first one."}
              </Unavailable>
            ) : (
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this list as role=tree (docs/design/mockups/taxonomy.html)
              <ul className="tree" role="tree" aria-label={`Themes of v${view?.selected}`}>
                {rows.map(({ theme, depth, parent }) => (
                  <li
                    key={theme.id}
                    className="tree-row"
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-expanded={parent ? true : undefined}
                    aria-selected={theme.id === selectedId ? true : undefined}
                    tabIndex={0}
                    style={{ "--lvl": depth } as React.CSSProperties}
                    onClick={() => select(theme.id)}
                    onKeyDown={onKey(theme.id)}
                  >
                    {parent ? (
                      <>
                        <Icon name="chevron-down" className="twisty" />
                        <Icon name="folder" />
                      </>
                    ) : (
                      <span className="twisty-gap" />
                    )}
                    <span className="label">{theme.label}</span>
                    {view !== undefined && <Trail theme={theme} view={view} />}
                  </li>
                ))}
              </ul>
            )}
            <div className="section-label">Reserved routes</div>
            {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this list as role=tree (docs/design/mockups/taxonomy.html) */}
            <ul className="tree" role="tree" aria-label="Reserved routes">
              {(reserved.length > 0 ? reserved.map((t) => t.id) : ["none", "other", "unclear"]).map(
                (route) => (
                  // biome-ignore lint/a11y/useFocusableInteractive: reserved routes are listed as non-focusable treeitems in the mockup (docs/design/mockups/taxonomy.html)
                  <li
                    key={route}
                    className="tree-row is-reserved"
                    role="treeitem"
                    aria-level={1}
                    title="Reserved route: it cannot be edited or removed"
                    style={{ "--lvl": 0 } as React.CSSProperties}
                  >
                    <span className="twisty-gap" />
                    <Icon name="lock" />
                    <span className="label">{route}</span>
                    <span className="trail">
                      <span className="tag">Reserved</span>
                    </span>
                  </li>
                ),
              )}
            </ul>
          </div>
          <div className="th-tree-foot">
            <Icon name="info" />
            <span>
              Reserved routes always exist and cannot be removed. Vocabulary imports wait for
              approval in the <a href={HREF["review-queue"]}>review queue</a>; none are available
              yet.
            </span>
          </div>
        </section>
        <section className="pane taxonomy-thematic" aria-label="Thematic view">
          <div className="tx-head">
            <h3 className="block-title">Thematic view</h3>
            <span className="grow" />
            {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this segmented control as role=group (docs/design/mockups/taxonomy.html) */}
            <div className="seg" role="group" aria-label="Counting mode">
              <button type="button" aria-pressed={mode === "all"} onClick={() => setMode("all")}>
                All
              </button>
              <button
                type="button"
                aria-pressed={mode === "confirmed"}
                onClick={() => setMode("confirmed")}
              >
                Confirmed only
              </button>
            </div>
          </div>
          <p className="mode-line">
            <span className="mode-text" id="mode-text">
              {(() => {
                const [lead, ...rest] = modeText(mode).split(". ");
                return (
                  <>
                    <b>{lead}.</b> {rest.join(". ")}
                  </>
                );
              })()}
            </span>
          </p>
          <div className="table-scroll">
            <table
              className="table thv"
              aria-label={`Sources by theme in v${view?.selected ?? ""}`.trimEnd()}
              data-mode={mode}
            >
              <colgroup>
                <col />
                <col style={{ width: 94 }} />
                <col style={{ width: 82 }} />
                <col style={{ width: 82 }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Theme</th>
                  <th scope="col" className="r h-confirmed">
                    <Icon name="user" />
                    Confirmed
                  </th>
                  <th scope="col" className="r h-proposed col-soft">
                    <Icon name="sparkle" />
                    Proposed
                  </th>
                  <th scope="col" className="r h-unstable col-soft">
                    <Icon name="alert" />
                    Unstable
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="is-group">
                  <td colSpan={4}>Themes</td>
                </tr>
                {rows.map(({ theme, depth }) => (
                  <tr
                    key={theme.id}
                    aria-selected={theme.id === selectedId ? true : undefined}
                    onClick={() => select(theme.id)}
                  >
                    <td className={`cell-title${depth > 0 ? " lvl1" : ""}`}>{theme.label}</td>
                    <td className="r n-confirmed">{theme.counts.confirmed}</td>
                    <td className="r n-proposed col-soft">{theme.counts.proposed}</td>
                    <td className="r n-unstable col-soft">{theme.counts.unstable}</td>
                  </tr>
                ))}
                <tr className="is-group">
                  <td colSpan={4}>Reserved routes</td>
                </tr>
                {(reserved.length > 0
                  ? reserved
                  : (["none", "other", "unclear"] as const).map((id) => ({
                      id,
                      counts: { confirmed: 0, proposed: 0, unstable: 0 },
                    }))
                ).map((route) => (
                  <tr key={route.id} className="is-reserved">
                    <td>
                      <Icon name="lock" className="lock" />
                      {route.id}
                    </td>
                    <td className="r n-confirmed">{route.counts.confirmed}</td>
                    <td className="r n-proposed col-soft">{route.counts.proposed}</td>
                    <td className="r n-unstable col-soft">{route.counts.unstable}</td>
                  </tr>
                ))}
                <tr className="is-group">
                  <td colSpan={4}>Not in any route</td>
                </tr>
                <tr>
                  <td className="cell-title">Not classified</td>
                  <td colSpan={3} className="r">
                    {summary?.notClassified ?? "—"} sources
                  </td>
                </tr>
                <tr>
                  <td className="cell-title">
                    Not run <span className="faint">(not_run)</span>
                  </td>
                  <td colSpan={3} className="r">
                    {summary?.notRun ?? "—"} sources
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="tx-notes">
            {notes === undefined ? (
              <p>
                <b>Source and assignment denominators are loading.</b>
              </p>
            ) : (
              <>
                <p>
                  <b>{notes[0]}</b>
                </p>
                <p>{notes[1]}</p>
                <p>{notes[2]}</p>
              </>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}

export function TaxonomyDock({ state }: { state: TaxonomyState }) {
  const selected = state.dockTab;
  const setSelected = state.setDockTab;
  return (
    <aside className="dock taxonomy-dock" aria-label="Dock">
      <Tabs<DockTab>
        prefix="taxonomy-dock"
        label="Dock panels"
        tabs={DOCK_TABS}
        selected={selected}
        onSelect={setSelected}
      />
      {DOCK_TABS.map((tab) => (
        <div
          key={tab.id}
          className="dock-body"
          role="tabpanel"
          id={`panel-taxonomy-dock-${tab.id}`}
          aria-labelledby={`tab-taxonomy-dock-${tab.id}`}
          hidden={selected !== tab.id}
        >
          {tab.id === "theme" ? (
            <ThemePanel state={state} />
          ) : tab.id === "agent" ? (
            <AgentUnavailable />
          ) : (
            <Unavailable title={tab.label}>
              {tab.label === "Review"
                ? "Review comments and threads have no sidecar service."
                : "Claim bindings have no server method."}
            </Unavailable>
          )}
        </div>
      ))}
    </aside>
  );
}

const unsaid = "The theme could not be saved.";

function ThemePanel({ state }: { state: TaxonomyState }) {
  const { view, selectedId, assignments, editor } = state;
  const bridge = useBridge();
  const theme = view?.themes.find((t) => t.id === selectedId);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a failure belongs to the theme it happened under
  useEffect(() => setFailure(undefined), [selectedId]);
  const act = (work: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .catch((error: unknown) => setFailure(messageOf(error)))
      .finally(() => setBusy(false));
  };
  const editing =
    editor?.kind === "edit" ? view?.themes.find((t) => t.id === editor.themeId) : undefined;
  if (
    view !== undefined &&
    editor !== undefined &&
    (editor.kind === "new" || editing !== undefined)
  )
    return (
      <ThemeEditor
        key={editor.kind === "new" ? "new" : editor.themeId}
        state={state}
        view={view}
        theme={editing}
      />
    );
  if (view === undefined || theme === undefined)
    return (
      <>
        <div className="dock-head">
          <h2>Theme details</h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label="More actions"
            aria-disabled="true"
            title={unavailableTitle("Theme actions")}
          >
            <Icon name="more" />
          </button>
        </div>
        <div className="dock-scroll ref-scroll">
          <section className="ref-sec">
            <Unavailable title="Theme definition">
              No theme is selected
              {view === undefined
                ? ": the taxonomy is loading"
                : ": no taxonomy version has been approved in this project"}
              .
            </Unavailable>
          </section>
        </div>
        <div className="dock-foot">
          <button
            className="btn btn-primary"
            type="button"
            aria-disabled="true"
            title={unavailableTitle("Editing a theme")}
          >
            <Icon name="pencil" />
            Edit (creates new version)
          </button>
          <span className="grow" />
          <button
            className="btn btn-ghost btn-ask"
            type="button"
            aria-disabled="true"
            title={unavailableTitle("Vocabulary agent tasks")}
          >
            <Icon name="sparkle" />
            Ask the agent
          </button>
        </div>
      </>
    );
  const path = pathOf(view.themes, theme.id);
  const counts = assignments?.counts ?? theme.counts;
  const older = [
    ...new Set(
      (assignments?.assignments ?? []).filter((a) => a.state === "unstable").map((a) => a.version),
    ),
  ].sort((a, b) => a - b);
  const next = (view.versions[0]?.version ?? 0) + 1;
  const history = assignments?.history ?? [];
  const sources = byState(assignments?.assignments ?? []);
  const choices = moveChoices(
    treeRows(view.themes).rows.map((row) => row.theme),
    theme.id,
  );
  const canEdit = view.selected === view.current;
  return (
    <div id="th-view">
      <div className="dock-head">
        <h2>{theme.label}</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          aria-disabled="true"
          title={unavailableTitle("Theme actions")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="th-def-l">
          <p className="th-path">
            {path.map((step, at) => (
              <Fragment key={step.id}>
                {at > 0 && <Icon name="chevron-right" />}
                <span>{step.label}</span>
              </Fragment>
            ))}
            <span className="tag mono" style={{ marginLeft: "auto" }}>
              {theme.id}
            </span>
          </p>
          <h3 className="ref-label" id="th-def-l" style={{ marginTop: 8 }}>
            Definition
          </h3>
          <p className="th-def">{theme.definition}</p>
        </section>

        <section className="ref-sec" aria-labelledby="th-inc">
          <h3 className="ref-label" id="th-inc">
            Includes <span className="count">{theme.includes.length}</span>
          </h3>
          <ul className="th-list">
            {theme.includes.map((entry) => (
              <li key={entry}>
                <Icon name="plus-circle" />
                <span>{entry}</span>
              </li>
            ))}
          </ul>
          <h3 className="ref-label" id="th-exc" style={{ marginTop: 8 }}>
            Excludes <span className="count">{theme.excludes.length}</span>
          </h3>
          <ul className="th-list">
            {theme.excludes.map((entry) => (
              <li key={entry}>
                <Icon name="minus-circle" />
                <span>{entry}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="ref-sec" aria-labelledby="th-assign">
          <h3 className="ref-label" id="th-assign">
            Assignments in this theme
          </h3>
          <p className="tnum">
            <b>{counts.confirmed}</b> confirmed ·{" "}
            <span className="muted">{counts.proposed} proposed · </span>
            <span className="is-inconclusive">{counts.unstable} unstable</span>
          </p>
          {counts.unstable > 0 && (
            <p className="rq-note is-warn" style={{ marginTop: 6 }}>
              <Icon name="alert" />
              <span>
                {counts.unstable} {counts.unstable === 1 ? "was" : "were"} made under{" "}
                {older.length === 0 ? "an older version" : older.map((v) => `v${v}`).join(" and ")}{" "}
                and {counts.unstable === 1 ? "needs" : "need"} reassessment against the v
                {view.current} definition.
              </span>
            </p>
          )}
          {failure !== undefined && (
            <p className="rq-note is-warn" role="alert" style={{ marginTop: 6 }}>
              <Icon name="alert" />
              <span>{failure}</span>
            </p>
          )}
          {sources.length > 0 && (
            <ul className="as-list" aria-label="Sources in this theme">
              {sources.map((source, at) => (
                <SourceRow
                  key={source.sourceRef}
                  n={at + 1}
                  source={source}
                  current={view.current ?? 0}
                  choices={choices}
                  busy={busy}
                  onConfirm={() =>
                    act(() =>
                      bridge.request("taxonomy.assign.confirm", {
                        sourceRef: source.sourceRef,
                        themeId: theme.id,
                      }),
                    )
                  }
                  onMove={(themeId) =>
                    act(() =>
                      bridge.request("taxonomy.assign.override", {
                        sourceRef: source.sourceRef,
                        themeId,
                        fromThemeId: theme.id,
                      }),
                    )
                  }
                />
              ))}
            </ul>
          )}
        </section>

        <section className="ref-sec" aria-labelledby="th-hist">
          <h3 className="ref-label" id="th-hist">
            Version history <span className="count">{history.length}</span>
          </h3>
          <ul className="hist">
            {history.map((entry, at) => {
              const line = historyLine(entry);
              return (
                <li key={entry.version}>
                  <time>{line.time}</time>
                  <span className={at === 0 ? "is-now" : undefined}>{line.text}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="dock-foot">
        <button
          className="btn btn-primary"
          type="button"
          id="th-edit-open"
          aria-disabled={canEdit ? undefined : true}
          title={
            canEdit
              ? `Editing creates v${next}. v${view.current} stays as approved and older assignments show needs reassessment.`
              : `Editing starts from the current version: choose v${view.current} to edit.`
          }
          onClick={() => canEdit && state.openEditor({ kind: "edit", themeId: theme.id })}
        >
          <Icon name="pencil" />
          Edit (creates v{next})
        </button>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-ask"
          type="button"
          aria-disabled="true"
          title="Starts an agent task. Suggestions arrive as proposals, never as an edit. Not yet available: vocabulary agent tasks have no service."
        >
          <Icon name="sparkle" />
          Ask the agent
        </button>
      </div>
    </div>
  );
}

function SourceRow(props: {
  n: number;
  source: AssignmentRow;
  current: number;
  choices: { value: string; label: string }[];
  busy: boolean;
  onConfirm: () => void;
  onMove: (themeId: string) => void;
}) {
  const { n, source, choices } = props;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(choices[0]?.value ?? "");
  const view = rowView(source, props.current);
  return (
    <li className="as-row">
      <div className="as-main">
        <span className="as-title">{source.title}</span>
        <span className="meta">{view.meta}</span>
      </div>
      <span className={view.tag} title={view.tagTitle}>
        <Icon name={view.icon} />
        {view.label}
      </span>
      <div className="as-actions">
        {view.confirmTitle !== undefined && (
          <button
            className="btn btn-sm"
            type="button"
            title={view.confirmTitle}
            disabled={props.busy}
            onClick={props.onConfirm}
          >
            <Icon name="check" />
            Confirm
          </button>
        )}
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          aria-expanded={open}
          aria-controls={`as-override-${n}`}
          title="Move this source to another theme or a reserved route"
          onClick={() => setOpen(!open)}
        >
          <Icon name="shuffle" />
          Override
        </button>
      </div>
      <div className="as-override" id={`as-override-${n}`} hidden={!open}>
        <label className="sr-only" htmlFor={`as-theme-${n}`}>
          Move to theme
        </label>
        <select
          className="select"
          id={`as-theme-${n}`}
          value={target}
          onChange={(event) => setTarget(event.target.value)}
        >
          {choices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={props.busy || target === ""}
          onClick={() => props.onMove(target)}
        >
          Move here
        </button>
      </div>
    </li>
  );
}

function ThemeEditor(props: {
  state: TaxonomyState;
  view: TaxonomyView;
  theme: ThemeView | undefined;
}) {
  const { state, view, theme } = props;
  const bridge = useBridge();
  const [draft, setDraft] = useState<EditorDraft>({
    label: theme?.label ?? "",
    parentId: theme?.parentId,
    definition: theme?.definition ?? "",
    includes: entriesText(theme?.includes ?? []),
    excludes: entriesText(theme?.excludes ?? []),
  });
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const next = (view.versions[0]?.version ?? 0) + 1;
  const parents = treeRows(view.themes)
    .rows.map((row) => row.theme)
    .filter((t) => parentChoices(view.themes, theme?.id).some((choice) => choice.id === t.id));
  const set = (patch: Partial<EditorDraft>) => {
    setDraft({ ...draft, ...patch });
    setProblem(undefined);
  };
  const save = () => {
    const message = validateDraft(draft, view.themes, theme?.id);
    if (message !== undefined) return setProblem(message);
    setSaving(true);
    bridge
      .request("taxonomy.theme.save", saveParams(draft, theme?.id))
      .then(
        (saved) => {
          state.setVersionId(undefined);
          state.select(saved.themeId);
        },
        (error: unknown) => setProblem(messageOf(error) || unsaid),
      )
      .finally(() => setSaving(false));
  };
  return (
    <div id="th-edit">
      <div className="dock-head">
        <h2 id="th-edit-title">{theme === undefined ? "New theme" : `Edit ${theme.label}`}</h2>
      </div>
      <form className="dock-scroll ref-scroll th-form" onSubmit={(event) => event.preventDefault()}>
        <p className="rq-note">
          <Icon name="info" />
          <span>
            Saving creates v{next}. v{view.current ?? "…"} stays as approved, and assignments made
            under older versions show needs reassessment.
          </span>
        </p>
        <label className="field-label" htmlFor="th-label">
          Theme name
        </label>
        <input
          className="input"
          id="th-label"
          type="text"
          value={draft.label}
          onChange={(event) => set({ label: event.target.value })}
        />
        <label className="field-label" htmlFor="th-parent">
          Parent theme
        </label>
        <select
          className="select"
          id="th-parent"
          value={draft.parentId ?? ""}
          onChange={(event) =>
            set({ parentId: event.target.value === "" ? undefined : event.target.value })
          }
        >
          <option value="">None (top level)</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.label}
            </option>
          ))}
        </select>
        <label className="field-label" htmlFor="th-definition">
          Definition
        </label>
        <textarea
          className="textarea"
          id="th-definition"
          rows={4}
          value={draft.definition}
          onChange={(event) => set({ definition: event.target.value })}
        />
        <label className="field-label" htmlFor="th-includes">
          Includes <span className="meta">one keyword or concept per line</span>
        </label>
        <textarea
          className="textarea"
          id="th-includes"
          rows={4}
          value={draft.includes}
          onChange={(event) => set({ includes: event.target.value })}
        />
        <label className="field-label" htmlFor="th-excludes">
          Excludes <span className="meta">one keyword or concept per line</span>
        </label>
        <textarea
          className="textarea"
          id="th-excludes"
          rows={3}
          value={draft.excludes}
          onChange={(event) => set({ excludes: event.target.value })}
        />
        {problem !== undefined && (
          <p className="rq-note is-warn" role="alert">
            <Icon name="alert" />
            <span>{problem}</span>
          </p>
        )}
      </form>
      <div className="dock-foot">
        <button
          className="btn btn-primary"
          type="button"
          id="th-save"
          disabled={saving}
          onClick={save}
        >
          <Icon name="save" />
          Save as v{next}
        </button>
        <button className="btn btn-ghost" type="button" id="th-cancel" onClick={state.closeEditor}>
          Cancel
        </button>
      </div>
    </div>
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
          disabled
          aria-disabled="true"
          title={unavailableTitle("Agent session options")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll">
        <Unavailable title="Vocabulary agent">
          Agent sessions and taxonomy runs have no project-local service.
        </Unavailable>
      </div>
      <div className="composer">
        <div className="composer-box">
          <label className="sr-only" htmlFor="taxonomy-prompt">
            Message the agent
          </label>
          <textarea
            className="textarea"
            id="taxonomy-prompt"
            rows={2}
            placeholder="Message the agent. Type @ to mention a keyword, concept or reference."
            disabled
          />
          <div className="composer-bar">
            <label className="sr-only" htmlFor="taxonomy-model">
              Model
            </label>
            <select className="select" id="taxonomy-model" disabled>
              <option>Model unavailable</option>
            </select>
            <button
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              disabled
              aria-disabled="true"
              title={unavailableTitle("Sending agent messages")}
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

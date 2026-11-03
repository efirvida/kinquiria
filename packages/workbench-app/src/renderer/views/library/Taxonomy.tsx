import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { ShowMore } from "../../ui/ShowMore";
import { type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import { AddArticleModal } from "./AddArticleModal";
import { KeywordDock, useKeywordLibrary } from "./KeywordDock";
import type { KeywordListRow } from "./keyword-group-list";
import { ProjectToggle } from "./ProjectToggle";
import { keywordItem, type ProjectItem, singleItem } from "./project-selection";
import { ReferenceModal } from "./ReferenceModal";
import { TaxonomyHistory } from "./TaxonomyHistory";
import { type KeywordPick, TaxonomyTree } from "./TaxonomyTree";
import { ThemeEditorModal } from "./ThemeEditorModal";
import {
  type AskOutcome,
  askButton,
  askThemes,
  consequences,
  foldRows,
  formsOf,
  historyLine,
  isEmptyTheme,
  type Mode,
  modeText,
  notesLines,
  pathOf,
  pendingThemes,
  type TaxonomyView,
  type ThemeView,
  type TreeRowState,
  treeRows,
} from "./taxonomy";
import { type AssignmentRow, byState, moveChoices, rowView } from "./taxonomy-editor";
import { isReadOnly, type Location, nameOf } from "./types";

type DockTab = "agent" | "theme" | "keyword" | "review" | "claim";
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "theme", label: "Theme", icon: "list-tree" },
  { id: "keyword", label: "Keyword", icon: "tag" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];
const unavailableTitle = (feature: string) => `${feature}: not yet available`;

/** The theme editor: a theme being edited, or a new one. It opens as the mockup's modal. */
export type EditorTarget =
  | { readonly kind: "edit"; readonly themeId: string }
  | { readonly kind: "new" };

type KeywordsState = ReturnType<typeof useKeywordLibrary>;

export interface TaxonomyState {
  readonly view: TaxonomyView | undefined;
  readonly error: string | undefined;
  readonly selectedId: string | undefined;
  readonly select: (id: string) => void;
  readonly dockTab: DockTab;
  readonly setDockTab: (tab: DockTab) => void;
  readonly folded: ReadonlySet<string>;
  readonly toggleFold: (id: string) => void;
  readonly showKeywords: boolean;
  readonly setShowKeywords: (on: boolean) => void;
  readonly keyword: KeywordPick | undefined;
  readonly openKeyword: (pick: KeywordPick) => void;
  readonly keywords: KeywordsState;
  readonly editor: EditorTarget | undefined;
  readonly openEditor: (target: EditorTarget) => void;
  readonly closeEditor: () => void;
  readonly historyOpen: boolean;
  readonly setHistoryOpen: (open: boolean) => void;
  readonly addOpen: boolean;
  readonly setAddOpen: (open: boolean) => void;
  readonly deleteOpen: boolean;
  readonly setDeleteOpen: (open: boolean) => void;
  readonly mode: Mode;
  readonly setMode: (mode: Mode) => void;
  /** The sources of the selected theme; undefined until the answer for this theme arrives. */
  readonly assignments: ReturnType<typeof useRequest<"taxonomy.theme.assignments">>["data"];
  /** Runs one change; its failure is shown in the dock of the selected theme. */
  readonly act: (work: () => Promise<unknown>) => void;
  readonly busy: boolean;
  readonly failure: string | undefined;
  readonly location: Location | undefined;
  readonly waiting: number;
  readonly asking: boolean;
  readonly askOutcome: AskOutcome | undefined;
  readonly ask: () => void;
  readonly reload: () => void;
}

/**
 * The project's taxonomy (docs/design/mockups/taxonomy.html). The Library shell owns it: the side panel and the status
 * bar read its view, and the main view and the dock share the selection. The deterministic assigner runs when the view
 * opens (the mockup draws no Run control); it only proposes, and only a person confirms.
 */
export function useTaxonomy(active: boolean): TaxonomyState {
  const bridge = useBridge();
  const request = useRequest("taxonomy.get", {});
  useEvent("taxonomy.changed", request.reload);
  useEvent("vocabulary.changed", request.reload);
  // The Project column reads the selection and the citations: a change to either redraws it (ProjectToggle).
  useEvent("keywords.changed", request.reload);
  const [picked, setPicked] = useState<string>();
  const [dockTab, setDockTab] = useState<DockTab>("theme");
  const [editor, setEditor] = useState<EditorTarget>();
  const [mode, setMode] = useState<Mode>("all");
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [showKeywords, setShowKeywords] = useState(false);
  const [keyword, setKeyword] = useState<KeywordPick>();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [runFailure, setRunFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [askOutcome, setAskOutcome] = useState<AskOutcome>();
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
  const all = view?.themes ?? [];
  // Until a person picks one: the first theme of the tree.
  const selectedId = all.some((theme) => theme.id === picked)
    ? picked
    : treeRows(all).rows[0]?.theme.id;
  const assignments = useRequest(
    "taxonomy.theme.assignments",
    active && selectedId !== undefined ? { themeId: selectedId } : null,
  );
  useEvent("taxonomy.changed", assignments.reload);
  const libraries = useRequest("library.libraries", active ? {} : null);
  const libraryId = active ? view?.libraryId : undefined;
  const keywords = useKeywordLibrary(libraries.data?.path ?? [], libraryId);
  const location = libraries.data?.path.find((item) => item.id === view?.libraryId);
  const proposals = useRequest(
    "taxonomy.themes.list",
    active ? (libraryId === undefined ? {} : { libraryId }) : null,
  );
  useEvent("vocabulary.proposals.changed", proposals.reload);
  useEvent("taxonomy.changed", proposals.reload);
  const waiting = pendingThemes(proposals.data?.proposals ?? []).length;
  const ask = useCallback(() => {
    setAsking(true);
    setAskOutcome(undefined);
    askThemes((params) => bridge.request("taxonomy.themes.ask", params), libraryId)
      .then(setAskOutcome)
      .finally(() => setAsking(false));
  }, [bridge, libraryId]);
  const act = useCallback((work: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(undefined);
    work()
      .catch((error: unknown) => setFailure(messageOf(error)))
      .finally(() => setBusy(false));
  }, []);
  return {
    view,
    error: request.error ?? runFailure,
    selectedId,
    select: useCallback((id) => {
      setEditor(undefined);
      setPicked(id);
      setDockTab("theme");
      setFailure(undefined);
    }, []),
    dockTab,
    setDockTab,
    folded,
    toggleFold: useCallback((id) => {
      setFolded((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    }, []),
    showKeywords,
    setShowKeywords,
    keyword,
    openKeyword: useCallback((pick) => {
      setKeyword(pick);
      setDockTab("keyword");
    }, []),
    keywords,
    editor,
    openEditor: useCallback((target) => {
      setDockTab("theme");
      setEditor(target);
    }, []),
    closeEditor: useCallback(() => setEditor(undefined), []),
    historyOpen,
    setHistoryOpen,
    addOpen,
    setAddOpen,
    deleteOpen,
    setDeleteOpen,
    mode,
    setMode,
    // The answer for the theme before this one stays until the new one arrives: it must not be shown, nor acted on.
    assignments: assignments.data?.themeId === selectedId ? assignments.data : undefined,
    act,
    busy,
    failure,
    location,
    waiting,
    asking,
    askOutcome,
    ask,
    reload,
  };
}

/** The keyword row of a theme's entry: the library's group it names (a normal form, a variant or a concept id). */
function groupOf(groups: readonly KeywordListRow[], entry: string): KeywordListRow | undefined {
  return groups.find(
    (group) =>
      group.normalForm === entry || group.forms.includes(entry) || group.concept?.id === entry,
  );
}

/** The project item of a keyword or preferred term of a theme; none while the keywords load. */
function projectOf(state: TaxonomyState, entry: string): ProjectItem | undefined {
  const group = groupOf(state.keywords.groups, entry);
  if (group === undefined) return undefined;
  const libraryId = state.view?.libraryId;
  // The keywords' own item carries what the project selected and cites (ADR-0038), as in the Keywords view.
  const known = state.keywords.state.projectItems?.get(group.id);
  if (known !== undefined) return known;
  const concept = group.concept;
  if (concept !== undefined)
    return singleItem(
      group.label,
      libraryId === undefined ? undefined : { libraryId, kind: "term", id: concept.id },
      concept.inProject,
    );
  return keywordItem(group.label, group.normalForm, libraryId === undefined ? [] : [{ libraryId }]);
}

export function TaxonomyMain({ state }: { state: TaxonomyState }) {
  const { view, selectedId, select, mode, setMode, showKeywords } = state;
  const { rows, reserved } = treeRows(view?.themes ?? []);
  const summary = view?.summary;
  const notes = summary === undefined ? undefined : notesLines(summary);
  const selected = view?.themes.find((theme) => theme.id === selectedId);
  const editor = state.editor;
  const editing =
    editor?.kind === "edit" ? view?.themes.find((theme) => theme.id === editor.themeId) : undefined;
  const askNote = askButton({
    running: state.asking,
    modelMissing: false,
    waiting: state.waiting,
    ...(state.location !== undefined && isReadOnly(state.location)
      ? {
          readOnly: `${nameOf(state.location)} is read-only: this project reads it and never writes to it.`,
        }
      : {}),
  });
  const outcomeNote =
    state.askOutcome !== undefined && state.askOutcome.state !== "started"
      ? state.askOutcome.reason
      : undefined;
  const modeLead = modeText(mode).split(". ");
  return (
    <section className="taxonomy-view">
      <div className="tx-head">
        <h2>Taxonomy</h2>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          id="tx-log-open"
          aria-expanded={state.historyOpen}
          aria-controls="tx-log"
          title="Every change to this taxonomy, newest first"
          onClick={() => state.setHistoryOpen(!state.historyOpen)}
        >
          <Icon name="history" />
          History
        </button>
      </div>
      <TaxonomyHistory
        changes={view?.history ?? []}
        themes={view?.themes ?? []}
        open={state.historyOpen}
        onClose={() => state.setHistoryOpen(false)}
      />
      <p className="tx-intro">
        <Icon name="info" />
        <span>
          <b>A theme is a subject you sort the library&apos;s sources into.</b> A source joins a
          theme when one of its keywords is in the theme&apos;s Includes and none is in its
          Excludes; the rule only proposes, and you confirm or move each source. <b>none</b>,{" "}
          <b>other</b> and <b>unclear</b> are reserved routes that always exist.
        </span>
      </p>
      <div className="toolbar tx-toolbar" role="toolbar" aria-label="Themes">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          id="th-new"
          title="New theme"
          onClick={() => state.openEditor({ kind: "new" })}
        >
          <Icon name="plus" />
          New theme
        </button>
        <label className="kt-switch">
          <button
            className="switch"
            type="button"
            role="switch"
            aria-checked={showKeywords}
            id="tx-show-keywords"
            onClick={() => state.setShowKeywords(!showKeywords)}
          />
          Show keywords
        </label>
        <button
          className="btn btn-sm btn-ghost btn-ask"
          type="button"
          id="th-ask"
          title={
            askNote.title ??
            "Starts an agent task. Its answer arrives as proposed themes in the review queue."
          }
          aria-busy={askNote.busy || undefined}
          aria-disabled={askNote.disabled || undefined}
          onClick={() => {
            if (!askNote.disabled) state.ask();
          }}
        >
          <Icon name="sparkle" />
          {askNote.label}
        </button>
        <span className="grow" />
        <span className="meta" id="mode-label">
          Count
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this segmented control as role=group (docs/design/mockups/taxonomy.html) */}
        <div className="seg" role="group" aria-labelledby="mode-label" data-mode-switch>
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
      <p
        className="mode-line"
        id="th-ask-note"
        role="status"
        hidden={askNote.note === undefined && outcomeNote === undefined}
      >
        {outcomeNote !== undefined ? (
          <span className="mode-text">{outcomeNote}</span>
        ) : askNote.note?.kind === "waiting" ? (
          <span className="mode-text">
            {askNote.note.count} {askNote.note.count === 1 ? "proposal" : "proposals"} waiting in
            the <a href={HREF["review-queue"]}>review queue</a>
          </span>
        ) : askNote.note?.kind === "text" ? (
          <span className="mode-text">{askNote.note.text}</span>
        ) : null}
      </p>
      <p className="mode-line">
        <span className="mode-text" id="mode-text">
          <b>{modeLead[0]}.</b> {modeLead.slice(1).join(". ")}
        </span>
      </p>
      <p className="mode-line" id="column-help">
        <span className="mode-text">
          <b>Confirmed</b> = sources a person placed in the theme: confirmed from a proposal, moved
          here, or added by hand. <b>Proposed</b> = sources the rule or the agent suggests, waiting
          for a person.
        </span>
      </p>
      <div className="table-scroll">
        <TaxonomyTree
          view={view}
          rows={foldRows(rows, state.folded)}
          reserved={reserved}
          mode={mode}
          selectedId={selectedId}
          picked={state.keyword}
          showKeywords={showKeywords}
          folded={state.folded}
          onFold={state.toggleFold}
          onSelect={select}
          onOpenKeyword={state.openKeyword}
          keywordProject={(form) => projectOf(state, form.entry)}
          keywordLabel={(form) => groupOf(state.keywords.groups, form.entry)?.label ?? form.label}
        />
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
        <p>
          Vocabulary imports wait for approval in the{" "}
          <a href={HREF["review-queue"]}>review queue</a>.
        </p>
      </div>
      {editor !== undefined &&
        view !== undefined &&
        (editor.kind === "new" || editing !== undefined) && (
          <ThemeEditorModal
            key={editor.kind === "new" ? "new" : editor.themeId}
            view={view}
            theme={editing}
            libraryId={view.libraryId}
            groups={state.keywords.groups}
            keywords={{
              loading: state.keywords.state.loading,
              error: state.keywords.state.error ?? state.keywords.state.conceptsError,
            }}
            onSaved={(themeId) => select(themeId)}
            onCancel={state.closeEditor}
          />
        )}
      {state.addOpen && selected !== undefined && (
        <AddArticleModal
          themeId={selected.id}
          themeLabel={selected.label}
          libraryId={view?.libraryId}
          assignments={state.assignments?.assignments ?? []}
          onClose={() => state.setAddOpen(false)}
          onAdded={() => {
            state.setAddOpen(false);
            state.reload();
          }}
        />
      )}
      {state.deleteOpen && selected !== undefined && (
        <DeleteTheme
          theme={selected}
          onClose={() => state.setDeleteOpen(false)}
          onDeleted={() => {
            // The deleted theme is no longer in the view: the selection falls back to the first theme.
            state.setDeleteOpen(false);
            state.reload();
          }}
        />
      )}
    </section>
  );
}

/** Delete theme…: what the deletion does to the assignments (taxonomy.theme.delete.preview), then the deletion. */
function DeleteTheme({
  theme,
  onClose,
  onDeleted,
}: {
  theme: ThemeView;
  onClose(): void;
  onDeleted(): void;
}) {
  const bridge = useBridge();
  const preview = useRequest("taxonomy.theme.delete.preview", { themeId: theme.id });
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const cancel = () => {
    if (!busy) onClose();
  };
  const remove = () => {
    setBusy(true);
    setProblem(undefined);
    bridge
      .request("taxonomy.theme.delete", { themeId: theme.id })
      .then(onDeleted, (error: unknown) => setProblem(messageOf(error)))
      .finally(() => setBusy(false));
  };
  const lines = preview.data === undefined ? [] : consequences(preview.data);
  return (
    <Modal title={`Delete ${theme.label}?`} onCancel={cancel}>
      <p className="dialog-note">
        The theme is removed. The deletion is added to the taxonomy’s history.
      </p>
      {preview.error !== undefined && (
        <p className="notice is-error" role="alert">
          {preview.error}
        </p>
      )}
      <ul className="dialog-list">
        {lines.map((line) => (
          <li key={line.text}>
            <Icon name={line.icon} />
            {line.text}
            {line.strong !== undefined && <b>{line.strong}</b>}
          </li>
        ))}
      </ul>
      {problem !== undefined && (
        <p className="notice is-error" role="alert">
          {problem}
        </p>
      )}
      <div className="dialog-actions">
        <button
          className="btn"
          type="button"
          id="th-delete-cancel"
          disabled={busy}
          onClick={cancel}
        >
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          id="th-delete-ok"
          disabled={busy || preview.data === undefined}
          onClick={remove}
        >
          Delete
        </button>
      </div>
    </Modal>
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
          ) : tab.id === "keyword" ? (
            <KeywordPanel state={state} />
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

/** The Keyword tab: the keyword panel of the keyword the tree or a theme's Includes opened. */
function KeywordPanel({ state }: { state: TaxonomyState }) {
  const { keyword, keywords, view } = state;
  if (keyword === undefined)
    return (
      <div className="dock-scroll">
        <p className="meta">Open a keyword of a theme to read it here.</p>
      </div>
    );
  const group = groupOf(keywords.groups, keyword.entry);
  if (group === undefined)
    return (
      <div className="dock-scroll">
        <Unavailable title="Keyword">
          {keywords.state.loading
            ? "The keywords of the library are loading."
            : "This keyword is not in the library's keywords."}
        </Unavailable>
      </div>
    );
  return (
    <KeywordDock state={keywords.state} group={group} project={projectOf(state, keyword.entry)} />
  );
}

/** The dock's Theme panel: the selected theme, its definition, Includes and Excludes, its sources and its history. */
function ThemePanel({ state }: { state: TaxonomyState }) {
  const { view, selectedId, assignments, busy, failure } = state;
  const bridge = useBridge();
  const theme = view?.themes.find((t) => t.id === selectedId);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reference, setReference] = useState<string>();
  const [showAllArticles, setShowAllArticles] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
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
                : ": this library has no themes yet"}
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
            Edit
          </button>
          <span className="grow" />
          <button
            className="btn btn-ghost btn-ask"
            type="button"
            aria-disabled="true"
            title={unavailableTitle("Asking the agent from a theme")}
          >
            <Icon name="sparkle" />
            Ask the agent
          </button>
        </div>
      </>
    );
  const path = pathOf(view.themes, theme.id);
  const empty = isEmptyTheme(theme);
  const counts = assignments?.counts ?? theme.counts;
  const sources = byState(assignments?.assignments ?? []);
  const history = assignments?.history ?? [];
  const choices = moveChoices(view.themes, theme.id);
  const shownSources = showAllArticles ? sources : sources.slice(0, 5);
  const shownHistory = showAllHistory ? history : history.slice(0, 5);
  const menuAct = (act: "up" | "down" | "delete") => {
    setMenuOpen(false);
    if (act === "delete") state.setDeleteOpen(true);
    else
      state.act(() => bridge.request("taxonomy.theme.move", { themeId: theme.id, direction: act }));
  };
  return (
    <div id="th-view">
      <div className="dock-head">
        <h2 id="th-view-title">{theme.label}</h2>
        <div className="kt-menu-anchor">
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="th-more"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls="th-menu"
            aria-label="More actions"
            title="More actions"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Icon name="more" />
          </button>
          <div
            className="menu"
            id="th-menu"
            role="menu"
            aria-label="Theme actions"
            hidden={!menuOpen}
          >
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              data-act="up"
              onClick={() => menuAct("up")}
            >
              <Icon name="arrow-up" />
              Move up
            </button>
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              data-act="down"
              onClick={() => menuAct("down")}
            >
              <Icon name="corner-down" />
              Move down
            </button>
            <hr className="menu-sep" />
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              data-act="delete"
              onClick={() => menuAct("delete")}
            >
              <Icon name="x" />
              Delete theme…
            </button>
            <p className="menu-note">Each change is added to the theme’s history.</p>
          </div>
        </div>
      </div>
      <div className="dock-scroll ref-scroll">
        {failure !== undefined && (
          <p className="rq-note is-warn" role="alert">
            <Icon name="alert" />
            <span>{failure}</span>
          </p>
        )}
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

        {!empty && (
          <section className="ref-sec" aria-labelledby="th-inc">
            <h3 className="ref-label" id="th-inc">
              Includes <span className="count">{theme.includes.length}</span>
            </h3>
            <ul className="th-kw" id="th-inc-list" aria-labelledby="th-inc">
              {formsOf(theme, "includes").map((form) => (
                <li key={form.entry}>
                  <button
                    className="th-kw-open"
                    type="button"
                    aria-haspopup="true"
                    onClick={() =>
                      state.openKeyword({ themeId: theme.id, entry: form.entry, inTree: false })
                    }
                  >
                    <Icon name="plus-circle" />
                    <Icon name={form.kind === "concept" ? "layers" : "tag"} />
                    <span>{groupOf(state.keywords.groups, form.entry)?.label ?? form.label}</span>
                    <span className="kt-count tnum">{form.sources}</span>
                  </button>
                </li>
              ))}
            </ul>
            <h3 className="ref-label" id="th-exc" style={{ marginTop: 8 }}>
              Excludes <span className="count">{theme.excludes.length}</span>
            </h3>
            <ul className="th-kw" id="th-exc-list" aria-labelledby="th-exc">
              {formsOf(theme, "excludes").map((form) => (
                <li key={form.entry}>
                  <button
                    className="th-kw-open"
                    type="button"
                    aria-haspopup="true"
                    onClick={() =>
                      state.openKeyword({ themeId: theme.id, entry: form.entry, inTree: false })
                    }
                  >
                    <Icon name="minus-circle" />
                    <Icon name={form.kind === "concept" ? "layers" : "tag"} />
                    <span>{groupOf(state.keywords.groups, form.entry)?.label ?? form.label}</span>
                    <span className="kt-count tnum">{form.sources}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="th-how">
              <Icon name="info" />
              <span>
                A source joins this theme when one of its keywords is in Includes and none is in
                Excludes. The counts are sources with that keyword.
              </span>
            </p>
          </section>
        )}

        {empty && (
          <section className="ref-sec th-empty" id="th-empty" aria-labelledby="th-empty-l">
            <h3 className="ref-label" id="th-empty-l">
              No sources yet
            </h3>
            <p className="th-def">
              No source has a keyword from Includes, so the rule proposes nothing here.
            </p>
            <ul className="th-steps">
              <li>
                Add keywords or preferred terms to <b>Includes</b> with Edit.
              </li>
              <li>
                If the keyword you need is missing, write it in <a href={HREF.keywords}>Keywords</a>
                , or group its variants into a preferred term there.
              </li>
              <li>The next run proposes the matching sources here for you to confirm.</li>
            </ul>
          </section>
        )}

        {!empty && (
          <section className="ref-sec" aria-labelledby="th-assign" id="th-assign-sec">
            <h3 className="ref-label" id="th-assign">
              Articles in this theme{" "}
              <span className="count" id="th-assign-count">
                {sources.length}
              </span>
            </h3>
            <p className="tnum" id="th-assign-split">
              <b>{counts.confirmed}</b> confirmed ·{" "}
              <span className="muted">{counts.proposed} proposed</span>
            </p>
            <ul className="as-list" id="th-articles" aria-label="Articles in this theme">
              {shownSources.map((source, at) => (
                <SourceRow
                  key={source.sourceRef}
                  n={at + 1}
                  source={source}
                  choices={choices}
                  busy={busy}
                  onOpen={() => setReference(source.sourceRef)}
                  onConfirm={() =>
                    state.act(() =>
                      bridge.request("taxonomy.assign.confirm", {
                        sourceRef: source.sourceRef,
                        themeId: theme.id,
                      }),
                    )
                  }
                  onMove={(themeId) =>
                    state.act(() =>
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
            {sources.length > 5 && (
              <ShowMore
                id="th-articles-more"
                expanded={showAllArticles}
                controls="th-articles"
                collapsedLabel={`Show all ${sources.length}`}
                expandedLabel="Show fewer"
                onToggle={() => setShowAllArticles(!showAllArticles)}
              />
            )}
          </section>
        )}

        <section className="ref-sec" aria-labelledby="th-hist">
          <h3 className="ref-label" id="th-hist">
            History{" "}
            <span className="count" id="th-hist-count">
              {history.length}
            </span>
          </h3>
          <ul className="hist" id="th-hist-list" aria-labelledby="th-hist">
            {shownHistory.map((entry, at) => {
              const line = historyLine(entry);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: two entries can share a time and a kind
                <li key={`${entry.ts}|${entry.kind}|${at}`}>
                  <time>{line.time}</time>
                  <span className={at === 0 ? "is-now" : undefined}>{line.text}</span>
                </li>
              );
            })}
          </ul>
          {history.length > 5 && (
            <ShowMore
              id="th-hist-more"
              expanded={showAllHistory}
              controls="th-hist-list"
              collapsedLabel={`Show all ${history.length}`}
              expandedLabel="Show fewer"
              onToggle={() => setShowAllHistory(!showAllHistory)}
            />
          )}
        </section>
      </div>

      <div className="dock-foot">
        <button
          className="btn btn-primary"
          type="button"
          id="th-edit-open"
          title="Edit this theme. The change is added to its history."
          onClick={() => state.openEditor({ kind: "edit", themeId: theme.id })}
        >
          <Icon name="pencil" />
          Edit
        </button>
        <button
          className="btn"
          type="button"
          id="th-add-open"
          aria-haspopup="dialog"
          title="Add a source of the library to this theme by hand. It becomes confirmed."
          onClick={() => state.setAddOpen(true)}
        >
          <Icon name="plus" />
          Add article…
        </button>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-ask"
          type="button"
          title="Starts an agent task. Suggestions arrive as proposals, never as an edit."
          aria-disabled={state.asking || undefined}
          onClick={() => {
            if (!state.asking) state.ask();
          }}
        >
          <Icon name="sparkle" />
          Ask the agent
        </button>
      </div>
      {reference !== undefined && (
        <ReferenceModal qualifiedRef={reference} onClose={() => setReference(undefined)} />
      )}
    </div>
  );
}

function SourceRow(props: {
  n: number;
  source: AssignmentRow;
  choices: { value: string; label: string }[];
  busy: boolean;
  onOpen: () => void;
  onConfirm: () => void;
  onMove: (themeId: string) => void;
}) {
  const { n, source, choices } = props;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(choices[0]?.value ?? "");
  const view = rowView(source);
  return (
    <li className="as-row">
      <div className="as-main">
        <button className="as-title" type="button" aria-haspopup="dialog" onClick={props.onOpen}>
          {source.title}
        </button>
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
          title="A person moves this source to another theme or a reserved route. It becomes confirmed there."
          onClick={() => setOpen(!open)}
        >
          <Icon name="shuffle" />
          Move to…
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
          Move
        </button>
      </div>
    </li>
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

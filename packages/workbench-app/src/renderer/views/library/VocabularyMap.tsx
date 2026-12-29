import "../../styles/vocabulary-map.css";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { mapHref } from "../../route";
import { saveFile } from "../../ui/chart-export";
import type { GraphHandle } from "../../ui/GraphView";
import { pageColours } from "../../ui/graph-picture";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { useDismiss } from "../../ui/useDismiss";
import { useExpanded } from "../../ui/useExpanded";
import { GraphCanvas } from "./GraphCanvas";
import type { KeywordListRow } from "./keyword-group-list";
import { inProject } from "./project-selection";
import type { TaxonomyView } from "./theme-tree";
import type { SourceRow } from "./types";
import type { Vocabulary } from "./useVocabulary";
import {
  cooccurrence,
  exportSvg,
  hubId,
  itemName,
  itemsOf,
  layout,
  type MapEdge,
  type MapItem,
  NO_THEME,
  themeGroups,
  themeInputs,
  visibleGraph,
  withSuggested,
} from "./vocabulary-map";
import { mapCanvas } from "./vocabulary-map-canvas";
import { useSay, VocabularyDialog } from "./vocabulary-ui";

const MIN = { min: 1, max: 10, start: 3 } as const;
const NONE: readonly string[] = [];

/**
 * The state of the vocabulary map: the same references and preferred terms the Keywords list reads, so a preferred term is
 * one node and a node's references are all its variants' (docs/design/mockups/vocabulary-map.js). `project.network` is not
 * used: it folds only spelling and takes no scope of keywords or theme.
 */
export function useVocabularyMap(
  enabled: boolean,
  vocabulary: Vocabulary,
  taxonomy: TaxonomyView | undefined,
  /** Only the keywords the project uses. */
  projectOnly: boolean,
) {
  const [min, setMin] = useState<number>(MIN.start);
  const [suggested, setSuggested] = useState(false);
  const [themesOn, setThemesOn] = useState(true);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  // Undefined until the person picks: the largest keyword is shown first. Null: nothing is selected.
  const [pick, setPick] = useState<string | null>();
  const [edgeKey, setEdgeKey] = useState<string>();
  const [focusKey, setFocus] = useState<string>();
  const { loading, rows: all, sources, projectItems, libraryId } = vocabulary;
  const rows = enabled ? all : NO_ROWS;
  const origins = useRequest(
    "keywords.provenance",
    enabled && suggested
      ? { inferredRefs: true, ...(libraryId === null ? {} : { libraryId }) }
      : null,
  );
  useEvent("keywords.changed", origins.reload);
  const suggestedRefs = useMemo(() => {
    const refs = new Map<string, readonly string[]>();
    for (const row of origins.data?.keywords ?? [])
      if (row.inferredRefs !== undefined)
        refs.set(row.normalForm, [...(refs.get(row.normalForm) ?? []), ...row.inferredRefs]);
    return refs;
  }, [origins.data]);
  const { keywords, edges } = useMemo(() => {
    const plain = rows.map(({ id, label, sources: held }) => ({ id, label, sources: held }));
    if (!suggested) return { keywords: plain, edges: cooccurrence(plain) };
    const forms = new Map(rows.map((row) => [row.id, row.forms] as const));
    return withSuggested(plain, (id) =>
      (forms.get(id) ?? NONE).flatMap((form) => suggestedRefs.get(form) ?? NONE),
    );
  }, [rows, suggested, suggestedRefs]);
  const themeViews = useMemo(() => (enabled ? (taxonomy?.themes ?? []) : []), [enabled, taxonomy]);
  const groups = useMemo(() => themeGroups(themeViews, rows), [themeViews, rows]);
  const hasThemes = themeViews.some((theme) => !theme.reserved);
  const showThemes = hasThemes && themesOn;
  const hubs = useMemo(
    () => (showThemes ? themeInputs(themeViews, rows) : []),
    [showThemes, themeViews, rows],
  );
  const graph = useMemo(
    () =>
      visibleGraph(
        keywords,
        edges,
        (id) => groups.groupOf.get(id),
        {
          min,
          hidden,
          inScope: (id) => {
            if (!projectOnly) return true;
            const item = projectItems.get(id);
            return item !== undefined && inProject(item.state);
          },
        },
        hubs,
      ),
    [keywords, edges, groups, min, hidden, projectOnly, projectItems, hubs],
  );
  const positions = useMemo(() => layout(graph), [graph]);
  const items = useMemo(() => itemsOf(graph), [graph]);
  const names = useMemo(
    () =>
      new Map([
        ...rows.map((row) => [row.id, row.label] as const),
        ...graph.hubs.map((hub) => [hub.id, hub.label] as const),
      ]),
    [rows, graph.hubs],
  );
  const biggest = useMemo(
    () => [...graph.nodes].sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))[0]?.id,
    [graph.nodes],
  );
  // What the controls took off the map is not selected any more.
  const item = items.find((candidate) => candidate.key === edgeKey);
  const edge = item === undefined || item.kind === "hub" ? undefined : item;
  const shown =
    pick != null &&
    (graph.nodes.some(({ id }) => id === pick) || graph.hubs.some(({ id }) => id === pick));
  const selectedId = shown ? pick : pick === undefined ? biggest : undefined;
  const clearEdge = useCallback(() => setEdgeKey(undefined), []);
  return {
    vocabulary,
    loading,
    error: vocabulary.error ?? vocabulary.conceptsError,
    total: projectOnly ? vocabulary.projectRows.length : rows.length,
    projectOnly,
    graph,
    positions,
    items,
    groups: groups.names,
    themes: themeViews,
    history: taxonomy?.history ?? [],
    hidden,
    min,
    suggested,
    hasThemes,
    showThemes,
    /** How many filters differ from the start. */
    filters:
      (min === MIN.start ? 0 : 1) +
      (suggested ? 1 : 0) +
      (hasThemes && !themesOn ? 1 : 0) +
      hidden.size,
    edge,
    focusKey,
    selectedId,
    selectedHub: graph.hubs.find((hub) => hub.id === selectedId),
    selected: rows.find((row) => row.id === selectedId),
    label: (id: string) => names.get(id) ?? id,
    /** The references both keywords of a line have. */
    sharedSources: (shared: MapEdge): readonly SourceRow[] => {
      const a = keywords.find((row) => row.id === shared.a)?.sources;
      const b = keywords.find((row) => row.id === shared.b)?.sources;
      return (sources ?? []).filter(
        ({ qualifiedRef }) => a?.has(qualifiedRef) === true && b?.has(qualifiedRef) === true,
      );
    },
    setMin,
    setSuggested,
    setThemesOn,
    setFocus,
    toggleGroup: (group: number) =>
      setHidden((held) => {
        const next = new Set(held);
        if (!next.delete(group)) next.add(group);
        return next;
      }),
    /** Selects a keyword or a theme; no line stays selected. */
    select: (id: string) => {
      setPick(id);
      setEdgeKey(undefined);
    },
    selectTheme: (themeId: string) => {
      setThemesOn(true);
      setPick(hubId(themeId));
      setEdgeKey(undefined);
    },
    selectItem: (picked: MapItem) => {
      if (picked.kind === "hub") {
        setPick(picked.hub.id);
        setEdgeKey(undefined);
      } else setEdgeKey(picked.key);
    },
    /** Escape: Details returns to what it showed before the line. */
    clearEdge,
    /** A click on empty canvas: first the line, then what is selected. */
    clear: () => (edgeKey === undefined ? setPick(null) : setEdgeKey(undefined)),
  };
}
const NO_ROWS: readonly KeywordListRow[] = [];
export type VocabularyMapModel = ReturnType<typeof useVocabularyMap>;

/**
 * The themes and the connections as one roving group of buttons, like the tabs (vocabulary-map.js `#km-links`): arrow
 * keys move, Enter or Space selects, Escape clears. The line, or the hub, is drawn heavier on the map while its button
 * has focus. The buttons are for the keyboard and for assistive technology, so the group is visually hidden. There is one
 * button for each line, so it is drawn again only when the map changes, not with every step of the zoom.
 */
const ThemeLinks = memo(function ThemeLinks({ model }: { model: VocabularyMapModel }) {
  const { t } = useLingui();
  const group = useRef<HTMLDivElement>(null);
  const [rover, setRover] = useState(0);
  const { items } = model;
  const current = Math.min(rover, Math.max(0, items.length - 1));
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(group.current?.querySelectorAll("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? (at + 1) % buttons.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? (at + buttons.length - 1) % buttons.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    setRover(next);
    buttons[next]?.focus();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the keyboard group as a div with role=group (docs/design/mockups/vocabulary-map.html)
    <div
      className="sr-only"
      id="km-links"
      ref={group}
      role="group"
      aria-label={t`Themes and connections. Arrow keys move between them, Enter selects one, Escape clears it.`}
      onKeyDown={move}
    >
      {items.map((item, at) => (
        <button
          key={item.key}
          type="button"
          data-key={item.key}
          tabIndex={at === current ? 0 : -1}
          aria-pressed={
            model.edge?.key === item.key ||
            (item.kind === "hub" && model.edge === undefined && model.selectedId === item.hub.id)
          }
          aria-label={itemName(item, model.label)}
          onClick={() => model.selectItem(item)}
          onFocus={() => {
            setRover(at);
            model.setFocus(item.key);
          }}
          onBlur={() => model.setFocus(undefined)}
        />
      ))}
    </div>
  );
});

/** The colour of the keywords of a top-level theme; the ones no theme includes are grey. */
const Swatch = ({ group }: { group: number }) => (
  <svg viewBox="0 0 14 14" aria-hidden="true">
    <circle
      className={`sw sw-${group === NO_THEME ? "none" : (group % 8) + 1}`}
      cx="7"
      cy="7"
      r="5"
    />
  </svg>
);

/** Saves what is drawn as a map of Notes (vocabulary-map.html `#save`). */
function SaveMapDialog({
  scope,
  canvas,
  onClose,
}: {
  scope: string;
  canvas(): ReturnType<typeof mapCanvas>;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say } = useSay();
  const [name, setName] = useState(t`Vocabulary of ${scope}`);
  const id = useId();
  const written = name.trim();
  return (
    <VocabularyDialog
      title={t`Save as a map you can edit`}
      ok={t`Save map`}
      note={t`A copy of what you see now. Moving or deleting things in it never changes your keywords.`}
      disabled={written === ""}
      onClose={onClose}
      onOk={async () => {
        const { path } = await bridge.request("map.create", {
          name: `${written}.canvas`,
          canvas: canvas(),
        });
        say(
          <Trans>
            Saved. <a href={mapHref(path)}>Open {written}</a>
          </Trans>,
        );
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor={id}>
          <Trans>Name</Trans>
        </label>
        <input
          className="input"
          id={id}
          required
          data-autofocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
    </VocabularyDialog>
  );
}

/** vocabulary-map.html: the map, its controls and its legend. `scope` is the menu that says whose keywords these are. */
export function VocabularyMapMain({
  model,
  scope,
}: {
  model: VocabularyMapModel;
  scope: React.ReactNode;
}) {
  const { t, i18n } = useLingui();
  const handle = useRef<GraphHandle>(null);
  const figure = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const filterAnchor = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const closeFilters = useCallback(() => setFiltering(false), []);
  useDismiss(filtering, filterAnchor, closeFilters);
  useExpanded(figure, expanded, "is-chart-max", () => setExpanded(false), toggle);
  const { graph, vocabulary, min } = model;
  const name = vocabulary.scope;
  // Escape clears the selected line first; with none, the expanded map returns.
  const edgeSelected = model.edge !== undefined;
  const clearEdge = model.clearEdge;
  useEffect(() => {
    if (!edgeSelected) return;
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector(
          'dialog[open], [role="menu"]:not([hidden]), .menu:not([hidden]), .nc:not([hidden]), .ref-scrim:not([hidden])',
        )
      )
        return;
      event.preventDefault();
      clearEdge();
    };
    // In the capture phase, so that the line is cleared before the expanded map would return.
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [edgeSelected, clearEdge]);
  const number = (count: number) => count.toLocaleString(i18n.locale);
  const references = vocabulary.index?.sourceCount ?? 0;
  const without = vocabulary.index?.withoutKeywords ?? 0;
  const ready = !model.loading && model.error === undefined;
  const hubs = graph.hubs.length;
  const { left } = graph;
  const leftOut =
    left === undefined
      ? undefined
      : left.keywords === 0
        ? t`${plural(left.links, { one: "The weakest link is not drawn", other: "The # weakest links are not drawn" })}`
        : t`${plural(left.keywords, { one: "# keyword", other: "# keywords" })} and ${plural(left.links, { one: "# link", other: "# links" })} are not drawn, the ones with the fewest references`;

  const download = () => {
    const svg = exportSvg(
      graph,
      model.positions,
      {
        title: t`Vocabulary map · ${name}`,
        lines: [
          t`${graph.nodes.length} of ${model.total} keywords · ${references} references · ${without} without keywords`,
          model.suggested
            ? t`${graph.edges.length} links, at least ${min} shared references · keywords of the authors and suggested ones`
            : t`${graph.edges.length} links, at least ${min} shared references · keywords of the authors only`,
          t`Size: references with the keyword. Line width: shared references. Colour: top-level theme; grey: no theme.`,
          ...(leftOut === undefined ? [] : [t`Too large to draw whole. ${leftOut}.`]),
          ...(hubs > 0
            ? [
                t`${plural(hubs, { one: "# theme", other: "# themes" })} drawn as squares: dotted lines to its keywords, dash-dot lines to the theme above.`,
              ]
            : []),
        ],
      },
      pageColours(),
    );
    saveFile(
      `vocabulary-map-${name.toLowerCase().replace(/\W+/g, "-")}-min${min}.svg`,
      svg,
      "image/svg+xml",
    );
  };
  const filterLabel = model.filters > 0 ? t`Filters · ${model.filters}` : t`Filters`;
  const groups = [
    ...model.groups.map((label, group) => ({ label, group })),
    { label: t`No theme`, group: NO_THEME },
  ];
  const restore = expanded ? t`Restore the layout (Esc)` : t`Expand the map (Esc to return)`;
  const drawn = `${plural(graph.nodes.length, { one: "# keyword", other: "# keywords" })}`;
  const links = `${plural(graph.edges.length, { one: "# link", other: "# links" })}`;
  const squares = `${plural(hubs, { one: "# theme", other: "# themes" })}`;

  return (
    <>
      <h1 className="sr-only">
        <Trans>Vocabulary map</Trans>
      </h1>
      <div className="toolbar vt-toolbar" role="toolbar" aria-label={t`Map controls`}>
        {scope}
        <div className="menu-anchor" ref={filterAnchor}>
          <button
            className={model.filters > 0 ? "btn btn-sm has-filters" : "btn btn-sm"}
            type="button"
            id="km-filter"
            aria-expanded={filtering}
            aria-controls="km-filter-panel"
            onClick={() => setFiltering(!filtering)}
          >
            <Icon name="filter" />
            <span>{filterLabel}</span>
          </button>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the panel as a div with role=group (docs/design/mockups/vocabulary-map.html) */}
          <div
            className="menu vt-menu-start km-filter"
            id="km-filter-panel"
            role="group"
            aria-label={t`Filters`}
            hidden={!filtering}
          >
            <div className="km-row">
              <label htmlFor="minco">
                <Trans>Link keywords that share at least</Trans>
              </label>
              <span className="tnum">
                <Trans>
                  <b id="minco-val">{min}</b>{" "}
                  {plural(min, { one: "reference", other: "references" })}
                </Trans>
              </span>
            </div>
            <input
              id="minco"
              type="range"
              min={MIN.min}
              max={MIN.max}
              value={min}
              onChange={(event) => model.setMin(Number(event.target.value))}
            />
            <div className="km-row">
              <span id="inf-l">
                <Trans>Count suggested keywords</Trans>
              </span>
              <button
                className="switch"
                id="inf"
                type="button"
                role="switch"
                aria-checked={model.suggested}
                aria-labelledby="inf-l"
                onClick={() => model.setSuggested(!model.suggested)}
              />
            </div>
            <div className="km-row">
              <span id="thm-l">
                <Trans>Show themes</Trans>
              </span>
              <button
                className="switch"
                id="thm"
                type="button"
                role="switch"
                aria-checked={model.showThemes}
                aria-labelledby="thm-l"
                disabled={!model.hasThemes}
                title={model.hasThemes ? undefined : t`There are no themes yet.`}
                onClick={() => model.setThemesOn(!model.showThemes)}
              />
            </div>
            <hr className="menu-sep" />
            <fieldset id="km-themes">
              <legend className="menu-note">
                <Trans>Keywords of</Trans>
              </legend>
              {groups.map(({ label, group }) => (
                <label className="km-check" key={group}>
                  <input
                    type="checkbox"
                    checked={!model.hidden.has(group)}
                    onChange={() => model.toggleGroup(group)}
                  />
                  <Swatch group={group} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </div>
        </div>
        <span className="grow" />
        <MenuButton
          commands={t`Vocabulary map`}
          id="km-more"
          label={t`More`}
          rows={() => [
            {
              label: t`Save as a map you can edit…`,
              icon: "save",
              run: () => setSaving(true),
              reason: !ready
                ? t`Loading keywords…`
                : graph.nodes.length === 0
                  ? t`The map has nothing to save.`
                  : undefined,
            },
            {
              label: t`Export as SVG`,
              icon: "download",
              run: download,
              reason: ready ? undefined : t`Loading keywords…`,
            },
          ]}
        />
      </div>

      {saving && (
        <SaveMapDialog
          scope={name}
          canvas={() => mapCanvas(graph, handle.current?.places() ?? model.positions)}
          onClose={() => setSaving(false)}
        />
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the chart as a div with role=figure (docs/design/mockups/vocabulary-map.html) */}
      <div
        className="cv km-chart"
        id="kmap"
        ref={figure}
        role="figure"
        aria-label={
          !ready
            ? t`Vocabulary map: keywords linked by the references they share.`
            : model.showThemes
              ? t`Vocabulary map: ${drawn}, ${links} of at least ${min} shared references and ${squares} drawn as squares. Scroll to zoom, drag to move, click a keyword, a theme or a line to select it.`
              : t`Vocabulary map: ${drawn}, ${links} of at least ${min} shared references. Scroll to zoom, drag to move, click a keyword or a line to select it.`
        }
      >
        {model.error !== undefined ? (
          <p className="dashboard-empty" role="alert">
            {model.error}
          </p>
        ) : !ready ? (
          <p className="dashboard-empty">
            <Trans>Loading keywords…</Trans>
          </p>
        ) : graph.nodes.length === 0 ? (
          <p className="dashboard-empty">
            {model.hidden.size > 0 || min === MIN.min ? (
              <Trans>No keywords to link here.</Trans>
            ) : (
              <Trans>No two keywords share {min} references. Lower the number in Filters.</Trans>
            )}
          </p>
        ) : (
          <GraphCanvas
            ref={handle}
            graph={graph}
            positions={model.positions}
            selected={model.edge === undefined ? model.selectedId : undefined}
            edgeKey={model.edge?.key}
            focusKey={model.focusKey}
            groups={model.groups}
            totalSources={references}
            label={model.label}
            onSelect={model.select}
            onSelectEdge={(key) => {
              const item = model.items.find((candidate) => candidate.key === key);
              if (item !== undefined) model.selectItem(item);
            }}
            onBackground={model.clear}
            onZoom={setPercent}
          />
        )}
        <ThemeLinks model={model} />
        <details className="km-legend" open>
          <summary>
            <Icon name="chevron-right" className="twisty" />
            <Trans>Legend</Trans>
          </summary>
          <div id="lg-themes">
            {groups.map(({ label, group }) => (
              <span className="lg" key={group}>
                <Swatch group={group} />
                {label}
              </span>
            ))}
          </div>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <circle className="nd-s" cx="8" cy="7" r="3.5" />
              <circle className="nd-s" cx="24" cy="7" r="6" />
            </svg>
            <Trans>Size: references</Trans>
          </span>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln" x1="2" y1="4" x2="32" y2="4" strokeWidth="1" />
              <line className="ln" x1="2" y1="10" x2="32" y2="10" strokeWidth="4" />
            </svg>
            <Trans>Width: shared references</Trans>
          </span>
          <span className="lg" id="lg-inferred" hidden={!model.suggested}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln is-inferred" x1="2" y1="7" x2="32" y2="7" strokeWidth="1.5" />
            </svg>
            <Trans>Suggested keywords</Trans>
          </span>
          <span className="lg lg-theme" hidden={!model.showThemes}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <rect className="hub" x="1" y="1" width="12" height="12" rx="3" />
              <rect className="hub-pill" x="16" y="3.5" width="17" height="7" rx="3.5" />
            </svg>
            <Trans>Theme</Trans>
          </span>
          <span className="lg lg-theme" hidden={!model.showThemes}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln is-same" x1="2" y1="7" x2="32" y2="7" />
            </svg>
            <Trans>Keyword of a theme</Trans>
          </span>
          <span className="lg lg-theme" hidden={!model.showThemes}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln is-parent" x1="2" y1="7" x2="32" y2="7" />
            </svg>
            <Trans>Theme above</Trans>
          </span>
          <p className="lg-note" id="lg-note" hidden={model.groups.length <= 8}>
            <Trans>Colours repeat after 8 themes.</Trans>
          </p>
        </details>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the zoom controls as a div with role=group (docs/design/mockups/vocabulary-map.html) */}
        <div className="cv-zoom cv-top" role="group" aria-label={t`Zoom`}>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="km-zoom-out"
            aria-label={t`Zoom out`}
            title={t`Zoom out`}
            onClick={() => handle.current?.zoomBy(0.8)}
          >
            <Icon name="minus" />
          </button>
          <span className="tnum" id="km-zoom-pct">
            {percent}%
          </span>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="km-zoom-in"
            aria-label={t`Zoom in`}
            title={t`Zoom in`}
            onClick={() => handle.current?.zoomBy(1.25)}
          >
            <Icon name="plus" />
          </button>
          <span className="cv-zoom-sep" aria-hidden="true" />
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="km-fit"
            aria-label={t`Fit to view`}
            title={t`Fit to view`}
            onClick={() => handle.current?.fit()}
          >
            <Icon name="target" />
          </button>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="km-max"
            ref={toggle}
            aria-pressed={expanded}
            aria-label={restore}
            title={restore}
            onClick={() => setExpanded((value) => !value)}
          >
            <Icon name={expanded ? "minimize" : "maximize"} />
          </button>
        </div>
      </div>
      <p className="foot-denom" id="km-denom" role="status" aria-live="polite">
        {ready ? (
          <span>
            {model.projectOnly ? (
              <Trans>
                <b>{number(graph.nodes.length)}</b> of {number(model.total)} keywords in this
                project
              </Trans>
            ) : (
              <Trans>
                <b>{number(graph.nodes.length)}</b> of {number(model.total)} keywords
              </Trans>
            )}
            {" · "}
            <Trans>
              <b>{number(references)}</b>{" "}
              {plural(references, { one: "reference", other: "references" })}, {number(without)}{" "}
              without keywords
            </Trans>
            {" · "}
            <Trans>
              <b>{number(graph.edges.length)}</b>{" "}
              {plural(graph.edges.length, { one: "link", other: "links" })}, at least{" "}
              {plural(min, { one: "# shared reference", other: "# shared references" })}
            </Trans>
            {leftOut !== undefined && (
              <span id="km-left">
                {" · "}
                {t`Too large to draw whole. ${leftOut}.`}{" "}
                <Trans>Raise the number in Filters, or hide a theme.</Trans>
              </span>
            )}
          </span>
        ) : (
          <span>{model.error === undefined ? t`Loading…` : t`Unavailable`}</span>
        )}
      </p>
    </>
  );
}

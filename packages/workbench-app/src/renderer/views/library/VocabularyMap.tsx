import "../../styles/vocabulary-map.css";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import type { StatusItem } from "../../ui/StatusBar";
import { panelId, type TabSpec, Tabs, tabId } from "../../ui/Tabs";
import { Unavailable, unavailable, unavailableBecause } from "../../ui/Unavailable";
import { useExpanded } from "./Bibliometrics";
import { GraphCanvas, type GraphCanvasHandle } from "./GraphCanvas";
import { KeywordScope, type KeywordScopeValue } from "./KeywordScope";
import {
  type KeywordListRow,
  keywordGroupList,
  type ProvenanceIndex,
  provenanceIndex,
} from "./keyword-group-list";
import {
  buildKeywordIndex,
  type ConceptView,
  collectKeywordSources,
  type KeywordIndex,
} from "./keywords";
import { inProject } from "./project-selection";
import type { Change, ThemeView } from "./taxonomy";
import { ALL_LIBRARIES, type Location, type SourceRow } from "./types";
import { useAskVariants } from "./useAskVariants";
import { VocabularyAgentDock } from "./VocabularyAgentDock";
import { ConnectionPanel, ThemePanel } from "./VocabularyMapPanels";
import {
  cooccurrence,
  exportSvg,
  isHub,
  itemName,
  itemsOf,
  layout,
  type MapEdge,
  type MapItem,
  NO_THEME,
  neighbours,
  plural,
  projectItemsOf,
  themeGroups,
  themeInputs,
  visibleGraph,
} from "./vocabulary-map";

const messageOf = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);

/** How many co-occurring keywords the dock lists (vocabulary-map.js: the top five). */
const TOP = 5;
/** How many source titles the dock's "Appears in" row names. */
const TITLES = 3;
const MIN_CHOICES = { min: 1, max: 10, start: 3 } as const;

const INFERRED_REASON = "No keyword is inferred by an agent yet.";
const SAVE_REASON = "No server method saves the keyword map as a canvas yet.";
const INDEX_REASON = "The server keeps no index of where keywords are cited yet.";

type DockTab = "agent" | "keyword" | "review" | "claim";
/** The Keyword tab becomes the Connection or the Theme tab while a line or a theme hub is selected (vocabulary-map.js PANELS). */
type DockMode = "keyword" | "connection" | "theme";
const MODE_TAB: Record<DockMode, Pick<TabSpec<DockTab>, "label" | "icon">> = {
  keyword: { label: "Keyword", icon: "tag" },
  connection: { label: "Connection", icon: "link" },
  theme: { label: "Theme", icon: "list-tree" },
};
const dockTabs = (mode: DockMode): readonly TabSpec<DockTab>[] => [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "keyword", ...MODE_TAB[mode] },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

export interface VocabularyMapModel {
  readonly enabled: boolean;
  readonly loading: boolean;
  readonly error?: string | undefined;
  readonly index?: KeywordIndex | undefined;
  readonly sources: readonly SourceRow[];
  readonly rows: readonly KeywordListRow[];
  readonly edges: readonly MapEdge[];
  readonly graph: ReturnType<typeof visibleGraph>;
  readonly positions: ReturnType<typeof layout>;
  readonly groups: readonly string[];
  /** Keywords per top-level theme colour, and keywords with no theme. */
  readonly groupCounts: readonly number[];
  readonly withoutTheme: number;
  readonly hidden: ReadonlySet<number>;
  readonly min: number;
  /** The keyword selected (the biggest one until a node is picked). */
  readonly selected: KeywordListRow | undefined;
  /** The id of the node selected: a keyword's row id, or a theme hub's id. */
  readonly selectedId: string | undefined;
  /** The theme hub selected, when a hub is. */
  readonly selectedHub: ReturnType<typeof visibleGraph>["hubs"][number] | undefined;
  /** The line selected, from the map, the keyboard group or a chip. */
  readonly edge: MapItem | undefined;
  /** The button of the keyboard group that has focus, so its line is drawn heavier. */
  readonly focusKey: string | undefined;
  readonly mode: DockMode;
  readonly dockTab: DockTab;
  readonly items: readonly MapItem[];
  readonly themes: readonly ThemeView[];
  readonly history: readonly Change[];
  /** Theme links: the switch, on by default when the project has themes. */
  readonly hasThemes: boolean;
  readonly themesOn: boolean;
  readonly libraryId: string | null;
  /** The scope control: the project's keywords, or all of the library's. */
  readonly scope: KeywordScopeValue;
  readonly inProjectCount: number | undefined;
  /** The name of a keyword or of a theme hub. */
  label(id: string): string;
  /** The sources both keywords of a co-occurrence line carry. */
  sharedSources(edge: MapEdge): readonly SourceRow[];
  setScope(value: KeywordScopeValue): void;
  setMin(value: number): void;
  setThemes(on: boolean): void;
  setDockTab(tab: DockTab): void;
  setFocus(key: string | undefined): void;
  toggleGroup(group: number): void;
  /** Selects a keyword or a theme hub; no line stays selected. */
  select(id: string): void;
  /** Selects a hub or a line from the keyboard group or the map; the dock goes to its tab. */
  selectItem(key: string): void;
  /** Escape, or a click on empty canvas: the dock returns to what it showed before. */
  clearEdge(): void;
}

/**
 * The state of the vocabulary map: the same sources and preferred terms the Keywords list reads, so a preferred term is
 * one node and a node's sources are all its variants' (docs/design/mockups/vocabulary-map.js). `project.network` is not
 * used: it folds only spelling and takes no keyword scope or theme, so it cannot draw a preferred term as one node nor
 * the theme hubs and their lines (a server gap).
 */
export function useVocabularyMap(
  enabled: boolean,
  path: readonly Location[],
  libraryId: string | null,
): VocabularyMapModel {
  const bridge = useBridge();
  const [loaded, setLoaded] = useState<{
    index?: KeywordIndex;
    sources?: readonly SourceRow[];
    error?: string;
  }>({});
  const [concepts, setConcepts] = useState<{
    list?: readonly ConceptView[];
    libraryId?: string;
    error?: string;
  }>({});
  const [revision, setRevision] = useState(0);
  const [conceptRevision, setConceptRevision] = useState(0);
  const [min, setMin] = useState<number>(MIN_CHOICES.start);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [pick, setPick] = useState<string>();
  const [edgeKey, setEdgeKey] = useState<string>();
  const [focusKey, setFocus] = useState<string>();
  const [dockTab, setDockTab] = useState<DockTab>("keyword");
  // undefined until the taxonomy arrives: then Theme links are on when the project has themes (vocabulary-map.js).
  const [themesChoice, setThemesChoice] = useState<boolean>();
  // undefined until the rows arrive: then the map opens on the project's keywords when it has any (ADR-0038).
  const [scopeChoice, setScopeChoice] = useState<KeywordScopeValue>();
  useEvent("project.changed", () => {
    setRevision((value) => value + 1);
    setConceptRevision((value) => value + 1);
  });
  useEvent("vocabulary.changed", () => setConceptRevision((value) => value + 1));
  useEvent("library.changed", () => setRevision((value) => value + 1));
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey stands for path
  const sourceLibraryIds = useMemo(
    () =>
      path
        .filter((location) => location.status === "ok" || location.status === "unnamed")
        .map((location) => location.id),
    [pathKey],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey and revision reload the sources
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const controller = new AbortController();
    setLoaded({});
    void collectKeywordSources(
      bridge,
      libraryId === null ? {} : { libraryId },
      sourceLibraryIds,
      controller.signal,
    ).then(
      (rows) => {
        if (current) setLoaded({ index: buildKeywordIndex(rows), sources: rows });
      },
      (failure: unknown) => {
        if (current && !controller.signal.aborted) setLoaded({ error: messageOf(failure) });
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [enabled, bridge, libraryId, pathKey, revision, sourceLibraryIds]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: conceptRevision reloads the vocabulary
  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled, bridge, conceptRevision, libraryId]);

  const origins = useRequest(
    "keywords.provenance",
    enabled ? (libraryId === null ? {} : { libraryId }) : null,
  );
  useEvent("keywords.changed", origins.reload);
  const provenance = useMemo<ProvenanceIndex | undefined>(
    () => (origins.data === undefined ? undefined : provenanceIndex(origins.data.keywords)),
    [origins.data],
  );
  const taxonomy = useRequest(
    "taxonomy.get",
    enabled ? (libraryId === null ? {} : { libraryId }) : null,
  );
  useEvent("taxonomy.changed", taxonomy.reload);

  const rows = useMemo(
    () => keywordGroupList(loaded.index?.groups ?? [], concepts.list ?? []),
    [loaded.index, concepts.list],
  );
  const projectItems = useMemo(
    () => projectItemsOf(rows, concepts.libraryId, provenance, libraryId),
    [rows, concepts.libraryId, provenance, libraryId],
  );
  const inProjectCount = useMemo(
    () =>
      rows.filter((row) => {
        const item = projectItems.get(row.id);
        return item !== undefined && inProject(item.state);
      }).length,
    [rows, projectItems],
  );
  const loading =
    enabled &&
    ((loaded.index === undefined && loaded.error === undefined) ||
      (concepts.list === undefined && concepts.error === undefined));
  useEffect(() => {
    if (enabled && !loading && scopeChoice === undefined)
      setScopeChoice(inProjectCount > 0 ? "project" : "library");
  }, [enabled, loading, scopeChoice, inProjectCount]);
  const scope = scopeChoice ?? "library";
  const edges = useMemo(
    () => cooccurrence(rows.map((row) => ({ id: row.id, label: row.label, sources: row.sources }))),
    [rows],
  );
  const themeViews = useMemo(() => taxonomy.data?.themes ?? [], [taxonomy.data]);
  const themes = useMemo(() => themeGroups(themeViews, rows), [themeViews, rows]);
  const hasThemes = useMemo(() => themeViews.some((theme) => !theme.reserved), [themeViews]);
  const themesOn = hasThemes && (themesChoice ?? true);
  const themeList = useMemo(
    () => (themesOn ? themeInputs(themeViews, rows) : []),
    [themesOn, themeViews, rows],
  );
  const graph = useMemo(
    () =>
      visibleGraph(
        rows.map((row) => ({ id: row.id, label: row.label, sources: row.sources })),
        edges,
        (id) => themes.groupOf.get(id),
        {
          min,
          hidden,
          inScope: (id) => {
            if (scope === "library") return true;
            const item = projectItems.get(id);
            return item !== undefined && inProject(item.state);
          },
        },
        themeList,
      ),
    [rows, edges, themes, min, hidden, scope, projectItems, themeList],
  );
  const positions = useMemo(() => layout(graph), [graph]);
  const items = useMemo(() => itemsOf(graph), [graph]);
  const itemByKey = useMemo(() => new Map(items.map((item) => [item.key, item] as const)), [items]);
  const names = useMemo(() => {
    const out = new Map(rows.map((row) => [row.id, row.label] as const));
    for (const hub of graph.hubs) out.set(hub.id, hub.label);
    return out;
  }, [rows, graph.hubs]);
  const biggest = useMemo(
    () => [...graph.nodes].sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))[0]?.id,
    [graph.nodes],
  );
  const selectedHub = graph.hubs.find((hub) => hub.id === pick);
  const selectedId =
    selectedHub !== undefined ||
    (pick !== undefined && graph.nodes.some((node) => node.id === pick))
      ? pick
      : biggest;
  const selected = rows.find((row) => row.id === selectedId);
  // A line that the controls took off the map is no longer selected.
  const edge = edgeKey === undefined ? undefined : itemByKey.get(edgeKey);
  const mode: DockMode =
    edge !== undefined ? "connection" : selectedHub !== undefined ? "theme" : "keyword";
  const label = (id: string) => names.get(id) ?? id;
  const selectItem = (key: string) => {
    const item = itemByKey.get(key);
    if (item === undefined) return;
    setDockTab("keyword");
    if (item.kind === "hub") {
      setPick(item.hub.id);
      setEdgeKey(undefined);
    } else setEdgeKey(key);
  };

  return {
    enabled,
    loading,
    error: loaded.error ?? concepts.error,
    index: loaded.index,
    sources: loaded.sources ?? [],
    rows,
    edges,
    graph,
    positions,
    groups: themes.names,
    groupCounts: themes.counts,
    withoutTheme: themes.without,
    hidden,
    min,
    selected,
    selectedId,
    selectedHub,
    edge,
    focusKey,
    mode,
    dockTab,
    items,
    themes: themeViews,
    history: taxonomy.data?.history ?? [],
    hasThemes,
    themesOn,
    libraryId,
    scope,
    inProjectCount: loading ? undefined : inProjectCount,
    label,
    sharedSources: (shared) => {
      const a = rows.find((row) => row.id === shared.a)?.sources;
      const b = rows.find((row) => row.id === shared.b)?.sources;
      return a === undefined || b === undefined
        ? []
        : (loaded.sources ?? []).filter(
            (source) => a.has(source.qualifiedRef) && b.has(source.qualifiedRef),
          );
    },
    setScope: setScopeChoice,
    setMin,
    setThemes: setThemesChoice,
    setDockTab,
    setFocus,
    toggleGroup: (group) =>
      setHidden((held) => {
        const next = new Set(held);
        if (!next.delete(group)) next.add(group);
        return next;
      }),
    select: (id) => {
      setPick(id);
      setEdgeKey(undefined);
    },
    selectItem,
    clearEdge: () => setEdgeKey(undefined),
  };
}

/** The two status bar items of vocabulary-map.html. */
export function vocabularyMapStatus(model: VocabularyMapModel): StatusItem[] {
  const vocabulary = "Vocabulary";
  return [
    {
      icon: "scatter",
      text:
        model.loading || model.error !== undefined
          ? vocabulary
          : `${vocabulary} · ${model.rows.length} keywords`,
      title: "The map is generated from the vocabulary",
    },
    {
      icon: "tag",
      text: `${model.graph.nodes.length} shown · min. ${model.min} sources`,
      title: "Keywords shown and the minimum co-occurrence",
    },
  ];
}

const cssVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * The themes and the connections as one roving group of buttons, like the tabs (vocabulary-map.js `#km-links`): arrow
 * keys move, Enter or Space selects, Escape clears. The line, or the hub, is drawn heavier on the map while its button
 * has focus. The buttons are for the keyboard and for assistive technology, so the group is visually hidden.
 */
function ThemeLinks({ model }: { model: VocabularyMapModel }) {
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
      aria-label="Themes and connections. Arrow keys move between them, Enter selects one, Escape clears it."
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
          onClick={() => model.selectItem(item.key)}
          onFocus={() => {
            setRover(at);
            model.setFocus(item.key);
          }}
          onBlur={() => model.setFocus(undefined)}
        />
      ))}
    </div>
  );
}

export function VocabularyMapMain({
  model,
  libraryName,
}: {
  model: VocabularyMapModel;
  libraryName: string;
}) {
  const handle = useRef<GraphCanvasHandle>(null);
  const figure = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [percent, setPercent] = useState(100);
  const [expanded, setExpanded] = useState(false);
  useExpanded(figure, expanded, "is-chart-max", () => setExpanded(false), toggle);
  const { graph, index, rows } = model;
  // Escape clears the selected line first; with none, the expanded map returns (vocabulary-map.js SharedUI.escape).
  const edgeSelected = model.edge !== undefined;
  const clearEdge = model.clearEdge;
  useEffect(() => {
    if (!edgeSelected) return;
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector(
          'dialog[open], [role="menu"]:not([hidden]), .nc:not([hidden]), .ref-scrim:not([hidden])',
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
  const sourceCount = index?.sourceCount ?? 0;
  const ready = !model.loading && model.error === undefined;

  const download = () => {
    const colours = {
      ink: cssVar("--ink"),
      muted: cssVar("--ink-muted"),
      surface: cssVar("--surface"),
      edge: cssVar("--ink-faint"),
      primary: cssVar("--primary"),
      series: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => cssVar(`--series-${i}`)),
      font: cssVar("--font-sans").replace(/"/g, ""),
    };
    const svg = exportSvg(
      graph,
      model.positions,
      {
        title: `Vocabulary map · ${libraryName}`,
        lines: [
          `${graph.nodes.length} keywords shown of ${rows.length} · ${sourceCount} sources · ${index?.withoutKeywords ?? 0} without keywords`,
          `${graph.edges.length} links of at least ${model.min} sources in common · declared keywords only`,
          "Size: sources per keyword. Line width: sources in common. Colour: theme.",
          ...(model.themesOn && graph.hubs.length > 0
            ? [
                `${plural(graph.hubs.length, "theme", "themes")} drawn as squares: dotted lines to the keywords a theme includes, dash-dot lines to its parent theme. Derived from the taxonomy, not from the authors’ keywords.`,
              ]
            : []),
        ],
      },
      colours,
    );
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `vocabulary-map-${libraryName.toLowerCase().replace(/\W+/g, "-")}-min${model.min}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="map-controls" role="toolbar" aria-label="Map controls">
        <KeywordScope
          library={
            model.libraryId === null && libraryName === ALL_LIBRARIES ? "the path" : libraryName
          }
          total={ready ? rows.length : undefined}
          inProject={ready ? model.inProjectCount : undefined}
          value={model.scope}
          onChange={model.setScope}
        />
        <span className="vsep" aria-hidden="true" />
        <span className="ctl">
          <span id="inf-l">Inferred keywords</span>
          <button
            className="switch"
            id="inf"
            type="button"
            role="switch"
            aria-checked="false"
            aria-labelledby="inf-l"
            aria-disabled="true"
            title={unavailableBecause(INFERRED_REASON)}
          />
        </span>
        <span className="ctl">
          <span id="thm-l">Theme links</span>
          <button
            className="switch"
            id="thm"
            type="button"
            role="switch"
            aria-checked={model.themesOn}
            aria-labelledby="thm-l"
            disabled={!model.hasThemes}
            {...(model.hasThemes ? {} : { title: "The project has no themes yet." })}
            onClick={() => model.setThemes(!model.themesOn)}
          />
        </span>
        <button
          className="btn btn-icon btn-sm km-export"
          type="button"
          id="km-export"
          aria-label="Export as SVG, with caption and denominators"
          title="Export as SVG, with caption and denominators"
          disabled={!ready}
          onClick={download}
        >
          <Icon name="download" />
        </button>
      </div>
      <div className="map-denom">
        <span className="ctl">
          <label htmlFor="minco">Min. co-occurrence</label>
          <input
            id="minco"
            type="range"
            min={MIN_CHOICES.min}
            max={MIN_CHOICES.max}
            value={model.min}
            onChange={(event) => model.setMin(Number(event.target.value))}
          />
          <b className="tnum" id="minco-val">
            {model.min}
          </b>{" "}
          sources
        </span>
        <span className="grow" />
        <span className="tnum" id="km-denom" role="status" aria-live="polite">
          {ready ? (
            <>
              <b>{graph.nodes.length}</b> keywords shown of <b>{rows.length}</b> ·{" "}
              <b>{sourceCount}</b> sources · <b>{index?.withoutKeywords ?? 0}</b> without keywords ·{" "}
              <b>{graph.edges.length}</b> links
              {model.themesOn && (
                <>
                  {" "}
                  · <b>{graph.hubs.length}</b> themes
                </>
              )}
            </>
          ) : model.error !== undefined ? (
            "Unavailable"
          ) : (
            "Loading…"
          )}
        </span>
      </div>

      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the chart as a div with role=figure (docs/design/mockups/vocabulary-map.html) */}
      <div
        className="cv km-chart"
        id="kmap"
        ref={figure}
        role="figure"
        aria-label={
          ready
            ? `Vocabulary map: ${graph.nodes.length} keywords, ${graph.edges.length} links of at least ${model.min} sources in common${model.themesOn ? ` and ${plural(graph.hubs.length, "theme", "themes")} drawn as squares` : ""}. Scroll to zoom, drag to pan, click a keyword, a theme or a connection to select it.`
            : "Vocabulary map: keywords linked by co-occurrence. Scroll to zoom, drag to pan, click a keyword to select it."
        }
      >
        {model.error !== undefined ? (
          <p className="dashboard-empty" role="alert">
            {model.error}
          </p>
        ) : !ready ? (
          <p className="dashboard-empty">Loading keywords…</p>
        ) : graph.nodes.length === 0 ? (
          <p className="dashboard-empty">
            No keyword shares {model.min} sources with another. Lower the minimum co-occurrence.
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
            totalSources={sourceCount}
            label={model.label}
            onSelect={model.select}
            onSelectEdge={model.selectItem}
            onBackground={model.clearEdge}
            onZoom={setPercent}
          />
        )}
        <ThemeLinks model={model} />
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the legend as a div with role=group (docs/design/mockups/vocabulary-map.html) */}
        <div className="km-legend" role="group" aria-label="Legend">
          <p className="lg-h">Nodes</p>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <circle className="nd-k" cx="9" cy="7" r="5" />
              <line className="ln-label" x1="19" y1="7" x2="32" y2="7" />
            </svg>
            Keyword
          </span>
          <span className="lg lg-theme" hidden={!model.themesOn}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <rect className="hub" x="1" y="1" width="12" height="12" rx="3" />
              <rect className="hub-pill" x="16" y="3.5" width="17" height="7" rx="3.5" />
            </svg>
            Theme
          </span>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <circle className="nd-s" cx="8" cy="7" r="3.5" />
              <circle className="nd-s" cx="24" cy="7" r="6" />
            </svg>
            Size: sources
          </span>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <circle className="nd-s is-sel" cx="17" cy="7" r="5.5" />
            </svg>
            Selected keyword
          </span>
          <p className="lg-h">Lines</p>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln" x1="2" y1="7" x2="32" y2="7" strokeWidth="2" />
            </svg>
            Co-occur in articles
          </span>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln" x1="2" y1="4" x2="32" y2="4" strokeWidth="1" />
              <line className="ln" x1="2" y1="10" x2="32" y2="10" strokeWidth="4" />
            </svg>
            Width: shared sources
          </span>
          <span className="lg">
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln is-inferred" x1="2" y1="7" x2="32" y2="7" strokeWidth="1.5" />
            </svg>
            Dashed: inferred
          </span>
          <span className="lg lg-theme" hidden={!model.themesOn}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln is-same" x1="2" y1="7" x2="32" y2="7" />
            </svg>
            Includes (theme)
          </span>
          <span className="lg lg-theme" hidden={!model.themesOn}>
            <svg viewBox="0 0 34 14" aria-hidden="true">
              <line className="ln is-parent" x1="2" y1="7" x2="32" y2="7" />
            </svg>
            Parent theme
          </span>
          <p className="lg-h">Colour: top-level theme</p>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the theme buttons in a span with role=group (docs/design/mockups/vocabulary-map.html) */}
          <span className="lg-themes" role="group" aria-label="Themes: press to hide or show">
            {model.groups.map((name, group) => (
              <button
                key={name}
                className="lg lg-btn"
                type="button"
                aria-pressed={!model.hidden.has(group)}
                title={`${name}: ${plural(model.groupCounts[group] ?? 0, "keyword", "keywords")}`}
                onClick={() => model.toggleGroup(group)}
              >
                <svg viewBox="0 0 14 14" aria-hidden="true">
                  <circle
                    className="sw"
                    cx="7"
                    cy="7"
                    r="5"
                    style={{ fill: `var(--series-${(group % 8) + 1})`, stroke: "var(--surface)" }}
                  />
                </svg>
                <span className="lg-name">{name}</span>
                <span className="lg-n tnum">{model.groupCounts[group] ?? 0}</span>
              </button>
            ))}
            <button
              className="lg lg-btn"
              type="button"
              aria-pressed={!model.hidden.has(NO_THEME)}
              title={`Keywords that no theme includes: ${plural(model.withoutTheme, "keyword", "keywords")}`}
              onClick={() => model.toggleGroup(NO_THEME)}
            >
              <svg viewBox="0 0 14 14" aria-hidden="true">
                <circle className="sw sw-none" cx="7" cy="7" r="5" />
              </svg>
              <span className="lg-name">No theme</span>
              <span className="lg-n tnum">{model.withoutTheme}</span>
            </button>
          </span>
          <p className="lg-note" hidden={model.groups.length <= 8}>
            Colours repeat after 8 themes.
          </p>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the zoom controls as a div with role=group (docs/design/mockups/vocabulary-map.html) */}
        <div className="cv-zoom cv-top" role="group" aria-label="Zoom">
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="km-zoom-out"
            aria-label="Zoom out"
            title="Zoom out"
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
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => handle.current?.zoomBy(1.25)}
          >
            <Icon name="plus" />
          </button>
          <span className="cv-zoom-sep" aria-hidden="true" />
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="km-fit"
            aria-label="Fit to view"
            title="Fit to view"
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
            aria-label={expanded ? "Restore the layout (Esc)" : "Expand the map (Esc to return)"}
            title={expanded ? "Restore the layout (Esc)" : "Expand the map (Esc to return)"}
            onClick={() => setExpanded((value) => !value)}
          >
            <Icon name={expanded ? "minimize" : "maximize"} />
          </button>
        </div>
      </div>

      <div className="map-save">
        <p>
          <Icon name="info" />
          <span>
            <b>Saves an editable snapshot of this map.</b> Editing the map never changes the
            vocabulary.
          </span>
        </p>
        <button
          className="btn btn-primary"
          type="button"
          {...unavailable("Save as canvas")}
          title={unavailableBecause(SAVE_REASON)}
        >
          <Icon name="save" />
          Save as canvas
        </button>
      </div>
    </>
  );
}

export function VocabularyMapDock({ model }: { model: VocabularyMapModel }) {
  const tab = model.dockTab;
  const setTab = model.setDockTab;
  const tabs = dockTabs(model.mode);
  const { asking, outcomeOf, ask: startAsk } = useAskVariants(model.libraryId);
  const row = model.selected;
  const near = row === undefined ? [] : neighbours(model.graph.edges, row.id);
  const label = new Map(model.rows.map((item) => [item.id, item.label] as const));
  const top = near.slice(0, TOP);
  const documents =
    row === undefined ? [] : model.sources.filter((source) => row.sources.has(source.qualifiedRef));
  const term = row?.kind === "term";
  const outcome = row === undefined ? undefined : outcomeOf(row.id);
  // A preferred term is asked for by the normal form of its name; a keyword by its own.
  const ask = () => {
    if (row !== undefined)
      startAsk(row.id, row.concept ? normalizeKeyword(row.concept.preferredLabel) : row.normalForm);
  };
  const sourceTotal = model.index?.sourceCount ?? 0;
  const printed =
    row === undefined ? 0 : row.members.reduce((count, member) => count + member.printed.length, 0);

  return (
    <aside className="dock" aria-label="Dock">
      <Tabs<DockTab>
        prefix="vocabulary-map"
        label="Dock panels"
        tabs={tabs}
        selected={tab}
        onSelect={setTab}
      />
      {tabs.map((item) => (
        <div
          key={item.id}
          className="dock-body"
          role="tabpanel"
          id={panelId("vocabulary-map", item.id)}
          aria-labelledby={tabId("vocabulary-map", item.id)}
          hidden={tab !== item.id}
        >
          {item.id === "agent" ? (
            <VocabularyAgentDock
              idPrefix="vocabulary-map"
              mentions="keyword, preferred term or reference"
            />
          ) : item.id !== "keyword" ? (
            <Unavailable title={item.label}>
              {item.id === "review"
                ? "The mockup draws this tab without a panel. Proposals are reviewed in the review queue."
                : "Claim bindings have no server method."}
            </Unavailable>
          ) : model.loading ? (
            <Unavailable title="Keyword">Keywords are loading.</Unavailable>
          ) : model.error !== undefined ? (
            <Unavailable title="Keyword">{model.error}</Unavailable>
          ) : model.mode === "connection" &&
            model.edge !== undefined &&
            model.edge.kind !== "hub" ? (
            <ConnectionPanel model={model} edge={model.edge.edge} />
          ) : model.mode === "theme" && model.selectedHub !== undefined ? (
            <ThemePanel model={model} hub={model.selectedHub} />
          ) : row === undefined ? (
            <Unavailable title="Keyword">Click a keyword on the map to inspect it.</Unavailable>
          ) : (
            <>
              <div className="dock-head">
                <h2 className="kd-title" id="kd-title" title={row.label}>
                  {row.label}
                </h2>
                <span className="chip">Keyword</span>
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-label="More actions"
                  aria-disabled="true"
                  disabled
                  title={unavailableBecause(
                    "Additional keyword actions are not exposed by the server.",
                  )}
                >
                  <Icon name="more" />
                </button>
              </div>
              <div className="dock-scroll ref-scroll">
                <section className="ref-sec" aria-labelledby="mc-stats">
                  <h3 className="ref-label" id="mc-stats">
                    In the vocabulary
                  </h3>
                  <dl className="ref-dl is-wide" style={{ marginTop: 2 }}>
                    <dt>Sources</dt>
                    <dd className="tnum" id="kd-sources">
                      {row.sources.size} of {sourceTotal}
                    </dd>
                    {term && (
                      <>
                        <dt id="kd-kg-dt">Variants</dt>
                        <dd className="tnum" id="kd-kg-dd">
                          {row.forms.length} ·{" "}
                          <span className="muted">{printed} labels as printed</span>
                        </dd>
                      </>
                    )}
                    <dt>Co-occurs with</dt>
                    <dd className="tnum" id="kd-co">
                      {near.length} {near.length === 1 ? "keyword" : "keywords"}, at least{" "}
                      {model.min} sources
                    </dd>
                  </dl>
                </section>

                <section className="ref-sec" aria-labelledby="mc-co">
                  <h3 className="ref-label" id="mc-co">
                    Co-occurring keywords{" "}
                    <span className="count" id="co-count">
                      top {top.length} of {near.length}
                    </span>
                  </h3>
                  <ul className="co-list" id="co-list">
                    {top.map((item) => (
                      <li key={item.id}>
                        <a
                          className="wikilink-text"
                          href={HREF.keywords}
                          onClick={(event) => {
                            event.preventDefault();
                            model.select(item.id);
                          }}
                        >
                          {label.get(item.id) ?? item.id}
                        </a>
                        <span className="bar" aria-hidden="true">
                          <span
                            style={{
                              width: `${Math.round((item.weight / (top[0]?.weight ?? 1)) * 100)}%`,
                            }}
                          />
                        </span>
                        <span className="n">{item.weight}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="meta" id="co-note" style={{ marginTop: 4 }}>
                    Sources in common. Declared keywords only, because inferred keywords are off.
                  </p>
                </section>

                <section className="ref-sec" id="sat-sec" aria-labelledby="mc-sat">
                  <h3 className="ref-label" id="mc-sat">
                    Appears in{" "}
                    <span className="count">
                      {documents.length} {documents.length === 1 ? "item" : "items"}
                    </span>
                  </h3>
                  <ul className="sat-list">
                    <li>
                      <Icon name="library" />
                      <span className="trunc">
                        {documents
                          .slice(0, TITLES)
                          .map((source) => source.title || source.qualifiedRef)
                          .join(", ")}
                      </span>
                      <span className="kind">
                        {Math.min(TITLES, documents.length)} of {documents.length} sources
                      </span>
                    </li>
                    {(
                      [
                        ["file-text", "notes"],
                        ["target", "claims"],
                        ["file-code", "passages"],
                      ] as const
                    ).map(([icon, what]) => (
                      <li key={what} aria-disabled="true" title={unavailableBecause(INDEX_REASON)}>
                        <Icon name={icon} />
                        <span className="trunc">Where it is cited in {what}</span>
                        <span className="kind">not yet available</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="ref-sec">
                  <p className="append-note" style={{ marginTop: 0 }}>
                    <Icon name="info" />
                    <span>
                      This map is a derived view of the vocabulary, with its denominator. Moving or
                      deleting a node here never edits a keyword, a preferred term or a binding.
                    </span>
                  </p>
                </section>
              </div>

              <div className="dock-foot">
                <a className="btn" href={HREF.keywords}>
                  <Icon name="tag" />
                  Open in Keywords
                </a>
                <span className="grow" />
                <button
                  className="btn btn-ghost btn-ask"
                  type="button"
                  disabled={asking}
                  {...(outcome?.state === "unavailable"
                    ? { "aria-disabled": true, title: outcome.reason }
                    : {
                        title:
                          "Starts an agent task. Suggestions arrive as proposals in the review queue.",
                      })}
                  onClick={outcome?.state === "unavailable" ? undefined : ask}
                >
                  <Icon name="sparkle" />
                  Ask the agent
                </button>
                {outcome?.state === "failed" && (
                  <span className="meta" role="alert">
                    {outcome.reason}
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      ))}
    </aside>
  );
}

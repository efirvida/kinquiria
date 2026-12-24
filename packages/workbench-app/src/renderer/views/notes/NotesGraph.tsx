import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  forwardRef,
  type ReactNode,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CARD,
  FRAME_PAD,
  type GraphHandle,
  type GraphLine,
  type GraphNode,
  GraphView,
} from "../../ui/GraphView";
import { frameOf, settleGroups } from "../../ui/graph-layout";
import { graphPicture, pageColours } from "../../ui/graph-picture";
import { Icon } from "../../ui/Icon";
import { PanelButton } from "../../ui/PanelButton";
import { useExpanded } from "../../ui/useExpanded";
import { saveFile } from "../library/chart-export";
import { DETAIL, type GroupBy, type TieKind } from "./note-graph";
import { kindOf, type TagSuggestions } from "./note-tags";
import type { NoteGraph } from "./useNoteGraph";

/** The dash of each kind of line: a link is whole, a shared keyword dashed, a shared tag dotted (graph-view.js). */
const DASH: Record<TieKind, readonly number[] | undefined> = {
  link: undefined,
  vocabulary: [6, 5],
  free: [0.1, 5],
  anchor: undefined,
};
/** How much a line alone between two notes bends. */
const BEND = 0.08;

const sizeOf = (count: number) => 16 + 6 * Math.sqrt(count);
const fontOf = (count: number) => 10.5 + 0.55 * Math.sqrt(count);

export interface NotesGraphHandle {
  /** Keeps the graph as it is on screen as an SVG file. */
  save(): void;
}

/** The notes as a graph (notes.html #graph): what joins them, their groups, and what is drawn of it. */
export const NotesGraph = forwardRef<
  NotesGraphHandle,
  {
    graph: NoteGraph;
    total: number;
    suggestions: TagSuggestions;
    selected: string | undefined;
    projectName: string;
    onSelect(path: string | undefined): void;
  }
>(function NotesGraph({ graph, total, suggestions, selected, projectName, onSelect }, handle) {
  const { t } = useLingui();
  const section = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const view = useRef<GraphHandle>(null);
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const collapse = useCallback(() => setExpanded(false), []);
  useExpanded(section, expanded, "is-chart-max", collapse, toggle);
  const { shown, ties, counts, names, groupOf, look, say, under } = graph;
  const cards = look === "cards";

  const nodes = useMemo(
    () =>
      shown.map((note): GraphNode => {
        const { path, title, tags } = note;
        const count = counts.get(path) ?? 0;
        const group = groupOf.get(path);
        return {
          id: path,
          label: title,
          value: count,
          size: sizeOf(count),
          font: fontOf(count),
          group,
          tip: (
            <>
              <b>{title}</b>
              <br />
              {t`${plural(count, { one: "# connection", other: "# connections" })}`} ·{" "}
              {group === undefined ? "" : names[group]}
              <br />
              {under(note)}
            </>
          ),
          card: {
            under: under(note),
            tags: tags.map((text) => ({
              text,
              vocabulary: kindOf(text, suggestions) === "vocabulary",
            })),
          },
        };
      }),
    [shown, counts, names, groupOf, suggestions, under, t],
  );
  const lines = useMemo(() => {
    const titles = new Map(shown.map(({ path, title }) => [path, title]));
    return ties.map(
      ({ key, kind, a, b, shared }): GraphLine => ({
        key,
        a,
        b,
        kind,
        width: kind === "anchor" ? 4 : 1.5,
        touched: kind === "anchor" ? 5 : 2,
        active: 4,
        dash: DASH[kind],
        tip: (
          <>
            {titles.get(a)}
            <br />
            {say({ key, kind, other: b, shared })}
          </>
        ),
      }),
    );
  }, [shown, ties, say]);
  const positions = useMemo(
    () =>
      settleGroups(
        shown.map(({ path }) => ({ id: path, group: groupOf.get(path) ?? 0 })),
        ties.map(({ a, b }) => ({ a, b, weight: 1 })),
        cards
          ? {
              size: { width: CARD.width + 24, height: CARD.height + 24 },
              length: 300,
              pad: FRAME_PAD,
            }
          : { size: { width: 280, height: 44 }, length: 160, pad: FRAME_PAD },
      ),
    [shown, ties, groupOf, cards],
  );

  const denominator: ReactNode = (
    <Trans>
      <b>{shown.length}</b> of <b>{total}</b> notes · <b>{names.length - graph.hidden.size}</b>{" "}
      groups · <b>{graph.alone}</b> with no connection
    </Trans>
  );
  const groupings: readonly (readonly [GroupBy, string])[] = [
    ["connections", t`Connections`],
    ["keyword", t`Keyword`],
    ["theme", t`Theme`],
    ["tag", t`Tag`],
    ["belongs", t`Belongs to`],
  ];
  useImperativeHandle(handle, () => ({
    save: () => {
      const places = view.current?.places() ?? positions;
      const groups = names.length - graph.hidden.size;
      saveFile(
        `notes-${projectName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}.svg`,
        graphPicture(
          {
            nodes: nodes.map(({ id, label, size, font, group, card }) => ({
              id,
              label,
              size,
              font,
              group,
              ...(cards ? { card: { ...CARD, under: card?.under ?? "" } } : {}),
            })),
            lines,
            positions: places,
            bend: BEND,
            frames: names.flatMap((name, group) => {
              const members = nodes.flatMap((node) => {
                const at = node.group === group ? places.get(node.id) : undefined;
                return at === undefined
                  ? []
                  : [{ at, ...(cards ? CARD : { width: node.size, height: node.size }) }];
              });
              return members.length === 0
                ? []
                : [
                    {
                      group,
                      label: `${name} · ${members.length}`,
                      box: frameOf(members, FRAME_PAD),
                    },
                  ];
            }),
          },
          {
            title: t`Notes · ${projectName}`,
            lines: [
              t`${shown.length} of ${total} notes · ${groups} groups · ${graph.alone} with no connection`,
              t`Group by: ${groupings.find(([by]) => by === graph.by)?.[1] ?? ""}`,
              t`Size: connections. Colour: group. Line: kind of connection.`,
            ],
          },
          pageColours(),
        ),
        "image/svg+xml",
      );
    },
  }));

  const tieKinds: readonly (readonly [TieKind, string])[] = [
    ["link", t`Link to each other`],
    ["vocabulary", t`Share a keyword`],
    ["free", t`Share a tag of yours`],
    ["anchor", t`Are on the same source or claim`],
  ];
  const expand = expanded ? t`Restore the layout (Esc)` : t`Expand the graph (Esc to return)`;
  const line = (className: string, label: ReactNode) => (
    <span className="lg">
      <svg viewBox="0 0 34 14" aria-hidden="true">
        <line className={className} x1="2" y1="7" x2="32" y2="7" strokeWidth="1.5" />
      </svg>
      {label}
    </span>
  );
  return (
    <section className="notes-view" id="notes-graph" aria-label={t`Notes graph`} ref={section}>
      <div className="map-controls" role="toolbar" aria-label={t`Graph controls`}>
        <label
          className="ctl"
          htmlFor="cluster-by"
          title={t`The groups are worked out each time you open the graph, so they can change`}
        >
          <Trans>Group by</Trans>
          <select
            className="select"
            id="cluster-by"
            value={graph.by}
            onChange={(event) => graph.setBy(event.target.value as GroupBy)}
          >
            {groupings.map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        </label>
        <PanelButton
          id="ng-show"
          className="notes-show-panel"
          label={t`What the graph shows`}
          button={
            <>
              <Trans>Show</Trans>
              <Icon name="chevron-down" size="sm" />
            </>
          }
        >
          <h2 className="section-label" id="ng-edge-l">
            <Trans>Lines between notes that</Trans>
          </h2>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group (docs/design/mockups/notes.html) */}
          <div role="group" aria-labelledby="ng-edge-l">
            {tieKinds.map(([kind, words]) => (
              <label className="notes-tag-option" key={kind}>
                <input
                  type="checkbox"
                  checked={!graph.without.has(kind)}
                  onChange={() => graph.toggleTies(kind)}
                />
                {words}
              </label>
            ))}
          </div>
          <h2 className="section-label" id="ng-look-l">
            <Trans>Draw notes as</Trans>
          </h2>
          {/* biome-ignore lint/a11y/useSemanticElements: the same */}
          <div className="seg" role="group" aria-labelledby="ng-look-l">
            <button type="button" aria-pressed={!cards} onClick={() => graph.setLook("points")}>
              <Trans>Points</Trans>
            </button>
            <button type="button" aria-pressed={cards} onClick={() => graph.setLook("cards")}>
              <Trans>Cards</Trans>
            </button>
          </div>
          <label className="notes-detail-l" htmlFor="group-detail">
            <Trans>Smaller groups</Trans> <b className="tnum sr-only">{graph.detail}</b>
            <input
              id="group-detail"
              type="range"
              min={DETAIL.min}
              max={DETAIL.max}
              value={graph.detail}
              disabled={graph.by !== "connections"}
              title={
                graph.by === "connections" ? undefined : t`Only when the groups are by connections`
              }
              onChange={(event) => graph.setDetail(Number(event.target.value))}
            />
          </label>
        </PanelButton>
        <span className="grow" />
        <span className="meta tnum" role="status" aria-live="polite">
          {denominator}
        </span>
      </div>
      <section className="pane notes-canvas-pane" aria-label={t`Note connections`}>
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the figure as a div (docs/design/mockups/notes.html) */}
        <div
          className="cv km-chart"
          role="figure"
          aria-label={t`Notes graph: notes linked by their connections. Scroll to zoom, drag to pan, click a note to select it.`}
        >
          <GraphView
            ref={view}
            nodes={nodes}
            lines={lines}
            positions={positions}
            frames={names}
            look={look}
            tag={cards ? graph.tag : undefined}
            onTag={graph.toggleTag}
            movable
            bend={BEND}
            selected={selected}
            onSelect={onSelect}
            onBackground={() => onSelect(undefined)}
            onZoom={setZoom}
          />
          {/* biome-ignore lint/a11y/useSemanticElements: the same */}
          <div className="cv-zoom" role="group" aria-label={t`Zoom`}>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={t`Zoom out`}
              title={t`Zoom out`}
              onClick={() => view.current?.zoomBy(0.8)}
            >
              <Icon name="minus" />
            </button>
            <span className="tnum">{zoom}%</span>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={t`Zoom in`}
              title={t`Zoom in`}
              onClick={() => view.current?.zoomBy(1.25)}
            >
              <Icon name="plus" />
            </button>
            <span className="cv-zoom-sep" aria-hidden="true" />
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={t`Fit to view`}
              title={t`Fit to view`}
              onClick={() => view.current?.fit()}
            >
              <Icon name="target" />
            </button>
            <button
              ref={toggle}
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              id="ng-max"
              aria-pressed={expanded}
              aria-label={expanded ? expand : t`Expand the graph`}
              title={expand}
              onClick={() => setExpanded(!expanded)}
            >
              <Icon name={expanded ? "minimize" : "maximize"} />
            </button>
          </div>
        </div>
        {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the legend (docs/design/mockups/notes.html) */}
        <div className="foot-denom map-legend-bar" aria-label={t`Legend`}>
          <span className="lg">
            <Trans>Bigger: more connections</Trans>
          </span>
          {line("ln", <Trans>Link</Trans>)}
          {line("ln is-inferred", <Trans>Shared keyword</Trans>)}
          {line("ln ng-free", <Trans>Shared tag</Trans>)}
          {/* biome-ignore lint/a11y/useSemanticElements: the same */}
          <span className="lg-themes" role="group" aria-label={t`Groups: press to hide or show`}>
            {names.map((name, i) => (
              <button
                key={name}
                className="lg lg-btn"
                type="button"
                aria-pressed={!graph.hidden.has(i)}
                title={name}
                onClick={() => graph.toggleGroup(i)}
              >
                <svg viewBox="0 0 14 14" aria-hidden="true">
                  <circle className={`sw sw-${(i % 8) + 1}`} cx="7" cy="7" r="5" />
                </svg>
                {name} · {graph.sizes[i]}
              </button>
            ))}
          </span>
        </div>
      </section>
    </section>
  );
});

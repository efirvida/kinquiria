import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { saveFile } from "../../ui/chart-export";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import type { ProjectNetworkQuery, ProjectNetworkResult } from "./bibliometrics-data";
import { networkLayout } from "./bibliometrics-network";
import { ChartBlock } from "./ChartBlock";
import { FilterField, FilterPanel } from "./FilterPanel";
import { NothingToDraw } from "./NothingToDraw";
import type { BibliometricsState } from "./useBibliometrics";

type Dot = ProjectNetworkResult["visualization"]["items"][number];
type Colour = "group" | "year" | "cited" | "one";

/** How many dots are drawn: the most frequent. The list under the drawing has them all. */
const DRAWN = 20;
/** How many of the dots carry their name in the drawing, and how much of it. */
const NAMED = 12;
const NAME_LENGTH = 34;
/** The most rows of the two lists; the search finds the others. */
const LISTED = 50;

const DIMENSION = { author: "author", organisation: "institution", country: "country" } as const;

const short = (label: string) =>
  label.length > NAME_LENGTH ? `${label.slice(0, NAME_LENGTH - 1)}…` : label;
const strength = (weight: number) => (Number.isInteger(weight) ? weight : weight.toFixed(2));
const series = (group: number) => `var(--series-${((group - 1) % 8) + 1})`;

/** The drawn dots with their place and their group, numbered from 1 among the dots that are drawn. */
function drawing(result: ProjectNetworkResult | undefined) {
  const { items, links } = result?.visualization ?? { items: [], links: [] };
  const at = networkLayout(items, links);
  const numbers = new Map<number, number>();
  const dots = items.flatMap((item) => {
    const place = at.get(item.id);
    if (place === undefined) return [];
    const cluster = item.cluster ?? 0;
    const group = numbers.get(cluster) ?? numbers.size + 1;
    numbers.set(cluster, group);
    return [{ item, group, ...place }];
  });
  return { dots, links, at, groups: numbers.size };
}

/** The colour of a dot by a value: from pale to full, and empty when the value is not known. */
function shade(value: number | undefined, low: number, high: number) {
  if (value === undefined) return { fill: "var(--surface)", stroke: "var(--ink-muted)" };
  const part = Math.round(25 + (75 * (value - low)) / Math.max(0.01, high - low));
  return {
    fill: `color-mix(in srgb, var(--series-1) ${part}%, var(--surface))`,
    stroke: "var(--series-1)",
  };
}

const REST = { zoom: 1, x: 0, y: 0 };
const within = (zoom: number) => Math.max(0.4, Math.min(3, zoom));

/** The networks of the selection (library-bibliometrics.html `#view-network`). */
export function BibliometricsNetwork({
  state,
  slot,
}: {
  state: BibliometricsState;
  slot: HTMLElement | null;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [kind, setKind] = useState<ProjectNetworkQuery["kind"]>("cocitation");
  const [entity, setEntity] = useState<keyof typeof DIMENSION>("author");
  const [counting, setCounting] = useState<"full" | "fractional">("full");
  const [occurrences, setOccurrences] = useState(1);
  const [least, setLeast] = useState(0);
  const [colour, setColour] = useState<Colour>("group");
  const [density, setDensity] = useState(false);
  const [search, setSearch] = useState("");
  const [place, setPlace] = useState(REST);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState<string>();
  const query: ProjectNetworkQuery = {
    ...state.params,
    kind,
    counting,
    ...(kind === "coauthorship" ? { entity } : {}),
    minOccurrences: occurrences,
    minLinkStrength: least,
    displayLimit: DRAWN,
  };
  const request = useRequest("project.network", query);
  useEvent("project.changed", request.reload);
  useEvent("library.changed", request.reload);
  const result = request.data;
  const { dots, links, at, groups } = useMemo(() => drawing(result), [result]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new network is drawn from its own middle
  useEffect(() => {
    setPlace(REST);
    setActive(0);
  }, [result]);

  const all = result?.network.items ?? [];
  const allLinks = result?.network.links ?? [];
  const names = useMemo(
    () => new Map(result?.network.items.map((item) => [item.id, item.label])),
    [result],
  );
  const nameOf = (id: string) => names.get(id) ?? id;

  const inspect = (id: string) => {
    const dot = all.find((item) => item.id === id);
    if (dot === undefined) return;
    const near = allLinks
      .filter((link) => link.source === id || link.target === id)
      .sort((a, b) => b.weight - a.weight)
      .map((link) => (link.source === id ? link.target : link.source));
    state.choose({
      type: "works",
      kind: "dot",
      title: dot.label,
      ...(dot.qualifiedRef === undefined ? {} : { qualifiedRef: dot.qualifiedRef }),
      ...(kind === "coauthorship"
        ? { query: { dimension: DIMENSION[entity], key: id } }
        : kind === "keyword-cooccurrence"
          ? { query: { dimension: "keyword", key: id } }
          : kind === "term-cooccurrence"
            ? { query: { dimension: "term", key: id } }
            : {}),
      linked: near.map((other) => ({ id: other, label: nameOf(other) })),
    });
  };
  state.inspect.current = inspect;

  const chart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = chart.current;
    if (host === null) return;
    // React's wheel handler is passive: it could not stop the page from zooming too.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setPlace((current) => ({
        ...current,
        zoom: within(current.zoom - Math.sign(event.deltaY) * 0.1),
      }));
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, []);
  const onKeyDown = (event: KeyboardEvent) => {
    const change = {
      "+": { zoom: 0.2 },
      "=": { zoom: 0.2 },
      "-": { zoom: -0.2 },
      ArrowLeft: { x: -20 },
      ArrowRight: { x: 20 },
      ArrowUp: { y: -20 },
      ArrowDown: { y: 20 },
    }[event.key] as Partial<typeof REST> | undefined;
    if (change === undefined) return;
    event.preventDefault();
    setPlace((current) => ({
      zoom: within(current.zoom + (change.zoom ?? 0)),
      x: current.x + (change.x ?? 0),
      y: current.y + (change.y ?? 0),
    }));
  };

  const measured = (item: Dot) => (colour === "year" ? item.meanYear : item.meanCitations);
  const known = dots.flatMap(({ item }) => measured(item) ?? []);
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const paint = (item: Dot, group: number) =>
    density || colour === "one"
      ? undefined
      : colour === "group"
        ? { fill: series(group) }
        : shade(measured(item), low, high);

  const wanted = search.trim().toLowerCase();
  const foundDots = all.filter((item) => item.label.toLowerCase().includes(wanted));
  const foundLinks = allLinks
    .filter((link) =>
      `${nameOf(link.source)} ${nameOf(link.target)}`.toLowerCase().includes(wanted),
    )
    .sort((a, b) => b.weight - a.weight);
  const coverage = result?.network.coverage;
  const lacks =
    kind === "keyword-cooccurrence"
      ? t`None of these works has a keyword.`
      : kind === "term-cooccurrence"
        ? t`None of these works has a title or an abstract.`
        : kind !== "coauthorship"
          ? t`It is not known what these works cite.`
          : entity === "author"
            ? t`None of these works has an author.`
            : t`It is not known where the authors of these works work.`;
  const seed = result?.clustering.seed ?? "";
  const toVOSviewer = () => {
    setFailed(undefined);
    bridge.request("project.network.vosviewer", query).then(
      ({ text }) => saveFile("network.vosviewer.json", text, "application/json"),
      (error: unknown) => setFailed(messageOf(error)),
    );
  };
  const error = failed ?? request.error;
  return (
    <ChartBlock
      id="network"
      title={t`Network`}
      headClass=" lb-net-head"
      moreLabel={t`More for the network`}
      restoreLabel={t`Back to the page`}
      numbers={false}
      vosviewer={toVOSviewer}
      data={{
        head: [t`Between`, t`And`, t`Strength`],
        rows: allLinks.map((link) => [nameOf(link.source), nameOf(link.target), link.weight]),
      }}
      head={
        <>
          <label className="sr-only" htmlFor="network-kind">
            <Trans>Network</Trans>
          </label>
          <select
            className="select"
            id="network-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="coauthorship">{t`Co-authorship`}</option>
            <option value="keyword-cooccurrence">{t`Keyword co-occurrence`}</option>
            <option value="citation">{t`Citation`}</option>
            <option value="cocitation">{t`Co-citation`}</option>
            <option value="bibliographic-coupling">{t`Bibliographic coupling`}</option>
            <option value="term-cooccurrence">{t`Terms in titles and abstracts`}</option>
          </select>
          <FilterPanel
            slot={slot}
            id="net-options"
            icon="sliders"
            text={t`Options`}
            label={t`Network options`}
          >
            <FilterField label={t`Between`} htmlFor="network-entity">
              <select
                className="select"
                id="network-entity"
                value={entity}
                disabled={kind !== "coauthorship"}
                onChange={(event) => setEntity(event.target.value as typeof entity)}
              >
                <option value="author">{t`Authors`}</option>
                <option value="organisation">{t`Organisations`}</option>
                <option value="country">{t`Countries`}</option>
              </select>
            </FilterField>
            <FilterField label={t`Counting`} htmlFor="network-counting">
              <select
                className="select"
                id="network-counting"
                value={counting}
                onChange={(event) => setCounting(event.target.value as typeof counting)}
              >
                <option value="full">{t`Full`}</option>
                <option value="fractional">{t`Fractional`}</option>
              </select>
            </FilterField>
            <FilterField label={t`Seen at least`} htmlFor="network-occurrences">
              <select
                className="select"
                id="network-occurrences"
                value={occurrences}
                onChange={(event) => setOccurrences(Number(event.target.value))}
              >
                {[1, 2, 5].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </FilterField>
            <FilterField label={t`Link at least`} htmlFor="network-strength">
              <select
                className="select"
                id="network-strength"
                value={least}
                onChange={(event) => setLeast(Number(event.target.value))}
              >
                {[0, 1, 2, 5].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </FilterField>
            <FilterField label={t`Colour`} htmlFor="network-colour">
              <select
                className="select"
                id="network-colour"
                value={colour}
                onChange={(event) => setColour(event.target.value as Colour)}
              >
                <option value="group">{t`By group`}</option>
                <option value="year">{t`By mean year`}</option>
                <option value="cited">{t`By citations`}</option>
                <option value="one">{t`One colour`}</option>
              </select>
            </FilterField>
            <FilterField label={t`Show`} htmlFor="network-view">
              <select
                className="select"
                id="network-view"
                value={density ? "density" : "links"}
                onChange={(event) => setDensity(event.target.value === "density")}
              >
                <option value="links">{t`Dots and links`}</option>
                <option value="density">{t`Density`}</option>
              </select>
            </FilterField>
          </FilterPanel>
          <button
            className="btn btn-ghost btn-sm"
            id="net-fit"
            type="button"
            onClick={() => setPlace(REST)}
          >
            <Trans>Fit</Trans>
          </button>
        </>
      }
      note={
        coverage === undefined
          ? ""
          : t`From ${coverage.counted} of ${coverage.denominator} works; ${coverage.missing} lack the data. ${dots.length} of ${all.length} dots and ${links.length} of ${allLinks.length} links are drawn: the most frequent. Groups come from the links alone.`
      }
      after={
        <>
          <Fold
            label={t`All dots and links`}
            end={
              <span className="meta" id="network-count">
                {t`${all.length} and ${allLinks.length}`}
              </span>
            }
          >
            <div className="lb-find lb-gap-top">
              <input
                className="input"
                id="network-search"
                type="search"
                placeholder={t`Find a name`}
                aria-label={t`Find a dot or a link`}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
            <div
              id="network-data"
              className="network-inspection"
              role="region"
              aria-label={t`All dots and links`}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
              tabIndex={0}
            >
              <table className="analysis-table">
                <caption>
                  {t`Dots: ${Math.min(LISTED, foundDots.length)} of ${foundDots.length}`}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t`Name`}</th>
                    <th scope="col">{t`Works`}</th>
                  </tr>
                </thead>
                <tbody>
                  {foundDots.slice(0, LISTED).map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button
                          className="rank-link"
                          type="button"
                          onClick={() => inspect(item.id)}
                        >
                          {item.label}
                        </button>
                      </td>
                      <td>{item.weight}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="analysis-table">
                <caption>
                  {t`Links: ${Math.min(LISTED, foundLinks.length)} of ${foundLinks.length}`}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t`Between`}</th>
                    <th scope="col">{t`Strength`}</th>
                  </tr>
                </thead>
                <tbody>
                  {foundLinks.slice(0, LISTED).map((link) => (
                    <tr key={`${link.source} ${link.target}`}>
                      <td>{t`${nameOf(link.source)} and ${nameOf(link.target)}`}</td>
                      <td>{strength(link.weight)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
          <Fold label={t`How it was made`}>
            <div id="network-technical">
              <dl className="network-facts">
                <dt>{t`Left out by the limits`}</dt>
                <dd>
                  {t`${plural(coverage?.droppedItems ?? 0, { one: "# dot", other: "# dots" })}, ${plural(coverage?.droppedLinks ?? 0, { one: "# link", other: "# links" })}`}
                </dd>
                <dt>{t`Counting`}</dt>
                <dd>
                  {counting === "full"
                    ? t`Full: every pair counts 1.`
                    : t`Fractional: a work with many names counts less for each pair.`}
                </dd>
                <dt>{t`Groups`}</dt>
                <dd>{t`${groups}, found with seed ${seed}. The same data and seed give the same groups.`}</dd>
                <dt>{t`References`}</dt>
                <dd>{t`As the sources gave them. A list can be incomplete.`}</dd>
              </dl>
            </div>
          </Fold>
        </>
      }
    >
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: the drawing is a group of its dots, not a form's */}
      <div
        ref={chart}
        id="net-chart"
        role="group"
        aria-label={t`Network. Plus and minus zoom, the arrow keys move it.`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keys that move the drawing need the focus on it
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {dots.length > 0 ? (
          <svg viewBox="0 0 600 330">
            <title>{t`Network`}</title>
            <g
              transform={`translate(${place.x} ${place.y}) translate(300 165) scale(${place.zoom}) translate(-300 -165)`}
            >
              {density
                ? dots.flatMap(({ item, x, y }) =>
                    [44, 32, 20].map((radius) => (
                      <circle
                        key={`${item.id} ${radius}`}
                        className="lb-heat"
                        cx={x}
                        cy={y}
                        r={radius + Math.min(14, item.weight / 3)}
                      />
                    )),
                  )
                : links.map((link) => {
                    const from = at.get(link.source);
                    const to = at.get(link.target);
                    return from === undefined || to === undefined ? null : (
                      <line
                        key={`${link.source} ${link.target}`}
                        className="network-edge"
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        strokeWidth={1 + Math.min(3, link.weight)}
                      />
                    );
                  })}
              {dots.map(({ item, group, x, y }, index) => (
                // biome-ignore lint/a11y/useSemanticElements: a button cannot be drawn inside an SVG
                <g
                  key={item.id}
                  role="button"
                  tabIndex={index === active ? 0 : -1}
                  aria-label={t`${item.label}, ${plural(item.weight, { one: "# work", other: "# works" })}, group ${group}`}
                  onClick={() => {
                    setActive(index);
                    inspect(item.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    inspect(item.id);
                  }}
                >
                  <title>{item.label}</title>
                  <circle
                    cx={x}
                    cy={y}
                    r={density ? 3 : 5 + Math.min(12, Math.sqrt(item.weight))}
                    style={paint(item, group)}
                  />
                  {index < NAMED && (
                    <text x={x} y={y - 16} textAnchor="middle">
                      {short(item.label)}
                    </text>
                  )}
                </g>
              ))}
            </g>
          </svg>
        ) : (
          result !== undefined &&
          (coverage?.counted === 0 ? (
            <NothingToDraw
              state={state}
              works={coverage.denominator}
              completes={
                kind === "term-cooccurrence" || (kind === "coauthorship" && entity === "author")
              }
            >
              {lacks}
            </NothingToDraw>
          ) : (
            <p className="dashboard-empty">
              {occurrences === 1 && least === 0 ? (
                <Trans>Nothing links these works in this way.</Trans>
              ) : all.length > 0 ? (
                <Trans>These works have no links this strong. Lower the limits in Options.</Trans>
              ) : (
                <Trans>Nothing is seen this often. Lower the limits in Options.</Trans>
              )}
            </p>
          ))
        )}
      </div>
      <div className="lb-legend meta" id="network-legend">
        {density || dots.length === 0 || colour === "one" ? null : colour === "group" ? (
          Array.from({ length: groups }, (_, index) => index + 1).map((group) => (
            <span key={group}>
              <i style={{ background: series(group) }} />
              {t`Group ${group}`}
            </span>
          ))
        ) : (
          <>
            {known.length > 0 && (
              <>
                <span>
                  {colour === "year"
                    ? Math.round(low)
                    : plural(Math.round(low), { one: "# citation", other: "# citations" })}
                </span>
                <i className="lb-scale" />
                <span>{Math.round(high)}</span>
              </>
            )}
            <span>
              <i className="lb-unknown" />
              <Trans>Not known</Trans>
            </span>
          </>
        )}
      </div>
    </ChartBlock>
  );
}

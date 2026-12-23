/**
 * The vocabulary map (docs/design/mockups/vocabulary-map.html, vocabulary-map.js): keywords linked by the sources they
 * share and, with Theme links on, hung from the theme hubs that include them (ADR-0040: only a theme's own Includes
 * count, never inherited). A preferred term is always one node. Its variants never separate nodes, because every row of
 * the keyword list is one node and a row of a preferred term carries the sources of all its variants.
 */

import { msg, plural } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";
import type { KeywordListRow, ProvenanceIndex } from "./keyword-group-list.ts";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { keywordItem, type ProjectItem, singleItem } from "./project-selection.ts";
import type { Change } from "./taxonomy.ts";

/** One row of the keyword list as the map needs it: the node, with the sources that carry it. */
export interface MapKeyword {
  readonly id: string;
  readonly label: string;
  readonly sources: ReadonlySet<string>;
}

/** A line of the map: keywords that share sources, a keyword hung from the theme that includes it, a theme under its parent. */
export type EdgeKind = "co" | "includes" | "parent";

export interface MapEdge {
  readonly key: string;
  readonly kind: EdgeKind;
  /** `co`: a keyword. `includes`: the keyword. `parent`: the child theme's hub. */
  readonly a: string;
  /** `co`: a keyword. `includes`: the theme's hub. `parent`: the parent theme's hub. */
  readonly b: string;
  /** Sources in common; 0 for the lines of a theme. */
  readonly weight: number;
  /** Some of those references have a keyword because the agent suggested it. */
  readonly inferred?: boolean;
}

/** A theme drawn on the map: not a keyword, so it is never counted among the keywords shown. */
export interface MapHub {
  /** The node id: `theme:` and the theme's id. */
  readonly id: string;
  readonly themeId: string;
  readonly label: string;
  readonly parentId?: string | undefined;
  readonly definition: string;
  /** The ids of the keywords it includes (its own Includes) that are on the map. */
  readonly includes: readonly string[];
}

/** A theme as the map reads it: its own Includes resolved to the ids of the rows of the keyword list. */
export interface ThemeInput {
  readonly themeId: string;
  readonly label: string;
  readonly parentId?: string | undefined;
  readonly definition: string;
  readonly includes: readonly string[];
}

export const HUB = "theme:";
export const hubId = (themeId: string) => `${HUB}${themeId}`;

export interface MapNode {
  readonly id: string;
  readonly label: string;
  /** Sources that carry the keyword. */
  readonly value: number;
  /** The index of its theme, when a theme includes it. */
  readonly group?: number;
}

export interface MapGraph {
  /** The keywords shown. */
  readonly nodes: readonly MapNode[];
  /** The links between keywords: co-occurrence only. */
  readonly edges: readonly MapEdge[];
  /** With Theme links on: the themes drawn as hubs. */
  readonly hubs: readonly MapHub[];
  /** With Theme links on: the lines from a keyword to its theme and from a theme to its parent. */
  readonly links: readonly MapEdge[];
}

/** What a keyboard user or a click can select: a theme hub, or a line. In the order the keyboard group lists them. */
export type MapItem =
  | { readonly kind: "hub"; readonly key: string; readonly hub: MapHub }
  | { readonly kind: EdgeKind; readonly key: string; readonly edge: MapEdge };

export const hubKey = (hub: MapHub) => `h:${hub.id}`;

export function itemsOf(graph: MapGraph): MapItem[] {
  return [
    ...graph.hubs.map((hub): MapItem => ({ kind: "hub", key: hubKey(hub), hub })),
    ...graph.links
      .filter((edge) => edge.kind === "parent")
      .map((edge): MapItem => ({ kind: "parent", key: edge.key, edge })),
    ...graph.links
      .filter((edge) => edge.kind === "includes")
      .map((edge): MapItem => ({ kind: "includes", key: edge.key, edge })),
    ...graph.edges.map((edge): MapItem => ({ kind: "co", key: edge.key, edge })),
  ];
}

/** One sentence per kind of line: the tooltip and the keyboard name say the same thing. */
export function sentence(edge: MapEdge, label: (id: string) => string): string {
  const a = label(edge.a);
  const b = label(edge.b);
  if (edge.kind === "includes") return i18n._(msg`${{ a }} is a keyword of the theme ${{ b }}`);
  if (edge.kind === "parent") return i18n._(msg`${{ a }} is under the theme ${{ b }}`);
  return i18n._(msg`${{ a }} and ${{ b }}`);
}

/** "3 keywords in view": how much of a theme the map shows. */
export const inView = (count: number): string =>
  i18n._(plural({ count }, { one: "# keyword in view", other: "# keywords in view" }));
/** "5 shared references". */
export const sharedPhrase = (count: number): string =>
  i18n._(plural({ count }, { one: "# shared reference", other: "# shared references" }));

/** The accessible name of a button of the keyboard group. */
export function itemName(item: MapItem, label: (id: string) => string): string {
  if (item.kind === "hub") {
    const name = item.hub.label;
    const held = inView(item.hub.includes.length);
    return i18n._(msg`Theme: ${{ name }}, ${{ held }}`);
  }
  const line = sentence(item.edge, label);
  if (item.kind !== "co") return i18n._(msg`Connection: ${{ line }}`);
  const shared = sharedPhrase(item.edge.weight);
  return i18n._(msg`Connection: ${{ line }}, ${{ shared }}`);
}

/** The ids of the nodes a selectable item joins (a hub is its own). */
export function endsOf(item: MapItem): readonly string[] {
  return item.kind === "hub" ? [item.hub.id] : [item.edge.a, item.edge.b];
}

/** Sources in common for every pair of keywords that share at least one. A source counts once per pair. */
export function cooccurrence(keywords: readonly MapKeyword[]): MapEdge[] {
  const carriers = new Map<string, string[]>();
  for (const keyword of keywords)
    for (const source of keyword.sources) {
      const held = carriers.get(source);
      if (held === undefined) carriers.set(source, [keyword.id]);
      else held.push(keyword.id);
    }
  const weights = new Map<string, number>();
  for (const ids of carriers.values()) {
    const sorted = [...ids].sort();
    for (let i = 0; i < sorted.length; i++)
      for (let j = i + 1; j < sorted.length; j++) {
        const key = `${sorted[i]}\u0000${sorted[j]}`;
        weights.set(key, (weights.get(key) ?? 0) + 1);
      }
  }
  return [...weights].map(([key, weight]) => {
    const [a = "", b = ""] = key.split("\u0000");
    return { key: `${a}||${b}`, kind: "co" as const, a, b, weight };
  });
}

/**
 * The keywords and the links between them, also counting the references the agent's accepted suggestions gave a keyword
 * to. A link that counts any of those says so: the map draws it dashed.
 */
export function withSuggested(
  keywords: readonly MapKeyword[],
  suggested: (id: string) => readonly string[],
): { readonly keywords: readonly MapKeyword[]; readonly edges: readonly MapEdge[] } {
  const declared = new Map(cooccurrence(keywords).map((edge) => [edge.key, edge.weight] as const));
  const all = keywords.map((keyword) => {
    const more = suggested(keyword.id);
    return more.length === 0
      ? keyword
      : { ...keyword, sources: new Set([...keyword.sources, ...more]) };
  });
  return {
    keywords: all,
    edges: cooccurrence(all).map((edge) =>
      (declared.get(edge.key) ?? 0) < edge.weight ? { ...edge, inferred: true } : edge,
    ),
  };
}

/** The legend's "No theme" entry: keywords no theme includes carry no colour, and can be hidden like a theme. */
export const NO_THEME = -1;

export interface MapFilter {
  /** Links with fewer sources in common are left out. */
  readonly min: number;
  /** Themes the person hid from the legend. */
  readonly hidden: ReadonlySet<number>;
  /** The scope control: false leaves a keyword out of the map. */
  readonly inScope: (id: string) => boolean;
}

/**
 * What the controls leave visible: the keywords that still have a link (or, with Theme links on, a theme that includes
 * them), and the links between them. With themes, a hub is shown when one of its own Includes is on the map, and so are
 * its ancestors, so the path up to the top theme stays connected; a keyword hangs from the hub of each theme that lists it.
 */
export function visibleGraph(
  keywords: readonly MapKeyword[],
  edges: readonly MapEdge[],
  groupOf: (id: string) => number | undefined,
  filter: MapFilter,
  themes: readonly ThemeInput[] = [],
): MapGraph {
  const byId = new Map(keywords.map((keyword) => [keyword.id, keyword] as const));
  const linked = new Set<string>();
  for (const edge of edges)
    if (edge.weight >= filter.min) {
      linked.add(edge.a);
      linked.add(edge.b);
    }
  for (const theme of themes) for (const id of theme.includes) linked.add(id);
  const shown = new Set<string>();
  const nodes: MapNode[] = [];
  for (const keyword of keywords) {
    const group = groupOf(keyword.id);
    if (!linked.has(keyword.id) || !filter.inScope(keyword.id)) continue;
    if (filter.hidden.has(group ?? NO_THEME)) continue;
    shown.add(keyword.id);
    nodes.push({
      id: keyword.id,
      label: keyword.label,
      value: byId.get(keyword.id)?.sources.size ?? 0,
      ...(group === undefined ? {} : { group }),
    });
  }
  const own = new Map(
    themes.map(
      (theme) =>
        [
          theme.themeId,
          { ...theme, includes: theme.includes.filter((id) => shown.has(id)) },
        ] as const,
    ),
  );
  const wanted = new Set<string>();
  for (const theme of own.values()) {
    if (theme.includes.length === 0) continue;
    for (
      let up = theme as typeof theme | undefined, depth = 0;
      up !== undefined && !wanted.has(up.themeId) && depth < 20;
      depth++
    ) {
      wanted.add(up.themeId);
      up = up.parentId === undefined ? undefined : own.get(up.parentId);
    }
  }
  const hubs: MapHub[] = themes
    .filter((theme) => wanted.has(theme.themeId))
    .map((theme) => {
      const held = own.get(theme.themeId);
      return {
        id: hubId(theme.themeId),
        themeId: theme.themeId,
        label: theme.label,
        ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
        definition: theme.definition,
        includes: held?.includes ?? [],
      };
    });
  const links: MapEdge[] = [];
  for (const hub of hubs) {
    for (const id of hub.includes)
      links.push({ key: `i:${id}||${hub.themeId}`, kind: "includes", a: id, b: hub.id, weight: 0 });
    if (hub.parentId !== undefined && wanted.has(hub.parentId))
      links.push({
        key: `p:${hub.themeId}||${hub.parentId}`,
        kind: "parent",
        a: hub.id,
        b: hubId(hub.parentId),
        weight: 0,
      });
  }
  return {
    nodes,
    edges: edges.filter(
      (edge) => edge.weight >= filter.min && shown.has(edge.a) && shown.has(edge.b),
    ),
    hubs,
    links,
  };
}

/** The nodes linked to one, the most shared first. Pass the co-occurrence links for the keywords it shares sources with. */
export function neighbours(
  edges: readonly MapEdge[],
  id: string,
): { readonly id: string; readonly weight: number }[] {
  const out: { id: string; weight: number }[] = [];
  for (const edge of edges) {
    if (edge.a === id) out.push({ id: edge.b, weight: edge.weight });
    else if (edge.b === id) out.push({ id: edge.a, weight: edge.weight });
  }
  return out.sort((x, y) => y.weight - x.weight || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** The changes of one theme, newest first; with a keyword, only the ones that added it to the theme's own Includes. */
export function themeChanges(
  history: readonly Change[],
  themeId: string,
  added?: (entry: string) => boolean,
): readonly Change[] {
  return history.filter(
    (change) =>
      change.themeId === themeId &&
      (added === undefined ||
        ((change.after?.includes.some(added) ?? false) &&
          !(change.before?.includes.some(added) ?? false))),
  );
}

/** Node diameter and label size grow with the square root of the sources (graph-view.js sizing and labelSizing). */
export const diameter = (value: number): number => Math.round(8 + Math.sqrt(value) * 4.2);
export const labelSize = (value: number): number =>
  Math.round((10.5 + Math.sqrt(value) * 0.55) * 10) / 10;
export const edgeWidth = (weight: number): number =>
  Math.round((0.6 + Math.sqrt(weight) * 0.55) * 10) / 10;

/** The part of a theme the map reads: the keywords it includes (concept ids or normal forms), by entry. */
export interface ThemeLike {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string | undefined;
  readonly definition?: string | undefined;
  readonly reserved: boolean;
  readonly includes: readonly string[];
}

interface RowLike {
  readonly id: string;
  readonly label: string;
  readonly forms: readonly string[];
  readonly concept?: { readonly id: string } | undefined;
}

/**
 * Which row of the keyword list an entry of a theme's Includes stands for: a preferred term by its id or by any of its
 * variants, a keyword by its normal form. A preferred term is one node, so its variants and the term resolve to one row.
 */
export function rowResolver(rows: readonly RowLike[]): (entry: string) => string | undefined {
  const at = new Map<string, string>();
  for (const row of rows) {
    if (row.concept !== undefined) at.set(row.concept.id, row.id);
    for (const form of row.forms) if (!at.has(form)) at.set(form, row.id);
    const label = row.label.toLocaleLowerCase();
    if (!at.has(label)) at.set(label, row.id);
  }
  return (entry) => at.get(entry) ?? at.get(entry.toLocaleLowerCase());
}

/** The themes of the person with their own Includes resolved to rows (a row once, in the order the theme lists it). */
export function themeInputs(themes: readonly ThemeLike[], rows: readonly RowLike[]): ThemeInput[] {
  const resolve = rowResolver(rows);
  return themes
    .filter((theme) => !theme.reserved)
    .map((theme) => ({
      themeId: theme.id,
      label: theme.label,
      ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
      definition: theme.definition ?? "",
      includes: [...new Set(theme.includes.flatMap((entry) => resolve(entry) ?? []))],
    }));
}

/**
 * The theme of each keyword, by the top-level themes of the taxonomy: a keyword included by a subtheme takes its parent's
 * colour, and a keyword no theme includes has none. The names are the legend's, in the taxonomy's order.
 */
export function themeGroups(
  themes: readonly ThemeLike[],
  rows: readonly RowLike[],
): {
  readonly names: readonly string[];
  /** How many keywords carry each theme's colour, in the order of `names`. */
  readonly counts: readonly number[];
  /** How many keywords no theme includes: they have no colour. */
  readonly without: number;
  readonly groupOf: ReadonlyMap<string, number>;
} {
  const own = themes.filter((theme) => !theme.reserved);
  const tops = own.filter(
    (theme) => theme.parentId === undefined || !own.some((other) => other.id === theme.parentId),
  );
  const topOf = (theme: ThemeLike): ThemeLike => {
    let at = theme;
    for (let depth = 0; depth < 10 && at.parentId !== undefined; depth++) {
      const parentId = at.parentId;
      const parent = own.find((other) => other.id === parentId);
      if (parent === undefined) break;
      at = parent;
    }
    return at;
  };
  const index = new Map(tops.map((theme, i) => [theme.id, i] as const));
  const groupOf = new Map<string, number>();
  for (const theme of themeInputs(own, rows)) {
    const source = own.find((other) => other.id === theme.themeId);
    const group = source === undefined ? undefined : index.get(topOf(source).id);
    if (group === undefined) continue;
    for (const id of theme.includes) if (!groupOf.has(id)) groupOf.set(id, group);
  }
  const counts = tops.map(() => 0);
  let without = 0;
  for (const row of rows) {
    const group = groupOf.get(row.id);
    if (group === undefined) without++;
    else counts[group] = (counts[group] ?? 0) + 1;
  }
  return { names: tops.map((theme) => theme.label), counts, without, groupOf };
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * A deterministic force layout: nodes start on a spiral in the order of their ids and are pushed apart and pulled
 * together by their links. The same graph always gives the same picture.
 */
export function layout(graph: MapGraph, repulsion = 6800, length = 110): Map<string, Point> {
  const ids = [...graph.nodes.map((node) => node.id), ...graph.hubs.map((hub) => hub.id)];
  const n = ids.length;
  const at = new Map<string, number>(ids.map((id, i) => [id, i]));
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  graph.nodes.forEach((_, i) => {
    const angle = i * 2.399963;
    const radius = 20 + 14 * Math.sqrt(i + 1) * 2;
    x[i] = Math.cos(angle) * radius;
    y[i] = Math.sin(angle) * radius * 0.75;
  });
  // A hub starts among the keywords it includes (or its child hubs), so each theme opens near what it includes.
  const seeded = new Map<string, [number, number]>();
  const hubSeed = (hub: MapHub, depth = 0): [number, number] => {
    const held = seeded.get(hub.id);
    if (held !== undefined) return held;
    const points: [number, number][] = hub.includes.flatMap((id) => {
      const i = at.get(id);
      return i === undefined ? [] : [[x[i] ?? 0, y[i] ?? 0] as [number, number]];
    });
    if (points.length === 0 && depth < 20)
      for (const child of graph.hubs)
        if (child.parentId === hub.themeId) points.push(hubSeed(child, depth + 1));
    const at0: [number, number] =
      points.length === 0
        ? [0, 0]
        : [
            points.reduce((total, p) => total + p[0], 0) / points.length,
            points.reduce((total, p) => total + p[1], 0) / points.length,
          ];
    seeded.set(hub.id, at0);
    return at0;
  };
  graph.hubs.forEach((hub, k) => {
    const i = graph.nodes.length + k;
    const [px, py] = hubSeed(hub);
    x[i] = px;
    y[i] = py;
  });
  const links = [...graph.edges, ...graph.links].flatMap((edge) => {
    const from = at.get(edge.a);
    const to = at.get(edge.b);
    return from === undefined || to === undefined
      ? []
      : [{ from, to, pull: 1 + Math.sqrt(edge.weight) * 0.15 }];
  });
  const rounds = n > 400 ? 60 : n > 150 ? 120 : 240;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  for (let round = 0; round < rounds; round++) {
    const cooling = 1 - round / rounds;
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        let ex = (x[i] ?? 0) - (x[j] ?? 0);
        let ey = (y[i] ?? 0) - (y[j] ?? 0);
        let d2 = ex * ex + ey * ey;
        if (d2 < 0.01) {
          ex = ((i * 7 + j) % 5) - 2 || 1;
          ey = ((i + j * 3) % 5) - 2 || 1;
          d2 = ex * ex + ey * ey;
        }
        const force = repulsion / d2;
        const d = Math.sqrt(d2);
        dx[i] = (dx[i] ?? 0) + (ex / d) * force;
        dy[i] = (dy[i] ?? 0) + (ey / d) * force;
        dx[j] = (dx[j] ?? 0) - (ex / d) * force;
        dy[j] = (dy[j] ?? 0) - (ey / d) * force;
      }
    for (const { from, to, pull } of links) {
      const ex = (x[to] ?? 0) - (x[from] ?? 0);
      const ey = (y[to] ?? 0) - (y[from] ?? 0);
      const d = Math.max(1, Math.hypot(ex, ey));
      const force = ((d - length) / d) * 0.06 * pull;
      dx[from] = (dx[from] ?? 0) + ex * force;
      dy[from] = (dy[from] ?? 0) + ey * force;
      dx[to] = (dx[to] ?? 0) - ex * force;
      dy[to] = (dy[to] ?? 0) - ey * force;
    }
    for (let i = 0; i < n; i++) {
      // Gravity keeps unlinked groups from drifting away.
      const gx = (dx[i] ?? 0) - (x[i] ?? 0) * 0.02;
      const gy = (dy[i] ?? 0) - (y[i] ?? 0) * 0.02;
      const step = Math.min(30, Math.hypot(gx, gy)) * cooling;
      const size = Math.hypot(gx, gy) || 1;
      x[i] = (x[i] ?? 0) + (gx / size) * step;
      y[i] = (y[i] ?? 0) + (gy / size) * step;
    }
  }
  return new Map(ids.map((id, i) => [id, { x: x[i] ?? 0, y: y[i] ?? 0 }]));
}

export interface Box {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export function boundsOf(points: Iterable<Point>, pad = 0): Box {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const p of points) {
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x);
    y2 = Math.max(y2, p.y);
  }
  if (x1 === Infinity) return { x1: -1, y1: -1, x2: 1, y2: 1 };
  return { x1: x1 - pad, y1: y1 - pad, x2: x2 + pad, y2: y2 + pad };
}

/** The zoom and pan that fit a box in a view with a margin. */
export function fitView(
  box: Box,
  width: number,
  height: number,
  margin = 36,
): { readonly zoom: number; readonly x: number; readonly y: number } {
  const w = Math.max(1, box.x2 - box.x1);
  const h = Math.max(1, box.y2 - box.y1);
  const zoom = Math.max(0.01, Math.min((width - margin * 2) / w, (height - margin * 2) / h));
  return {
    zoom,
    x: width / 2 - ((box.x1 + box.x2) / 2) * zoom,
    y: height / 2 - ((box.y1 + box.y2) / 2) * zoom,
  };
}

const esc = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] ?? ch,
  );

/** A hub is a rounded square a little larger than a small keyword (graph-view.js: a value of 1.5). */
export const HUB_VALUE = 1.5;
/** The drawn side of a theme hub, in pixels: larger than a keyword's circle, with its label in an outlined pill (vocabulary-map.js HUB_SIDE). */
export const HUB_SIDE = 24;
/** The font size of a theme's label (vocabulary-map.js: 12, bold). */
export const HUB_FONT = 12;
/** The dash pattern of each theme line (vocabulary-map.js DASH): dotted for an include, dash-dot for a parent theme. */
export const DASH: Record<"includes" | "parent", readonly number[]> = {
  includes: [0.1, 5],
  parent: [9, 4, 2, 4],
};
export const THEME_LINE_WIDTH: Record<"includes" | "parent", number> = { includes: 1.8, parent: 2 };

/** The quadratic curve of a line between two placed nodes: every line bends a little, the same way for the same pair. */
export function curveOf(a: Point, b: Point, aId: string, bId: string): { readonly d: string } {
  const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const off = 0.1 * len * (aId < bId ? 1 : -1);
  const cx = (a.x + b.x) / 2 - ((b.y - a.y) / len) * off;
  const cy = (a.y + b.y) / 2 + ((b.x - a.x) / len) * off;
  return { d: `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}` };
}

/**
 * The SVG of the map with its caption and denominators (km-export): written from the model's positions, so it needs no
 * engine. Colours come from the page's variables, read by the caller. It draws the layers that are visible: the
 * keywords and their co-occurrence lines, and with Theme links on the hubs (squares) and their dotted and dash-dot lines.
 */
export function exportSvg(
  graph: MapGraph,
  positions: ReadonlyMap<string, Point>,
  caption: { readonly title: string; readonly lines: readonly string[] },
  colours: {
    readonly ink: string;
    readonly muted: string;
    readonly surface: string;
    readonly edge: string;
    readonly primary: string;
    readonly series: readonly string[];
    readonly font: string;
  },
): string {
  const box = boundsOf(positions.values(), 60);
  const w = box.x2 - box.x1;
  const h = box.y2 - box.y1;
  const head = 28 + caption.lines.length * 16 + 12;
  const num = (value: number) => value.toFixed(1);
  const line = (edge: MapEdge) => {
    const a = positions.get(edge.a);
    const b = positions.get(edge.b);
    if (!a || !b) return "";
    const d = curveOf(a, b, edge.a, edge.b).d.replace(/-?\d+(\.\d+)?/g, (match) =>
      num(Number(match)),
    );
    if (edge.kind === "co")
      return `<path d="${d}" fill="none" stroke="${colours.edge}" stroke-opacity=".5" stroke-width="${edgeWidth(edge.weight)}"${edge.inferred ? ' stroke-dasharray="4 3"' : ""}/>`;
    return `<path d="${d}" fill="none" stroke="${colours.primary}" stroke-opacity=".6" stroke-width="${THEME_LINE_WIDTH[edge.kind]}" stroke-dasharray="${DASH[edge.kind].join(" ")}" stroke-linecap="round"/>`;
  };
  const body = [
    ...graph.edges.map(line),
    ...graph.links.map(line),
    ...graph.nodes.map((node) => {
      const p = positions.get(node.id);
      if (!p) return "";
      const fill =
        node.group === undefined
          ? colours.muted
          : (colours.series[node.group % colours.series.length] ?? colours.muted);
      return `<circle cx="${num(p.x)}" cy="${num(p.y)}" r="${diameter(node.value) / 2}" fill="${fill}" stroke="${colours.surface}"/><text x="${num(p.x + diameter(node.value) / 2 + 4)}" y="${num(p.y + 3)}" font-size="${labelSize(node.value)}" fill="${colours.ink}">${esc(node.label)}</text>`;
    }),
    ...graph.hubs.map((hub) => {
      const p = positions.get(hub.id);
      if (!p) return "";
      const side = HUB_SIDE;
      return `<rect x="${num(p.x - side / 2)}" y="${num(p.y - side / 2)}" width="${side}" height="${side}" rx="${side / 4}" fill="${colours.primary}" stroke="${colours.surface}"/><text x="${num(p.x + side / 2 + 7)}" y="${num(p.y + 4)}" font-size="${HUB_FONT}" font-weight="700" fill="${colours.ink}">${esc(hub.label)}</text>`;
    }),
  ].join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${Math.ceil(h + head)}" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h + head)}" font-family="${esc(colours.font)}"><rect width="100%" height="100%" fill="${colours.surface}"/><text x="14" y="22" font-size="14" font-weight="600" fill="${colours.ink}">${esc(caption.title)}</text>${caption.lines.map((line, i) => `<text x="14" y="${40 + i * 16}" font-size="11" fill="${colours.muted}">${esc(line)}</text>`).join("")}<g transform="translate(${num(-box.x1)} ${num(head - box.y1)})">${body}</g></svg>`;
}

/**
 * What the project selects or cites, per row of the keyword list: a preferred term has its own state, a keyword has the
 * state of each library that holds it (the same derivation as the Keywords list, so both views agree on "In project").
 */
export function projectItemsOf(
  rows: readonly KeywordListRow[],
  conceptsLibraryId: string | undefined,
  provenance: ProvenanceIndex | undefined,
  libraryId: string | null,
): Map<string, ProjectItem> {
  const items = new Map<string, ProjectItem>();
  for (const row of rows) {
    const concept = row.concept;
    if (concept !== undefined)
      items.set(
        row.id,
        singleItem(
          row.label,
          conceptsLibraryId === undefined
            ? undefined
            : { libraryId: conceptsLibraryId, kind: "term", id: concept.id },
          concept.inProject,
        ),
      );
    else {
      const known = provenance?.get(row.normalForm)?.libraries;
      items.set(
        row.id,
        keywordItem(
          row.label,
          row.normalForm,
          known ?? (libraryId === null ? [] : [{ libraryId }]),
        ),
      );
    }
  }
  return items;
}

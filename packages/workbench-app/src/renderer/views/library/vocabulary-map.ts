/**
 * The vocabulary map (docs/design/mockups/vocabulary-map.html, vocabulary-map.js): keywords linked by the sources they
 * share and, with Theme links on, hung from the theme hubs that include them (ADR-0040: only a theme's own Includes
 * count, never inherited). A preferred term is always one node. Its variants never separate nodes, because every row of
 * the keyword list is one node and a row of a preferred term carries the sources of all its variants.
 */

import { msg, plural } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import { BEND, type Point, settle, spiral } from "../../ui/graph-layout.ts";
import { graphPicture, type PictureColours } from "../../ui/graph-picture.ts";
import type { KeywordListRow, ProvenanceIndex } from "./keyword-group-list.ts";
import { keywordItem, type ProjectItem, singleItem } from "./project-selection.ts";
import type { Change } from "./theme-tree.ts";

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
  /** The links between the keywords the controls allow, also the ones there was no room to draw. */
  readonly allowed: readonly MapEdge[];
  /** What was not drawn because the map would be too large. */
  readonly left?: { readonly keywords: number; readonly links: number };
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
 * How much the map draws at once. Measured with synthetic libraries of 400 and 900 references: the time of a change grows
 * with the links, about half a second with 550 of them and more than a second with 1200, and a step of the zoom goes from
 * a tenth to a quarter of a second. Beyond this nobody can read the lines either.
 */
export const MAP_LIMIT = { keywords: 300, links: 600 } as const;
export interface MapLimit {
  readonly keywords: number;
  readonly links: number;
}

/**
 * The part of a map there is room for: the keywords with the most references, then the links with the most references in
 * common. A keyword that is left without a line and without a theme is left out too.
 */
function withinLimit(
  nodes: readonly MapNode[],
  edges: readonly MapEdge[],
  themed: ReadonlySet<string>,
  limit: MapLimit,
): { nodes: readonly MapNode[]; edges: readonly MapEdge[] } {
  if (nodes.length <= limit.keywords && edges.length <= limit.links) return { nodes, edges };
  const by = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const kept = new Set(
    [...nodes]
      .sort((a, b) => b.value - a.value || by(a.id, b.id))
      .slice(0, limit.keywords)
      .map((node) => node.id),
  );
  const drawn = new Set(
    edges
      .filter((edge) => kept.has(edge.a) && kept.has(edge.b))
      .sort((a, b) => b.weight - a.weight || by(a.key, b.key))
      .slice(0, limit.links),
  );
  const linked = new Set([...drawn].flatMap((edge) => [edge.a, edge.b]));
  // The order stays the one the controls gave: the layout starts from it.
  return {
    nodes: nodes.filter(({ id }) => kept.has(id) && (linked.has(id) || themed.has(id))),
    edges: edges.filter((edge) => drawn.has(edge)),
  };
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
  limit: MapLimit = MAP_LIMIT,
): MapGraph {
  const byId = new Map(keywords.map((keyword) => [keyword.id, keyword] as const));
  const linked = new Set<string>();
  for (const edge of edges)
    if (edge.weight >= filter.min) {
      linked.add(edge.a);
      linked.add(edge.b);
    }
  for (const theme of themes) for (const id of theme.includes) linked.add(id);
  const candidates: MapNode[] = [];
  for (const keyword of keywords) {
    const group = groupOf(keyword.id);
    if (!linked.has(keyword.id) || !filter.inScope(keyword.id)) continue;
    if (filter.hidden.has(group ?? NO_THEME)) continue;
    candidates.push({
      id: keyword.id,
      label: keyword.label,
      value: byId.get(keyword.id)?.sources.size ?? 0,
      ...(group === undefined ? {} : { group }),
    });
  }
  const possible = new Set(candidates.map((node) => node.id));
  const allowed = edges.filter(
    (edge) => edge.weight >= filter.min && possible.has(edge.a) && possible.has(edge.b),
  );
  const themed = new Set(themes.flatMap((theme) => theme.includes));
  const { nodes, edges: drawn } = withinLimit(candidates, allowed, themed, limit);
  const shown = new Set(nodes.map((node) => node.id));
  const left = {
    keywords: candidates.length - nodes.length,
    links: allowed.length - drawn.length,
  };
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
    edges: drawn,
    hubs,
    links,
    allowed,
    ...(left.keywords + left.links === 0 ? {} : { left }),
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

/**
 * A deterministic force layout: nodes start on a spiral in the order of their ids and are pushed apart and pulled
 * together by their links. The same graph always gives the same picture.
 */
export function layout(graph: MapGraph, repulsion = 6800, length = 110): Map<string, Point> {
  const starts = new Map<string, Point>(graph.nodes.map((node, i) => [node.id, spiral(i)]));
  // A hub starts among the keywords it includes (or its child hubs), so each theme opens near what it includes.
  const seeded = new Map<string, Point>();
  const hubSeed = (hub: MapHub, depth = 0): Point => {
    const held = seeded.get(hub.id);
    if (held !== undefined) return held;
    const points = hub.includes.flatMap((id) => starts.get(id) ?? []);
    if (points.length === 0 && depth < 20)
      for (const child of graph.hubs)
        if (child.parentId === hub.themeId) points.push(hubSeed(child, depth + 1));
    const at =
      points.length === 0
        ? { x: 0, y: 0 }
        : {
            x: points.reduce((total, p) => total + p.x, 0) / points.length,
            y: points.reduce((total, p) => total + p.y, 0) / points.length,
          };
    seeded.set(hub.id, at);
    return at;
  };
  const hubs = graph.hubs.map((hub) => [hub.id, hubSeed(hub)] as const);
  return settle(new Map([...starts, ...hubs]), [...graph.edges, ...graph.links], {
    repulsion,
    length,
  });
}

/** The drawn side of a theme hub, in pixels: larger than a keyword's circle, with its label in an outlined pill (vocabulary-map.js HUB_SIDE). */
export const HUB_SIDE = 24;
/** The font size of a theme's label (vocabulary-map.js: 12, bold). */
export const HUB_FONT = 12;
/** The dash pattern of each theme line (vocabulary-map.js DASH): dotted for an include, dash-dot for a parent theme. */
export const DASH: Record<"includes" | "parent", readonly number[]> = {
  includes: [0.1, 5],
  parent: [9, 4, 2, 4],
};
/** A line that rests on a keyword the agent suggested. */
export const SUGGESTED: readonly number[] = [4, 3];
export const THEME_LINE_WIDTH: Record<"includes" | "parent", number> = { includes: 1.8, parent: 2 };

/**
 * The SVG of the map with its caption and denominators (km-export): written from the model's positions, so it needs no
 * engine. Colours come from the page's variables, read by the caller. It draws the layers that are visible: the
 * keywords and their co-occurrence lines, and with Theme links on the hubs (squares) and their dotted and dash-dot lines.
 */
export function exportSvg(
  graph: MapGraph,
  positions: ReadonlyMap<string, Point>,
  caption: { readonly title: string; readonly lines: readonly string[] },
  colours: PictureColours,
): string {
  return graphPicture(
    {
      nodes: [
        ...graph.nodes.map((node) => ({
          id: node.id,
          label: node.label,
          size: diameter(node.value),
          font: labelSize(node.value),
          group: node.group,
        })),
        ...graph.hubs.map((hub) => ({
          id: hub.id,
          label: hub.label,
          size: HUB_SIDE,
          font: HUB_FONT,
          square: true,
        })),
      ],
      lines: [...graph.edges, ...graph.links].map((edge) => ({
        key: edge.key,
        a: edge.a,
        b: edge.b,
        ...(edge.kind === "co"
          ? { width: edgeWidth(edge.weight), ...(edge.inferred ? { dash: SUGGESTED } : {}) }
          : { width: THEME_LINE_WIDTH[edge.kind], dash: DASH[edge.kind], strong: true }),
      })),
      positions,
      bend: BEND,
    },
    caption,
    colours,
  );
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

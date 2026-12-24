import { groupByLinks } from "@kinquiria/library/network-groups";

/** A line between two nodes of a graph, and how strongly it joins them. */
export interface Tie {
  readonly a: string;
  readonly b: string;
  readonly weight: number;
}

/**
 * Groups the notes by their connections (ADR-0030 decision 12), as the networks of the bibliometrics are grouped: the same
 * notes give the same groups. Returns the group of each node, numbered from the largest group.
 */
export function groupByTies(
  ids: readonly string[],
  ties: readonly Tie[],
  resolution = 1,
): Map<string, number> {
  const groups = groupByLinks(
    ids,
    ties.map(({ a, b, weight }) => ({ source: a, target: b, weight })),
    { resolution },
  );
  const sizes = new Map<number, number>();
  for (const group of groups.values()) sizes.set(group, (sizes.get(group) ?? 0) + 1);
  // The sort is stable: equal sizes stay in the order of the nodes.
  const ranks = new Map(
    [...sizes].sort(([, a], [, b]) => b - a).map(([group], rank) => [group, rank] as const),
  );
  return new Map([...groups].map(([id, group]) => [id, ranks.get(group) ?? 0]));
}

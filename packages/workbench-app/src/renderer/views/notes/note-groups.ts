/** A line between two nodes of a graph, and how strongly it joins them. */
export interface Tie {
  readonly a: string;
  readonly b: string;
  readonly weight: number;
}

/**
 * Groups the nodes of a graph by their connections (ADR-0030 decision 12): the Louvain method, moving each node to the
 * group it is most tied to and then joining groups, until nothing improves. Nodes are always visited in the order given,
 * so the same notes give the same groups. A higher `resolution` gives smaller groups. Returns the group of each node,
 * numbered from the largest group.
 */
export function groupByTies(
  ids: readonly string[],
  ties: readonly Tie[],
  resolution = 1,
): Map<string, number> {
  const at = new Map(ids.map((id, i) => [id, i]));
  // The nodes of this level, each with its ties; a node of a later level is a group of the one before.
  let level: Map<number, number>[] = ids.map(() => new Map());
  for (const { a, b, weight } of ties) {
    const [i, j] = [at.get(a), at.get(b)];
    if (i === undefined || j === undefined || i === j) continue;
    level[i]?.set(j, (level[i]?.get(j) ?? 0) + weight);
    level[j]?.set(i, (level[j]?.get(i) ?? 0) + weight);
  }
  let groupOf = ids.map((_, i) => i);
  const sum = (of: Map<number, number> | undefined) =>
    [...(of?.values() ?? [])].reduce((total, weight) => total + weight, 0);
  const all = level.reduce((total, of) => total + sum(of), 0);
  if (all > 0)
    for (;;) {
      const degree = level.map(sum);
      const group = level.map((_, i) => i);
      const total = [...degree];
      let moved = false;
      for (let round = 0; round < 20; round++) {
        let again = false;
        for (let i = 0; i < level.length; i++) {
          const own = group[i] ?? 0;
          const k = degree[i] ?? 0;
          total[own] = (total[own] ?? 0) - k;
          const to = new Map<number, number>([[own, 0]]);
          for (const [j, weight] of level[i] ?? [])
            if (j !== i) to.set(group[j] ?? 0, (to.get(group[j] ?? 0) ?? 0) + weight);
          const gain = (g: number) => (to.get(g) ?? 0) - (resolution * k * (total[g] ?? 0)) / all;
          let best = own;
          for (const g of to.keys()) if (gain(g) > gain(best) + 1e-9) best = g;
          total[best] = (total[best] ?? 0) + k;
          if (best !== own) {
            group[i] = best;
            again = true;
            moved = true;
          }
        }
        if (!again) break;
      }
      if (!moved) break;
      const names = new Map([...new Set(group)].map((g, i) => [g, i]));
      const next: Map<number, number>[] = [...names].map(() => new Map());
      for (let i = 0; i < level.length; i++) {
        const from = names.get(group[i] ?? 0) ?? 0;
        for (const [j, weight] of level[i] ?? []) {
          const to = names.get(group[j] ?? 0) ?? 0;
          next[from]?.set(to, (next[from]?.get(to) ?? 0) + weight);
        }
      }
      groupOf = groupOf.map((g) => names.get(group[g] ?? 0) ?? 0);
      level = next;
    }
  const sizes = new Map<number, number>();
  for (const g of groupOf) sizes.set(g, (sizes.get(g) ?? 0) + 1);
  // Map keeps the order each group was first met, and the sort is stable: equal sizes stay in the order of the nodes.
  const order = new Map(
    [...sizes].sort(([, a], [, b]) => b - a).map(([g], rank) => [g, rank] as const),
  );
  return new Map(ids.map((id, i) => [id, order.get(groupOf[i] ?? 0) ?? 0]));
}

interface Link {
  readonly source: string;
  readonly target: string;
  readonly weight: number;
}

/** How many times every item is asked for its best group; the groups settle long before, in networks that can be drawn. */
const ROUNDS = 20;

/**
 * The groups the links alone make (greedy modularity): an item moves to the group that holds more of its links than
 * chance would give, in a fixed order, so the same network always gives the same groups. Numbered from 1 in the order of
 * the items. An item with no link has a group of its own.
 */
export function groupByLinks(
  ids: readonly string[],
  links: readonly Link[],
): ReadonlyMap<string, number> {
  const groupOf = new Map(ids.map((id, index) => [id, index]));
  const near = new Map<string, [string, number][]>(ids.map((id) => [id, []]));
  const strength = new Map(ids.map((id) => [id, 0]));
  let total = 0;
  for (const { source, target, weight } of links) {
    const from = near.get(source);
    const to = near.get(target);
    if (from === undefined || to === undefined || source === target) continue;
    from.push([target, weight]);
    to.push([source, weight]);
    strength.set(source, (strength.get(source) ?? 0) + weight);
    strength.set(target, (strength.get(target) ?? 0) + weight);
    total += 2 * weight;
  }
  /** The strength each group holds, kept as items move. */
  const held = new Map(ids.map((id, index) => [index, strength.get(id) ?? 0]));
  for (let round = 0; round < ROUNDS && total > 0; round++) {
    let moved = false;
    for (const id of ids) {
      const own = groupOf.get(id) ?? 0;
      const mine = strength.get(id) ?? 0;
      held.set(own, (held.get(own) ?? 0) - mine);
      const votes = new Map([[own, 0]]);
      for (const [other, weight] of near.get(id) ?? []) {
        const group = groupOf.get(other) ?? 0;
        votes.set(group, (votes.get(group) ?? 0) + weight);
      }
      const gain = ([group, weight]: readonly [number, number]) =>
        weight - (mine * (held.get(group) ?? 0)) / total;
      const best = [...votes].sort((a, b) => gain(b) - gain(a) || a[0] - b[0])[0]?.[0] ?? own;
      groupOf.set(id, best);
      held.set(best, (held.get(best) ?? 0) + mine);
      moved ||= best !== own;
    }
    if (!moved) break;
  }
  const names = [...new Set(groupOf.values())];
  return new Map([...groupOf].map(([id, group]) => [id, names.indexOf(group) + 1]));
}

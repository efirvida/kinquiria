interface Link {
  readonly source: string;
  readonly target: string;
  readonly weight: number;
}

/** The seed of the groups a network shows, stated with them so that they can be made again. */
export const GROUP_SEED = 1;

/** How the groups are found, in the words the export and the answer carry. */
export const GROUP_METHOD = "Louvain modularity, resolution 1";

/** A gain smaller than this is rounding, and moves nothing. */
const SMALLEST_GAIN = 1e-9;
/** How often a level asks every item again; the groups settle long before. */
const ROUNDS = 50;

/** Numbers from 0 to 1 that depend on the seed alone (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(count: number, random: () => number): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  for (let last = count - 1; last > 0; last--) {
    const other = Math.floor(random() * (last + 1));
    [order[last], order[other]] = [order[other] as number, order[last] as number];
  }
  return order;
}

/** One node of a level: what it is linked to, and the strength it holds (its links, twice what is inside it). */
interface Node {
  readonly near: Map<number, number>;
  strength: number;
}

/** One level: every node moves to the neighbouring group that holds more of its links than chance would give. */
function moveNodes(
  nodes: readonly Node[],
  total: number,
  resolution: number,
  random: () => number,
): number[] {
  const groupOf = nodes.map((_, index) => index);
  const held = nodes.map((node) => node.strength);
  const order = shuffled(nodes.length, random);
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false;
    for (const index of order) {
      const node = nodes[index] as Node;
      const own = groupOf[index] as number;
      held[own] = (held[own] as number) - node.strength;
      const votes = new Map([[own, 0]]);
      for (const [other, weight] of node.near) {
        const group = groupOf[other] as number;
        votes.set(group, (votes.get(group) ?? 0) + weight);
      }
      const gain = (group: number) =>
        (votes.get(group) ?? 0) - (resolution * node.strength * (held[group] as number)) / total;
      let best = own;
      let most = gain(own);
      for (const group of [...votes.keys()].sort((a, b) => a - b)) {
        const offered = gain(group);
        if (offered > most + SMALLEST_GAIN) {
          best = group;
          most = offered;
        }
      }
      groupOf[index] = best;
      held[best] = (held[best] as number) + node.strength;
      moved ||= best !== own;
    }
    if (!moved) break;
  }
  return groupOf;
}

/** The groups of a level as the nodes of the next one. */
function gathered(nodes: readonly Node[], groupOf: readonly number[]): Node[] {
  const next: Node[] = [];
  for (const [index, node] of nodes.entries()) {
    const own = groupOf[index] as number;
    next[own] ??= { near: new Map(), strength: 0 };
    const group = next[own] as Node;
    group.strength += node.strength;
    for (const [other, weight] of node.near) {
      const to = groupOf[other] as number;
      if (to !== own) group.near.set(to, (group.near.get(to) ?? 0) + weight);
    }
  }
  return next;
}

/** Group numbers without gaps, from 0. */
function numbered(groups: readonly number[]): number[] {
  const numbers = new Map<number, number>();
  return groups.map((group) => {
    const number = numbers.get(group) ?? numbers.size;
    numbers.set(group, number);
    return number;
  });
}

/**
 * The groups the links alone make (Louvain: greedy modularity, and then the same among the groups found). The order in
 * which the items are asked is drawn from the seed, so the same network and seed always give the same groups, whatever
 * the order of the items and of the links. Numbered from 1 in the order of the items. An item with no link has a group
 * of its own. A higher `resolution` gives smaller groups.
 */
export function groupByLinks(
  ids: readonly string[],
  links: readonly Link[],
  { seed = GROUP_SEED, resolution = 1 }: { seed?: number; resolution?: number } = {},
): ReadonlyMap<string, number> {
  const sorted = [...new Set(ids)].sort();
  const at = new Map(sorted.map((id, index) => [id, index]));
  let nodes: Node[] = sorted.map(() => ({ near: new Map(), strength: 0 }));
  const ends = links
    .flatMap(({ source, target, weight }) => {
      const a = at.get(source);
      const b = at.get(target);
      return a === undefined || b === undefined || a === b || weight <= 0
        ? []
        : [{ from: Math.min(a, b), to: Math.max(a, b), weight }];
    })
    .sort((a, b) => a.from - b.from || a.to - b.to || a.weight - b.weight);
  let total = 0;
  for (const { from, to, weight } of ends) {
    for (const [one, other] of [
      [from, to],
      [to, from],
    ] as const) {
      const node = nodes[one] as Node;
      node.near.set(other, (node.near.get(other) ?? 0) + weight);
      node.strength += weight;
    }
    total += 2 * weight;
  }
  const random = randomFrom(seed);
  let groups = sorted.map((_, index) => index);
  while (total > 0) {
    const found = numbered(moveNodes(nodes, total, resolution, random));
    const count = new Set(found).size;
    if (count === nodes.length) break;
    groups = groups.map((group) => found[group] as number);
    nodes = gathered(nodes, found);
  }
  const names = new Map<number, number>();
  return new Map(
    ids.map((id) => {
      const group = groups[at.get(id) as number] as number;
      const name = names.get(group) ?? names.size + 1;
      names.set(group, name);
      return [id, name];
    }),
  );
}

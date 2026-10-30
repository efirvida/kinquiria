interface Item {
  id: string;
}
interface Link {
  source: string;
  target: string;
  weight: number;
}
/** Deterministic breadth-first layers of actual connections, not inferred communities.
 * Isolates remain inspectable/exportable but are never plotted as relationships.
 */
export function relationLayout(items: readonly Item[], links: readonly Link[]) {
  const ids = new Set(items.map((item) => item.id));
  const neighbours = new Map<string, Set<string>>();
  for (const link of links) {
    if (!ids.has(link.source) || !ids.has(link.target) || link.source === link.target) continue;
    for (const [a, b] of [
      [link.source, link.target],
      [link.target, link.source],
    ]) {
      if (!neighbours.has(a!)) neighbours.set(a!, new Set());
      neighbours.get(a!)!.add(b!);
    }
  }
  const order = (a: string, b: string) =>
    neighbours.get(b)!.size - neighbours.get(a)!.size || a.localeCompare(b);
  const unseen = new Set([...neighbours.keys()].sort(order));
  const components: string[][][] = [];
  while (unseen.size) {
    let layer = [unseen.values().next().value!];
    unseen.delete(layer[0]!);
    const layers: string[][] = [];
    while (layer.length) {
      layers.push(layer);
      const next: string[] = [];
      for (const id of layer)
        for (const neighbour of [...neighbours.get(id)!].sort(order)) {
          if (unseen.delete(neighbour)) next.push(neighbour);
        }
      layer = next.sort(order);
    }
    components.push(layers);
  }
  const positions = new Map<string, { x: number; y: number }>();
  components.forEach((layers, component) => {
    layers.forEach((layer, depth) => {
      layer.forEach((id, index) => {
        positions.set(id, {
          x: layers.length === 1 ? 300 : 55 + (depth * 490) / (layers.length - 1),
          y: 35 + ((component + (index + 0.5) / layer.length) * 260) / components.length,
        });
      });
    });
  });
  return positions;
}

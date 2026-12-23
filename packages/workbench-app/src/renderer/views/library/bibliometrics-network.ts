interface Item {
  readonly id: string;
}
interface Link {
  readonly source: string;
  readonly target: string;
  readonly weight: number;
}
interface Moving {
  x: number;
  y: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The drawing is 600 by 330; the dots stay inside a margin that leaves room for their names. */
const LEFT = 60;
const TOP = 36;
const WIDTH = 480;
const HEIGHT = 264;
const STEPS = 400;

/**
 * Where each linked dot is drawn (library-bibliometrics.js `layout`): linked dots attract, all dots push away, and the
 * start is a circle, so the same network always gives the same drawing. A dot with no link is not placed: it is in the list.
 */
export function networkLayout(
  items: readonly Item[],
  links: readonly Link[],
): ReadonlyMap<string, Point> {
  const linked = new Set(links.flatMap((link) => [link.source, link.target]));
  const ids = items
    .map((item) => item.id)
    .filter((id) => linked.has(id))
    .sort((a, b) => a.localeCompare(b));
  const at = new Map<string, Moving>(
    ids.map((id, index) => {
      const turn = index * 2.4 + 1;
      return [id, { x: 300 + 120 * Math.cos(turn), y: 165 + 80 * Math.sin(turn) }];
    }),
  );
  const points = [...at.values()];
  const strongest = Math.max(1, ...links.map((link) => link.weight));
  // The order of the links must not change the drawing: their pulls are added in one order.
  const pulls = links
    .flatMap((link) => {
      const from = at.get(link.source);
      const to = at.get(link.target);
      return from === undefined || to === undefined || from === to
        ? []
        : [{ key: [link.source, link.target].sort().join(" "), from, to, weight: link.weight }];
    })
    .sort((a, b) => a.key.localeCompare(b.key));
  for (let step = 0; step < STEPS; step++) {
    const heat = 8 * (1 - step / STEPS);
    const move = new Map(
      points.map((p): [Moving, Moving] => [p, { x: (300 - p.x) * 0.02, y: (165 - p.y) * 0.05 }]),
    );
    const push = (point: Moving, x: number, y: number) => {
      const by = move.get(point);
      if (by === undefined) return;
      by.x += x;
      by.y += y;
    };
    points.forEach((p, index) => {
      for (const q of points.slice(index + 1)) {
        const x = p.x - q.x;
        const y = p.y - q.y;
        const far = Math.max(20, x * x + y * y);
        const force = 2600 / far / Math.sqrt(far);
        push(p, x * force, y * force);
        push(q, -x * force, -y * force);
      }
    });
    for (const { from, to, weight } of pulls) {
      const force = 0.012 * (1 + weight / strongest);
      push(from, (to.x - from.x) * force, (to.y - from.y) * force);
      push(to, (from.x - to.x) * force, (from.y - to.y) * force);
    }
    for (const [point, by] of move) {
      const size = Math.max(1, Math.hypot(by.x, by.y) / heat);
      point.x += by.x / size;
      point.y += by.y / size;
    }
  }
  if (points.length > 0) {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
    const [x1, y1] = [Math.max(...xs), Math.max(...ys)];
    for (const p of points) {
      p.x = LEFT + (WIDTH * (p.x - x0)) / Math.max(1, x1 - x0);
      p.y = TOP + (HEIGHT * (p.y - y0)) / Math.max(1, y1 - y0);
    }
  }
  return at;
}

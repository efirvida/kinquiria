/** The geometry of a drawn graph (GraphView): where the nodes go, what box holds them, how a line bends. Pure. */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** A line as the layout reads it: its two ends, and how hard it pulls them together. */
export interface Pull {
  readonly a: string;
  readonly b: string;
  readonly weight: number;
}

/** The place a node starts from: a spiral in the order of the nodes, so the same graph always gives the same picture. */
export function spiral(index: number): Point {
  const angle = index * 2.399963;
  const radius = 20 + 14 * Math.sqrt(index + 1) * 2;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * 0.75 };
}

/** Pushes the nodes apart and pulls the linked ones together, from where they start. The same input gives the same picture. */
export function settle(
  starts: ReadonlyMap<string, Point>,
  pulls: readonly Pull[],
  { repulsion = 6800, length = 110 }: { repulsion?: number; length?: number } = {},
): Map<string, Point> {
  const ids = [...starts.keys()];
  const n = ids.length;
  const at = new Map<string, number>(ids.map((id, i) => [id, i]));
  const x = Float64Array.from(starts.values(), (p) => p.x);
  const y = Float64Array.from(starts.values(), (p) => p.y);
  const links = pulls.flatMap(({ a, b, weight }) => {
    const from = at.get(a);
    const to = at.get(b);
    return from === undefined || to === undefined
      ? []
      : [{ from, to, pull: 1 + Math.sqrt(weight) * 0.15 }];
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

/** The box around the nodes of a group: half of what each is drawn as, and the padding of the frame. */
export function frameOf(
  members: readonly { readonly at: Point; readonly width: number; readonly height: number }[],
  pad: number,
): Box {
  return boundsOf(
    members.flatMap(({ at, width, height }) => [
      { x: at.x - width / 2, y: at.y - height / 2 },
      { x: at.x + width / 2, y: at.y + height / 2 },
    ]),
    pad,
  );
}

/** Moves boxes that lie on each other apart, each time along the shorter way; how far each one moved, by its place. */
function apart(boxes: readonly Box[], gap: number): Point[] {
  const moved = boxes.map(() => ({ x: 0, y: 0 }));
  for (let round = 0; round < 80; round++) {
    let still = true;
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b, ma, mb] = [boxes[i], boxes[j], moved[i], moved[j]];
        if (!a || !b || !ma || !mb) continue;
        const dx = (b.x1 + b.x2) / 2 + mb.x - (a.x1 + a.x2) / 2 - ma.x;
        const dy = (b.y1 + b.y2) / 2 + mb.y - (a.y1 + a.y2) / 2 - ma.y;
        const ox = (a.x2 - a.x1 + b.x2 - b.x1) / 2 + gap - Math.abs(dx);
        const oy = (a.y2 - a.y1 + b.y2 - b.y1) / 2 + gap - Math.abs(dy);
        if (ox <= 0.5 || oy <= 0.5) continue;
        still = false;
        if (ox < oy) {
          const step = ((dx < 0 ? -1 : 1) * ox) / 2;
          ma.x -= step;
          mb.x += step;
        } else {
          const step = ((dy < 0 ? -1 : 1) * oy) / 2;
          ma.y -= step;
          mb.y += step;
        }
      }
    if (still) break;
  }
  return moved;
}

/**
 * The layout of a graph whose nodes are drawn in the frame of their group: each group is settled on its own, the frames
 * are placed by the lines between groups and never lie on each other, and the groups with no line at all are a row
 * under the others.
 */
export function settleGroups(
  nodes: readonly { readonly id: string; readonly group: number }[],
  pulls: readonly Pull[],
  {
    size,
    length,
    pad,
  }: { size: { readonly width: number; readonly height: number }; length: number; pad: number },
): Map<string, Point> {
  const groupOf = new Map(nodes.map((node) => [node.id, node.group] as const));
  const groups = [...new Set(nodes.map((node) => node.group))].sort((a, b) => a - b);
  const linked = new Set(pulls.flatMap(({ a, b }) => [groupOf.get(a), groupOf.get(b)]));
  const parts = groups.map((group) => {
    const ids = nodes.filter((node) => node.group === group).map((node) => node.id);
    const own = pulls.filter(({ a, b }) => groupOf.get(a) === group && groupOf.get(b) === group);
    const drawn = settle(new Map(ids.map((id, i) => [id, spiral(i)])), own, {
      length,
      repulsion: length * 60,
    });
    const boxes = ids.map((id) => frameOf([{ at: drawn.get(id) ?? spiral(0), ...size }], 0));
    const shift = apart(boxes, size.height / 4);
    const places = new Map(
      ids.map((id, i) => {
        const at = drawn.get(id) ?? spiral(0);
        return [id, { x: at.x + (shift[i]?.x ?? 0), y: at.y + (shift[i]?.y ?? 0) }] as const;
      }),
    );
    const box = frameOf(
      [...places.values()].map((at) => ({ at, ...size })),
      pad,
    );
    return { group, places, box };
  });
  const centre = (box: Box): Point => ({ x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 });
  const joined = parts.filter((part) => linked.has(part.group));
  const alone = parts.filter((part) => !linked.has(part.group));
  const between = pulls.flatMap(({ a, b, weight }) => {
    const [from, to] = [groupOf.get(a), groupOf.get(b)];
    return from === to ? [] : [{ a: String(from), b: String(to), weight }];
  });
  const spread = Math.max(...joined.map(({ box }) => box.x2 - box.x1), 1);
  const spots = settle(new Map(joined.map(({ group }, i) => [String(group), spiral(i)])), between, {
    length: spread * 1.2,
    repulsion: spread * 80,
  });
  const out = new Map<string, Point>();
  const put = (part: (typeof parts)[number], at: Point) => {
    const from = centre(part.box);
    for (const [id, p] of part.places)
      out.set(id, { x: p.x - from.x + at.x, y: p.y - from.y + at.y });
    return {
      x1: part.box.x1 - from.x + at.x,
      y1: part.box.y1 - from.y + at.y,
      x2: part.box.x2 - from.x + at.x,
      y2: part.box.y2 - from.y + at.y,
    };
  };
  // The name of a frame stands over it, so frames keep more than a hair between them.
  const gap = 36;
  const first = joined.map((part) => put(part, spots.get(String(part.group)) ?? { x: 0, y: 0 }));
  const shifts = apart(first, gap);
  const frames = joined.map((part, i) => {
    const at = centre(first[i] ?? part.box);
    return put(part, { x: at.x + (shifts[i]?.x ?? 0), y: at.y + (shifts[i]?.y ?? 0) });
  });
  const over = boundsOf(
    frames.flatMap(({ x1, y1, x2, y2 }) => [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ]),
  );
  const width = alone.reduce((sum, { box }) => sum + box.x2 - box.x1 + gap, -gap);
  let left = (over.x1 + over.x2) / 2 - width / 2;
  for (const part of alone) {
    const w = part.box.x2 - part.box.x1;
    const h = part.box.y2 - part.box.y1;
    put(part, { x: left + w / 2, y: frames.length === 0 ? 0 : over.y2 + gap + h / 2 });
    left += w + gap;
  }
  return out;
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

/** How much a line that is alone between its two nodes bends. */
export const BEND = 0.1;

/** The quadratic curve of a line between two placed nodes, bent the same way for the same pair. */
export function curveOf(
  a: Point,
  b: Point,
  aId: string,
  bId: string,
  bend = BEND,
): { readonly d: string } {
  const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  const off = bend * len * (aId < bId ? 1 : -1);
  const cx = (a.x + b.x) / 2 - ((b.y - a.y) / len) * off;
  const cy = (a.y + b.y) / 2 + ((b.x - a.x) / len) * off;
  return { d: `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}` };
}

/** The bend of each line when several join the same two nodes: they fan out; one alone gets `single`. */
export function fanOut(
  lines: readonly { readonly key: string; readonly a: string; readonly b: string }[],
  single: number,
): Map<string, number> {
  const pairs = new Map<string, string[]>();
  for (const { key, a, b } of lines) {
    const pair = a < b ? `${a}\n${b}` : `${b}\n${a}`;
    pairs.set(pair, [...(pairs.get(pair) ?? []), key]);
  }
  return new Map(
    [...pairs.values()].flatMap((keys) =>
      keys.map(
        (key, i) => [key, keys.length === 1 ? single : (i - (keys.length - 1) / 2) * 0.22] as const,
      ),
    ),
  );
}

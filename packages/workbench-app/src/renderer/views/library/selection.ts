/** Desktop-list selection over an ordered list of ids: plain, Ctrl/Cmd toggle, Shift range, arrow keys. */
export interface Selection {
  /** Selected ids in table order. */
  readonly selected: readonly string[];
  /** The id the detail follows: the last one picked. */
  readonly primary?: string;
  /** The end of a Shift range that stays put. */
  readonly anchor?: string;
}

export interface Modifiers {
  readonly toggle?: boolean;
  readonly range?: boolean;
}

export const EMPTY_SELECTION: Selection = { selected: [] };

const only = (id: string): Selection => ({ selected: [id], primary: id, anchor: id });

const inOrder = (order: readonly string[], ids: ReadonlySet<string>): string[] =>
  order.filter((id) => ids.has(id));

function span(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** Apply a click (or Space/Enter) on `id`. Shift wins over Ctrl, as in file managers' plain range. */
export function pick(
  selection: Selection,
  order: readonly string[],
  id: string,
  modifiers: Modifiers = {},
): Selection {
  if (!order.includes(id)) return selection;
  if (
    modifiers.range === true &&
    selection.anchor !== undefined &&
    order.includes(selection.anchor)
  ) {
    return { selected: span(order, selection.anchor, id), primary: id, anchor: selection.anchor };
  }
  if (modifiers.toggle === true) {
    const next = new Set(selection.selected);
    if (next.has(id)) {
      next.delete(id);
      const left = inOrder(order, next);
      const primary = selection.primary === id ? left[left.length - 1] : selection.primary;
      return { selected: left, ...(primary === undefined ? {} : { primary }), anchor: id };
    }
    next.add(id);
    return { selected: inOrder(order, next), primary: id, anchor: id };
  }
  return only(id);
}

/** Arrow Up/Down: move the cursor from the primary row; `extend` grows a range from the anchor. */
export function move(
  selection: Selection,
  order: readonly string[],
  delta: 1 | -1,
  extend: boolean,
): Selection {
  if (order.length === 0) return selection;
  const at = selection.primary === undefined ? -1 : order.indexOf(selection.primary);
  const target =
    order[
      Math.max(
        0,
        Math.min(order.length - 1, at < 0 ? (delta > 0 ? 0 : order.length - 1) : at + delta),
      )
    ]!;
  return pick(selection, order, target, extend ? { range: true } : {});
}

/** Drop ids that left the list; an empty result selects the first row, as the mockup's Clear selection does. */
export function reconcile(selection: Selection, order: readonly string[]): Selection {
  const present = new Set(order);
  const selected = selection.selected.filter((id) => present.has(id));
  if (selected.length === 0) return order.length === 0 ? EMPTY_SELECTION : only(order[0]!);
  if (
    selected.length === selection.selected.length &&
    selection.primary !== undefined &&
    present.has(selection.primary)
  )
    return selection;
  const primary =
    selection.primary !== undefined && present.has(selection.primary)
      ? selection.primary
      : selected[selected.length - 1]!;
  const anchor =
    selection.anchor !== undefined && present.has(selection.anchor) ? selection.anchor : primary;
  return { selected, primary, anchor };
}

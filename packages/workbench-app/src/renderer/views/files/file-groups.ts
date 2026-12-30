/**
 * The open files of Files, in one group of tabs or in two side by side (ADR-0060, amendment "Two files side by side"). Pure:
 * every function answers the next layout. The same file may be open in both; its buffer is one.
 */

import { followRename } from "./newEntry.ts";

export type GroupId = "one" | "two";
export interface Group {
  readonly id: GroupId;
  readonly tabs: readonly string[];
  readonly active: string | undefined;
}
export interface Layout {
  /** One or two; the first is at the left, or above. */
  readonly groups: readonly Group[];
  /** The group the person is in: what is opened goes there, and the panels are about its file. */
  readonly current: GroupId;
  /** Two groups one above the other. */
  readonly down: boolean;
}

export const ONE_GROUP: Layout = {
  groups: [{ id: "one", tabs: [], active: undefined }],
  current: "one",
  down: false,
};

export const groupOf = (layout: Layout, id: GroupId = layout.current): Group =>
  layout.groups.find((group) => group.id === id) ?? (layout.groups[0] as Group);
export const otherGroup = (layout: Layout, id: GroupId): Group | undefined =>
  layout.groups.find((group) => group.id !== id);
export const openIn = (layout: Layout): string[] => [
  ...new Set(layout.groups.flatMap((group) => group.tabs)),
];

const changed = (layout: Layout, id: GroupId, change: (group: Group) => Group): Layout => ({
  ...layout,
  groups: layout.groups.map((group) => (group.id === id ? change(group) : group)),
});

export const goTo = (layout: Layout, id: GroupId): Layout =>
  layout.current === id || !layout.groups.some((group) => group.id === id)
    ? layout
    : { ...layout, current: id };

/** Opens a file in the group the person is in, or shows its tab there. */
export const opened = (layout: Layout, path: string): Layout =>
  changed(layout, layout.current, ({ id, tabs }) => ({
    id,
    tabs: tabs.includes(path) ? tabs : [...tabs, path],
    active: path,
  }));

/** Opens a file in the other group, which is made when there is one group only, and goes there. */
export function aside(layout: Layout, path: string, down = layout.down): Layout {
  const from = groupOf(layout);
  if (from.active === undefined) return opened(layout, path);
  const other = otherGroup(layout, from.id);
  const id = other?.id ?? (from.id === "one" ? "two" : "one");
  const groups =
    other === undefined ? [...layout.groups, { id, tabs: [], active: undefined }] : layout.groups;
  return opened({ groups, current: id, down }, path);
}

/** Shows a file to somebody who reads something else about `near`: on the other side when one of the two is open there. */
export function besides(layout: Layout, path: string, near: string): Layout {
  const other = otherGroup(layout, layout.current);
  const there = other?.tabs.some((tab) => tab === path || tab === near);
  return opened(there && other !== undefined ? goTo(layout, other.id) : layout, path);
}

/** Closes a tab. The next one is shown, and a group with no file left goes away while there is another. */
export function closed(layout: Layout, id: GroupId, path: string): Layout {
  const left = changed(layout, id, (group) => {
    const tabs = group.tabs.filter((tab) => tab !== path);
    const at = Math.min(group.tabs.indexOf(path), tabs.length - 1);
    return { ...group, tabs, active: group.active === path ? tabs[at] : group.active };
  });
  const rest = left.groups.filter((group) => group.tabs.length > 0);
  if (rest.length === left.groups.length || left.groups.length === 1) return left;
  const only = rest[0] ?? { ...groupOf(left), tabs: [], active: undefined };
  return { ...left, groups: [only], current: only.id };
}

export const renamed = (layout: Layout, from: string, to: string): Layout => ({
  ...layout,
  groups: layout.groups.map((group) => ({
    ...group,
    ...followRename(group.tabs, group.active, from, to),
  })),
});

/** The layout with only these tabs; a group left with none goes away while there is another. */
export function onlyThese(layout: Layout, stays: (tab: string) => boolean): Layout {
  const groups = layout.groups
    .map(({ id, tabs, active }) => {
      const left = tabs.filter(stays);
      return {
        id,
        tabs: left,
        active: active !== undefined && left.includes(active) ? active : left[0],
      };
    })
    .filter(({ tabs }) => tabs.length > 0);
  const [first] = groups;
  if (first === undefined) return { ...ONE_GROUP, down: layout.down };
  return {
    ...layout,
    groups,
    current: groups.some(({ id }) => id === layout.current) ? layout.current : first.id,
  };
}

/** What storage holds, read defensively: anything but one or two groups of paths is nothing. */
export function readLayout(value: unknown): Layout | undefined {
  const { groups, current, down } = (value ?? {}) as Partial<Record<keyof Layout, unknown>>;
  if (!Array.isArray(groups) || groups.length < 1 || groups.length > 2) return undefined;
  const read = groups.flatMap((group: Partial<Group> | null) =>
    (group?.id === "one" || group?.id === "two") && Array.isArray(group.tabs)
      ? [
          {
            id: group.id,
            tabs: [...new Set(group.tabs.filter((tab) => typeof tab === "string"))],
            active: typeof group.active === "string" ? group.active : undefined,
          },
        ]
      : [],
  );
  if (read.length !== groups.length || (read.length === 2 && read[0]?.id === read[1]?.id))
    return undefined;
  const layout = {
    groups: read,
    current: current === "two" ? ("two" as const) : ("one" as const),
    down: down === true,
  };
  return onlyThese(layout, () => true);
}

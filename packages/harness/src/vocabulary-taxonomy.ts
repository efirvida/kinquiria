/**
 * A library's taxonomy: themes, the log of how they were changed, and the assignments of sources to
 * them (ADR-0011, ADR-0013 decision 9, ADR-0038).
 *
 * Themes and assignments belong to the library (the `workspace` argument is its root): they are an
 * append-only file, `<library root>/vocabulary/taxonomy.jsonl`, that a person can read and keep in version
 * control. The theme tree is only the current state, the fold of the lines that changed it: every
 * edit, move and deletion of a theme appends one line that says what it did, to which theme, who did
 * it and when, with the theme as it was and as it became. There are no version numbers. Only a person
 * edits a theme or confirms an assignment (`approvedBy` is required and recorded, not authenticated);
 * a rule or an agent may only propose assignments. The reserved routes `none`, `other` and `unclear`
 * are implicit and cannot be defined, renamed or removed.
 *
 * Files written before the log existed hold `taxonomy.version.proposed` and `.approved` lines (a full
 * snapshot of the tree per version). They are still read: the last approved snapshot is the tree
 * and the differences between approved snapshots are the log. New lines never use them.
 */
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { RESERVED_THEMES } from "@kinquiria/library";
import { workspacePath } from "./pdf.js";
import type { VocabularyConcept } from "./vocabulary.js";

export const TAXONOMY_FILE = "vocabulary/taxonomy.jsonl";
const MAX_THEMES = 500;
const MAX_DEPTH = 6;
const THEME_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const RESERVED_IDS: readonly string[] = RESERVED_THEMES.map((theme) => theme.id);

/** A refusal with a code a client can act on: the theme is reserved, missing, has children, or cannot move further. */
export class TaxonomyError extends Error {
  constructor(
    readonly code: "reserved_theme" | "theme_not_found" | "at_edge",
    message: string,
  ) {
    super(message);
  }
}

/** A theme as a person writes it. `includes` and `excludes` are concept ids or keyword normal forms. */
export interface ThemeSnapshot {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly definition: string;
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
}
export interface TaxonomyTheme extends ThemeSnapshot {
  readonly reserved: boolean;
}

export type TaxonomyChangeKind =
  | "taxonomy.theme.saved"
  | "taxonomy.theme.moved"
  | "taxonomy.theme.deleted"
  | "taxonomy.assign.added"
  | "taxonomy.assign.confirmed"
  | "taxonomy.assign.moved";
/** One line of the log, read back: what was done to a theme, by whom, when. */
export interface TaxonomyChange {
  readonly kind: TaxonomyChangeKind;
  readonly themeId: string;
  /** In words: "Created", "Renamed, Includes changed", "Moved up", "Deleted". */
  readonly what: string;
  /** The theme before the change; absent when it was created. */
  readonly before?: ThemeSnapshot;
  /** The theme after the change; absent when it was deleted. */
  readonly after?: ThemeSnapshot;
  readonly note?: string;
  /** The assignment lines (`taxonomy.assign.*`): the source a person added, confirmed or moved. */
  readonly ref?: string;
  /** A move: the theme the source left. `themeId` is the theme it joined. */
  readonly fromThemeId?: string;
  readonly by: string;
  readonly ts: string;
}

export type AssignmentOrigin = "rule" | "person" | "agent";
export type AssignmentState = "proposed" | "confirmed";
export interface Assignment {
  /** The source's qualified reference. */
  readonly ref: string;
  readonly themeId: string;
  readonly state: AssignmentState;
  readonly origin: AssignmentOrigin;
  readonly by: string;
  readonly ts: string;
}

interface Stamp {
  readonly note?: string;
  readonly ts: string;
}
type TaxonomyEvent =
  // Written before the log existed; read, never written.
  | ({
      readonly type: "taxonomy.version.proposed";
      readonly version: number;
      readonly themes: readonly ThemeSnapshot[];
      readonly proposedBy: string;
    } & Stamp)
  | ({
      readonly type: "taxonomy.version.approved";
      readonly version: number;
      readonly approvedBy: string;
    } & Stamp)
  | ({
      readonly type: "taxonomy.theme.saved";
      readonly themeId: string;
      readonly op: "created" | "edited";
      readonly before?: ThemeSnapshot;
      readonly after: ThemeSnapshot;
      readonly by: string;
    } & Stamp)
  | ({
      readonly type: "taxonomy.theme.moved";
      readonly themeId: string;
      readonly direction: "up" | "down";
      /** The sibling that took the theme's place. */
      readonly swappedWith: string;
      readonly before: ThemeSnapshot;
      readonly after: ThemeSnapshot;
      readonly by: string;
    } & Stamp)
  | ({
      readonly type: "taxonomy.theme.deleted";
      readonly themeId: string;
      readonly before?: ThemeSnapshot;
      readonly by?: string;
      /** Older lines: the person, and the version that omitted the theme (already in the log by then). */
      readonly approvedBy?: string;
      readonly version?: number;
    } & Stamp)
  | {
      readonly type: "taxonomy.assigned";
      readonly ref: string;
      readonly themeId: string;
      readonly origin: "rule" | "agent";
      readonly by: string;
      readonly ts: string;
    }
  | {
      /** `taxonomy.overridden` is the older name of `taxonomy.moved`; it is read, never written. */
      readonly type:
        | "taxonomy.confirmed"
        | "taxonomy.moved"
        | "taxonomy.overridden"
        | "taxonomy.added";
      readonly ref: string;
      readonly themeId: string;
      /** A move: the theme the person takes the source out of. */
      readonly fromThemeId?: string;
      readonly approvedBy: string;
      readonly ts: string;
    }
  | {
      /** The person took back their last `count` changes: they stop counting, for the themes and for their references. */
      readonly type: "taxonomy.undone";
      readonly count: number;
      readonly by: string;
      readonly ts: string;
    }
  | {
      readonly type: "taxonomy.run";
      readonly examined: readonly string[];
      readonly by: string;
      readonly ts: string;
    };

export interface TaxonomyState {
  /** The themes of the person in their order, then the three reserved routes; empty until the first theme is saved. */
  readonly themes: readonly TaxonomyTheme[];
  /** Every change to the themes, oldest first. */
  readonly changes: readonly TaxonomyChange[];
  readonly assignments: readonly Assignment[];
  /** What a person took out of a theme or withdrew from it; a rule or an agent does not propose it again. */
  readonly declined: readonly { readonly ref: string; readonly themeId: string }[];
  /** Sources a run has looked at, whatever it found. */
  readonly examined: readonly string[];
}

const pathOf = (workspace: string) => workspacePath(workspace, TAXONOMY_FILE);

function readEvents(workspace: string): TaxonomyEvent[] {
  const path = pathOf(workspace);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as TaxonomyEvent); // Corrupt storage must never read as empty.
}

const reservedThemes = (): TaxonomyTheme[] =>
  RESERVED_THEMES.map((theme) => ({
    id: theme.id,
    label: theme.label,
    definition: theme.definition,
    includes: [],
    excludes: [],
    reserved: true,
  }));

const keyOf = (ref: string, themeId: string) => `${ref}\u0000${themeId}`;

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** In words, what the edit changed. */
function describe(before: ThemeSnapshot | undefined, after: ThemeSnapshot): string {
  if (before === undefined) return "Created";
  const what = [
    ...(before.label !== after.label ? ["Renamed"] : []),
    ...(before.parentId !== after.parentId ? ["Moved"] : []),
    ...(before.definition !== after.definition ? ["Definition changed"] : []),
    ...(!sameList(before.includes, after.includes) ? ["Includes changed"] : []),
    ...(!sameList(before.excludes, after.excludes) ? ["Excludes changed"] : []),
  ];
  return what.length === 0 ? "Edited" : what.join(", ");
}

const snapshot = (theme: ThemeSnapshot): ThemeSnapshot => ({
  id: theme.id,
  label: theme.label,
  ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
  definition: theme.definition,
  includes: [...theme.includes],
  excludes: [...theme.excludes],
});

const withNote = (note: string | undefined) =>
  note === undefined || note.trim() === "" ? {} : { note: note.trim() };

/** What a whole-tree snapshot (an older line) changed, theme by theme, as the log would have said it. */
function changesBetween(
  before: readonly ThemeSnapshot[],
  after: readonly ThemeSnapshot[],
  by: string,
  stamp: Stamp,
): TaxonomyChange[] {
  const was = new Map(before.map((theme) => [theme.id, theme]));
  const out: TaxonomyChange[] = [];
  for (const theme of after) {
    const old = was.get(theme.id);
    const what = describe(old, theme);
    const unchanged =
      old !== undefined &&
      old.label === theme.label &&
      old.parentId === theme.parentId &&
      old.definition === theme.definition &&
      sameList(old.includes, theme.includes) &&
      sameList(old.excludes, theme.excludes);
    if (unchanged) continue;
    out.push({
      kind: "taxonomy.theme.saved",
      themeId: theme.id,
      what,
      ...(old === undefined ? {} : { before: snapshot(old) }),
      after: snapshot(theme),
      ...withNote(stamp.note),
      by,
      ts: stamp.ts,
    });
  }
  const kept = new Set(after.map((theme) => theme.id));
  for (const theme of before)
    if (!kept.has(theme.id))
      out.push({
        kind: "taxonomy.theme.deleted",
        themeId: theme.id,
        what: "Deleted",
        before: snapshot(theme),
        ...withNote(stamp.note),
        by,
        ts: stamp.ts,
      });
  return out;
}

const PERSON_CHANGES: ReadonlySet<TaxonomyEvent["type"]> = new Set([
  "taxonomy.theme.saved",
  "taxonomy.theme.moved",
  "taxonomy.theme.deleted",
  "taxonomy.confirmed",
  "taxonomy.moved",
  "taxonomy.overridden",
  "taxonomy.added",
]);

/** The lines that still count: what the person took back is left out. The file keeps every line. */
function standing(all: readonly TaxonomyEvent[]): TaxonomyEvent[] {
  const events: TaxonomyEvent[] = [];
  for (const event of all) {
    if (event.type !== "taxonomy.undone") {
      events.push(event);
      continue;
    }
    for (let left = event.count, at = events.length - 1; left > 0 && at >= 0; at--)
      if (PERSON_CHANGES.has((events[at] as TaxonomyEvent).type)) {
        events.splice(at, 1);
        left--;
      }
  }
  return events;
}

function fold(all: readonly TaxonomyEvent[]): TaxonomyState {
  const events = standing(all);
  let tree: ThemeSnapshot[] = [];
  let started = false;
  const snapshots = new Map<number, ThemeSnapshot[]>();
  const changes: TaxonomyChange[] = [];
  const assignments = new Map<string, Assignment>();
  const declined = new Map<string, { ref: string; themeId: string }>();
  const examined = new Set<string>();
  for (const event of events) {
    if (event.type === "taxonomy.version.proposed") {
      snapshots.set(event.version, event.themes.map(snapshot));
    } else if (event.type === "taxonomy.version.approved") {
      const next = snapshots.get(event.version);
      if (next === undefined) continue;
      changes.push(...changesBetween(tree, next, event.approvedBy, event));
      tree = next;
      started = true;
    } else if (event.type === "taxonomy.theme.saved") {
      started = true;
      const at = tree.findIndex((theme) => theme.id === event.themeId);
      const next = snapshot(event.after);
      tree = at < 0 ? [...tree, next] : tree.map((theme, i) => (i === at ? next : theme));
      changes.push({
        kind: event.type,
        themeId: event.themeId,
        what: describe(event.before, event.after),
        ...(event.before === undefined ? {} : { before: snapshot(event.before) }),
        after: snapshot(event.after),
        ...withNote(event.note),
        by: event.by,
        ts: event.ts,
      });
    } else if (event.type === "taxonomy.theme.moved") {
      const a = tree.findIndex((theme) => theme.id === event.themeId);
      const b = tree.findIndex((theme) => theme.id === event.swappedWith);
      if (a >= 0 && b >= 0)
        tree = tree.map((theme, i) =>
          i === a ? tree[b] : i === b ? tree[a] : theme,
        ) as ThemeSnapshot[];
      changes.push({
        kind: event.type,
        themeId: event.themeId,
        what: `Moved ${event.direction}`,
        before: snapshot(event.before),
        after: snapshot(event.after),
        ...withNote(event.note),
        by: event.by,
        ts: event.ts,
      });
    } else if (event.type === "taxonomy.theme.deleted") {
      const before = tree.find((theme) => theme.id === event.themeId);
      // The themes below it move to the top level.
      tree = tree
        .filter((theme) => theme.id !== event.themeId)
        .map((theme) => {
          if (theme.parentId !== event.themeId || event.version !== undefined) return theme;
          const { parentId: _parent, ...top } = theme;
          return top;
        });
      // Older files omitted the theme in the approved snapshot just before; the log has it already.
      if (event.version === undefined)
        changes.push({
          kind: event.type,
          themeId: event.themeId,
          what: "Deleted",
          ...((event.before ?? before) === undefined
            ? {}
            : { before: snapshot((event.before ?? before) as ThemeSnapshot) }),
          ...withNote(event.note),
          by: event.by ?? event.approvedBy ?? "",
          ts: event.ts,
        });
      // Its assignments stop counting; a theme made later under the same id starts clean.
      for (const [key, other] of assignments)
        if (other.themeId === event.themeId) assignments.delete(key);
      for (const [key, other] of declined)
        if (other.themeId === event.themeId) declined.delete(key);
    } else if (event.type === "taxonomy.undone") {
      // `standing` has applied it.
    } else if (event.type === "taxonomy.run") {
      for (const ref of event.examined) examined.add(ref);
    } else if (event.type === "taxonomy.assigned") {
      const key = keyOf(event.ref, event.themeId);
      const existing = assignments.get(key);
      // A rule or an agent never undoes a person's decision.
      if (declined.has(key) || (existing !== undefined && existing.state !== "proposed")) continue;
      assignments.set(key, {
        ref: event.ref,
        themeId: event.themeId,
        state: "proposed",
        origin: event.origin,
        by: event.by,
        ts: event.ts,
      });
    } else {
      const person: Assignment = {
        ref: event.ref,
        themeId: event.themeId,
        state: "confirmed",
        origin: "person",
        by: event.approvedBy,
        ts: event.ts,
      };
      const moved = event.type === "taxonomy.moved" || event.type === "taxonomy.overridden";
      changes.push({
        kind: moved
          ? "taxonomy.assign.moved"
          : event.type === "taxonomy.added"
            ? "taxonomy.assign.added"
            : "taxonomy.assign.confirmed",
        themeId: event.themeId,
        what: moved ? "Moved" : event.type === "taxonomy.added" ? "Added by hand" : "Confirmed",
        ref: event.ref,
        ...(moved && event.fromThemeId !== undefined && event.fromThemeId !== event.themeId
          ? { fromThemeId: event.fromThemeId }
          : {}),
        by: event.approvedBy,
        ts: event.ts,
      });
      const leave = (themeId: string) => {
        const key = keyOf(event.ref, themeId);
        assignments.delete(key);
        declined.set(key, { ref: event.ref, themeId });
      };
      // A move withdraws the proposals for the source in other themes, and leaves the theme it came from.
      if (moved)
        for (const other of [...assignments.values()])
          if (
            other.ref === event.ref &&
            other.themeId !== event.themeId &&
            other.state === "proposed"
          )
            leave(other.themeId);
      if (moved && event.fromThemeId !== undefined && event.fromThemeId !== event.themeId)
        leave(event.fromThemeId);
      declined.delete(keyOf(event.ref, event.themeId));
      assignments.set(keyOf(event.ref, event.themeId), person);
    }
  }
  return {
    themes: started
      ? [...tree.map((theme) => ({ ...theme, reserved: false })), ...reservedThemes()]
      : [],
    changes,
    assignments: [...assignments.values()],
    declined: [...declined.values()],
    examined: [...examined],
  };
}

export function readTaxonomy(workspace: string): TaxonomyState {
  return fold(readEvents(workspace));
}

/**
 * The log, newest first: of one theme when `themeId` is given, of the whole taxonomy otherwise.
 * Lines that share a moment keep the order they were written, the later one first.
 */
export function taxonomyHistory(state: TaxonomyState, themeId?: string): TaxonomyChange[] {
  return state.changes
    .filter((c) => themeId === undefined || c.themeId === themeId || c.fromThemeId === themeId)
    .reverse();
}

/** Lines of one kind by one person in one theme, each within this long of the next, read as one entry. */
export const HISTORY_GROUP_WINDOW_MS = 60_000;

export interface TaxonomyHistoryGroup {
  /** The newest line of the group; its `ts` is the group's. */
  readonly change: TaxonomyChange;
  /** The lines the group stands for, newest first; one for a theme change. */
  readonly members: readonly TaxonomyChange[];
}

/**
 * Newest-first history with consecutive assignment lines folded: same kind, same person, same
 * theme (and same origin theme for a move), each within 60 seconds of the one before it. The
 * lines themselves stay one per source; only this reading joins them.
 */
export function groupTaxonomyHistory(changes: readonly TaxonomyChange[]): TaxonomyHistoryGroup[] {
  const groups: { change: TaxonomyChange; members: TaxonomyChange[] }[] = [];
  for (const change of changes) {
    const last = groups[groups.length - 1];
    const previous = last?.members[last.members.length - 1];
    if (
      last !== undefined &&
      previous !== undefined &&
      change.kind.startsWith("taxonomy.assign.") &&
      change.kind === previous.kind &&
      change.by === previous.by &&
      change.themeId === previous.themeId &&
      change.fromThemeId === previous.fromThemeId &&
      Math.abs(Date.parse(previous.ts) - Date.parse(change.ts)) <= HISTORY_GROUP_WINDOW_MS
    )
      last.members.push(change);
    else groups.push({ change, members: [change] });
  }
  return groups;
}

async function locked<T>(workspace: string, work: () => T): Promise<T> {
  const lock = workspacePath(workspace, "vocabulary/taxonomy.lock");
  mkdirSync(join(lock, ".."), { recursive: true });
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("the taxonomy is busy; try again");
      await setTimeout(10);
    }
  }
  try {
    return work();
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

function append(workspace: string, event: TaxonomyEvent): void {
  appendFileSync(pathOf(workspace), `${JSON.stringify(event)}\n`, { mode: 0o600 });
}

function requirePerson(approvedBy: string): void {
  if (approvedBy.trim() === "")
    throw new Error("approvedBy: a taxonomy decision needs the name of the person who makes it");
}

function validateThemes(themes: readonly ThemeSnapshot[]): void {
  if (themes.length > MAX_THEMES) throw new Error(`a taxonomy has at most ${MAX_THEMES} themes`);
  const byId = new Map<string, ThemeSnapshot>();
  for (const theme of themes) {
    if (RESERVED_IDS.includes(theme.id))
      throw new Error(`reserved route ${theme.id} is implicit and cannot be defined or changed`);
    if (!THEME_ID.test(theme.id))
      throw new Error(`theme id "${theme.id}" must be a lowercase theme id`);
    if (byId.has(theme.id)) throw new Error(`duplicate theme id ${theme.id}`);
    byId.set(theme.id, theme);
    if (theme.label.trim() === "") throw new Error(`theme ${theme.id}: label is required`);
    if (theme.definition.trim() === "")
      throw new Error(`theme ${theme.id}: definition is required`);
    for (const entry of [...theme.includes, ...theme.excludes])
      if (entry.trim() === "")
        throw new Error(`theme ${theme.id}: includes and excludes hold no empty entries`);
  }
  for (const theme of themes) {
    if (theme.parentId === undefined) continue;
    if (!byId.has(theme.parentId))
      throw new Error(`theme ${theme.id} has unknown parent ${theme.parentId}`);
    let depth = 1;
    const seen = new Set([theme.id]);
    for (let at = theme.parentId; at !== undefined; at = byId.get(at)?.parentId as string) {
      if (seen.has(at)) throw new Error(`theme ${theme.id} is in a parent cycle`);
      seen.add(at);
      depth++;
    }
    if (depth > MAX_DEPTH)
      throw new Error(`theme ${theme.id} exceeds the maximum depth ${MAX_DEPTH}`);
  }
}

function clean(theme: ThemeSnapshot): ThemeSnapshot {
  return {
    id: theme.id,
    label: theme.label.trim(),
    ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
    definition: theme.definition.trim(),
    includes: theme.includes.map((entry) => entry.trim()),
    excludes: theme.excludes.map((entry) => entry.trim()),
  };
}

/** The themes of the person, in order: what the log has made so far. */
function currentTree(workspace: string): ThemeSnapshot[] {
  return readTaxonomy(workspace)
    .themes.filter((theme) => !theme.reserved)
    .map(snapshot);
}

/** The themes the taxonomy has now, the three reserved routes included; empty before the first theme is saved. */
export function currentThemes(workspace: string): readonly TaxonomyTheme[] {
  return readTaxonomy(workspace).themes;
}

/** A person creates or edits one theme; the change is one line of the log. */
export async function saveTheme(
  workspace: string,
  input: { theme: ThemeSnapshot; note?: string; approvedBy: string; ts: string },
): Promise<{ created: boolean }> {
  requirePerson(input.approvedBy);
  return await locked(workspace, () => {
    const base = currentTree(workspace);
    const after = clean(input.theme);
    const before = base.find((theme) => theme.id === after.id);
    const created = before === undefined;
    validateThemes(
      created ? [...base, after] : base.map((theme) => (theme.id === after.id ? after : theme)),
    );
    append(workspace, {
      type: "taxonomy.theme.saved",
      themeId: after.id,
      op: created ? "created" : "edited",
      ...(before === undefined ? {} : { before }),
      after,
      ...withNote(input.note),
      by: input.approvedBy,
      ts: input.ts,
    });
    return { created };
  });
}

const siblingsOf = (themes: readonly ThemeSnapshot[], parentId: string | undefined) =>
  themes.filter((theme) => theme.parentId === parentId);

function requireEditable(tree: readonly ThemeSnapshot[], themeId: string): ThemeSnapshot {
  if (RESERVED_IDS.includes(themeId))
    throw new TaxonomyError(
      "reserved_theme",
      `reserved route ${themeId} is implicit and cannot be moved or deleted`,
    );
  const found = tree.find((theme) => theme.id === themeId);
  if (found === undefined)
    throw new TaxonomyError("theme_not_found", `theme ${themeId} does not exist`);
  return found;
}

/**
 * A person moves a theme one place up or down among its siblings (the themes with the same parent):
 * the two swap places, and the swap is one line of the log. The order of the tree is the order of
 * its themes.
 */
export async function moveTheme(
  workspace: string,
  input: { themeId: string; direction: "up" | "down"; approvedBy: string; ts: string },
): Promise<void> {
  requirePerson(input.approvedBy);
  await locked(workspace, () => {
    const tree = currentTree(workspace);
    const theme = requireEditable(tree, input.themeId);
    const siblings = siblingsOf(tree, theme.parentId);
    const at = siblings.findIndex((s) => s.id === theme.id);
    const other = siblings[at + (input.direction === "up" ? -1 : 1)];
    if (other === undefined)
      throw new TaxonomyError(
        "at_edge",
        `theme ${theme.id} is already the ${input.direction === "up" ? "first" : "last"} of its siblings`,
      );
    append(workspace, {
      type: "taxonomy.theme.moved",
      themeId: theme.id,
      direction: input.direction,
      swappedWith: other.id,
      before: theme,
      after: theme,
      by: input.approvedBy,
      ts: input.ts,
    });
  });
}

export interface DeleteThemeCounts {
  /** Confirmed assignments that stop counting: those sources are "not classified" there unless they sit under another theme. */
  readonly confirmed: number;
  /** Proposed assignments that are withdrawn. */
  readonly proposed: number;
  /** Themes below it, which move to the top level. */
  readonly children: number;
}

function deletionCounts(
  workspace: string,
  themeId: string,
): DeleteThemeCounts & { theme: ThemeSnapshot } {
  const tree = currentTree(workspace);
  const theme = requireEditable(tree, themeId);
  const own = readTaxonomy(workspace).assignments.filter((a) => a.themeId === themeId);
  return {
    theme,
    confirmed: own.filter((a) => a.state === "confirmed").length,
    proposed: own.filter((a) => a.state === "proposed").length,
    children: tree.filter((t) => t.parentId === theme.id).length,
  };
}

/** What deleting the theme would do, without doing it. Refuses the same themes the deletion refuses. */
export function previewDeleteTheme(
  workspace: string,
  input: { themeId: string },
): DeleteThemeCounts {
  const { theme: _theme, ...counts } = deletionCounts(workspace, input.themeId);
  return counts;
}

/**
 * A person deletes a theme. Its confirmed assignments no longer count (the sources are "not
 * classified") and its proposals are withdrawn; the themes below it move to the top level; the log
 * keeps the theme as it was.
 */
export async function deleteTheme(
  workspace: string,
  input: { themeId: string; approvedBy: string; ts: string },
): Promise<DeleteThemeCounts> {
  requirePerson(input.approvedBy);
  return await locked(workspace, () => {
    const { theme, ...counts } = deletionCounts(workspace, input.themeId);
    append(workspace, {
      type: "taxonomy.theme.deleted",
      themeId: input.themeId,
      before: theme,
      by: input.approvedBy,
      ts: input.ts,
    });
    return counts;
  });
}

/**
 * A person takes back their last `count` changes to the taxonomy, whatever they were: a theme saved, moved or deleted, a
 * reference confirmed, moved or added. One more line; nothing is erased.
 */
export async function undoTaxonomyChanges(
  workspace: string,
  input: { count: number; by: string; ts: string },
): Promise<void> {
  requirePerson(input.by);
  await locked(workspace, () => {
    const held = standing(readEvents(workspace)).filter((e) => PERSON_CHANGES.has(e.type)).length;
    if (input.count < 1 || input.count > held) throw new Error("there is no such change to undo");
    append(workspace, { type: "taxonomy.undone", ...input });
  });
}

export interface ProposedAssignment {
  readonly ref: string;
  readonly themeId: string;
  readonly origin: "rule" | "agent";
}

/** A rule or an agent proposes assignments. A person's decision is never undone, and a proposal already made is not repeated. */
export async function recordAssignments(
  workspace: string,
  input: { assignments: readonly ProposedAssignment[]; by: string; ts: string },
): Promise<{ recorded: number }> {
  if (input.by.trim() === "") throw new Error("by: an assignment names who or what made it");
  return await locked(workspace, () => {
    const state = readTaxonomy(workspace);
    const known = new Set(
      [...state.assignments, ...state.declined].map((a) => keyOf(a.ref, a.themeId)),
    );
    let recorded = 0;
    for (const proposal of input.assignments) {
      if (!state.themes.some((theme) => theme.id === proposal.themeId))
        throw new Error(`theme ${proposal.themeId} does not exist`);
      if (known.has(keyOf(proposal.ref, proposal.themeId))) continue;
      append(workspace, {
        type: "taxonomy.assigned",
        ...proposal,
        by: input.by,
        ts: input.ts,
      });
      recorded++;
    }
    return { recorded };
  });
}

/** Note which sources a run looked at, so "not classified" and "not run" can be told apart. */
export async function recordTaxonomyRun(
  workspace: string,
  input: { examined: readonly string[]; by: string; ts: string },
): Promise<void> {
  await locked(workspace, () => append(workspace, { type: "taxonomy.run", ...input }));
}

function requireThemes(state: TaxonomyState, ...themeIds: (string | undefined)[]): void {
  if (state.themes.length === 0) throw new Error("there is no taxonomy yet");
  for (const id of themeIds)
    if (id !== undefined && !state.themes.some((theme) => theme.id === id))
      throw new Error(`theme ${id} does not exist`);
}

async function decide(
  workspace: string,
  type: "taxonomy.confirmed" | "taxonomy.moved",
  input: { ref: string; themeId: string; fromThemeId?: string; approvedBy: string; ts: string },
): Promise<void> {
  requirePerson(input.approvedBy);
  return await locked(workspace, () => {
    requireThemes(readTaxonomy(workspace), input.themeId, input.fromThemeId);
    append(workspace, { type, ...input });
  });
}

/**
 * A person adds a source to a theme by hand: a confirmed assignment of origin `person`, logged with
 * who and when. A source the theme already has confirmed is left alone and `added` is false.
 */
export async function addAssignment(
  workspace: string,
  input: { ref: string; themeId: string; approvedBy: string; ts: string },
): Promise<{ added: boolean }> {
  requirePerson(input.approvedBy);
  return await locked(workspace, () => {
    const state = readTaxonomy(workspace);
    requireThemes(state, input.themeId);
    const has = state.assignments.find((a) => a.ref === input.ref && a.themeId === input.themeId);
    if (has?.state === "confirmed") return { added: false };
    append(workspace, { type: "taxonomy.added", ...input });
    return { added: true };
  });
}

/** A person confirms the source under the theme. */
export const confirmAssignment = (
  workspace: string,
  input: { ref: string; themeId: string; approvedBy: string; ts: string },
) => decide(workspace, "taxonomy.confirmed", input);

/**
 * A person moves the source into this theme: it is confirmed there, and the rule's or agent's
 * proposals for other themes are withdrawn (they are not proposed again). With `fromThemeId` the
 * source also leaves that theme, whatever it was there; the line records who, when and where from.
 * Without it the source may sit under several themes.
 */
export const overrideAssignment = (
  workspace: string,
  input: { ref: string; themeId: string; fromThemeId?: string; approvedBy: string; ts: string },
) => decide(workspace, "taxonomy.moved", input);

export interface TaxonomySummary {
  readonly sources: number;
  readonly perTheme: Readonly<Record<string, { confirmed: number; proposed: number }>>;
  /** Sources with a confirmed assignment to at least one theme. */
  readonly confirmedInTheme: number;
  readonly confirmedInMoreThanOneTheme: number;
  /** Confirmed assignments to themes; a source under two themes counts twice. */
  readonly confirmedAssignments: number;
  /** Sources confirmed only to a reserved route. */
  readonly confirmedToReserved: number;
  /** Sources with a proposal and nothing confirmed. */
  readonly proposedOnly: number;
  /** Looked at by a run, and no theme found. */
  readonly notClassified: number;
  readonly notRun: number;
}

/**
 * Counts for the sources `refs`. Each source falls into exactly one of: confirmed to a theme,
 * confirmed to a reserved route only, proposed only, not classified, not run;
 * a source may sit under several themes, so the rows of `perTheme` add up to more than the sources.
 */
export function summarise(state: TaxonomyState, refs: readonly string[]): TaxonomySummary {
  const inList = new Set(refs);
  const examined = new Set(state.examined);
  const perTheme: Record<string, { confirmed: number; proposed: number }> = {};
  for (const theme of state.themes) perTheme[theme.id] = { confirmed: 0, proposed: 0 };
  const bySource = new Map<string, Assignment[]>();
  for (const a of state.assignments) {
    if (!inList.has(a.ref)) continue;
    bySource.set(a.ref, [...(bySource.get(a.ref) ?? []), a]);
    const row = perTheme[a.themeId];
    if (row !== undefined) row[a.state === "confirmed" ? "confirmed" : "proposed"]++;
  }
  const out = {
    confirmedInTheme: 0,
    confirmedInMoreThanOneTheme: 0,
    confirmedAssignments: 0,
    confirmedToReserved: 0,
    proposedOnly: 0,
    notClassified: 0,
    notRun: 0,
  };
  for (const ref of inList) {
    const own = bySource.get(ref) ?? [];
    const confirmed = own.filter((a) => a.state === "confirmed");
    const inThemes = confirmed.filter((a) => !RESERVED_IDS.includes(a.themeId));
    out.confirmedAssignments += inThemes.length;
    if (inThemes.length > 0) out.confirmedInTheme++;
    if (inThemes.length > 1) out.confirmedInMoreThanOneTheme++;
    if (inThemes.length > 0) continue;
    if (confirmed.length > 0) out.confirmedToReserved++;
    else if (own.some((a) => a.state === "proposed")) out.proposedOnly++;
    else if (examined.has(ref)) out.notClassified++;
    else out.notRun++;
  }
  return { sources: inList.size, perTheme, ...out };
}

export interface AssignerSource {
  readonly ref: string;
  /** The source's keywords as normal forms. */
  readonly forms: readonly string[];
}

/**
 * Deterministic and offline: a source is proposed for a theme when one of its keyword normal forms,
 * or a concept that binds one of them, is in the theme's includes and nothing in its excludes
 * matches. An include or exclude is a concept id or a normal form (a normal form stands for its
 * whole concept). The reserved routes are never proposed here, and nothing is ever confirmed.
 */
export function assignFromConcepts(
  sources: readonly AssignerSource[],
  tree: { readonly themes: readonly ThemeSnapshot[] },
  concepts: readonly Pick<VocabularyConcept, "id" | "forms">[],
): ProposedAssignment[] {
  const expand = (token: string): ReadonlySet<string> => {
    const concept =
      concepts.find((c) => c.id === token) ?? concepts.find((c) => c.forms.includes(token));
    return new Set(concept === undefined ? [token] : concept.forms);
  };
  const themes = tree.themes
    .filter((theme) => !RESERVED_IDS.includes(theme.id) && theme.includes.length > 0)
    .map((theme) => ({
      id: theme.id,
      includes: theme.includes.map(expand),
      excludes: theme.excludes.map(expand),
    }));
  const out: ProposedAssignment[] = [];
  for (const source of sources) {
    const forms = new Set(source.forms);
    const hits = (sets: readonly ReadonlySet<string>[]) =>
      sets.some((set) => [...set].some((form) => forms.has(form)));
    for (const theme of themes)
      if (hits(theme.includes) && !hits(theme.excludes))
        out.push({ ref: source.ref, themeId: theme.id, origin: "rule" });
  }
  return out;
}

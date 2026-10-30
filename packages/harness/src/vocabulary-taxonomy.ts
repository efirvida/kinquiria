/**
 * The project's taxonomy: versioned themes and the assignments of sources to them (ADR-0011,
 * ADR-0013 decision 9, ADR-0030 decision 10).
 *
 * Themes, versions and assignments are judgements, so they are not stored in a library: they are an
 * append-only project file, `vocabulary/taxonomy.jsonl`, that a person can read and keep in version
 * control. A version is a full snapshot of the theme tree; editing a theme writes a new version and
 * never touches an old one. Only a person approves a version or confirms an assignment (`approvedBy`
 * is required and recorded, not authenticated); a rule or an agent may only propose. When a version
 * is approved, assignments made under older versions are `unstable` (they need reassessment) until a
 * person confirms them again under the current one. The reserved routes `none`, `other` and
 * `unclear` are implicit in every version and cannot be defined, renamed or removed.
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

/** A theme as a person writes it. `includes` and `excludes` are concept ids or keyword normal forms. */
export interface ThemeSnapshot {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly definition: string;
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
}
export interface VersionTheme extends ThemeSnapshot {
  readonly reserved: boolean;
}
export interface TaxonomyVersion {
  readonly version: number;
  /** The themes of the person, then the three reserved routes. */
  readonly themes: readonly VersionTheme[];
  readonly proposedBy: string;
  readonly proposedTs: string;
  readonly status: "pending" | "approved";
  readonly approvedBy?: string;
  readonly approvedTs?: string;
  readonly note?: string;
}

export type AssignmentOrigin = "rule" | "person" | "agent";
export type AssignmentState = "proposed" | "confirmed" | "overridden";
export interface Assignment {
  /** The source's qualified reference. */
  readonly ref: string;
  readonly themeId: string;
  readonly state: AssignmentState;
  readonly origin: AssignmentOrigin;
  /** The version it was made or last confirmed under. */
  readonly version: number;
  readonly by: string;
  readonly ts: string;
}
/** What the assignment counts as now: `unstable` is a proposal or confirmation made under an older version. */
export type EffectiveState = AssignmentState | "unstable";

type TaxonomyEvent =
  | {
      readonly type: "taxonomy.version.proposed";
      readonly version: number;
      readonly themes: readonly ThemeSnapshot[];
      readonly proposedBy: string;
      readonly note?: string;
      readonly ts: string;
    }
  | {
      readonly type: "taxonomy.version.approved";
      readonly version: number;
      readonly approvedBy: string;
      readonly note?: string;
      readonly ts: string;
    }
  | {
      readonly type: "taxonomy.assigned";
      readonly ref: string;
      readonly themeId: string;
      readonly origin: "rule" | "agent";
      readonly version: number;
      readonly by: string;
      readonly ts: string;
    }
  | {
      readonly type: "taxonomy.confirmed" | "taxonomy.overridden";
      readonly ref: string;
      readonly themeId: string;
      /** An override that is a move: the theme the person takes the source out of. */
      readonly fromThemeId?: string;
      readonly version: number;
      readonly approvedBy: string;
      readonly ts: string;
    }
  | {
      readonly type: "taxonomy.run";
      readonly examined: readonly string[];
      readonly version: number;
      readonly by: string;
      readonly ts: string;
    };

export interface TaxonomyState {
  readonly versions: readonly TaxonomyVersion[];
  /** The highest approved version. */
  readonly current?: number;
  readonly assignments: readonly Assignment[];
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

const reservedThemes = (): VersionTheme[] =>
  RESERVED_THEMES.map((theme) => ({
    id: theme.id,
    label: theme.label,
    definition: theme.definition,
    includes: [],
    excludes: [],
    reserved: true,
  }));

const keyOf = (ref: string, themeId: string) => `${ref}\u0000${themeId}`;

function fold(events: readonly TaxonomyEvent[]): TaxonomyState {
  const versions = new Map<number, TaxonomyVersion>();
  const assignments = new Map<string, Assignment>();
  const examined = new Set<string>();
  let current: number | undefined;
  for (const event of events) {
    if (event.type === "taxonomy.version.proposed") {
      versions.set(event.version, {
        version: event.version,
        themes: [
          ...event.themes.map((theme) => ({ ...theme, reserved: false })),
          ...reservedThemes(),
        ],
        proposedBy: event.proposedBy,
        proposedTs: event.ts,
        status: "pending",
        ...(event.note === undefined ? {} : { note: event.note }),
      });
    } else if (event.type === "taxonomy.version.approved") {
      const target = versions.get(event.version);
      if (target === undefined) continue;
      versions.set(event.version, {
        ...target,
        status: "approved",
        approvedBy: event.approvedBy,
        approvedTs: event.ts,
        ...(event.note === undefined ? {} : { note: event.note }),
      });
      current = Math.max(current ?? 0, event.version);
    } else if (event.type === "taxonomy.run") {
      for (const ref of event.examined) examined.add(ref);
    } else if (event.type === "taxonomy.assigned") {
      const key = keyOf(event.ref, event.themeId);
      const existing = assignments.get(key);
      // A rule or an agent never undoes a person's decision.
      if (existing !== undefined && existing.state !== "proposed") continue;
      assignments.set(key, {
        ref: event.ref,
        themeId: event.themeId,
        state: "proposed",
        origin: event.origin,
        version: event.version,
        by: event.by,
        ts: event.ts,
      });
    } else {
      const person: Assignment = {
        ref: event.ref,
        themeId: event.themeId,
        state: "confirmed",
        origin: "person",
        version: event.version,
        by: event.approvedBy,
        ts: event.ts,
      };
      if (event.type === "taxonomy.overridden")
        for (const [key, other] of assignments)
          if (
            other.ref === event.ref &&
            other.themeId !== event.themeId &&
            other.state === "proposed"
          )
            assignments.set(key, {
              ...other,
              state: "overridden",
              by: event.approvedBy,
              ts: event.ts,
            });
      // A move retracts the person's confirmation (or the pending proposal) in the theme it leaves.
      if (event.type === "taxonomy.overridden" && event.fromThemeId !== undefined) {
        const key = keyOf(event.ref, event.fromThemeId);
        const left = assignments.get(key);
        if (left !== undefined && event.fromThemeId !== event.themeId)
          assignments.set(key, {
            ...left,
            state: "overridden",
            by: event.approvedBy,
            ts: event.ts,
          });
      }
      assignments.set(keyOf(event.ref, event.themeId), person);
    }
  }
  return {
    versions: [...versions.values()].sort((a, b) => a.version - b.version),
    ...(current === undefined ? {} : { current }),
    assignments: [...assignments.values()],
    examined: [...examined],
  };
}

export function readTaxonomy(workspace: string): TaxonomyState {
  return fold(readEvents(workspace));
}

/** The highest approved version. */
export function currentVersion(workspace: string): TaxonomyVersion | undefined {
  const state = readTaxonomy(workspace);
  return state.versions.find((version) => version.version === state.current);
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
      throw new Error(
        `reserved route ${theme.id} is in every version and cannot be defined or changed`,
      );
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

const nextVersion = (events: readonly TaxonomyEvent[]) =>
  events.reduce(
    (top, e) => (e.type === "taxonomy.version.proposed" ? Math.max(top, e.version) : top),
    0,
  ) + 1;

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

function writeProposal(
  workspace: string,
  input: { themes: readonly ThemeSnapshot[]; proposedBy: string; note?: string; ts: string },
): number {
  if (input.proposedBy.trim() === "")
    throw new Error("proposedBy: a version names who or what made it");
  const themes = input.themes.map(clean);
  validateThemes(themes);
  const version = nextVersion(readEvents(workspace));
  append(workspace, {
    type: "taxonomy.version.proposed",
    version,
    themes,
    proposedBy: input.proposedBy,
    ...(input.note === undefined || input.note.trim() === "" ? {} : { note: input.note.trim() }),
    ts: input.ts,
  });
  return version;
}

function writeApproval(
  workspace: string,
  input: { version: number; approvedBy: string; note?: string; ts: string },
): void {
  requirePerson(input.approvedBy);
  const found = readTaxonomy(workspace).versions.find((v) => v.version === input.version);
  if (found === undefined) throw new Error(`version ${input.version} does not exist`);
  if (found.status === "approved") throw new Error(`version ${input.version} is already approved`);
  append(workspace, {
    type: "taxonomy.version.approved",
    version: input.version,
    approvedBy: input.approvedBy,
    ...(input.note === undefined || input.note.trim() === "" ? {} : { note: input.note.trim() }),
    ts: input.ts,
  });
}

/** Anyone may propose a version (the whole theme tree); it waits for a person. */
export async function proposeVersion(
  workspace: string,
  input: { themes: readonly ThemeSnapshot[]; proposedBy: string; note?: string; ts: string },
): Promise<{ version: number }> {
  return await locked(workspace, () => ({ version: writeProposal(workspace, input) }));
}

/** A person approves a proposed version; it becomes the current one when it is the highest. */
export async function approveVersion(
  workspace: string,
  input: { version: number; approvedBy: string; note?: string; ts: string },
): Promise<void> {
  await locked(workspace, () => writeApproval(workspace, input));
}

/** A person creates or edits one theme: the current version's tree with that theme changed, as a new approved version. */
export async function saveTheme(
  workspace: string,
  input: { theme: ThemeSnapshot; note?: string; approvedBy: string; ts: string },
): Promise<{ version: number; created: boolean }> {
  requirePerson(input.approvedBy);
  return await locked(workspace, () => {
    const state = readTaxonomy(workspace);
    const base = (state.versions.find((v) => v.version === state.current)?.themes ?? []).filter(
      (theme) => !theme.reserved,
    );
    const created = !base.some((theme) => theme.id === input.theme.id);
    const themes = created
      ? [...base, input.theme]
      : base.map((theme) => (theme.id === input.theme.id ? input.theme : theme));
    const version = writeProposal(workspace, {
      themes,
      proposedBy: input.approvedBy,
      ...(input.note === undefined ? {} : { note: input.note }),
      ts: input.ts,
    });
    writeApproval(workspace, {
      version,
      approvedBy: input.approvedBy,
      ts: input.ts,
    });
    return { version, created };
  });
}

export interface ProposedAssignment {
  readonly ref: string;
  readonly themeId: string;
  readonly origin: "rule" | "agent";
}

/** A rule or an agent proposes assignments. A person's decision is never undone, and a proposal already made under this version is not repeated. */
export async function recordAssignments(
  workspace: string,
  input: { assignments: readonly ProposedAssignment[]; version: number; by: string; ts: string },
): Promise<{ recorded: number }> {
  if (input.by.trim() === "") throw new Error("by: an assignment names who or what made it");
  return await locked(workspace, () => {
    const state = readTaxonomy(workspace);
    const version = state.versions.find((v) => v.version === input.version);
    if (version === undefined) throw new Error(`version ${input.version} does not exist`);
    const known = new Map(state.assignments.map((a) => [keyOf(a.ref, a.themeId), a]));
    let recorded = 0;
    for (const proposal of input.assignments) {
      if (!version.themes.some((theme) => theme.id === proposal.themeId))
        throw new Error(`theme ${proposal.themeId} does not exist in version ${input.version}`);
      const existing = known.get(keyOf(proposal.ref, proposal.themeId));
      if (
        existing !== undefined &&
        (existing.state !== "proposed" || existing.version === input.version)
      )
        continue;
      append(workspace, {
        type: "taxonomy.assigned",
        ...proposal,
        version: input.version,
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
  input: { examined: readonly string[]; version: number; by: string; ts: string },
): Promise<void> {
  await locked(workspace, () => append(workspace, { type: "taxonomy.run", ...input }));
}

async function decide(
  workspace: string,
  type: "taxonomy.confirmed" | "taxonomy.overridden",
  input: { ref: string; themeId: string; fromThemeId?: string; approvedBy: string; ts: string },
): Promise<void> {
  requirePerson(input.approvedBy);
  return await locked(workspace, () => {
    const state = readTaxonomy(workspace);
    const version = state.versions.find((v) => v.version === state.current);
    if (version === undefined) throw new Error("there is no approved taxonomy version yet");
    if (!version.themes.some((theme) => theme.id === input.themeId))
      throw new Error(`theme ${input.themeId} does not exist in version ${version.version}`);
    if (input.fromThemeId !== undefined && !version.themes.some((t) => t.id === input.fromThemeId))
      throw new Error(`theme ${input.fromThemeId} does not exist in version ${version.version}`);
    append(workspace, { type, ...input, version: version.version });
  });
}

/** A person confirms the source under the theme, pinning it to the current version. */
export const confirmAssignment = (
  workspace: string,
  input: { ref: string; themeId: string; approvedBy: string; ts: string },
) => decide(workspace, "taxonomy.confirmed", input);

/**
 * A person puts the source under this theme and sets aside the rule's or agent's proposals for other
 * themes. With `fromThemeId` it is a move: the person's confirmation (or the pending proposal) in that
 * theme is retracted by the same event. Without it the source may sit under several themes.
 */
export const overrideAssignment = (
  workspace: string,
  input: { ref: string; themeId: string; fromThemeId?: string; approvedBy: string; ts: string },
) => decide(workspace, "taxonomy.overridden", input);

export interface VersionDiff {
  readonly from: number;
  readonly to: number;
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly renamed: readonly { id: string; from: string; to: string }[];
  readonly moved: readonly { id: string; from: string | undefined; to: string | undefined }[];
  /** Definition, includes or excludes changed. */
  readonly changed: readonly string[];
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export function diffVersions(state: TaxonomyState, from: number, to: number): VersionDiff {
  const themesOf = (n: number) =>
    (state.versions.find((v) => v.version === n)?.themes ?? []).filter((t) => !t.reserved);
  const before = new Map(themesOf(from).map((t) => [t.id, t]));
  const after = new Map(themesOf(to).map((t) => [t.id, t]));
  const renamed: { id: string; from: string; to: string }[] = [];
  const moved: { id: string; from: string | undefined; to: string | undefined }[] = [];
  const changed: string[] = [];
  for (const [id, now] of after) {
    const was = before.get(id);
    if (was === undefined) continue;
    if (was.label !== now.label) renamed.push({ id, from: was.label, to: now.label });
    if (was.parentId !== now.parentId) moved.push({ id, from: was.parentId, to: now.parentId });
    if (
      was.definition !== now.definition ||
      !sameList(was.includes, now.includes) ||
      !sameList(was.excludes, now.excludes)
    )
      changed.push(id);
  }
  return {
    from,
    to,
    added: [...after.keys()].filter((id) => !before.has(id)),
    removed: [...before.keys()].filter((id) => !after.has(id)),
    renamed,
    moved,
    changed,
  };
}

export interface ThemeHistoryEntry {
  readonly version: number;
  readonly ts: string;
  readonly what: string;
  readonly approvedBy: string;
  readonly note?: string;
}

/** What each approved version did to one theme, newest first. Versions that left it as it was are not listed. */
export function themeHistory(state: TaxonomyState, themeId: string): ThemeHistoryEntry[] {
  const entries: ThemeHistoryEntry[] = [];
  let previous: VersionTheme | undefined;
  for (const version of state.versions.filter((v) => v.status === "approved")) {
    const now = version.themes.find((theme) => theme.id === themeId);
    if (now === undefined) {
      previous = undefined;
      continue;
    }
    const what =
      previous === undefined
        ? ["Created"]
        : [
            ...(previous.label !== now.label ? ["Renamed"] : []),
            ...(previous.parentId !== now.parentId ? ["Moved"] : []),
            ...(previous.definition !== now.definition ? ["Definition changed"] : []),
            ...(!sameList(previous.includes, now.includes) ? ["Includes changed"] : []),
            ...(!sameList(previous.excludes, now.excludes) ? ["Excludes changed"] : []),
          ];
    previous = now;
    if (what.length === 0) continue;
    entries.push({
      version: version.version,
      ts: version.approvedTs ?? version.proposedTs,
      what: what.join(", "),
      approvedBy: version.approvedBy ?? "",
      ...(version.note === undefined ? {} : { note: version.note }),
    });
  }
  return entries.reverse();
}

/** The assignments as they count at version `at`: those made under an older version are `unstable`. Later ones do not exist yet. */
export function effectiveAssignments(
  state: TaxonomyState,
  at: number | undefined = state.current,
): (Assignment & { effective: EffectiveState })[] {
  if (at === undefined) return [];
  return state.assignments
    .filter((a) => a.version <= at)
    .map((a) => ({
      ...a,
      effective: a.state !== "overridden" && a.version < at ? ("unstable" as const) : a.state,
    }));
}

export interface TaxonomySummary {
  readonly version?: number;
  readonly sources: number;
  readonly perTheme: Readonly<
    Record<string, { confirmed: number; proposed: number; unstable: number }>
  >;
  readonly reassessment: { total: number; byVersion: { version: number; count: number }[] };
  /** Sources with a confirmed assignment to at least one theme. */
  readonly confirmedInTheme: number;
  readonly confirmedInMoreThanOneTheme: number;
  /** Confirmed assignments to themes; a source under two themes counts twice. */
  readonly confirmedAssignments: number;
  /** Sources confirmed only to a reserved route. */
  readonly confirmedToReserved: number;
  /** Sources with a proposal and nothing confirmed. */
  readonly proposedOnly: number;
  /** Sources whose only assignments date from an older version. */
  readonly unstableOnly: number;
  /** Looked at by a run, and no theme found. */
  readonly notClassified: number;
  readonly notRun: number;
}

/**
 * Counts for the sources `refs`. Each source falls into exactly one of: confirmed to a theme,
 * confirmed to a reserved route only, proposed only, unstable only, not classified, not run;
 * a source may sit under several themes, so the rows of `perTheme` add up to more than the sources.
 */
export function summarise(
  state: TaxonomyState,
  refs: readonly string[],
  at: number | undefined = state.current,
): TaxonomySummary {
  const version = state.versions.find((v) => v.version === at);
  const inList = new Set(refs);
  const examined = new Set(state.examined);
  const perTheme: Record<string, { confirmed: number; proposed: number; unstable: number }> = {};
  for (const theme of version?.themes ?? [])
    perTheme[theme.id] = { confirmed: 0, proposed: 0, unstable: 0 };
  const byVersion = new Map<number, number>();
  const bySource = new Map<string, (Assignment & { effective: EffectiveState })[]>();
  for (const a of effectiveAssignments(state, at)) {
    if (!inList.has(a.ref) || a.effective === "overridden") continue;
    bySource.set(a.ref, [...(bySource.get(a.ref) ?? []), a]);
    const row = perTheme[a.themeId];
    if (row !== undefined)
      row[
        a.effective === "confirmed"
          ? "confirmed"
          : a.effective === "proposed"
            ? "proposed"
            : "unstable"
      ]++;
    if (a.effective === "unstable") byVersion.set(a.version, (byVersion.get(a.version) ?? 0) + 1);
  }
  const out = {
    confirmedInTheme: 0,
    confirmedInMoreThanOneTheme: 0,
    confirmedAssignments: 0,
    confirmedToReserved: 0,
    proposedOnly: 0,
    unstableOnly: 0,
    notClassified: 0,
    notRun: 0,
  };
  for (const ref of inList) {
    const own = bySource.get(ref) ?? [];
    const confirmed = own.filter((a) => a.effective === "confirmed");
    const inThemes = confirmed.filter((a) => !RESERVED_IDS.includes(a.themeId));
    out.confirmedAssignments += inThemes.length;
    if (inThemes.length > 0) out.confirmedInTheme++;
    if (inThemes.length > 1) out.confirmedInMoreThanOneTheme++;
    if (inThemes.length > 0) continue;
    if (confirmed.length > 0) out.confirmedToReserved++;
    else if (own.some((a) => a.effective === "proposed")) out.proposedOnly++;
    else if (own.length > 0) out.unstableOnly++;
    else if (examined.has(ref)) out.notClassified++;
    else out.notRun++;
  }
  const reassessment = {
    total: [...byVersion.values()].reduce((sum, n) => sum + n, 0),
    byVersion: [...byVersion.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([v, count]) => ({ version: v, count })),
  };
  return {
    ...(version === undefined ? {} : { version: version.version }),
    sources: inList.size,
    perTheme,
    reassessment,
    ...out,
  };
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
  version: { readonly themes: readonly ThemeSnapshot[] },
  concepts: readonly Pick<VocabularyConcept, "id" | "forms">[],
): ProposedAssignment[] {
  const expand = (token: string): ReadonlySet<string> => {
    const concept =
      concepts.find((c) => c.id === token) ?? concepts.find((c) => c.forms.includes(token));
    return new Set(concept === undefined ? [token] : concept.forms);
  };
  const themes = version.themes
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

import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { EditorDraft } from "./taxonomy-editor";

export type TaxonomyView = Methods["taxonomy.get"]["result"];
export type ThemeView = TaxonomyView["themes"][number];
/** One line of the taxonomy's log, newest first (`taxonomy.get` `history`). */
export type Change = TaxonomyView["history"][number];
/** One keyword or preferred term of a theme's Includes or Excludes, resolved by the server. */
export type IncludeForm = ThemeView["includeForms"][number];
/** A theme the agent proposed (`taxonomy.themes.list`). */
export type ThemeProposalView = Methods["taxonomy.themes.list"]["result"]["proposals"][number];
export type Mode = "all" | "confirmed";

export interface TreeRow {
  readonly theme: ThemeView;
  readonly depth: number;
  /** Has children: drawn as a folder with a twisty. */
  readonly parent: boolean;
}

/** A tree row with whether a folded theme above it hides it. */
export interface TreeRowState extends TreeRow {
  readonly hidden: boolean;
}

/** The themes of the person depth first, a parent before its children; the reserved routes are kept apart. */
export function treeRows(themes: readonly ThemeView[]): { rows: TreeRow[]; reserved: ThemeView[] } {
  const own = themes.filter((theme) => !theme.reserved);
  const rows: TreeRow[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    for (const theme of own.filter((t) => t.parentId === parentId)) {
      rows.push({ theme, depth, parent: own.some((t) => t.parentId === theme.id) });
      walk(theme.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return { rows, reserved: themes.filter((theme) => theme.reserved) };
}

/** Folding a theme hides every row below it, and only those; a row under a folded theme stays folded with it. */
export function foldRows(rows: readonly TreeRow[], folded: ReadonlySet<string>): TreeRowState[] {
  let under: number | undefined;
  return rows.map((row) => {
    if (under !== undefined && row.depth <= under) under = undefined;
    const hidden = under !== undefined;
    if (!hidden && folded.has(row.theme.id)) under = row.depth;
    return { ...row, hidden };
  });
}

/** From the top parent down to the theme; empty when the theme is not there. */
export function pathOf(themes: readonly ThemeView[], id: string): ThemeView[] {
  const path: ThemeView[] = [];
  for (let at = themes.find((t) => t.id === id); at !== undefined && path.length < 10; ) {
    path.unshift(at);
    const parentId = at.parentId;
    at = parentId === undefined ? undefined : themes.find((t) => t.id === parentId);
  }
  return path;
}

/** A theme with no source counted in any state. */
export const isEmptyTheme = (theme: ThemeView): boolean =>
  theme.counts.confirmed === 0 && theme.counts.proposed === 0;

/**
 * The entries of one side (Includes or Excludes) as the server resolved them, in the theme's own order. An entry the
 * server did not resolve is a keyword with no source counted yet.
 */
export function formsOf(theme: ThemeView, side: "includes" | "excludes"): IncludeForm[] {
  const resolved = side === "includes" ? theme.includeForms : theme.excludeForms;
  const raw = side === "includes" ? theme.includes : theme.excludes;
  return raw.map(
    (entry) =>
      resolved.find((form) => form.entry === entry) ?? {
        entry,
        kind: "keyword",
        label: entry,
        sources: 0,
      },
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const modeText = (mode: Mode) =>
  mode === "confirmed"
    ? "Mode: confirmed only. Only assignments a person confirmed are counted; model proposals are left out."
    : "Mode: all. Person-confirmed and model-proposed assignments are both shown, in separate columns.";

/** Every denominator, and the reason theme rows add up to more than the sources. */
export function notesLines(summary: TaxonomyView["summary"]): [string, string, string] {
  return [
    `${summary.sources} sources · ${summary.confirmedInTheme} confirmed in at least one theme · ${summary.confirmedInMoreThanOneTheme} under two themes`,
    `Also ${summary.confirmedToReserved} confirmed to a reserved route · ${summary.proposedOnly} proposed, not yet confirmed · ${summary.notClassified} not classified · ${summary.notRun} not run.`,
    `A source can sit under more than one theme, so theme rows add up to more than the sources: ${summary.confirmedAssignments} confirmed assignments for ${summary.confirmedInTheme} sources.`,
  ];
}

/** The recorded approver without its kind prefix. */
export const nameOfPerson = (by: string) =>
  by.startsWith("human:") ? by.slice("human:".length) : by;
export const dayOf = (ts: string) => ts.slice(0, 10);

/** A line of the per-theme History: its day, and what changed with who. */
export function historyLine(entry: Pick<Change, "ts" | "what" | "by">) {
  return {
    time: dayOf(entry.ts),
    text: `${entry.what} · ${nameOfPerson(entry.by)}`,
  };
}

/** A keyword's label where the taxonomy knows it, else the entry itself. */
function labelOfEntry(themes: readonly ThemeView[], entry: string): string {
  for (const theme of themes)
    for (const form of [...theme.includeForms, ...theme.excludeForms])
      if (form.entry === entry) return form.label;
  return entry;
}

export interface LogPart {
  readonly kind: "text" | "b" | "em" | "ins" | "del";
  readonly text: string;
}

export interface LogLine {
  readonly key: string;
  readonly tone: "added" | "changed" | "removed" | "assigned";
  readonly mark: string;
  readonly markLabel: string;
  readonly parts: readonly LogPart[];
}

const text = (value: string): LogPart => ({ kind: "text", text: value });
const bold = (value: string): LogPart => ({ kind: "b", text: value });
const added = (value: string): LogPart => ({ kind: "ins", text: value });
const removed = (value: string): LogPart => ({ kind: "del", text: value });

/** What a list gained and lost, in words: "includes +a+, no longer -b-". */
function listChange(
  name: string,
  before: readonly string[],
  after: readonly string[],
  themes: readonly ThemeView[],
): LogPart[] {
  const gained = after
    .filter((entry) => !before.includes(entry))
    .map((entry) => labelOfEntry(themes, entry));
  const lost = before
    .filter((entry) => !after.includes(entry))
    .map((entry) => labelOfEntry(themes, entry));
  const parts: LogPart[] = [];
  if (gained.length > 0) parts.push(text(`${name} `), added(gained.join(", ")));
  if (lost.length > 0) {
    parts.push(
      text(gained.length > 0 ? ", no longer " : `${name} no longer `),
      removed(lost.join(", ")),
    );
  }
  return parts;
}

/**
 * One line of the taxonomy's log. The mark and its name are the tone's; the parts are the words, with what was added
 * and removed marked, and the person and the day at the end.
 */
export function logLine(change: Change, at: number, themes: readonly ThemeView[]): LogLine {
  const who = [text(` · ${nameOfPerson(change.by)} · ${dayOf(change.ts)}`)];
  const key = `${change.kind}|${change.themeId}|${change.ts}|${at}`;
  if (change.kind.startsWith("taxonomy.assign."))
    return {
      key,
      tone: "assigned",
      mark: "•",
      markLabel: "Assigned",
      parts: [text(change.what), ...who],
    };
  if (change.kind === "taxonomy.theme.deleted") {
    const label = change.before?.label ?? change.after?.label ?? themeLabel(themes, change.themeId);
    return {
      key,
      tone: "removed",
      mark: "−",
      markLabel: "Removed",
      parts: [bold(label), text(" removed"), ...who],
    };
  }
  if (change.kind === "taxonomy.theme.moved") {
    const label = change.after?.label ?? change.before?.label ?? themeLabel(themes, change.themeId);
    return {
      key,
      tone: "changed",
      mark: "~",
      markLabel: "Moved",
      parts: [text(label), text(` · ${change.what.toLowerCase()}`), ...who],
    };
  }
  const before = change.before;
  const after = change.after;
  if (before === undefined && after !== undefined) {
    const parts: LogPart[] = [bold(after.label), text(" added")];
    if (after.parentId !== undefined)
      parts.push(text(" under "), bold(themeLabel(themes, after.parentId)));
    if (after.includes.length > 0)
      parts.push(
        text(" · includes "),
        text(after.includes.map((entry) => labelOfEntry(themes, entry)).join(", ")),
      );
    return { key, tone: "added", mark: "+", markLabel: "Added", parts: [...parts, ...who] };
  }
  if (before !== undefined && after !== undefined) {
    const parts: LogPart[] = [];
    if (before.label !== after.label)
      parts.push(bold(after.label), text(" renamed from "), removed(before.label));
    else parts.push(bold(after.label));
    const details = [
      listChange("includes", before.includes, after.includes, themes),
      listChange("excludes", before.excludes, after.excludes, themes),
    ].filter((segment) => segment.length > 0);
    for (const segment of details) parts.push(text(" · "), ...segment);
    if (details.length === 0 && before.label === after.label) parts.push(text(` · ${change.what}`));
    return { key, tone: "changed", mark: "~", markLabel: "Changed", parts: [...parts, ...who] };
  }
  return {
    key,
    tone: "changed",
    mark: "~",
    markLabel: "Changed",
    parts: [text(change.what), ...who],
  };
}

function themeLabel(themes: readonly ThemeView[], id: string): string {
  return themes.find((theme) => theme.id === id)?.label ?? id;
}

/** The log's count line: "4 changes · newest first". */
export const logMeta = (count: number): string =>
  `${plural(count, "change", "changes")} · newest first`;

export interface Consequence {
  readonly icon: "user" | "sparkle" | "info";
  readonly text: string;
  /** The bold words that end the sentence. */
  readonly strong?: string;
}

/** What deleting a theme does to its assignments, in words; nothing when it has none. */
export function consequences(counts: {
  readonly confirmed: number;
  readonly proposed: number;
}): Consequence[] {
  const lines: Consequence[] = [];
  if (counts.confirmed > 0)
    lines.push({
      icon: "user",
      text: `${plural(counts.confirmed, "confirmed assignment", "confirmed assignments")} ${counts.confirmed === 1 ? "becomes " : "become "}`,
      strong: "Not classified",
    });
  if (counts.proposed > 0)
    lines.push({
      icon: "sparkle",
      text: `${plural(counts.proposed, "proposed assignment", "proposed assignments")} ${counts.proposed === 1 ? "is" : "are"} withdrawn`,
    });
  return lines.length > 0
    ? lines
    : [{ icon: "info", text: "No source is assigned here; nothing else changes" }];
}

export function statusItems(
  view: TaxonomyView,
): { icon: "list-tree"; text: string; title: string }[] {
  const themes = view.themes.filter((theme) => !theme.reserved).length;
  const last = view.history[0]?.ts;
  return [
    {
      icon: "list-tree",
      text: `Taxonomy · ${plural(themes, "theme", "themes")}`,
      title: last === undefined ? "No change has been made yet" : `Last changed ${dayOf(last)}`,
    },
  ];
}

/** The line of a proposed theme's parent: "top level", "under Loading › Spectra". */
export function parentPhrase(proposal: ThemeProposalView, themes: readonly ThemeView[]): string {
  if (proposal.parentThemeId === undefined) return "top level";
  const path = pathOf(themes, proposal.parentThemeId);
  return path.length === 0
    ? "under a theme that no longer exists"
    : `under ${path.map((t) => t.label).join(" › ")}`;
}

/** Only a pending proposal waits; accepted and rejected ones stay in the history. */
export const pendingThemes = (proposals: readonly ThemeProposalView[]): ThemeProposalView[] =>
  proposals.filter((proposal) => proposal.state === "pending");

export const proposedOn = (proposal: ThemeProposalView): string => `proposed ${dayOf(proposal.ts)}`;

export const checkedAgainst = (proposal: ThemeProposalView): string => {
  const n = proposal.evidence.length;
  return `checked against: ${n} ${n === 1 ? "source" : "sources"}`;
};

/** A source named as the mockups name it: "Okonkwo 2019 · abstract". */
export const citationLine = (author: string, field: string): string => `${author} · ${field}`;

/** The note under a proposal's editor: nothing is created until a person saves. */
export const PROPOSAL_NOTE =
  "Proposed by the agent. Nothing is created until you save; saving records you and the date.";

/**
 * A proposal's keywords as the editor picks them: a keyword that is a variant of a preferred term is the term (its
 * concept id), once; a form nothing knows stays as it is.
 */
export function pickerEntries(
  forms: readonly string[],
  groups: readonly {
    readonly normalForm: string;
    readonly forms?: readonly string[];
    readonly concept?: { readonly id: string };
  }[],
): string[] {
  const entries = forms.map((form) => {
    const group = groups.find((g) => g.normalForm === form || (g.forms ?? []).includes(form));
    return group?.concept?.id ?? form;
  });
  return [...new Set(entries)];
}

/** The theme editor's draft from an agent's proposal. */
export function proposalDraft(
  proposal: ThemeProposalView,
  groups: Parameters<typeof pickerEntries>[1],
): EditorDraft {
  return {
    label: proposal.name,
    parentId: proposal.parentThemeId,
    definition: proposal.definition,
    includes: pickerEntries(proposal.includes, groups),
    excludes: pickerEntries(proposal.excludes ?? [], groups),
  };
}

export type AskOutcome =
  | { readonly state: "started"; readonly taskId: string }
  | { readonly state: "unavailable"; readonly reason: string }
  | { readonly state: "failed"; readonly reason: string };

export type AskNote =
  | { readonly kind: "waiting"; readonly count: number }
  | { readonly kind: "text"; readonly text: string };

export interface AskState {
  readonly modelMissing: boolean;
  readonly running: boolean;
  /** Proposals that wait for a person. */
  readonly waiting: number;
  /** Why the library cannot take a proposal, when it is read-only. */
  readonly readOnly?: string;
}

const ASK_LABEL = "Ask the agent to propose themes";
const CONNECT = "Connect a model in Settings › Models.";

/** The Ask button: what it says, whether it can be pressed, and the note under it. */
export function askButton(state: AskState): {
  label: string;
  busy: boolean;
  disabled: boolean;
  title: string | undefined;
  note: AskNote | undefined;
} {
  if (state.running)
    return {
      label: "Reading the library…",
      busy: true,
      disabled: true,
      title: undefined,
      note: { kind: "text", text: "The agent reads the keywords and a sample of the sources." },
    };
  if (state.readOnly !== undefined)
    return {
      label: ASK_LABEL,
      busy: false,
      disabled: true,
      title: state.readOnly,
      note: undefined,
    };
  if (state.modelMissing)
    return {
      label: ASK_LABEL,
      busy: false,
      disabled: true,
      title: "The agent needs a model.",
      note: { kind: "text", text: CONNECT },
    };
  return {
    label: ASK_LABEL,
    busy: false,
    disabled: false,
    title: undefined,
    note: state.waiting > 0 ? { kind: "waiting", count: state.waiting } : undefined,
  };
}

const codeOf = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

/** The server's message without its code prefix ("agent_unavailable: ..."). */
const wordsOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/^[a-z_]+: /, "");

/** Asks the agent for theme proposals; the outcome says what to show, in words. */
export async function askThemes(
  ask: (params: { readonly libraryId?: string }) => Promise<{ readonly taskId: string }>,
  libraryId: string | undefined,
): Promise<AskOutcome> {
  try {
    const started = await ask(libraryId === undefined ? {} : { libraryId });
    return { state: "started", taskId: started.taskId };
  } catch (error) {
    if (codeOf(error) === "agent_unavailable")
      return { state: "unavailable", reason: `${wordsOf(error).replace(/\.?$/, ".")} ${CONNECT}` };
    return { state: "failed", reason: wordsOf(error) };
  }
}

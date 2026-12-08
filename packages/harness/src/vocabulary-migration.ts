/**
 * Moving a project's own vocabulary into its libraries (ADR-0038 decision 6).
 *
 * Before ADR-0038 a project kept its preferred terms, proposals, taxonomy and written keywords in
 * `<project>/vocabulary/*.jsonl` and `<project>/keywords/assertions.jsonl`. A library now owns them.
 * This reads the project's files and appends each record to the library it belongs to. The caller
 * says which libraries are on the path, which are read-only and which normal forms are keywords of
 * each; nothing is ever written to a read-only library, what would need one is reported.
 *
 * Who and when of every original record is kept: concepts carry the creator, the time and the
 * original events (`migratedFrom`), proposal and taxonomy lines are copied with their own fields.
 * Each library records what it took in `vocabulary/migrations.jsonl`, so a second run finds it again
 * and changes nothing. The project's files are never touched by a run; `cleanupProjectVocabulary`
 * archives them, and only when the plan shows nothing left to migrate or report.
 */

import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { layoutPath, layoutRelative, VOCABULARY_ARCHIVE_PREFIX } from "@kinquiria/core";
import { workspacePath } from "./pdf.js";
import { readProject } from "./project.js";
import { listConcepts } from "./vocabulary.js";

export interface VocabularyMigrationLibrary {
  readonly id: string;
  readonly root: string;
  readonly readOnly: boolean;
  /** The normal forms that are keywords of this library. */
  readonly forms: ReadonlySet<string>;
}

type Kind = "concept" | "proposal" | "assertion" | "taxonomy";
export interface VocabularyMigrationCounts {
  readonly library: string;
  readonly concepts: number;
  readonly proposals: number;
  readonly assertions: number;
  readonly taxonomy: boolean;
}
export interface VocabularyMigrationSplit {
  readonly kind: Kind;
  /** The project's id of the record. */
  readonly id: string;
  /** What the record is called: the preferred label, the keyword form, or "taxonomy". */
  readonly label: string;
  readonly parts: readonly {
    readonly library: string;
    /** The id the part has in its library. */
    readonly id: string;
    readonly forms?: readonly string[];
    readonly refs?: readonly string[];
  }[];
}
export interface VocabularyMigrationIssue {
  readonly kind: Kind;
  readonly id: string;
  /** What the record is called: the preferred label, the keyword form, or "taxonomy". */
  readonly label: string;
  readonly library?: string;
  readonly reason: string;
}
export interface VocabularyMigrationReport {
  /** What moves (plan) or moved (run), per library. */
  readonly libraries: readonly VocabularyMigrationCounts[];
  readonly splits: readonly VocabularyMigrationSplit[];
  /** Records a library already holds something different for: not merged. */
  readonly conflicts: readonly VocabularyMigrationIssue[];
  /** Records or forms that stay in the project, and why. */
  readonly skipped: readonly VocabularyMigrationIssue[];
  /** Records a former run already moved. */
  readonly alreadyMigrated: number;
  /** References of the taxonomy's themes to project concept ids that changed on the way. */
  readonly themeReferences: readonly VocabularyMigrationThemeReference[];
}

/** What happened to a theme's reference to a project concept id. */
export interface VocabularyMigrationThemeReference {
  readonly kind: "theme-reference";
  readonly theme: string;
  readonly side: "includes" | "excludes";
  /** The project concept id the theme named. */
  readonly id: string;
  /** `rewritten`: it names the concept's part in the destination library; `replaced`: the keyword forms of a part that went to another library, kept where the destination has them; `dropped`: nothing in the destination can carry it. */
  readonly action: "rewritten" | "replaced" | "dropped";
  /** The ids or forms it was rewritten or replaced by; empty when dropped. */
  readonly to: readonly string[];
}

export class VocabularyMigrationIncomplete extends Error {}

const FILES = {
  concepts: "vocabulary/concepts.jsonl",
  proposals: "vocabulary/proposals.jsonl",
  taxonomy: "vocabulary/taxonomy.jsonl",
  assertions: "vocabulary/assertions.jsonl",
  ledger: "vocabulary/migrations.jsonl",
} as const;
const PROJECT_FILES = {
  concepts: layoutRelative("vocabulary", "concepts.jsonl"),
  proposals: layoutRelative("vocabulary", "proposals.jsonl"),
  taxonomy: layoutRelative("vocabulary", "taxonomy.jsonl"),
  assertions: "keywords/assertions.jsonl",
} as const;

type Row = Record<string, unknown>;
const readRows = (root: string, file: string): Row[] => {
  const path = join(root, file);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Row); // Corrupt storage must never read as empty.
};

const projectIdOf = (project: string) => readProject(project)?.project.id ?? basename(project);

interface Planned {
  readonly library: VocabularyMigrationLibrary;
  readonly kind: Kind;
  /** The project's id (taxonomy: "taxonomy"). */
  readonly from: string;
  /** The id the record has in its library, when it has one. */
  readonly target?: string;
  readonly rows: Row[];
}

/** Where forms go: the first writable library holding all of them, else each form to its first writable holder. */
function route(libraries: readonly VocabularyMigrationLibrary[], forms: readonly string[]) {
  const writable = libraries.filter((l) => !l.readOnly);
  const unknown = forms.filter((f) => !libraries.some((l) => l.forms.has(f)));
  const blocked = forms.filter(
    (f) => libraries.some((l) => l.forms.has(f)) && !writable.some((l) => l.forms.has(f)),
  );
  const known = forms.filter((f) => !unknown.includes(f) && !blocked.includes(f));
  const parts = new Map<string, { library: VocabularyMigrationLibrary; forms: string[] }>();
  const whole = writable.find((l) => known.every((f) => l.forms.has(f)));
  for (const form of known) {
    const home = whole ?? (writable.find((l) => l.forms.has(form)) as VocabularyMigrationLibrary);
    const part = parts.get(home.id) ?? { library: home, forms: [] };
    part.forms.push(form);
    parts.set(home.id, part);
  }
  const order = (part: { library: VocabularyMigrationLibrary }) => libraries.indexOf(part.library);
  return { parts: [...parts.values()].sort((a, b) => order(a) - order(b)), unknown, blocked };
}

/**
 * A theme names concepts by their project id. The destination library holds its own part of a concept
 * under the id it got there; a part in another library cannot be referenced (ADR-0038 decision 2), so
 * its keyword forms stand in where the destination has them, and otherwise the reference goes.
 */
function rewriteReferences(
  rows: readonly Row[],
  destination: VocabularyMigrationLibrary,
  concepts: ReadonlyMap<string, { forms: readonly string[]; route: ReturnType<typeof route> }>,
  target: ReadonlyMap<string, string>,
): { rows: Row[]; references: VocabularyMigrationThemeReference[] } {
  const references: VocabularyMigrationThemeReference[] = [];
  /** `report` is false for a theme as it was before a change: it is rewritten the same way, and told once, by the theme as it became. */
  const rewriteTheme = (theme: Row, report: boolean): Row => {
    const copy: Row = { ...theme };
    for (const side of ["includes", "excludes"] as const) {
      const next: string[] = [];
      for (const entry of (theme[side] as string[] | undefined) ?? []) {
        const concept = concepts.get(entry);
        if (concept === undefined) {
          next.push(entry);
          continue;
        }
        const mine = target.get(`${destination.id}\u0000${entry}`);
        const split = concept.route.parts.length > 1;
        const base = {
          kind: "theme-reference" as const,
          theme: String(theme.id),
          side,
          id: entry,
        };
        if (mine !== undefined) {
          next.push(mine);
          if (report && (mine !== entry || split))
            references.push({ ...base, action: "rewritten", to: [mine] });
          continue;
        }
        const forms = concept.forms.filter((form) => destination.forms.has(form));
        next.push(...forms);
        if (report)
          references.push({
            ...base,
            action: forms.length > 0 ? "replaced" : "dropped",
            to: forms,
          });
      }
      copy[side] = [...new Set(next)];
    }
    return copy;
  };
  const out = rows.map((row) => {
    // Lines written with versions hold the whole tree; the change lines hold the theme before and after.
    if (row.type === "taxonomy.version.proposed")
      return { ...row, themes: (row.themes as Row[]).map((theme) => rewriteTheme(theme, true)) };
    const changed: Row = { ...row };
    for (const [key, report] of [
      ["before", false],
      ["after", true],
    ] as const)
      if (typeof row[key] === "object" && row[key] !== null)
        changed[key] = rewriteTheme(row[key] as Row, report);
    return changed;
  });
  return { rows: out, references };
}

function planAll(project: string, libraries: readonly VocabularyMigrationLibrary[]) {
  const projectId = projectIdOf(project);
  const done = new Set<string>();
  const doneTarget = new Map<string, string>();
  const used = new Map<string, Set<string>>();
  const taxonomyIn = new Map<string, boolean>();
  for (const library of libraries) {
    for (const row of readRows(library.root, FILES.ledger))
      if (row.project === projectId) {
        const key = `${library.id}\u0000${String(row.kind)}\u0000${String(row.key)}`;
        done.add(key);
        if (typeof row.target === "string") doneTarget.set(key, row.target);
      }
    const ids = new Set<string>();
    for (const [file, key] of [
      [FILES.concepts, "conceptId"],
      [FILES.proposals, "proposalId"],
      [FILES.assertions, "id"],
    ] as const)
      for (const row of readRows(library.root, file)) ids.add(String(row[key]));
    used.set(library.id, ids);
    taxonomyIn.set(library.id, readRows(library.root, FILES.taxonomy).length > 0);
  }
  const isDone = (library: string, kind: Kind, key: string) =>
    done.has(`${library}\u0000${kind}\u0000${key}`);
  const take = (library: string, wanted: string, prefix: string): string => {
    const taken = used.get(library) as Set<string>;
    let id = wanted;
    if (taken.has(id)) {
      const highest = [...taken]
        .filter((x) => x.startsWith(prefix))
        .reduce((top, x) => Math.max(top, Number(x.slice(prefix.length)) || 0), 0);
      id = `${prefix}${String(highest + 1).padStart(4, "0")}`;
    }
    taken.add(id);
    return id;
  };

  const planned: Planned[] = [];
  const splits: VocabularyMigrationSplit[] = [];
  const conflicts: VocabularyMigrationIssue[] = [];
  const skipped: VocabularyMigrationIssue[] = [];
  const themeReferences: VocabularyMigrationThemeReference[] = [];
  let already = 0;
  const leftovers = (kind: Kind, id: string, label: string, r: ReturnType<typeof route>) => {
    for (const form of r.unknown)
      skipped.push({
        kind,
        id,
        label,
        reason: `"${form}" is a keyword of no library on the path`,
      });
    for (const form of r.blocked) {
      const holders = libraries.filter((l) => l.forms.has(form)).map((l) => l.id);
      skipped.push({
        kind,
        id,
        label,
        reason: `"${form}" is only a keyword of read-only ${holders.length === 1 ? "library" : "libraries"} ${holders.join(", ")}`,
      });
    }
  };

  // Preferred terms: id in a library is the project's when free there, else the library's next one.
  const conceptTarget = new Map<string, string>(); // `${library}\0${projectId}` -> id there
  const conceptRoutes = new Map<
    string,
    { forms: readonly string[]; route: ReturnType<typeof route> }
  >();
  // The library API takes a root with `vocabulary/` in it: for the project that root is its application folder.
  for (const concept of listConcepts(layoutPath(project, "applicationFolder"))) {
    const r = route(libraries, concept.forms);
    conceptRoutes.set(concept.id, { forms: concept.forms, route: r });
    leftovers("concept", concept.id, concept.preferredLabel, r);
    const partsReport: { library: string; id: string; forms: string[] }[] = [];
    for (const part of r.parts) {
      if (isDone(part.library.id, "concept", concept.id)) {
        const there = doneTarget.get(`${part.library.id}\u0000concept\u0000${concept.id}`);
        if (there !== undefined) conceptTarget.set(`${part.library.id}\u0000${concept.id}`, there);
        already++;
        continue;
      }
      if (part.forms.length < 2) {
        skipped.push({
          kind: "concept",
          id: concept.id,
          label: concept.preferredLabel,
          library: part.library.id,
          reason: `only "${part.forms[0]}" is a keyword of ${part.library.id}: a preferred term binds at least two forms`,
        });
        continue;
      }
      const id = take(part.library.id, concept.id, "C-");
      conceptTarget.set(`${part.library.id}\u0000${concept.id}`, id);
      partsReport.push({ library: part.library.id, id, forms: part.forms });
      planned.push({
        library: part.library,
        kind: "concept",
        from: concept.id,
        target: id,
        rows: [
          {
            type: "concept.bound",
            conceptId: id,
            preferredLabel: concept.preferredLabel,
            forms: part.forms,
            approvedBy: concept.createdBy,
            ts: concept.createdTs,
            migratedFrom: { project: projectId, conceptId: concept.id, events: concept.history },
          },
        ],
      });
    }
    if (r.parts.length > 1)
      splits.push({
        kind: "concept",
        id: concept.id,
        label: concept.preferredLabel,
        parts: partsReport,
      });
  }

  // Proposals and their decisions follow the forms they concern.
  const events = new Map<string, Row[]>();
  for (const row of readRows(project, PROJECT_FILES.proposals)) {
    const id = String(row.proposalId);
    events.set(id, [...(events.get(id) ?? []), row]);
  }
  for (const [proposalId, rows] of events) {
    const proposed = rows.find((row) => row.type === "proposal.proposed");
    if (proposed === undefined) continue;
    const forms = proposed.forms as string[];
    const label =
      typeof proposed.preferredLabel === "string" ? proposed.preferredLabel : forms.join(", ");
    const r = route(libraries, forms);
    leftovers("proposal", proposalId, label, r);
    const partsReport: { library: string; id: string; forms: string[] }[] = [];
    for (const part of r.parts) {
      if (isDone(part.library.id, "proposal", proposalId)) {
        already++;
        continue;
      }
      if (part.forms.length < 2) {
        skipped.push({
          kind: "proposal",
          id: proposalId,
          label,
          library: part.library.id,
          reason: `only "${part.forms[0]}" is a keyword of ${part.library.id}: a proposal needs at least two forms`,
        });
        continue;
      }
      const id = take(part.library.id, proposalId, "P-");
      partsReport.push({ library: part.library.id, id, forms: part.forms });
      const keep = forms.map((form) => part.forms.includes(form));
      const pick = (value: unknown) =>
        Array.isArray(value) ? value.filter((_, index) => keep[index]) : value;
      planned.push({
        library: part.library,
        kind: "proposal",
        from: proposalId,
        target: id,
        rows: rows.map((row) => {
          const copy: Row = { ...row, proposalId: id };
          if (row.type === "proposal.proposed") {
            copy.forms = part.forms;
            if (row.labels !== undefined) copy.labels = pick(row.labels);
            if (row.sourceCounts !== undefined) copy.sourceCounts = pick(row.sourceCounts);
          } else if (row.type === "proposal.accepted" && typeof row.conceptId === "string") {
            const mapped = conceptTarget.get(`${part.library.id}\u0000${row.conceptId}`);
            if (mapped !== undefined) copy.conceptId = mapped;
          }
          copy.migratedFrom = { project: projectId, proposalId };
          return copy;
        }),
      });
    }
    if (r.parts.length > 1)
      splits.push({ kind: "proposal", id: proposalId, label, parts: partsReport });
  }

  // Written keywords follow the library of their refs (`<library>:<source>`); with no refs, the destination.
  const destination = libraries.find((l) => !l.readOnly);
  for (const assertion of readRows(project, PROJECT_FILES.assertions)) {
    const id = String(assertion.id);
    const refs = (assertion.refs as string[] | undefined) ?? [];
    const groups = new Map<string, string[]>();
    for (const ref of refs) {
      const owner = ref.slice(0, Math.max(ref.indexOf(":"), 0));
      groups.set(owner, [...(groups.get(owner) ?? []), ref]);
    }
    if (refs.length === 0 && destination !== undefined) groups.set(destination.id, []);
    if (refs.length === 0 && destination === undefined)
      skipped.push({
        kind: "assertion",
        id,
        label: String(assertion.form),
        reason: "every library of the path is read-only",
      });
    const partsReport: { library: string; id: string; refs: string[] }[] = [];
    for (const [owner, ownRefs] of groups) {
      const library = libraries.find((l) => l.id === owner);
      if (library === undefined) {
        skipped.push({
          kind: "assertion",
          id,
          label: String(assertion.form),
          reason: `its sources are in library ${owner || "(unnamed)"}, which is not on the path`,
        });
        continue;
      }
      if (library.readOnly) {
        skipped.push({
          kind: "assertion",
          id,
          label: String(assertion.form),
          library: library.id,
          reason: `library ${library.id} is read-only`,
        });
        continue;
      }
      if (isDone(library.id, "assertion", id)) {
        already++;
        continue;
      }
      const held = readRows(library.root, FILES.assertions).find((a) => a.form === assertion.form);
      if (held !== undefined) {
        conflicts.push({
          kind: "assertion",
          id,
          label: String(assertion.form),
          library: library.id,
          reason: `library ${library.id} already has the keyword "${String(assertion.form)}" (${String(held.id)})`,
        });
        continue;
      }
      const target = take(library.id, id, "KA-");
      partsReport.push({ library: library.id, id: target, refs: ownRefs });
      planned.push({
        library,
        kind: "assertion",
        from: id,
        target,
        rows: [
          {
            ...assertion,
            id: target,
            refs: ownRefs,
            migratedFrom: { project: projectId, assertionId: id },
          },
        ],
      });
    }
    if (groups.size > 1)
      splits.push({
        kind: "assertion",
        id,
        label: String(assertion.form),
        parts: partsReport,
      });
  }

  // The taxonomy, whole, to the destination library.
  const taxonomy = readRows(project, PROJECT_FILES.taxonomy);
  if (taxonomy.length > 0) {
    if (destination === undefined)
      skipped.push({
        kind: "taxonomy",
        id: "taxonomy",
        label: "taxonomy",
        reason: "every library of the path is read-only",
      });
    else if (isDone(destination.id, "taxonomy", "taxonomy")) already++;
    else if (taxonomyIn.get(destination.id) === true)
      conflicts.push({
        kind: "taxonomy",
        id: "taxonomy",
        label: "taxonomy",
        library: destination.id,
        reason: `library ${destination.id} already has a taxonomy; the two are not merged`,
      });
    else {
      const rewritten = rewriteReferences(taxonomy, destination, conceptRoutes, conceptTarget);
      themeReferences.push(...rewritten.references);
      planned.push({
        library: destination,
        kind: "taxonomy",
        from: "taxonomy",
        rows: rewritten.rows,
      });
    }
  }
  return { projectId, planned, splits, conflicts, skipped, already, themeReferences };
}

function reportOf(
  libraries: readonly VocabularyMigrationLibrary[],
  r: ReturnType<typeof planAll>,
): VocabularyMigrationReport {
  return {
    libraries: libraries
      .map((library) => {
        const own = r.planned.filter((p) => p.library.id === library.id);
        const count = (kind: Kind) => own.filter((p) => p.kind === kind).length;
        return {
          library: library.id,
          concepts: count("concept"),
          proposals: count("proposal"),
          assertions: count("assertion"),
          taxonomy: count("taxonomy") > 0,
        };
      })
      .filter((c) => c.concepts + c.proposals + c.assertions > 0 || c.taxonomy),
    splits: r.splits,
    conflicts: r.conflicts,
    skipped: r.skipped,
    alreadyMigrated: r.already,
    themeReferences: r.themeReferences,
  };
}

/** What a run would do. Changes nothing. */
export function planVocabularyMigration(
  project: string,
  libraries: readonly VocabularyMigrationLibrary[],
): VocabularyMigrationReport {
  return reportOf(libraries, planAll(project, libraries));
}

async function locked<T>(root: string, name: string, work: () => T): Promise<T> {
  const lock = workspacePath(root, `vocabulary/${name}.lock`);
  mkdirSync(join(lock, ".."), { recursive: true });
  const deadline = Date.now() + 10_000;
  let fd: number;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error("the vocabulary is busy; try again");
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

const FILE_OF: Record<Kind, { file: string; lock: string }> = {
  concept: { file: FILES.concepts, lock: "concepts" },
  proposal: { file: FILES.proposals, lock: "proposals" },
  assertion: { file: FILES.assertions, lock: "assertions" },
  taxonomy: { file: FILES.taxonomy, lock: "taxonomy" },
};

/** Append the project's records to their libraries. The project's files are only read; running again changes nothing. */
export async function runVocabularyMigration(
  project: string,
  libraries: readonly VocabularyMigrationLibrary[],
  input: { approvedBy: string; ts: string },
): Promise<VocabularyMigrationReport> {
  if (input.approvedBy.trim() === "")
    throw new Error("approvedBy: a migration names the person who runs it");
  const result = planAll(project, libraries);
  for (const item of result.planned) {
    if (item.library.readOnly) throw new Error(`library ${item.library.id} is read-only`);
    const { file, lock } = FILE_OF[item.kind];
    await locked(item.library.root, lock, () =>
      appendFileSync(
        workspacePath(item.library.root, file),
        item.rows.map((row) => `${JSON.stringify(row)}\n`).join(""),
        { mode: 0o600 },
      ),
    );
    await locked(item.library.root, "migrations", () =>
      appendFileSync(
        workspacePath(item.library.root, FILES.ledger),
        `${JSON.stringify({
          type: "migrated",
          project: result.projectId,
          kind: item.kind,
          key: item.from,
          ...(item.target === undefined ? {} : { target: item.target }),
          by: input.approvedBy,
          ts: input.ts,
        })}\n`,
        { mode: 0o600 },
      ),
    );
  }
  return reportOf(libraries, result);
}

/**
 * Move the project's own vocabulary files into `<project>/.kinquiria/vocabulary-migrated-<ts>/` (nothing is deleted).
 * Refuses while the plan has something that can still move. Leftovers that cannot move (forms of no
 * library, records that need a read-only library, conflicts) also refuse, listed in the message, unless
 * the person acknowledges them; the archive then holds `leftovers.txt` saying what was left.
 */
export async function cleanupProjectVocabulary(
  project: string,
  libraries: readonly VocabularyMigrationLibrary[],
  input: { ts: string; acknowledgeLeftovers?: boolean },
): Promise<{ archived: string[]; leftovers: number }> {
  const plan = planVocabularyMigration(project, libraries);
  if (plan.libraries.length > 0)
    throw new VocabularyMigrationIncomplete("run the migration first: records are still to move");
  const leftovers = [...plan.conflicts, ...plan.skipped];
  const text = leftovers.map(
    (issue) =>
      `- ${issue.kind} ${issue.id}${issue.library === undefined ? "" : ` (${issue.library})`}: ${issue.reason}`,
  );
  if (leftovers.length > 0 && input.acknowledgeLeftovers !== true)
    throw new VocabularyMigrationIncomplete(
      `${leftovers.length} record(s) are not migrated and would be archived with the project files: ${text.slice(0, 10).join("; ")}${text.length > 10 ? `; and ${text.length - 10} more` : ""}`,
    );
  // The archive is the application's own record, so it goes inside the application's folder (ADR-0067 d.1).
  const folder = layoutRelative(
    "applicationFolder",
    `${VOCABULARY_ARCHIVE_PREFIX}${input.ts.replace(/[^0-9A-Za-z]/g, "")}`,
  );
  const archived: string[] = [];
  for (const [name, file] of Object.entries(PROJECT_FILES)) {
    const from = join(project, file);
    if (!existsSync(from)) continue;
    mkdirSync(join(project, folder), { recursive: true });
    const to = join(folder, `${name}.jsonl`);
    renameSync(from, join(project, to));
    archived.push(to);
  }
  if (leftovers.length > 0) {
    const to = join(folder, "leftovers.txt");
    writeFileSync(
      join(project, to),
      `Left in the project when its vocabulary was archived on ${input.ts}.\nThese records were not migrated to any library:\n${text.join("\n")}\n`,
    );
    archived.push(to);
  }
  return { archived, leftovers: leftovers.length };
}

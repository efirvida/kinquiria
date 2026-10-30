/**
 * Moving the vocabulary of existing libraries into the project (ADR-0030 decision 10).
 *
 * Concepts, equivalences and the taxonomy are judgements, so they now live in the project's
 * `vocabulary/` files. A library written before that still holds them as records. This reads those
 * records and writes the project's equivalents; it never changes or deletes anything in a library
 * (D7: the library keeps its files, they stop being the source of truth). It runs only when asked,
 * and running it again changes nothing: concepts are found again by their normal forms, taxonomy
 * versions by the marker in their note.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  loadCatalogState,
  normalizeKeyword,
  readLibraryManifest,
  TAXONOMY_APPROVAL_DIRECTORY,
  type TaxonomyApprovalRecord,
  taxonomyVersions,
} from "@kinquiria/library";
import { bindForms, listConcepts } from "./vocabulary.js";
import {
  approveVersion,
  proposeVersion,
  readTaxonomy,
  type ThemeSnapshot,
} from "./vocabulary-taxonomy.js";

export interface MigrationConflict {
  /** The library concept, as `<library>#<id>`. */
  readonly concept: string;
  readonly forms: readonly string[];
  /** The project concepts those forms already belong to. */
  readonly projectConceptIds: readonly string[];
}
export interface MigrationSkip {
  readonly id: string;
  readonly reason: string;
}
export interface MigrationReport {
  readonly conceptsMigrated: number;
  readonly conceptsSkipped: readonly MigrationSkip[];
  readonly conflicts: readonly MigrationConflict[];
  /** Taxonomy versions written into the project. */
  readonly taxonomyImported: number;
  readonly taxonomySkipped: readonly MigrationSkip[];
}
export interface MigrationPlan {
  /** Library concepts the project does not hold yet and that can be migrated. */
  readonly concepts: readonly { id: string; preferredLabel: string; forms: readonly string[] }[];
  readonly conceptsSkipped: readonly MigrationSkip[];
  readonly conflicts: readonly MigrationConflict[];
  /** Approved taxonomy versions that would be imported. */
  readonly taxonomyVersions: readonly { id: string; version: number; themes: number }[];
  readonly taxonomySkipped: readonly MigrationSkip[];
}

const ALREADY = "already in the project vocabulary";

interface LibraryConcept {
  readonly ref: string;
  readonly preferredLabel: string;
  readonly forms: string[];
}

const libraryIdOf = (root: string) => {
  try {
    return readLibraryManifest(root)?.id ?? basename(root);
  } catch {
    return basename(root);
  }
};

function libraryConcepts(roots: readonly string[]): {
  found: LibraryConcept[];
  skipped: MigrationSkip[];
} {
  const found: LibraryConcept[] = [];
  const skipped: MigrationSkip[] = [];
  for (const root of roots) {
    const { state } = loadCatalogState(root);
    const text = new Map(state.keywordLabels.map((label) => [label.id, label.label]));
    const library = libraryIdOf(root);
    for (const concept of state.concepts) {
      const ref = `${library}#${concept.id}`;
      const forms = [
        ...new Set(
          concept.equivalences
            .map((e) => normalizeKeyword(text.get(e.labelId) ?? ""))
            .filter((form) => form !== ""),
        ),
      ].sort();
      if (forms.length < 2)
        skipped.push({ id: ref, reason: "resolves to fewer than two distinct normal forms" });
      else found.push({ ref, preferredLabel: concept.preferredLabel, forms });
    }
  }
  return { found, skipped };
}

type ConceptVerdict =
  | { kind: "migrate" }
  | { kind: "present" }
  | { kind: "conflict"; projectConceptIds: string[] };

function judge(workspace: string, concept: LibraryConcept): ConceptVerdict {
  const touched = listConcepts(workspace).filter((c) =>
    c.forms.some((f) => concept.forms.includes(f)),
  );
  if (touched.length > 1) return { kind: "conflict", projectConceptIds: touched.map((c) => c.id) };
  const only = touched[0];
  if (only !== undefined && concept.forms.every((f) => only.forms.includes(f)))
    return { kind: "present" };
  return { kind: "migrate" };
}

interface TaxonomyGroup {
  readonly key: string;
  readonly library: string;
  readonly taxonomyId: string;
  readonly versions: {
    readonly id: string;
    readonly version: number;
    readonly themes: readonly ThemeSnapshot[];
    readonly approvedBy: string;
    readonly approvedTs: string;
  }[];
}

const marker = (library: string, taxonomyId: string, version: number) =>
  `Imported from library ${library}, taxonomy ${taxonomyId} v${version}`;

function approvalTimes(root: string): Map<string, TaxonomyApprovalRecord> {
  const dir = join(root, TAXONOMY_APPROVAL_DIRECTORY);
  const out = new Map<string, TaxonomyApprovalRecord>();
  if (!existsSync(dir)) return out;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const record = JSON.parse(readFileSync(join(dir, file), "utf8")) as TaxonomyApprovalRecord;
    out.set(record.taxonomyVersionId, record);
  }
  return out;
}

function taxonomyGroups(roots: readonly string[]): TaxonomyGroup[] {
  const groups: TaxonomyGroup[] = [];
  for (const root of roots) {
    const library = libraryIdOf(root);
    const approvals = approvalTimes(root);
    for (const version of taxonomyVersions(root)) {
      if (version.status !== "approved") continue;
      const { record } = version;
      const key = `${library}/${record.taxonomyId}`;
      let group = groups.find((g) => g.key === key);
      if (group === undefined) {
        group = { key, library, taxonomyId: record.taxonomyId, versions: [] };
        groups.push(group);
      }
      group.versions.push({
        id: record.id,
        version: record.version,
        themes: record.themes
          .filter((theme) => !["none", "other", "unclear"].includes(theme.id))
          .map((theme) => ({
            id: theme.id,
            label: theme.label,
            ...(theme.parentId === undefined ? {} : { parentId: theme.parentId }),
            definition: theme.definition,
            includes: theme.includes,
            excludes: theme.excludes,
          })),
        approvedBy: version.approvedBy ?? "",
        approvedTs: approvals.get(record.id)?.ts ?? record.ts,
      });
    }
  }
  return groups;
}

/** What a run would do with each taxonomy group: import the first one into an empty project, skip the rest. */
function taxonomyDecision(workspace: string, groups: readonly TaxonomyGroup[]) {
  const projectNotes = readTaxonomy(workspace).versions.map((v) => v.note ?? "");
  const hasTaxonomy = projectNotes.length > 0;
  const toImport: TaxonomyGroup[] = [];
  const skipped: MigrationSkip[] = [];
  for (const group of groups) {
    const imported = group.versions.every((v) =>
      projectNotes.some((note) =>
        note.startsWith(marker(group.library, group.taxonomyId, v.version)),
      ),
    );
    if (imported) skipped.push({ id: group.key, reason: "already imported into the project" });
    else if (hasTaxonomy || toImport.length > 0)
      skipped.push({
        id: group.key,
        reason: hasTaxonomy
          ? "the project already has a taxonomy"
          : "the project takes one taxonomy and another library's was imported",
      });
    else toImport.push(group);
  }
  return { toImport, skipped };
}

/** Read-only: what a migration would bring into the project and what it would leave. */
export function planLibraryMigration(
  workspace: string,
  libraryRoots: readonly string[],
): MigrationPlan {
  const { found, skipped } = libraryConcepts(libraryRoots);
  const concepts: MigrationPlan["concepts"][number][] = [];
  const conflicts: MigrationConflict[] = [];
  const conceptsSkipped = [...skipped];
  for (const concept of found) {
    const verdict = judge(workspace, concept);
    if (verdict.kind === "migrate")
      concepts.push({
        id: concept.ref,
        preferredLabel: concept.preferredLabel,
        forms: concept.forms,
      });
    else if (verdict.kind === "present") conceptsSkipped.push({ id: concept.ref, reason: ALREADY });
    else
      conflicts.push({
        concept: concept.ref,
        forms: concept.forms,
        projectConceptIds: verdict.projectConceptIds,
      });
  }
  const { toImport, skipped: taxonomySkipped } = taxonomyDecision(
    workspace,
    taxonomyGroups(libraryRoots),
  );
  return {
    concepts,
    conceptsSkipped,
    conflicts,
    taxonomyVersions: toImport.flatMap((g) =>
      g.versions.map((v) => ({
        id: `${g.key}@v${v.version}`,
        version: v.version,
        themes: v.themes.length,
      })),
    ),
    taxonomySkipped,
  };
}

/** Write the library vocabulary into the project's files. The libraries are only read. */
export async function migrateLibraryVocabulary(
  workspace: string,
  libraryRoots: readonly string[],
  approvedBy: string,
  ts: string,
): Promise<MigrationReport> {
  if (approvedBy.trim() === "")
    throw new Error("approvedBy: a migration names the person who runs it");
  const { found, skipped } = libraryConcepts(libraryRoots);
  const conceptsSkipped = [...skipped];
  const conflicts: MigrationConflict[] = [];
  let conceptsMigrated = 0;
  for (const concept of found) {
    const verdict = judge(workspace, concept);
    if (verdict.kind === "present") {
      conceptsSkipped.push({ id: concept.ref, reason: ALREADY });
    } else if (verdict.kind === "conflict") {
      conflicts.push({
        concept: concept.ref,
        forms: concept.forms,
        projectConceptIds: verdict.projectConceptIds,
      });
    } else {
      await bindForms(workspace, {
        preferredLabel: concept.preferredLabel,
        forms: concept.forms,
        approvedBy,
        ts,
      });
      conceptsMigrated++;
    }
  }

  const { toImport, skipped: taxonomySkipped } = taxonomyDecision(
    workspace,
    taxonomyGroups(libraryRoots),
  );
  let taxonomyImported = 0;
  const failed: MigrationSkip[] = [];
  for (const group of toImport) {
    for (const v of group.versions.sort((a, b) => a.version - b.version)) {
      try {
        const note = `${marker(group.library, group.taxonomyId, v.version)}, approved there by ${v.approvedBy} on ${v.approvedTs}`;
        const { version } = await proposeVersion(workspace, {
          themes: v.themes,
          proposedBy: approvedBy,
          note,
          ts,
        });
        await approveVersion(workspace, { version, approvedBy, note, ts });
        taxonomyImported++;
      } catch (error) {
        failed.push({ id: `${group.key}@v${v.version}`, reason: (error as Error).message });
        break;
      }
    }
  }
  return {
    conceptsMigrated,
    conceptsSkipped,
    conflicts,
    taxonomyImported,
    taxonomySkipped: [...taxonomySkipped, ...failed],
  };
}

/**
 * Moving the project's own vocabulary into its libraries (ADR-0038 decision 6), as
 * docs/design/mockups/vocabulary-migration.html draws it. The report is the server's
 * (`vocabulary.migration.plan` and `.run`); nothing here adds a record the server did not report.
 */
import type { Methods } from "@kinquiria/workbench-server/protocol";

export type MigrationReport = Methods["vocabulary.migration.plan"]["result"];

/** A library the vocabulary moves into, with what it takes (steps 1 and 2). */
export interface LibraryPlanRow {
  readonly library: string;
  readonly concepts: number;
  readonly proposals: number;
  readonly assertions: number;
  readonly taxonomy: boolean;
}

/** A record whose forms or refs span libraries, divided into one part per library. */
export interface SplitRow {
  readonly id: string;
  readonly kind: string;
  /** The record's name: its preferred label, keyword form, or "taxonomy". */
  readonly label: string;
  readonly parts: readonly {
    readonly library: string;
    readonly id: string;
    readonly forms: readonly string[];
  }[];
}

/** A record that stays in the project, and the reason the server gave for it. */
export interface StayedRow {
  readonly id: string;
  readonly kind: string;
  /** The record's name: its preferred label, keyword form, or "taxonomy". */
  readonly label: string;
  readonly reason: string;
  /** A library already holds something different with that label: a conflict, not a leftover. */
  readonly conflict: boolean;
}

/**
 * Whether the banner belongs on the Keywords screen at all. Anything to move, to leave behind, or an
 * earlier run whose project files still sit there is work; an empty report is not.
 */
export function hasMigration(report: MigrationReport): boolean {
  return (
    report.libraries.length > 0 ||
    report.splits.length > 0 ||
    report.conflicts.length > 0 ||
    report.skipped.length > 0 ||
    report.alreadyMigrated > 0
  );
}

export function libraryRows(report: MigrationReport): readonly LibraryPlanRow[] {
  return report.libraries.map(({ library, concepts, proposals, assertions, taxonomy }) => ({
    library,
    concepts,
    proposals,
    assertions,
    taxonomy,
  }));
}

export function splitRows(report: MigrationReport): readonly SplitRow[] {
  return report.splits.map((split) => ({
    id: split.id,
    kind: split.kind,
    label: split.label,
    parts: split.parts.map(({ library, id, forms }) => ({ library, id, forms: forms ?? [] })),
  }));
}

/** What became of a theme's references to project concept ids, counted by action. */
export function themeReferenceCounts(report: MigrationReport): {
  rewritten: number;
  replaced: number;
  dropped: number;
} {
  const counts = { rewritten: 0, replaced: 0, dropped: 0 };
  for (const reference of report.themeReferences) counts[reference.action]++;
  return counts;
}

export function stayedRows(report: MigrationReport): readonly StayedRow[] {
  return [
    ...report.conflicts.map(({ kind, id, label, reason }) => ({
      kind,
      id,
      label,
      reason,
      conflict: true,
    })),
    ...report.skipped.map(({ kind, id, label, reason }) => ({
      kind,
      id,
      label,
      reason,
      conflict: false,
    })),
  ];
}

/** Preferred terms, proposals and keyword assertions: the records that move, never the theme tree. */
export function movedRecordCount(report: MigrationReport): number {
  return report.libraries.reduce(
    (total, row) => total + row.concepts + row.proposals + row.assertions,
    0,
  );
}

export function stayedCount(report: MigrationReport): number {
  return report.conflicts.length + report.skipped.length;
}

export function movedRows(
  report: MigrationReport,
): readonly { readonly library: string; readonly summary: string }[] {
  return report.libraries.map(({ library, concepts, proposals, assertions, taxonomy }) => {
    const parts = [`${concepts} preferred terms`, `${proposals} proposals`];
    if (assertions > 0) parts.push(`${assertions} keywords`);
    if (taxonomy) parts.push("themes");
    return { library, summary: parts.join(" · ") };
  });
}

/** The banner after a run: what moved, and what still waits in the project. */
export function movedBanner(report: MigrationReport): {
  readonly title: string;
  readonly body: string;
} {
  const stayed = stayedCount(report);
  const waiting =
    stayed === 0
      ? ""
      : // vocabulary-migration.html: "34 records moved. 3 stay in the project until you resolve or archive them."
        ` ${stayed} stay in the project until you resolve or archive ${stayed === 1 ? "it" : "them"}.`;
  const moved = movedRecordCount(report);
  const libraries = report.libraries.length;
  if (moved === 0)
    return {
      title: "Already moved",
      body:
        stayed === 0
          ? "Nothing was left to move."
          : `Nothing was left to move. ${stayed} records stay in the project anyway.`,
    };
  return {
    title: `Moved into ${libraries} ${libraries === 1 ? "library" : "libraries"}`,
    body: `${moved} records moved.${waiting}`,
  };
}

/**
 * Moving the project's own vocabulary into its libraries (ADR-0038 decision 6), as
 * docs/design/mockups/vocabulary-migration.html draws it. The report is the server's
 * (`vocabulary.migration.plan` and `.run`); nothing here adds a record the server did not report.
 */

import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg, plural } from "@lingui/core/runtime-macro";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { i18n } from "../../i18n/language.ts";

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

export function stayedCount(report: MigrationReport): number {
  return report.conflicts.length + report.skipped.length;
}

/** Nothing is left to move: an earlier run took it, and only the old files wait. */
export const alreadyMoved = (report: MigrationReport): boolean =>
  report.libraries.length === 0 && report.alreadyMigrated > 0;

/** What a library took, in words. */
export const movedPhrase = (row: LibraryPlanRow): string =>
  [
    ...(row.concepts > 0
      ? [i18n._(plural({ terms: row.concepts }, { one: "# term", other: "# terms" }))]
      : []),
    ...(row.proposals > 0 ? [i18n._(msg`${{ proposals: row.proposals }} to review`)] : []),
    ...(row.assertions > 0
      ? [i18n._(plural({ keywords: row.assertions }, { one: "# keyword", other: "# keywords" }))]
      : []),
    ...(row.taxonomy ? [i18n._(msg`all the themes`)] : []),
  ].join(" · ");

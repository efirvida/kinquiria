/**
 * The reading and file parts of excluding and deleting a reference (ADR-0058): what depends on a source,
 * which PDF it holds, which notes of the person point at it, and which stored bytes may go. The acts
 * themselves are in `library-service.ts`; the records are in `packages/library/src/exclusions.ts`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { publicNotesOf } from "@kinquiria/harness";
import {
  ASSET_MEDIA_TYPE,
  type CatalogState,
  LibraryCatalog,
  parseAnnotation,
  qualifyRef,
  readAsset,
  removeAsset,
} from "@kinquiria/library";

/** What would need reassessment, or what a person wrote, if a reference left the library. */
export interface Dependants {
  readonly claims: readonly string[];
  readonly artifacts: readonly string[];
  readonly questions: readonly string[];
  readonly evidenceLinks: readonly string[];
  /** Annotations and notes of the person on this reference's PDF. They are kept, whatever happens. */
  readonly notes: readonly { readonly id: string; readonly notePath: string }[];
}

/** True when something in the ledger rests on the source: the reasons to refuse a delete. */
export const hasLedgerDependants = (dependants: Dependants): boolean =>
  dependants.claims.length +
    dependants.artifacts.length +
    dependants.questions.length +
    dependants.evidenceLinks.length >
  0;

const list = (label: string, ids: readonly string[]): string[] =>
  ids.length === 0 ? [] : [`${label} ${ids.join(", ")}`];

/** The dependants in words, for a refusal or a warning. */
export function describeDependants(dependants: Dependants): string {
  return [
    ...list("claims", dependants.claims),
    ...list("evidence links", dependants.evidenceLinks),
    ...list("artifacts", dependants.artifacts),
    ...list("questions", dependants.questions),
  ].join("; ");
}

const MAX_NOTE_FILES = 5000;
const MAX_NOTE_DEPTH = 4;

/** The annotation files of the project that name this library reference. Read only. */
export function notesOfReference(
  projectDir: string,
  /** The refs the reference is known by: its own, and the ones of the references joined with it. */
  refs: readonly string[],
  /** The library of the reference, which holds the notes on it that the project shared. */
  libraryRoot: string,
): { id: string; notePath: string; created: string }[] {
  const found: { id: string; notePath: string; created: string }[] = [];
  let seen = 0;
  const walk = (dir: string, relative: string, depth: number): void => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".")) continue;
      const path = join(dir, entry.name);
      const rel = `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (depth < MAX_NOTE_DEPTH) walk(path, rel, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        if (++seen > MAX_NOTE_FILES) return;
        let text: string;
        try {
          text = readFileSync(path, "utf8");
        } catch {
          continue;
        }
        const record = parseAnnotation(text);
        if (record?.ref !== undefined && refs.includes(record.ref))
          found.push({ id: record.id, notePath: rel, created: record.created });
      }
    }
  };
  const notes = layoutPath(projectDir, "notes");
  if (existsSync(notes)) walk(notes, layoutRelative("notes"), 0);
  for (const { reference, name } of publicNotesOf(
    projectDir,
    [{ id: refs[0]?.split(":")[0] ?? "", root: libraryRoot }],
    "this project",
  ))
    if (
      reference.type === "source-passage" &&
      reference.anchor.target.source !== undefined &&
      refs.includes(reference.anchor.target.source)
    )
      found.push({
        id: reference.id,
        notePath: layoutRelative("notes", name),
        created: reference.created,
      });
  return found;
}

/** Everything that rests on one source: the ledger's dependants (library ledger) and the person's notes. */
export async function dependantsOf(
  projectDir: string,
  libraryRoot: string,
  sourceId: string,
  libraryId: string,
): Promise<Dependants> {
  const catalog = LibraryCatalog.open(libraryRoot);
  const used = await catalog.affectedCurrentUses(sourceId);
  const refs = catalog.idsOf(sourceId).map((id) => qualifyRef(libraryId, id));
  return {
    claims: used.affectedClaims,
    artifacts: used.affectedArtifacts,
    questions: used.affectedQuestions,
    evidenceLinks: used.evidenceLinkIds,
    notes: notesOfReference(projectDir, refs, libraryRoot).map(({ id, notePath }) => ({
      id,
      notePath,
    })),
  };
}

/** The exact bytes of the source's PDF in the library, when it holds one that still reads back. */
export function sourcePdf(
  root: string,
  state: Pick<CatalogState, "versions" | "assets">,
  sourceId: string,
): Buffer | undefined {
  const versions = new Set(
    state.versions.filter((version) => version.sourceId === sourceId).map((version) => version.id),
  );
  for (const asset of state.assets) {
    if (!versions.has(asset.sourceVersionId) || asset.mediaType !== ASSET_MEDIA_TYPE.pdf) continue;
    try {
      return readAsset(root, asset.byteHash);
    } catch {
      // The record names bytes that are not there: try the next asset.
    }
  }
  return undefined;
}

const readJson = (path: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
};

/**
 * The asset hashes a source's versions name, read from the records on disk. A source an exclusion hides is
 * absent from the loaded state, so this reads the files, which an exclusion never touches.
 */
export function recordedAssetHashes(root: string, sourceId: string): string[] {
  const read = (directory: string): Record<string, unknown>[] => {
    const full = join(root, directory);
    if (!existsSync(full)) return [];
    return readdirSync(full)
      .filter((file) => file.endsWith(".json"))
      .flatMap((file) => {
        const record = readJson(join(full, file));
        return record === undefined ? [] : [record];
      });
  };
  const versions = new Set(
    read("library/versions")
      .filter((record) => record.sourceId === sourceId)
      .map((record) => String(record.id)),
  );
  return [
    ...new Set(
      read("library/assets")
        .filter((record) => versions.has(String(record.sourceVersionId)))
        .map((record) => String(record.byteHash)),
    ),
  ];
}

/**
 * Delete the library's own copies of a deleted source's files (PDF and extracted text), except the ones a
 * source still in the reading view names: the same bytes under two records are one file. Returns how many
 * files were removed.
 */
export function removeSourceBytes(root: string, hashes: readonly string[]): number {
  const stillNamed = new Set(LibraryCatalog.open(root).state.assets.map((asset) => asset.byteHash));
  let removed = 0;
  for (const hash of hashes) if (!stillNamed.has(hash) && removeAsset(root, hash)) removed++;
  return removed;
}

/**
 * What a grounded session can be scoped to, and how it is counted (ADR-0029 decision 1): the libraries of the
 * project's path and the project's notes. The agent service asks this port; tests give it a stand-in.
 */

import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { layoutPath, parseNote } from "@kinquiria/core";
import {
  currentTextAssets,
  noteFile,
  noteFiles,
  readProject,
  sourceTextHolds,
} from "@kinquiria/harness";
import {
  LibraryCatalog,
  qualifyRef,
  readLibraryManifest,
  type SourceView,
  sourceViews,
} from "@kinquiria/library";
import { familyName } from "./cite-name.js";

export interface GroundedLibraryInfo {
  readonly id: string;
  readonly name: string;
  readonly root: string;
  readonly sources: number;
  /** Sources with no full text: searched by abstract, or not at all. */
  readonly noFullText: number;
}

export interface GroundedSources {
  /** The libraries of the project's path, usable ones, in path order. */
  libraries(): readonly GroundedLibraryInfo[];
  /** The project's notes: where they are, how they are named, how many there are. */
  notes(): { readonly dir: string; readonly label: string; readonly count: number };
  readonly workspace: string;
  /** A source as people name it, "Okonkwo 2019", by the folder of its library. */
  sourceName?(libraryRoot: string, sourceId: string): string | undefined;
  /** Every source of the project's libraries, as people name them. */
  sourceNames?(): readonly { readonly id: string; readonly ref: string; readonly label: string }[];
  /** The text asset hash the library holds now for each source (absent: the source has none). */
  textAssets(libraryId: string, sourceIds: readonly string[]): Promise<Map<string, string>>;
  /** Whether the text the library holds now for a source, after its PDF was replaced, still has this passage. */
  sourceHolds(libraryId: string, sourceId: string, text: string): Promise<boolean>;
  /** Whether the note file still holds this text. */
  noteHolds(notePath: string, text: string): boolean;
}

/** As it is cited, by the family name and the year. */
function nameOf(view: SourceView): string {
  const family = familyName(view.firstAuthor ?? "");
  return family === "" || view.year === undefined ? view.title : `${family} ${view.year}`;
}

export function createGroundedSources(options: {
  projectDir: string;
  scopes: () => readonly { id: string; root: string }[];
}): GroundedSources {
  const notesDir = layoutPath(options.projectDir, "notes");
  return {
    workspace: options.projectDir,
    sourceName(libraryRoot, sourceId) {
      const at = resolve(options.projectDir, libraryRoot);
      const scope = options.scopes().find(({ root }) => resolve(options.projectDir, root) === at);
      if (scope === undefined) return undefined;
      const view = sourceViews(LibraryCatalog.open(scope.root), scope.id).find(
        (one) => one.sourceId === sourceId,
      );
      return view === undefined ? undefined : nameOf(view);
    },
    sourceNames: () =>
      options.scopes().flatMap((scope) =>
        sourceViews(LibraryCatalog.open(scope.root), scope.id).map((view) => ({
          id: view.sourceId,
          ref: qualifyRef(scope.id, view.sourceId),
          label: nameOf(view),
        })),
      ),
    libraries: () =>
      options.scopes().map((scope) => {
        const views = sourceViews(LibraryCatalog.open(scope.root), scope.id);
        return {
          id: scope.id,
          name: readLibraryManifest(scope.root)?.name ?? scope.id,
          root: scope.root,
          sources: views.length,
          noFullText: views.filter((view) => view.searchable !== "full_text").length,
        };
      }),
    notes() {
      const title = readProject(options.projectDir)?.project.title;
      let count = 0;
      for (const { file } of noteFiles(options.projectDir, options.scopes()))
        try {
          if ("note" in parseNote(readFileSync(file, "utf8"))) count++;
        } catch {
          // a file that cannot be read is not a note
        }
      return {
        dir: notesDir,
        label: `Notes · ${title ?? basename(options.projectDir)}`,
        count,
      };
    },
    async textAssets(libraryId, sourceIds) {
      const scope = options.scopes().find((s) => s.id === libraryId);
      if (scope === undefined) return new Map();
      return currentTextAssets({
        workspace: options.projectDir,
        libraryRoot: scope.root,
        sourceIds,
      });
    },
    async sourceHolds(libraryId, sourceId, text) {
      const scope = options.scopes().find((s) => s.id === libraryId);
      if (scope === undefined) return false;
      return sourceTextHolds({
        workspace: options.projectDir,
        libraryRoot: scope.root,
        sourceId,
        text,
      });
    },
    noteHolds(notePath, text) {
      try {
        const held = noteFile(options.projectDir, options.scopes(), basename(notePath));
        const parsed = parseNote(
          readFileSync(held?.file ?? join(options.projectDir, notePath), "utf8"),
        );
        if (!("note" in parsed)) return false;
        const plain = (value: string) => value.replace(/\s+/g, " ").trim();
        // A hit's text is a paragraph of the body, or the title when the body is empty.
        // A hit longer than 400 characters ends in an ellipsis that the note does not have.
        return plain(`${parsed.note.reference.title ?? ""}\n${parsed.note.body}`).includes(
          plain(text).replace(/…$/, ""),
        );
      } catch {
        return false;
      }
    },
  };
}

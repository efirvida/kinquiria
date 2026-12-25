/**
 * A person's decisions about the files of a folder import (#209): the candidates of an ambiguous
 * file, picking one, keeping the file as a new source, and typing a DOI or title for an
 * unidentified file. The library package does the work; this resolves the library, confines the
 * folder to the project and records who decided.
 */
import { lstatSync, readFileSync } from "node:fs";
import { importPath } from "@kinquiria/harness";
import {
  type FolderImportActionOutcome,
  type FolderImportActionRecord,
  type FolderImportIntake,
  folderImportCandidates,
  type InboxDocument,
  identifyFolderImportFile,
  keepFolderImportFileAsNew,
  pickFolderImportCandidate,
  recordInboxDocuments,
} from "@kinquiria/library";
import { domain, domainAsync, refusal } from "./errors.js";
import type { Methods } from "./methods.js";

const ACTOR = { id: "app:workbench" } as const;

/**
 * S14: a PDF a folder import reads is kept in the documents to review, never admitted by the import. The
 * returned `intake` is handed to the import; `documents` collects what it held, and `existing` counts the
 * files the inbox already held (a re-import of the same file adds no document).
 */
export function pdfToReview(input: {
  readonly workspace: string;
  readonly libraryId: string;
  /** The project path of a file the import reads (its path in the folder, as the import names it). */
  readonly source: (path: string) => string;
  readonly now: () => Date;
}): {
  readonly intake: (file: FolderImportIntake) => void;
  readonly review: { documents: InboxDocument[]; existing: number };
} {
  const review = { documents: [] as InboxDocument[], existing: 0 };
  const intake = (file: FolderImportIntake): void => {
    const held = recordInboxDocuments(
      input.workspace,
      [
        {
          format: "pdf",
          source: input.source(file.path),
          libraryId: input.libraryId,
          adapterVersion: file.adapterVersion,
          payloadHash: file.payloadHash,
          entry: file.entry,
          resolved: file.status === "identified",
          bytes: file.bytes,
        },
      ],
      ACTOR.id,
      input.now().toISOString(),
    );
    review.documents.push(...held.documents);
    review.existing += held.existing;
  };
  return { intake, review };
}

export interface FolderImportActionsOptions {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly changed: (libraryId: string) => void;
  /** Resolves a library to its root and write policy; throws `not_found` itself. */
  readonly target: (libraryId: string) => { root: string; readOnly: boolean };
}

const outcome = (done: FolderImportActionOutcome): Methods["import.folder.pick"]["result"] => ({
  accepted: done.accepted,
  problems: [...done.problems],
  ...(done.actionId === undefined ? {} : { actionId: done.actionId }),
  ...(done.sourceId === undefined ? {} : { sourceId: done.sourceId }),
});

const decision = (record: FolderImportActionRecord) => ({
  id: record.id,
  kind: record.kind,
  path: record.path,
  actor: record.actor.id,
  ts: record.ts,
  decidedBy: record.decidedBy,
  ...(record.sourceId === undefined ? {} : { sourceId: record.sourceId }),
});

export function createFolderImportActions(options: FolderImportActionsOptions) {
  const writable = (libraryId: string): string => {
    const { root, readOnly } = options.target(libraryId);
    if (readOnly)
      throw refusal("read_only_library", "library {id} is read-only", { id: libraryId });
    return root;
  };

  /** The folder comes from the app's own import screen, so a person's choice outside the project is read. */
  const readFile = async (path: string): Promise<Uint8Array> => {
    const absolute = importPath(options.projectDir, path, true);
    if (!lstatSync(absolute).isFile()) throw new Error("not a file");
    return readFileSync(absolute);
  };

  const ambiguous = (params: Methods["import.folder.keepAsNew"]["params"], root: string) => ({
    root,
    folder: importPath(options.projectDir, params.folder, true),
    path: params.path,
    pendingId: params.pendingId,
    actor: ACTOR,
    ts: options.now().toISOString(),
    readFile,
  });

  const settle = (libraryId: string, done: FolderImportActionOutcome) => {
    if (done.accepted) options.changed(libraryId);
    return outcome(done);
  };

  return {
    candidates(
      params: Methods["import.folder.candidates"]["params"],
    ): Methods["import.folder.candidates"]["result"] {
      const { root } = options.target(params.libraryId);
      return domain(() => {
        const found = folderImportCandidates(root, params.pendingId);
        if (found === undefined)
          throw refusal("not_found", "no ambiguous file {id}", { id: params.pendingId });
        return {
          pendingId: found.pendingId,
          importId: found.importId,
          reason: found.reason,
          candidates: found.candidates.map((candidate) => ({
            sourceId: candidate.sourceId,
            title: candidate.title,
            authors: [...candidate.authors],
            ...(candidate.doi === undefined ? {} : { doi: candidate.doi }),
            ...(candidate.year === undefined ? {} : { year: candidate.year }),
          })),
          ...(found.detail === undefined ? {} : { detail: found.detail }),
          ...(found.decision === undefined ? {} : { decision: decision(found.decision) }),
        };
      });
    },

    pick(
      params: Methods["import.folder.pick"]["params"],
    ): Promise<Methods["import.folder.pick"]["result"]> {
      const root = writable(params.libraryId);
      return domainAsync(async () =>
        settle(
          params.libraryId,
          await pickFolderImportCandidate({
            ...ambiguous(params, root),
            sourceId: params.sourceId,
          }),
        ),
      );
    },

    keepAsNew(
      params: Methods["import.folder.keepAsNew"]["params"],
    ): Promise<Methods["import.folder.keepAsNew"]["result"]> {
      const root = writable(params.libraryId);
      return domainAsync(async () =>
        settle(params.libraryId, await keepFolderImportFileAsNew(ambiguous(params, root))),
      );
    },

    identify(
      params: Methods["import.folder.identify"]["params"],
    ): Promise<Methods["import.folder.identify"]["result"]> {
      const root = writable(params.libraryId);
      return domainAsync(async () =>
        settle(
          params.libraryId,
          await identifyFolderImportFile({
            root,
            path: params.path,
            sourceId: params.sourceId,
            ...(params.doi === undefined ? {} : { doi: params.doi }),
            ...(params.title === undefined ? {} : { title: params.title }),
            actor: ACTOR,
            ts: options.now().toISOString(),
          }),
        ),
      );
    },
  };
}
export type FolderImportActions = ReturnType<typeof createFolderImportActions>;

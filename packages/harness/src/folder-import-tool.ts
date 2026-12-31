/** Additive folder admission: same no-confirmation policy as library_import_run. */

import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { slashed } from "@kinquiria/core/slashes";
import {
  budgeted,
  fetchHttp,
  type grobidFulltext,
  type HttpClient,
  lookupCrossrefWork,
} from "@kinquiria/discovery";
import {
  extractTextAsync,
  type FolderImportDeps,
  type FolderImportFileEvent,
  type FolderImportIntake,
  type FolderImportReadingEvent,
  type FolderImportStartEvent,
  importPdfFolder,
  MAX_ASSET_BYTES,
  mended,
  type PdfStructureProvider,
} from "@kinquiria/library";
import { registerPdfExtractor } from "./acquire-tools.js";
import { GrobidProvider } from "./grobid-provider.js";
import { assertLedgerTree, importPath, pdfBytes, workspacePath } from "./pdf.js";
import { WRITE_ACTOR } from "./write-tools.js";

export interface ImportFolderRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly folder: string;
  /** One file of the folder (its path relative to it): import that PDF alone, not the whole folder. */
  readonly only?: string;
  /** Zero disables Crossref (offline); at most 300 lookups for the whole folder. */
  readonly requestBudget: number;
  /** S13: the folder is the person's own choice from the app, so it may sit outside the project. */
  readonly personChosen?: boolean;
}
export interface ImportFolderContext {
  readonly http?: HttpClient;
  readonly post?: NonNullable<Parameters<typeof grobidFulltext>[1]>["post"];
  readonly now?: () => Date;
  /** The engine that reads each PDF's header and first pages; a local GROBID (through `post`) when absent. */
  readonly provider?: PdfStructureProvider;
  /** Progress and cancel, passed to importPdfFolder unchanged. */
  readonly onStart?: (event: FolderImportStartEvent) => void;
  readonly onReading?: (event: FolderImportReadingEvent) => void;
  readonly onFile?: (event: FolderImportFileEvent) => void;
  readonly signal?: AbortSignal;
  /**
   * S14: each PDF is handed here instead of being admitted, so it lands in the documents to review.
   * Passed to importPdfFolder unchanged. Without it the folder is admitted straight into the library.
   */
  readonly intake?: (document: FolderImportIntake) => void | Promise<void>;
  /** S13: the folder is the person's own choice from the app, so it may sit outside the project. */
  readonly personChosen?: boolean;
}

/** Validate the entire input tree before admission; reject symlinks rather than follow them. */
function folderFiles(workspace: string, folder: string, personChosen = false): string[] {
  const files: string[] = [];
  let count = 0;
  function walk(relative: string): void {
    const path = importPath(workspace, join(folder, relative), personChosen);
    if (++count > 10_000) throw new Error("folder path count limit exceeded");
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path)) walk(join(relative, name));
    } else {
      files.push(slashed(relative));
    }
  }
  if (!lstatSync(folder).isDirectory()) throw new Error("folder must be a directory");
  walk("");
  return files;
}

/** A shorter heading is a section ("1. Introduction") or a journal's name, not a title to look for. */
const TITLE_WORDS = 4;

/** The folder walk the import uses, exported so a preview counts exactly what an import reads. */
export function listImportFolder(
  workspace: string,
  folder: string,
  personChosen = false,
): { folder: string; files: string[] } {
  const absolute = importPath(workspace, folder, personChosen);
  return { folder: absolute, files: folderFiles(workspace, absolute, personChosen) };
}

export async function importFolder(
  request: ImportFolderRequest,
  context: ImportFolderContext = {},
) {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 0 ||
    request.requestBudget > 10_000 ||
    // An agent spends at most 300 requests; a person who chose the folder may look up every file of it.
    (request.requestBudget > 300 && request.personChosen !== true)
  ) {
    throw new Error("requestBudget must be an integer from 0 to 300");
  }
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  const listed = listImportFolder(request.workspace, request.folder, request.personChosen === true);
  const folder = listed.folder;
  const files =
    request.only === undefined
      ? listed.files
      : listed.files.filter((file) => file === request.only);
  if (request.only !== undefined && files.length === 0)
    throw new Error("the file is not in the folder");
  const http = budgeted(
    context.http ?? fetchHttp({ userAgent: "kinquiria research harness" }),
    Math.max(1, request.requestBudget),
  );
  const provider =
    context.provider ?? new GrobidProvider(context.post ? { post: context.post } : {});
  const restore = registerPdfExtractor();
  try {
    const deps: FolderImportDeps = {
      listFiles: async () => files,
      readFile: async (path) =>
        pdfBytes(request.workspace, path, MAX_ASSET_BYTES, request.personChosen === true),
      pdfText: async (bytes) => {
        const pdf = Buffer.from(bytes);
        const answer = await provider.structure(pdf);
        if (answer.status === "ok") {
          const read = provider.header
            ? await provider.header(pdf, answer.raw)
            : ({ status: "unsupported" } as const);
          const header = read.status === "ok" ? read.header : undefined;
          const text = await extractTextAsync(answer.raw.mediaType, answer.raw.bytes);
          return {
            firstPagesText:
              text.status === "extracted"
                ? text.blocks
                    .filter((block) => block.pages?.some((page) => page <= 2))
                    .map((block) => block.text)
                    .join("\n")
                : "",
            ...(header
              ? {
                  header: {
                    ...(header.title ? { title: header.title } : {}),
                    ...(header.doi ? { doi: header.doi } : {}),
                    ...(header.authors ? { authors: [...header.authors] } : {}),
                    ...(header.year ? { year: header.year } : {}),
                  },
                }
              : {}),
          };
        }
        const text = await extractTextAsync("application/pdf", Buffer.from(bytes));
        const heading =
          text.status === "extracted"
            ? text.blocks.find(
                ({ kind, pages, text: words }) =>
                  kind === "heading" &&
                  pages?.[0] === 1 &&
                  !/^\d/.test(words) &&
                  words.trim().split(/\s+/).length >= TITLE_WORDS,
              )?.text
            : undefined;
        return {
          ...(heading === undefined ? {} : { heading: heading.replace(/\s+/g, " ").trim() }),
          firstPagesText:
            text.status === "extracted"
              ? text.blocks
                  .filter(
                    (block) =>
                      block.pages?.some((page) => page <= 2) || /^page [12]$/.test(block.section),
                  )
                  .map((block) => block.text)
                  .join("\n")
              : "",
        };
      },
      resolveDoi: async (doi) => {
        if (request.requestBudget === 0) return undefined;
        const answer = await lookupCrossrefWork(doi, http);
        if (answer.status !== "found") return undefined;
        const work = mended(answer.work);
        // Crossref uses CSL names, but title and container-title are arrays on its wire API.
        return {
          ...work,
          title: Array.isArray(work.title) ? work.title[0] : work.title,
          "container-title": Array.isArray(work["container-title"])
            ? work["container-title"][0]
            : work["container-title"],
        };
      },
    };
    return await importPdfFolder({
      root,
      folder,
      actor: { id: WRITE_ACTOR },
      ts: (context.now ?? (() => new Date()))().toISOString(),
      deps,
      ...(context.onStart ? { onStart: context.onStart } : {}),
      ...(context.onReading ? { onReading: context.onReading } : {}),
      ...(context.onFile ? { onFile: context.onFile } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.intake ? { intake: context.intake } : {}),
    });
  } finally {
    restore();
  }
}

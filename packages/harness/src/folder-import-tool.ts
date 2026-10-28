/** Additive folder admission: same no-confirmation policy as library_import_run. */
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  budgeted,
  fetchHttp,
  type grobidFulltext,
  type HttpClient,
  lookupCrossrefWork,
} from "@gentle-science/discovery";
import {
  extractTextAsync,
  type FolderImportDeps,
  type FolderImportFileEvent,
  type FolderImportStartEvent,
  importPdfFolder,
  MAX_ASSET_BYTES,
  type PdfStructureProvider,
} from "@gentle-science/library";
import { registerPdfExtractor } from "./acquire-tools.js";
import { GrobidProvider } from "./grobid-provider.js";
import { assertLedgerTree, pdfBytes, workspacePath } from "./pdf.js";
import { WRITE_ACTOR } from "./write-tools.js";

export interface ImportFolderRequest {
  readonly workspace: string;
  readonly libraryRoot: string;
  readonly folder: string;
  /** One file of the folder (its path relative to it): import that PDF alone, not the whole folder. */
  readonly only?: string;
  /** Zero disables Crossref (offline); at most 300 lookups for the whole folder. */
  readonly requestBudget: number;
}
export interface ImportFolderContext {
  readonly http?: HttpClient;
  readonly post?: NonNullable<Parameters<typeof grobidFulltext>[1]>["post"];
  readonly now?: () => Date;
  /** The engine that reads each PDF's header and first pages; a local GROBID (through `post`) when absent. */
  readonly provider?: PdfStructureProvider;
  /** Progress and cancel, passed to importPdfFolder unchanged. */
  readonly onStart?: (event: FolderImportStartEvent) => void;
  readonly onFile?: (event: FolderImportFileEvent) => void;
  readonly signal?: AbortSignal;
}

/** Validate the entire input tree before admission; reject symlinks rather than follow them. */
function folderFiles(workspace: string, folder: string): string[] {
  const files: string[] = [];
  let count = 0;
  function walk(relative: string): void {
    const path = workspacePath(workspace, join(folder, relative));
    if (++count > 10_000) throw new Error("folder path count limit exceeded");
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path)) walk(join(relative, name));
    } else {
      files.push(relative);
    }
  }
  if (!lstatSync(folder).isDirectory()) throw new Error("folder must be a directory");
  walk("");
  return files;
}

/** The folder walk the import uses, exported so a preview counts exactly what an import reads. */
export function listImportFolder(
  workspace: string,
  folder: string,
): { folder: string; files: string[] } {
  const absolute = workspacePath(workspace, folder);
  return { folder: absolute, files: folderFiles(workspace, absolute) };
}

export async function importFolder(
  request: ImportFolderRequest,
  context: ImportFolderContext = {},
) {
  if (
    !Number.isInteger(request.requestBudget) ||
    request.requestBudget < 0 ||
    request.requestBudget > 300
  ) {
    throw new Error("requestBudget must be an integer from 0 to 300");
  }
  const root = workspacePath(request.workspace, request.libraryRoot);
  assertLedgerTree(request.workspace, root);
  const listed = listImportFolder(request.workspace, request.folder);
  const folder = listed.folder;
  const files =
    request.only === undefined
      ? listed.files
      : listed.files.filter((file) => file === request.only);
  if (request.only !== undefined && files.length === 0)
    throw new Error("the file is not in the folder");
  const http = budgeted(
    context.http ?? fetchHttp({ userAgent: "gentle-science research harness" }),
    Math.max(1, request.requestBudget),
  );
  const provider =
    context.provider ?? new GrobidProvider(context.post ? { post: context.post } : {});
  const restore = registerPdfExtractor();
  try {
    const deps: FolderImportDeps = {
      listFiles: async () => files,
      readFile: async (path) => pdfBytes(request.workspace, path, MAX_ASSET_BYTES),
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
        return {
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
        const work = answer.work;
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
      ...(context.onFile ? { onFile: context.onFile } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
    });
  } finally {
    restore();
  }
}

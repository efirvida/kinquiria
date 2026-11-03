import type { LibraryApp } from "./library-app.ts";

/**
 * S14: a bibliography file goes to the documents to review, and nothing enters a library by itself. A seed
 * imports the file into the inbox, then promotes every document the file produced into `libraryId`, in entry
 * order. Mirrors `importBibliography` in packages/workbench-server/src/test-support.ts.
 */
export async function importBibliography(
  app: LibraryApp,
  path: string,
  libraryId = "thesis",
): Promise<{ documentIds: string[]; sourceIds: string[] }> {
  const report = (await app.call("library.importFile", { path, libraryId })) as { documentIds: string[] };
  const sourceIds: string[] = [];
  for (const id of report.documentIds) {
    const promoted = (await app.call("imports.promote", { id, libraryId })) as { sourceId: string };
    sourceIds.push(promoted.sourceId);
  }
  return { documentIds: report.documentIds, sourceIds };
}

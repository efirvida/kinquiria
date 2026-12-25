/** The text a systematic review reads in full: the stored PDF of a work that is in a library, by its pages. */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import { assetPath, LibraryCatalog, originalAsset } from "@kinquiria/library";
import type { StoredWork } from "./discover-store.js";
import { checkPdfLocator } from "./pdf.js";
import { readPdfPages } from "./pdfjs-page-text.js";

export interface WorkText {
  readonly libraryId: string;
  readonly sourceId: string;
  readonly assetId: string;
  readonly file: string;
}

/**
 * Where the works of a search are in the project's libraries: by what an import recorded, else by DOI or arXiv id.
 * `text` is there when the library holds a PDF of the work.
 */
export function workPlaces(places: readonly { readonly id: string; readonly root: string }[]) {
  const catalogs = new Map<string, LibraryCatalog | undefined>();
  const catalogOf = ({ id, root }: { id: string; root: string }) => {
    if (!catalogs.has(id)) {
      try {
        catalogs.set(id, LibraryCatalog.open(root));
      } catch {
        catalogs.set(id, undefined);
      }
    }
    return catalogs.get(id);
  };
  const where = (
    work: StoredWork,
  ): { libraryId: string; sourceId: string; root: string; catalog: LibraryCatalog } | undefined => {
    const recorded = [work.imported, ...(work.importedTo ?? [])].flatMap((item) => item ?? []);
    for (const place of places) {
      const catalog = catalogOf(place);
      if (catalog === undefined) continue;
      const done = recorded.find((item) => item.libraryId === place.id);
      const found =
        done?.sourceId ??
        (work.doi ? catalog.byIdentifier("doi", work.doi)[0]?.id : undefined) ??
        (work.arxiv ? catalog.byIdentifier("arxiv", work.arxiv)[0]?.id : undefined);
      if (found !== undefined)
        return { libraryId: place.id, sourceId: catalog.resolve(found), root: place.root, catalog };
    }
    return undefined;
  };
  return {
    /** The reference the work is in a library, as the library names it. */
    reference(work: StoredWork): { libraryId: string; sourceId: string } | undefined {
      const found = where(work);
      return found === undefined
        ? undefined
        : { libraryId: found.libraryId, sourceId: found.sourceId };
    },
    text(work: StoredWork): WorkText | undefined {
      const found = where(work);
      if (found === undefined || found.catalog.source(found.sourceId) === undefined)
        return undefined;
      const asset = originalAsset(found.catalog, found.sourceId);
      if (asset === undefined || asset.mediaType !== "application/pdf") return undefined;
      const file = assetPath(found.root, asset.byteHash);
      return existsSync(file)
        ? { libraryId: found.libraryId, sourceId: found.sourceId, assetId: asset.byteHash, file }
        : undefined;
    },
  };
}

export type PagedText = Awaited<ReturnType<typeof readPdfPages>>;
const read = new Map<string, Promise<PagedText>>();
/** The pages of a stored PDF. The last few read are kept: one work is asked about many times in a row. */
export function pagedText(file: string): Promise<PagedText> {
  const kept = read.get(file);
  if (kept !== undefined) return kept;
  const pages = readFile(file).then((bytes) => readPdfPages(bytes));
  read.set(file, pages);
  pages.catch(() => read.delete(file));
  if (read.size > 6) read.delete(read.keys().next().value as string);
  return pages;
}

/**
 * Looks for the words on `page`, else on every page, with the same match as a locator check (ADR-0006) and no model.
 * `found: false` keeps the page that was said, so that a person can go and look.
 */
export function locate(
  text: PagedText,
  quote: string,
  page?: number,
): { readonly found: boolean; readonly page?: number } {
  const on = (candidate: number) =>
    checkPdfLocator(
      {
        assetId: text.assetId,
        selectors: [
          { type: "FragmentSelector", conformsTo: PDF_FRAGMENT_SPEC, value: `page=${candidate}` },
          { type: "TextQuoteSelector", exact: quote },
        ],
      },
      { ...text, selected: [], reader: "pdfjs" },
    ).outcome === "pass";
  const said = page !== undefined && page >= 1 && page <= text.pageCount ? page : undefined;
  if (said !== undefined && on(said)) return { found: true, page: said };
  for (let candidate = 1; candidate <= text.pageCount; candidate++)
    if (candidate !== said && on(candidate)) return { found: true, page: candidate };
  return { found: false, ...(page === undefined ? {} : { page }) };
}

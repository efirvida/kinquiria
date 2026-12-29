import type { StoredWork } from "@kinquiria/harness";
import { LibraryCatalog } from "@kinquiria/library";
import type { LibraryService } from "./library-service.js";
import type { DiscoverWork } from "./methods.js";

/**
 * Which library has a work that was found. The libraries of the path are read once for a whole answer: opening a catalogue
 * for each work would make a list of a hundred take seconds.
 */
export function worksInLibraries(library: Pick<LibraryService, "libraries">) {
  const locations = library
    .libraries()
    .path.filter((location) => location.status === "ok" || location.status === "unnamed");
  const catalogs = new Map<string, LibraryCatalog>();
  const catalogOf = (id: string, root: string | undefined) => {
    if (root === undefined) return undefined;
    let catalog = catalogs.get(id);
    if (catalog === undefined) {
      catalog = LibraryCatalog.open(root);
      catalogs.set(id, catalog);
    }
    return catalog;
  };
  return (work: StoredWork): DiscoverWork["library"] => {
    for (const location of locations) {
      const imported = [work.imported, ...(work.importedTo ?? [])].find(
        (item) => item?.libraryId === location.id,
      );
      if (imported) return { libraryId: location.id, sourceId: imported.sourceId };
      const catalog = catalogOf(location.id, location.root);
      if (catalog === undefined) continue;
      for (const [scheme, value] of [
        ["doi", work.doi],
        ["arxiv", work.arxiv],
      ] as const) {
        if (value === undefined) continue;
        const source = catalog.byIdentifier(scheme, value)[0];
        if (source) return { libraryId: location.id, sourceId: source.id };
      }
    }
    const imported = work.imported ?? work.importedTo?.[0];
    return imported ? { libraryId: imported.libraryId, sourceId: imported.sourceId } : null;
  };
}

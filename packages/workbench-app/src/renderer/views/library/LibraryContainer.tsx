import { useDeferredValue, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { EnrichmentDialog, useEnrichment } from "./Enrichment";
import { FullTextsDialog, useFullTexts } from "./FullTexts";
import { LibraryTable } from "./LibraryTable";
import { type Location, nameOf } from "./types";

const PAGE = 100;

/** The References tab: asks `library.sources` for the chosen library and the filter text. */
export function LibraryContainer({
  path,
  libraryId,
  workKind,
  selected,
  onSelect,
  onOpen,
}: {
  path: readonly Location[];
  libraryId: string | null;
  workKind?: string | undefined;
  selected: string | undefined;
  onSelect(ref: string): void;
  onOpen(ref: string): void;
}) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const deferred = useDeferredValue(filter);
  const sources = useRequest("library.sources", {
    ...(libraryId === null ? {} : { libraryId }),
    ...(workKind === undefined ? {} : { workKind }),
    ...(deferred.trim() === "" ? {} : { filter: deferred.trim() }),
    limit,
  });
  useEvent("library.changed", sources.reload);

  const chosen = path.find((location) => location.id === libraryId);
  const title = chosen === undefined ? "All libraries in the path" : nameOf(chosen);
  const fullTexts = useFullTexts(libraryId);
  const enrichment = useEnrichment(libraryId);
  return (
    <>
      <LibraryTable
        title={title}
        allLibraries={libraryId === null}
        rows={sources.data?.rows ?? []}
        total={sources.data?.total ?? 0}
        filter={filter}
        selected={selected}
        onFilter={(value) => {
          setFilter(value);
          setLimit(PAGE);
        }}
        onSelect={onSelect}
        onOpen={onOpen}
        onShowMore={() => setLimit((value) => value + PAGE)}
        onGetFullTexts={fullTexts.button.onClick}
        onEnrich={enrichment.onClick}
        error={sources.error ?? fullTexts.error ?? enrichment.error}
      />
      {fullTexts.dialog !== undefined && <FullTextsDialog title={title} {...fullTexts.dialog} />}
      {enrichment.dialog !== undefined && <EnrichmentDialog title={title} {...enrichment.dialog} />}
    </>
  );
}

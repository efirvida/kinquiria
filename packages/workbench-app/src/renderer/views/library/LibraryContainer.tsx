import { useDeferredValue, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { LibraryTable } from "./LibraryTable";
import { type Location, nameOf } from "./types";

const PAGE = 100;

/** The References tab: asks `library.sources` for the chosen library and the filter text. */
export function LibraryContainer({
  path,
  libraryId,
  selected,
  onSelect,
  onOpen,
}: {
  path: readonly Location[];
  libraryId: string | null;
  selected: string | undefined;
  onSelect(ref: string): void;
  onOpen(ref: string): void;
}) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const deferred = useDeferredValue(filter);
  const sources = useRequest("library.sources", {
    ...(libraryId === null ? {} : { libraryId }),
    ...(deferred.trim() === "" ? {} : { filter: deferred.trim() }),
    limit,
  });
  useEvent("library.changed", sources.reload);

  const chosen = path.find((location) => location.id === libraryId);
  const title = chosen === undefined ? "all libraries in the path" : nameOf(chosen);
  return (
    <LibraryTable
      title={title}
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
      error={sources.error}
    />
  );
}

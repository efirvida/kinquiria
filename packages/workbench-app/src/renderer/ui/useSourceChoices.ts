import { useMemo } from "react";
import { useRequest } from "../bridge/bridge";
import { shortName } from "../pdf/anchor";
import type { Choice } from "./ChooseDialog";

/** How many references are listed; the rest are found by typing. */
const MOST = 50;

/** The references of the project's libraries that have the words `asked`, to be chosen by their id. `null`: nothing is asked. */
export function useSourceChoices(asked: string | null): {
  readonly rows: readonly Choice[];
  readonly loading: boolean;
  readonly error?: string | undefined;
} {
  const { data, loading, error } = useRequest(
    "library.sources",
    asked === null ? null : { limit: MOST, ...(asked === "" ? {} : { filter: asked }) },
  );
  const rows = useMemo(
    () =>
      (data?.rows ?? []).map(({ qualifiedRef, title, firstAuthor, year }) => ({
        key: qualifiedRef,
        name: shortName(
          { authors: firstAuthor === undefined ? [] : [firstAuthor], year },
          { title },
        ),
        meta: title,
      })),
    [data],
  );
  return { rows, loading, error };
}

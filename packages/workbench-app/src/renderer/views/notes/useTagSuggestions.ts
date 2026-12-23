import { useMemo } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { NO_SUGGESTIONS, type TagSuggestions } from "./note-tags";

/** What the tags field suggests: the tags already used on notes, and the project's keywords and themes (ADR-0030). */
export function useTagSuggestions(): TagSuggestions {
  const { data, reload } = useRequest("notes.tagSuggestions", {});
  useEvent("annotations.changed", reload);
  useEvent("files.changed", reload);
  return useMemo(
    () =>
      data === undefined
        ? NO_SUGGESTIONS
        : {
            used: data.used,
            keywords: data.keywords,
            themes: data.themes.map(({ label }) => ({ label })),
          },
    [data],
  );
}

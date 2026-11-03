import { useEffect, useMemo, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { keywordGroupList, provenanceIndex } from "./keyword-group-list";
import { buildKeywordIndex, collectKeywordSources, type KeywordIndex } from "./keywords";
import type { Location } from "./types";

/**
 * How many keywords the Keywords list opens over the whole project path, for the Vocabulary entry of the side panel
 * (docs/design/mockups/library-sidepanel.js: `Keywords 318`). A preferred term counts once, as in the list.
 * Undefined until the count is known or when it cannot be counted.
 */
export function useKeywordGroupCount(path: readonly Location[]): number | undefined {
  const bridge = useBridge();
  const [index, setIndex] = useState<KeywordIndex>();
  const [revision, setRevision] = useState(0);
  const concepts = useRequest("vocabulary.concepts.list", {});
  useEvent("vocabulary.changed", concepts.reload);
  const origins = useRequest("keywords.provenance", {});
  useEvent("keywords.changed", origins.reload);
  useEvent("library.changed", origins.reload);
  useEvent("project.changed", () => setRevision((value) => value + 1));
  useEvent("library.changed", () => setRevision((value) => value + 1));
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey stands for path
  useEffect(() => {
    const ids = path
      .filter((location) => location.status === "ok" || location.status === "unnamed")
      .map((location) => location.id);
    if (ids.length === 0) {
      setIndex(buildKeywordIndex([]));
      return;
    }
    const controller = new AbortController();
    void collectKeywordSources(bridge, {}, ids, controller.signal).then(
      (rows) => {
        if (!controller.signal.aborted) setIndex(buildKeywordIndex(rows));
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [bridge, pathKey, revision]);
  return useMemo(() => {
    if (index === undefined || concepts.data === undefined || origins.data === undefined)
      return undefined;
    return keywordGroupList(index.groups, concepts.data.concepts, {
      includeEmpty: true,
      provenance: provenanceIndex(origins.data.keywords),
    }).length;
  }, [index, concepts.data, origins.data]);
}

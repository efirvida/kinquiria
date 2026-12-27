import { useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import {
  type KeywordListRow,
  keywordGroupList,
  type ProvenanceIndex,
  provenanceIndex,
} from "./keyword-group-list";
import {
  buildKeywordIndex,
  type ConceptView,
  collectKeywordSources,
  type KeywordIndex,
} from "./keyword-index";
import { inProject, type ProjectItem } from "./project-selection";
import { isReadOnly, type Location, nameOf, type SourceRow } from "./types";
import { projectItemsOf } from "./vocabulary-map";

/** The keywords, preferred terms and their origins of one library, or of every library of the project (ADR-0038). */
export interface Vocabulary {
  /** Until the first answer; a later change is read behind what is on screen. */
  readonly loading: boolean;
  readonly error?: string | undefined;
  readonly index?: KeywordIndex | undefined;
  /** The references the index was built from. */
  readonly sources?: readonly SourceRow[] | undefined;
  /** The preferred terms (the protocol calls them concepts). */
  readonly concepts?: readonly ConceptView[] | undefined;
  readonly conceptsError?: string | undefined;
  /** The origins of each keyword; absent until it has loaded. */
  readonly provenance?: ProvenanceIndex | undefined;
  /** The library read, or null for every library. */
  readonly libraryId: string | null;
  /** The name of what is read. */
  readonly scope: string;
  /** Why nothing may be changed here, in words. */
  readonly readOnly?: string | undefined;
  /** Every preferred term and loose keyword, with the terms no reference uses yet. */
  readonly rows: readonly KeywordListRow[];
  /** The rows without those empty terms: what the list of a library shows. */
  readonly groups: readonly KeywordListRow[];
  /** What the project selects or cites, per row. */
  readonly projectItems: ReadonlyMap<string, ProjectItem>;
  /** The rows the project selects or cites. */
  readonly projectRows: readonly KeywordListRow[];
}

const usable = (location: Location) => location.status === "ok" || location.status === "unnamed";

/** Reads a vocabulary and keeps it up to date. `libraryId` undefined reads nothing yet; null reads every library. */
export function useVocabulary(
  path: readonly Location[],
  libraryId: string | null | undefined,
): Vocabulary {
  const { t } = useLingui();
  const bridge = useBridge();
  const off = libraryId === undefined;
  const params = useMemo(
    () => (libraryId === null || libraryId === undefined ? {} : { libraryId }),
    [libraryId],
  );
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  const key = `${libraryId}\n${pathKey}`;
  const [read, setRead] = useState<{
    readonly key: string;
    readonly index?: KeywordIndex;
    readonly sources?: readonly SourceRow[];
    readonly error?: string;
  }>();
  const [revision, setRevision] = useState(0);
  // Any change drops the references a load is still reading (project_changed): it starts again until the changes stop.
  const restarts = useRef(0);
  const concepts = useRequest("vocabulary.concepts.list", off ? null : params);
  const origins = useRequest("keywords.provenance", off ? null : params);
  const again = () => {
    origins.reload();
    concepts.reload();
  };
  useEvent("vocabulary.changed", concepts.reload);
  // The project's selection moved: the terms and the keywords both carry what the project selected.
  useEvent("keywords.changed", again);
  useEvent("project.changed", () => {
    setRevision((value) => value + 1);
    again();
  });
  useEvent("library.changed", ({ libraryId: changed }) => {
    if (libraryId !== null && libraryId !== changed) return;
    setRevision((value) => value + 1);
    origins.reload();
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the library and the path; revision reads again
  useEffect(() => {
    if (off) return;
    let current = true;
    const controller = new AbortController();
    void collectKeywordSources(
      bridge,
      params,
      path.filter(usable).map((location) => location.id),
      controller.signal,
    ).then(
      (sources) => {
        restarts.current = 0;
        if (current) setRead({ key, index: buildKeywordIndex(sources), sources });
      },
      (failure: unknown) => {
        if (!current || controller.signal.aborted) return;
        if (refusalOf(failure).code === "project_changed" && restarts.current < 30) {
          restarts.current++;
          setTimeout(() => current && setRevision((value) => value + 1), 300);
          return;
        }
        setRead({ key, error: messageOf(failure) });
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [bridge, key, revision]);

  const now = read?.key === key ? read : undefined;
  // An answer about the library that was read before is not one about this library.
  const mine = (id: string | undefined) =>
    typeof libraryId !== "string" || id === undefined || id === libraryId;
  const known = mine(origins.data?.keywords[0]?.libraryId) ? origins.data : undefined;
  const provenance = useMemo(
    () => (known === undefined ? undefined : provenanceIndex(known.keywords)),
    [known],
  );
  const list = mine(concepts.data?.libraryId) ? concepts.data?.concepts : undefined;
  const conceptsLibrary = concepts.data?.libraryId;
  const listed = (includeEmpty: boolean) =>
    keywordGroupList(now?.index?.groups ?? [], list ?? [], {
      includeEmpty,
      ...(provenance === undefined ? {} : { provenance }),
    });
  // biome-ignore lint/correctness/useExhaustiveDependencies: what `listed` reads
  const rows = useMemo(() => listed(true), [now, list, provenance]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: what `listed` reads
  const groups = useMemo(() => listed(false), [now, list, provenance]);
  const projectItems = useMemo(
    () => projectItemsOf(rows, conceptsLibrary, provenance, libraryId ?? null),
    [rows, conceptsLibrary, provenance, libraryId],
  );
  const projectRows = useMemo(
    () =>
      rows.filter((row) => {
        const item = projectItems.get(row.id);
        return item !== undefined && inProject(item.state);
      }),
    [rows, projectItems],
  );
  // With one library in the project "every library" is that library, and the mockups name it.
  const location =
    libraryId === null && path.length === 1 ? path[0] : path.find((item) => item.id === libraryId);
  const scope =
    location === undefined
      ? libraryId === null
        ? t`All libraries`
        : (libraryId ?? "")
      : nameOf(location);
  const readOnly =
    location !== undefined && isReadOnly(location) ? t`${scope} is read-only` : undefined;
  return useMemo(
    () => ({
      loading: !off && (now === undefined || (list === undefined && concepts.error === undefined)),
      error: now?.error,
      index: now?.index,
      sources: now?.sources,
      concepts: list,
      conceptsError: list === undefined ? concepts.error : undefined,
      provenance,
      libraryId: libraryId ?? null,
      scope,
      readOnly,
      rows,
      groups,
      projectItems,
      projectRows,
    }),
    [
      off,
      now,
      list,
      concepts.error,
      provenance,
      libraryId,
      scope,
      readOnly,
      rows,
      groups,
      projectItems,
      projectRows,
    ],
  );
}

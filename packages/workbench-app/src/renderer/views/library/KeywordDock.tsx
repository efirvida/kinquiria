import { normalizeKeyword } from "@kinquiria/library/keywords";
import { useEffect, useMemo, useRef, useState } from "react";
import { refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { ShowMore } from "../../ui/ShowMore";
import { Unavailable, unavailableBecause } from "../../ui/Unavailable";
import type { KeywordScreenState } from "./Keywords";
import {
  type KeywordListRow,
  type KeywordMember,
  keywordGroupList,
  keywordOptions,
  type ProvenanceIndex,
  provenanceIndex,
  provenanceParts,
} from "./keyword-group-list";
import { buildKeywordIndex, type ConceptView, collectKeywordSources } from "./keywords";
import { ProjectToggle } from "./ProjectToggle";
import { keywordItem, type ProjectItem, singleItem } from "./project-selection";
import { ReferenceModal } from "./ReferenceModal";
import { TermEditor } from "./TermEditor";
import { authorYear } from "./taxonomy-editor";
import { inLibrary, saveTerm, type TermDraft, termDraft } from "./term-editor";
import { isReadOnly, type Location, type SourceRow } from "./types";
import { useAskVariants } from "./useAskVariants";

const messageOf = (failure: unknown) =>
  failure instanceof Error ? failure.message : String(failure);
const dayOf = (ts: string) => ts.slice(0, 10);
const DOCUMENTS_SHOWN = 5;

/**
 * The list of documents shared by the Keywords dock and the vocabulary map's Connection panel (keyword-dock.js
 * `documentList`): five rows, then "Show all N" / "Show fewer"; a title opens the reference in a modal. `resetKey` folds the
 * list again when the panel moves to another subject; `cite` writes the citation before the title.
 */
export function DocumentsList({
  sources,
  listId,
  moreId,
  resetKey,
  cite = false,
}: {
  sources: readonly SourceRow[];
  listId: string;
  moreId: string;
  resetKey: string;
  cite?: boolean;
}) {
  const [expanded, setExpanded] = useState<string>();
  const [reference, setReference] = useState<string>();
  const showAll = expanded === resetKey;
  const shown = showAll ? sources : sources.slice(0, DOCUMENTS_SHOWN);
  return (
    <>
      <ul className="kt-docs" id={listId}>
        {shown.map((source) => (
          <li key={source.qualifiedRef}>
            {cite && <span className="kt-cite">{authorYear(source.firstAuthor, source.year)}</span>}
            <button
              className="kt-doc"
              type="button"
              aria-haspopup="dialog"
              onClick={() => setReference(source.qualifiedRef)}
            >
              {source.title || source.qualifiedRef}
            </button>
          </li>
        ))}
      </ul>
      <ShowMore
        id={moreId}
        expanded={showAll}
        controls={listId}
        collapsedLabel={`Show all ${sources.length}`}
        expandedLabel="Show fewer"
        hidden={sources.length <= DOCUMENTS_SHOWN}
        onToggle={() => setExpanded(showAll ? undefined : resetKey)}
      />
      {reference && (
        <ReferenceModal qualifiedRef={reference} onClose={() => setReference(undefined)} />
      )}
    </>
  );
}

/** The origins of the documents of a keyword or of one of its variants (keywords.html `.kt-prov`). */
export function Provenance({
  row,
}: {
  row: Pick<KeywordMember, "extracted" | "inferred" | "manual" | "written">;
}) {
  const parts = provenanceParts(row);
  return (
    <span className="kt-prov">
      {parts.length === 0 && (
        <span>{row.written ? "manual, no documents yet" : "0 extracted"}</span>
      )}
      {parts.map(({ kind, count }) =>
        kind === "extracted" ? (
          <span key={kind} title="Extracted from the sources’ metadata">
            {count} extracted
          </span>
        ) : kind === "inferred" ? (
          <span
            key={kind}
            className="is-inferred"
            title="Inferred by the agent, not declared by the authors"
          >
            <Icon name="sparkle" />
            {count} inferred
          </span>
        ) : (
          <span key={kind} title="Written by you">
            <Icon name="user" />
            {count} manual
          </span>
        ),
      )}
    </span>
  );
}

/**
 * The keywords of one library as the Keywords view reads them: the sources with their keywords, the preferred terms,
 * the origins of each keyword and what the project selected (ADR-0038). `libraryId` undefined reads nothing yet.
 * Keywords and Taxonomy both need this state for the keyword panel and for the term editor.
 */
export function useKeywordLibrary(path: readonly Location[], libraryId: string | undefined) {
  const bridge = useBridge();
  const [state, setState] = useState<KeywordScreenState>({ loading: true });
  const [revision, setRevision] = useState(0);
  // Any change event drops the sources a load is still reading (project_changed); the load starts again until the changes stop.
  const restarts = useRef(0);
  const [concepts, setConcepts] = useState<{
    readonly list?: readonly ConceptView[];
    readonly libraryId?: string;
    readonly error?: string;
  }>({});
  const [conceptRevision, setConceptRevision] = useState(0);
  const origins = useRequest("keywords.provenance", libraryId === undefined ? null : { libraryId });
  useEvent("keywords.changed", origins.reload);
  useEvent("library.changed", origins.reload);
  const provenance = useMemo<ProvenanceIndex | undefined>(
    () => (origins.data === undefined ? undefined : provenanceIndex(origins.data.keywords)),
    [origins.data],
  );
  const pathKey = JSON.stringify(path.map(({ id, status }) => [id, status]));
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey stands for path
  const sourceLibraryIds = useMemo(
    () =>
      path
        .filter((location) => location.status === "ok" || location.status === "unnamed")
        .map((location) => location.id),
    [path, pathKey],
  );
  useEvent("project.changed", () => {
    setRevision((value) => value + 1);
    setConceptRevision((value) => value + 1);
  });
  useEvent("vocabulary.changed", () => setConceptRevision((value) => value + 1));
  // The project's selection moved: the terms carry what the project selected, so read them again.
  useEvent("keywords.changed", () => setConceptRevision((value) => value + 1));
  useEvent("library.changed", ({ libraryId: changedId }) => {
    if (libraryId === changedId) setRevision((value) => value + 1);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathKey and revision reload the sources
  useEffect(() => {
    if (libraryId === undefined) return;
    let current = true;
    const controller = new AbortController();
    setState({ loading: true });
    void collectKeywordSources(bridge, { libraryId }, sourceLibraryIds, controller.signal).then(
      (rows) => {
        restarts.current = 0;
        if (current) setState({ index: buildKeywordIndex(rows), sources: rows, loading: false });
      },
      (failure: unknown) => {
        if (!current || controller.signal.aborted) return;
        if (refusalOf(failure).code === "project_changed" && restarts.current < 30) {
          restarts.current++;
          setTimeout(() => current && setRevision((value) => value + 1), 300);
          return;
        }
        setState({ loading: false, error: messageOf(failure) });
      },
    );
    return () => {
      current = false;
      controller.abort();
    };
  }, [bridge, libraryId, pathKey, revision, sourceLibraryIds]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: conceptRevision reloads the vocabulary
  useEffect(() => {
    if (libraryId === undefined) return;
    let current = true;
    void bridge.request("vocabulary.concepts.list", { libraryId }).then(
      (result) => {
        if (current)
          setConcepts({
            list: result.concepts,
            ...(result.libraryId === undefined ? {} : { libraryId: result.libraryId }),
          });
      },
      (failure: unknown) => {
        if (current) setConcepts({ error: messageOf(failure) });
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, conceptRevision, libraryId]);
  const location = path.find((item) => item.id === libraryId);
  const scope = location?.name || location?.id || libraryId || "the library";
  const groups = useMemo(
    () =>
      keywordGroupList(state.index?.groups ?? [], concepts.list ?? [], {
        includeEmpty: false,
        ...(provenance === undefined ? {} : { provenance }),
      }),
    [state.index, concepts.list, provenance],
  );
  const projectItems = useMemo(() => {
    const items = new Map<string, ProjectItem>();
    for (const group of groups) {
      const concept = group.concept;
      if (concept !== undefined)
        items.set(
          group.id,
          singleItem(
            group.label,
            concepts.libraryId === undefined
              ? undefined
              : { libraryId: concepts.libraryId, kind: "term", id: concept.id },
            concept.inProject,
          ),
        );
      else {
        const known = provenance?.get(group.normalForm)?.libraries;
        items.set(
          group.id,
          keywordItem(
            group.label,
            group.normalForm,
            known ?? (libraryId === undefined ? [] : [{ libraryId }]),
          ),
        );
      }
    }
    return items;
  }, [groups, concepts.libraryId, provenance, libraryId]);
  const screen = useMemo<KeywordScreenState>(
    () => ({
      ...state,
      includeEmptyGroups: false,
      scope,
      libraryId: libraryId ?? null,
      ...(location !== undefined && isReadOnly(location)
        ? { readOnly: `${scope} is read-only: this project reads it and never writes to it.` }
        : {}),
      rowCount: groups.length,
      projectItems,
      ...(provenance === undefined ? {} : { provenance }),
      ...(concepts.list === undefined ? {} : { concepts: concepts.list }),
      ...(concepts.error === undefined ? {} : { conceptsError: concepts.error }),
    }),
    [state, concepts, libraryId, scope, provenance, groups.length, projectItems, location],
  );
  return { state: screen, groups };
}

/** The one preferred term editor, saving to the vocabulary the way Keywords does. */
export function KeywordTermEditor({
  draft,
  state,
  scope,
  onCancel,
  onSaved,
}: {
  draft: TermDraft;
  state: KeywordScreenState;
  scope: string;
  onCancel(): void;
  onSaved(): void;
}) {
  const bridge = useBridge();
  const concepts = state.concepts ?? [];
  const keywords = useMemo(
    () => keywordOptions(state.index?.groups ?? [], concepts, state.provenance),
    [state.index, concepts, state.provenance],
  );
  return (
    <TermEditor
      title={draft.conceptId ? "Edit preferred term" : "New preferred term"}
      draft={draft}
      keywords={keywords}
      concepts={concepts}
      scope={scope}
      onCancel={onCancel}
      onSave={async ({ name, variants }) => {
        await saveTerm(
          inLibrary(
            (method, params) =>
              bridge.request(method as "vocabulary.concept.bind", params as never),
            state.libraryId,
          ),
          { ...draft, name, variants },
          concepts,
        );
        onSaved();
      }}
    />
  );
}

/**
 * The dock panel of ONE keyword or preferred term (docs/design/mockups/keyword-dock.js): summary, variants, documents,
 * history, and the actions. Keywords and Taxonomy (a keyword of a theme) show the same panel. It opens its own preferred
 * term editor and reference modal, as the mockup's component does.
 */
export function KeywordDock({
  state,
  group,
  project,
}: {
  state: KeywordScreenState;
  group: KeywordListRow | undefined;
  project: ProjectItem | undefined;
}) {
  const [editing, setEditing] = useState<TermDraft>();
  const { asking, outcomeOf, ask: startAsk } = useAskVariants(state.libraryId ?? null);
  // The references of a keyword are the ones that print it and the ones a person wrote or attached it to (ADR-0057).
  const listed = useRequest(
    "keywords.documents",
    state.libraryId === undefined || group === undefined
      ? null
      : {
          ...(state.libraryId === null ? {} : { libraryId: state.libraryId }),
          normalForms: [...group.forms],
        },
  );
  useEvent("keywords.changed", listed.reload);
  useEvent("library.changed", listed.reload);
  if (state.loading) return <Unavailable title="Keyword">Keywords are loading.</Unavailable>;
  if (state.error || state.conceptsError)
    return <Unavailable title="Keyword">{state.error ?? state.conceptsError}</Unavailable>;
  if (state.concepts === undefined)
    return <Unavailable title="Keyword">Preferred terms are loading.</Unavailable>;
  if (!group) return <Unavailable title="Keyword">Select a keyword to inspect it.</Unavailable>;
  // A preferred term is asked for by the normal form of its name; a keyword by its own.
  const subject = group.concept ? normalizeKeyword(group.concept.preferredLabel) : group.normalForm;
  const outcome = outcomeOf(group.id);
  const ask = () => startAsk(group.id, subject);
  const term = group.kind === "term";
  const concept = group.concept;
  const listedRefs =
    listed.data === undefined
      ? undefined
      : new Set(listed.data.documents.map((document) => document.qualifiedRef));
  const documents = (state.sources ?? []).filter((source) =>
    (listedRefs ?? group.sources).has(source.qualifiedRef),
  );
  const printed = group.members.flatMap((member) => member.printed);
  const asserted = term
    ? []
    : (state.provenance?.get(group.normalForm)?.assertions ?? [])
        .slice()
        .sort((a, b) => (a.ts < b.ts ? 1 : -1));
  const history = [
    ...(concept?.history ?? [])
      .slice()
      .reverse()
      .map((event) => ({ ts: event.ts, text: `${event.detail} · ${event.approvedBy}` })),
    ...asserted.map((event) => ({
      ts: event.ts,
      text: event.origin === "manual" ? `Written by ${event.by}` : `Inferred · ${event.by}`,
    })),
  ];
  const edit = () =>
    setEditing(termDraft(group.forms, state.concepts ?? [], term ? concept : undefined));
  return (
    <div id="kd-single">
      <div className="dock-head">
        <h2 className="kt-title">
          <Icon name={term ? "layers" : "tag"} />
          <span title={group.label}>{group.label}</span>
        </h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          aria-disabled="true"
          disabled
          title={unavailableBecause("Additional keyword actions are not exposed by the server.")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll">
        <section className="ref-sec kt-summary" aria-label="Summary">
          <p className="kt-kind" id="kd-kind">
            {term
              ? `Preferred term · ${group.forms.length} variants`
              : "Keyword · not in a preferred term"}
          </p>
          <dl className="kt-facts">
            <div>
              <dt>Documents</dt>
              <dd className="tnum" id="kd-docs">
                {group.sourceCount}
              </dd>
            </div>
            <div>
              <dt>Provenance</dt>
              <dd id="kd-prov">
                <Provenance row={group} />
              </dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd className="kt-project-fact">
                {project !== undefined && <ProjectToggle variant="dock" item={project} />}
              </dd>
            </div>
          </dl>
          {project !== undefined && <ProjectToggle variant="cites" item={project} />}
        </section>
        <section className="ref-sec" aria-labelledby="kd-variants">
          <h3 className="ref-label" id="kd-variants">
            <span id="kd-variants-label">{term ? "Variants" : "Printed as"}</span>{" "}
            <span className="count">{term ? group.forms.length : printed.length}</span>
            <button
              className="btn btn-sm"
              type="button"
              id="edit-term"
              onClick={edit}
              {...(state.readOnly === undefined
                ? {}
                : { disabled: true, title: unavailableBecause(state.readOnly) })}
            >
              <Icon name="pencil" />
              <span>{term ? "Edit…" : "Add to a preferred term…"}</span>
            </button>
          </h3>
          <ul className="kt-list" id="kd-variant-rows">
            {term ? (
              group.members.map((member) => (
                <li key={member.form}>
                  <span className="kt-li-main">
                    <span className="kt-li-name">{member.label}</span>
                    {member.printed.length > 0 && (
                      <span className="kt-printed">Printed as {member.printed.join(", ")}</span>
                    )}
                  </span>
                  <span className="kt-count tnum">{member.count}</span>
                </li>
              ))
            ) : printed.length > 0 ? (
              printed.map((label) => (
                <li key={label}>
                  <span className="kt-li-main">
                    <span className="kt-li-name">{label}</span>
                  </span>
                </li>
              ))
            ) : (
              <li>
                <span className="meta">You wrote this keyword; no source prints it.</span>
              </li>
            )}
          </ul>
        </section>
        <section className="ref-sec" aria-labelledby="kd-documents">
          <h3 className="ref-label" id="kd-documents">
            Documents <span className="count">{documents.length}</span>
          </h3>
          <DocumentsList
            sources={documents}
            listId="group-documents"
            moreId="kd-docs-more"
            resetKey={group.id}
          />
        </section>
        <section className="ref-sec" aria-labelledby="kd-hist">
          <h3 className="ref-label" id="kd-hist">
            History <span className="count">{history.length}</span>
          </h3>
          <ul className="hist" id="kd-hist-rows">
            {history.length === 0 ? (
              <li className="keyword-history-unavailable">
                <span className="meta">
                  No history is recorded for a keyword that is not in a preferred term.
                </span>
              </li>
            ) : (
              history.map((event, position) => (
                <li key={`${event.ts}\n${event.text}`}>
                  <time>{dayOf(event.ts)}</time>
                  <span className={position === 0 ? "is-now" : undefined}>{event.text}</span>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>
      <div className="dock-foot has-note">
        <button
          className="btn btn-ghost btn-ask"
          type="button"
          disabled={asking || state.readOnly !== undefined}
          {...(state.readOnly !== undefined
            ? { title: unavailableBecause(state.readOnly) }
            : outcome?.state === "unavailable"
              ? { "aria-disabled": true, title: outcome.reason }
              : {
                  title:
                    "Starts an agent task. Its answer arrives as proposals in the review queue.",
                })}
          onClick={outcome?.state === "unavailable" ? undefined : ask}
        >
          <Icon name="sparkle" />
          Ask the agent for variants
        </button>
        {outcome?.state === "unavailable" || outcome?.state === "failed" ? (
          <span className="meta" role="alert">
            {outcome.reason}
          </span>
        ) : (
          <span className="meta" role="status">
            {outcome?.state === "started" ? "Started. " : ""}Answers arrive as{" "}
            <a href={HREF["review-queue"]}>proposals in the queue</a>.
          </span>
        )}
      </div>
      {editing && (
        <KeywordTermEditor
          draft={editing}
          state={state}
          scope={state.scope ?? "the project"}
          onCancel={() => setEditing(undefined)}
          onSaved={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}

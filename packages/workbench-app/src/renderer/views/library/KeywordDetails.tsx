import { normalizeKeyword } from "@kinquiria/library/keywords";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useMemo, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { type BuildTerm, goBuild, HREF } from "../../route";
import { copyText } from "../../ui/clipboard";
import { isoDay } from "../../ui/day";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { ShowMore } from "../../ui/ShowMore";
import { Unavailable } from "../../ui/Unavailable";
import { wordsOf } from "../discover/query";
import { askVariants } from "./ask-variants";
import { type KeywordListRow, keywordOptions } from "./keyword-group-list";
import { ProjectButton, ProjectLine, ProjectUses, useProjectChange } from "./ProjectToggle";
import { inProject, type ProjectItem, type ProjectRef } from "./project-selection";
import { ReferenceModal } from "./ReferenceModal";
import { TermEditor } from "./TermEditor";
import { authorYear } from "./taxonomy-editor";
import { inLibrary, saveTerm, type TermDraft, termDraft } from "./term-editor";
import type { SourceRow } from "./types";
import type { Vocabulary } from "./useVocabulary";
import { Origin, QueueLink, useSay } from "./vocabulary-ui";

const DOCUMENTS_SHOWN = 5;

/**
 * The list of references shared by the Details of a keyword and of a connection of the map (keyword-dock.js
 * `documentList`): five rows, then "Show all N" / "Show fewer"; a title opens the reference in a window. `resetKey` folds
 * the list again when the panel moves to another subject; `cite` writes the citation before the title.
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
  const { t } = useLingui();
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
        collapsedLabel={t`Show all ${sources.length}`}
        expandedLabel={t`Show fewer`}
        hidden={sources.length <= DOCUMENTS_SHOWN}
        onToggle={() => setExpanded(showAll ? undefined : resetKey)}
      />
      {reference && (
        <ReferenceModal qualifiedRef={reference} onClose={() => setReference(undefined)} />
      )}
    </>
  );
}

/** The one preferred term editor, saving to the vocabulary it is given. */
export function KeywordTermEditor({
  draft,
  vocabulary,
  onClose,
  onSaved,
}: {
  draft: TermDraft;
  vocabulary: Vocabulary;
  onClose(): void;
  onSaved?: (() => void) | undefined;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const concepts = vocabulary.concepts ?? [];
  const keywords = useMemo(
    () => keywordOptions(vocabulary.index?.groups ?? [], concepts, vocabulary.provenance),
    [vocabulary.index, concepts, vocabulary.provenance],
  );
  return (
    <TermEditor
      title={draft.conceptId ? t`Edit preferred term` : t`New preferred term`}
      draft={draft}
      keywords={keywords}
      concepts={concepts}
      scope={vocabulary.scope}
      onCancel={onClose}
      onSave={async ({ name, variants }) => {
        await saveTerm(
          inLibrary(
            (method, params) =>
              bridge.request(method as "vocabulary.concept.bind", params as never),
            vocabulary.libraryId,
          ),
          { ...draft, name, variants },
          concepts,
        );
        onSaved?.();
        onClose();
      }}
    />
  );
}

/** What a row searches in Discover: a preferred term searches its variants too. */
export const buildTermOf = (row: KeywordListRow): BuildTerm =>
  row.kind === "term"
    ? { name: row.label, kind: "concept", labels: row.members.map((member) => member.label) }
    : { name: row.label, kind: "keyword" };

const SCHEME = { keyword: "kw", term: "term", theme: "theme" } as const;
/** How the project names a keyword, a term or a theme of a library (ADR-0038 decision 5). */
export const refText = (ref: ProjectRef): string =>
  `${SCHEME[ref.kind]}:${ref.libraryId}/${ref.id}`;
/** The link a note, a map or a manuscript uses for it. */
export const noteLink = (ref: ProjectRef): string => `[[${refText(ref)}]]`;

/** The row of a "…" menu that copies that link and says so. */
export function useCopyLink() {
  const { t } = useLingui();
  const { say } = useSay();
  return (ref: ProjectRef | undefined): readonly MenuRow[] =>
    ref === undefined
      ? []
      : [
          {
            label: t`Copy a link for notes`,
            icon: "copy",
            run: () => {
              const link = noteLink(ref);
              void copyText(link).then(() =>
                say(
                  <Trans>
                    Copied: <code>{link}</code>
                  </Trans>,
                ),
              );
            },
          },
        ];
}

/** The notes that have a tag which is one of these names (P25). */
function NotesFold({ names }: { names: readonly string[] }) {
  const { t } = useLingui();
  const notes = useRequest("notes.list", {});
  useEvent("project.changed", notes.reload);
  const wanted = new Set(names.map(normalizeKeyword));
  const tagged = (notes.data?.notes ?? []).filter((note) =>
    note.tags.some((tag) => wanted.has(normalizeKeyword(tag))),
  );
  return (
    <Fold label={t`Notes`} end={<span className="meta tnum">{tagged.length}</span>}>
      {tagged.length === 0 ? (
        <p className="ref-line">
          <Trans>No note has this tag.</Trans>
        </p>
      ) : (
        <ul className="kt-list">
          {tagged.map((note) => (
            <li key={note.path}>
              <a className="wikilink-text" href={HREF.map}>
                {note.name}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}

export { NotesFold };

export type KeywordPage = "keywords" | "taxonomy" | "map";

/**
 * The Details of ONE keyword or preferred term (keyword-dock.js): what it is, whether the project has it, and folded, its
 * variants, references, notes, uses and history. Keywords, Taxonomy (a keyword of a theme) and the map show the same one.
 */
export function KeywordDetails({
  vocabulary,
  row,
  page,
  onShow,
  extra,
}: {
  vocabulary: Vocabulary;
  row: KeywordListRow | undefined;
  page: KeywordPage;
  /** Opens the row in the list of keywords or on the map. */
  onShow(page: "keywords" | "map", row: KeywordListRow): void;
  /** Folded sections of the page itself, put first (the map: Appears together with). */
  extra?: ReactNode;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say, sayAsked, fail } = useSay();
  const copyLink = useCopyLink();
  const change = useProjectChange();
  const [editing, setEditing] = useState<TermDraft>();
  const { libraryId, readOnly } = vocabulary;
  const inThis = libraryId === null ? {} : { libraryId };
  // The references of a keyword are the ones that print it and the ones it was given to: by a person, or by
  // the agent and accepted (ADR-0057).
  const listed = useRequest(
    "keywords.documents",
    row === undefined ? null : { ...inThis, normalForms: [...row.forms], inferred: true },
  );
  useEvent("keywords.changed", listed.reload);
  useEvent("library.changed", listed.reload);
  if (vocabulary.loading)
    return <Unavailable title={t`Details`}>{t`Loading keywords…`}</Unavailable>;
  const failure = vocabulary.error ?? vocabulary.conceptsError;
  if (failure !== undefined) return <Unavailable title={t`Details`}>{failure}</Unavailable>;
  if (row === undefined) return null;
  const { concept, members } = row;
  const isTerm = concept !== undefined;
  const project: ProjectItem | undefined = vocabulary.projectItems.get(row.id);
  const refs = new Set(
    listed.data?.documents.map((document) => document.qualifiedRef) ?? row.sources,
  );
  const documents = (vocabulary.sources ?? []).filter((source) => refs.has(source.qualifiedRef));
  const printed = members.flatMap((member) => member.printed);
  const history = isTerm
    ? concept.history
        .map(({ ts, detail, approvedBy }) => ({ ts, text: `${detail} · ${approvedBy}` }))
        .reverse()
    : (vocabulary.provenance?.get(row.normalForm)?.assertions ?? [])
        .map(({ ts, origin, by }) => ({
          ts,
          text:
            origin === "manual" ? t`Added by ${by}` : t`Suggested by the agent, accepted by ${by}`,
        }))
        .sort((a, b) => (a.ts < b.ts ? 1 : -1));

  // A preferred term is asked for by the normal form of its name; a keyword by its own.
  const ask = async () => {
    const outcome = await askVariants(
      (method, params) => bridge.request(method, params),
      isTerm ? normalizeKeyword(concept.preferredLabel) : row.normalForm,
      libraryId,
    );
    if (outcome.state !== "started") return fail(new Error(outcome.reason));
    sayAsked(
      <Trans>
        The agent is reading{" "}
        {plural(documents.length, { one: "# reference", other: "# references" })} of {row.label}.
        The variants it finds will wait in <QueueLink />.
      </Trans>,
      outcome.taskId,
    );
  };
  const searched = wordsOf(buildTermOf(row), "concepts");
  // A term with fewer than two variants is not one any more: taking out all but one splits it.
  const split = async () => {
    if (!isTerm) return;
    const { id, forms, preferredLabel } = concept;
    try {
      for (const form of forms.slice(1))
        await bridge.request("vocabulary.concept.unbind", { ...inThis, conceptId: id, form });
      say(
        t`${preferredLabel} is now ${plural(forms.length, { one: "# separate keyword", other: "# separate keywords" })}.`,
        () =>
          bridge.request("vocabulary.concept.bind", {
            ...inThis,
            forms: [...forms],
            preferredLabel,
          }),
      );
    } catch (error) {
      fail(error);
    }
  };
  const cited = project !== undefined && !project.state.selected && inProject(project.state);
  const menu = (): readonly MenuRow[] => [
    {
      label: t`Search literature with it…`,
      icon: "search",
      run: () => goBuild([buildTermOf(row)]),
    },
    ...(page === "keywords"
      ? []
      : [
          {
            label: t`Show in Keywords`,
            icon: "tag" as const,
            run: () => onShow("keywords", row),
          },
        ]),
    ...(page === "map"
      ? []
      : [
          {
            label: t`Show on the map`,
            icon: "scatter" as const,
            run: () => onShow("map", row),
          },
        ]),
    ...copyLink(project?.refs[0]),
    // Chosen as well as cited, it stays when the citations go.
    ...(cited
      ? [
          {
            label: t`Add to project`,
            icon: "pin" as const,
            run: () => void change.run({ action: "add", refs: project.refs }),
          },
        ]
      : []),
    ...(readOnly === undefined
      ? [
          {
            label: t`Ask the agent for variants`,
            icon: "sparkle" as const,
            agent: true as const,
            run: () => void ask(),
          },
          ...(isTerm
            ? [
                "-" as const,
                {
                  label: t`Split into ${row.forms.length} keywords`,
                  icon: "split" as const,
                  run: () => void split(),
                },
              ]
            : []),
        ]
      : []),
  ];

  return (
    <div className="dock-scroll ref-scroll" id="kd-single" key={row.id}>
      <section className="ref-sec" aria-labelledby="kd-name">
        <div className="ref-kind">
          <span className="chip">
            <Icon name={isTerm ? "layers" : "tag"} />
            {isTerm ? <Trans>Preferred term</Trans> : <Trans>Keyword</Trans>}
          </span>
          <div className="menu-anchor kt-more-anchor">
            <MenuButton
              id="kd-more"
              label={t`More about this keyword`}
              title={t`More`}
              rows={menu}
            />
          </div>
        </div>
        <h2 className="ref-title" id="kd-name">
          {row.label}
        </h2>
        <div className="kt-line">
          <span>{t`${plural(row.sourceCount, { one: "# reference", other: "# references" })}`}</span>
          <Origin row={row} />
        </div>
        {project !== undefined && <ProjectLine item={project} />}
        <div className="ref-actions">
          {project !== undefined && <ProjectButton item={project} />}
          <button
            className="btn"
            type="button"
            id="edit-term"
            aria-haspopup="dialog"
            disabled={readOnly !== undefined}
            title={readOnly}
            onClick={() => setEditing(termDraft(row.forms, vocabulary.concepts ?? [], concept))}
          >
            <Icon name={isTerm ? "pencil" : "layers"} />
            {isTerm ? <Trans>Edit…</Trans> : <Trans>Add to a term…</Trans>}
          </button>
        </div>
        {readOnly !== undefined && (
          <p className="kt-line">
            <Icon name="lock" />
            {readOnly}
          </p>
        )}
      </section>
      {extra}
      <Fold
        label={isTerm ? t`Variants` : t`Printed as`}
        end={<span className="meta tnum">{isTerm ? members.length : printed.length}</span>}
        opened={isTerm && page === "keywords"}
      >
        <ul className="kt-list" id="kd-variant-rows">
          {isTerm ? (
            members.map((member) => (
              <li key={member.form}>
                <span className="kt-li-main">
                  <span className="kt-li-name">{member.label}</span>
                  {member.printed.length > 0 && (
                    <span className="kt-printed">
                      <Trans>Printed as {member.printed.join(", ")}</Trans>
                    </span>
                  )}
                </span>
                <span className="kt-count tnum">{member.count}</span>
              </li>
            ))
          ) : printed.length > 0 ? (
            printed.map((label) => (
              <li key={label}>
                <span className="kt-li-name">{label}</span>
              </li>
            ))
          ) : (
            <li>
              <span className="meta">
                {row.written ? (
                  <Trans>You wrote this keyword; no reference prints it.</Trans>
                ) : (
                  <Trans>No reference prints it.</Trans>
                )}
              </span>
            </li>
          )}
        </ul>
      </Fold>
      {page !== "map" && (
        <Fold
          label={t`Words a search uses`}
          end={<span className="meta tnum">{searched.length}</span>}
        >
          <ul className="kt-list" id="kd-search-words">
            {searched.map((word) => (
              <li key={word}>
                <span className="kt-li-name">{word}</span>
              </li>
            ))}
          </ul>
          {searched.length > 1 && (
            <p className="ref-line">
              <Trans>A work with any of them is found.</Trans>
            </p>
          )}
        </Fold>
      )}
      <Fold
        label={t`References`}
        end={<span className="meta tnum">{documents.length}</span>}
        id="kd-references"
      >
        <DocumentsList
          sources={documents}
          listId="group-documents"
          moreId="kd-docs-more"
          resetKey={row.id}
        />
      </Fold>
      {/* On the map, Details says what is linked; the rest is one step away in Keywords. */}
      {page !== "map" && (
        <>
          <NotesFold names={[row.label, ...row.forms]} />
          {project !== undefined && (
            <Fold
              label={t`Used in`}
              end={<span className="meta tnum">{project.state.cited.length}</span>}
            >
              <ProjectUses item={project} />
            </Fold>
          )}
          <Fold label={t`History`} end={<span className="meta tnum">{history.length}</span>}>
            {history.length === 0 ? (
              <p className="ref-line">
                <Trans>Nobody has changed it.</Trans>
              </p>
            ) : (
              <ul className="hist" id="kd-hist-rows">
                {history.map((event) => (
                  <li key={`${event.ts}\n${event.text}`}>
                    <time>{isoDay(event.ts)}</time>
                    <span>{event.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </Fold>
        </>
      )}
      {editing !== undefined && (
        <KeywordTermEditor
          draft={editing}
          vocabulary={vocabulary}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}

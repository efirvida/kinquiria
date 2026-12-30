import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useReading, useRequest } from "../../bridge/bridge";
import { isDesktop } from "../../bridge/native";
import { excerpt, pageLabel } from "../../pdf/anchor";
import { readerHref } from "../../pdf/target";
import type { Annotation } from "../../pdf/types";
import { goClaim, goFile, goReference } from "../../route";
import { AgentButton } from "../../ui/AgentModel";
import { ClaimChip } from "../../ui/ClaimChip";
import { isoDay } from "../../ui/day";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { kindLabel } from "./bibliometrics-data";
import { HowCited } from "./HowCited";
import { KeywordPicker } from "./KeywordPicker";
import { Reading } from "./Reading";
import { Themes } from "./Themes";
import { TypedCaption, TypedChip } from "./TypedChip";
import { providerName, type SourceDetail } from "./types";

type Detail = SourceDetail;
type Metadata = Detail["metadata"];

const identifier = (metadata: Metadata, scheme: string) =>
  metadata.identifiers.find((id) => id.scheme === scheme)?.value;
export const doiOf = (detail: Detail | undefined) =>
  detail === undefined ? undefined : identifier(detail.metadata, "doi");

/** What can be done with the reference on show, and what is being done to it. */
export interface DetailActions {
  /** Asks the sources again for what is missing. */
  complete(ref: string): void;
  getFullText(ref: string): void;
  attach(ref: string): void;
  edit(ref: string): void;
  copy(ref: string, text: string): void;
  /** Opens the dock's Agent tab with this reference as its context; absent where there is no dock. */
  ask?: ((detail: Detail) => void) | undefined;
  /** Shows a claim here, where the reference is; without it the claim opens in Claims. */
  openClaim?: ((id: string) => void) | undefined;
  readOnly(ref: string): boolean;
  /** `complete` or `fulltext`, while one of them runs. */
  busy: "complete" | "fulltext" | undefined;
}

/**
 * One reference, for the dock's Details tab, the reference window and the reader's dock (library.html `#ref-body`):
 * what it is, how to read it, its abstract, and folded sections that say in their title what they hold.
 */
export function ReferenceDetail({
  detail,
  actions,
  notice,
  menu,
  remove,
  inReader = false,
  roomy = false,
}: {
  detail: Detail;
  actions: DetailActions;
  /** What the last action did, above the reference. */
  notice?: ReactNode;
  /** The "…" button. */
  menu?: ReactNode;
  /** The button that takes the reference out of its library, where the "…" does not. */
  remove?: ReactNode;
  /** The reader shows the PDF and the notes in places of its own. */
  inReader?: boolean;
  /** A window of its own: the abstract is whole and the details are open. */
  roomy?: boolean;
}) {
  const { t, i18n } = useLingui();
  const { metadata, qualifiedRef: ref } = detail;
  const pdf = detail.files.find((file) => file.kind === "PDF");
  const pdfs = detail.files.filter((file) => file.kind === "PDF").length;
  const readOnly = actions.readOnly(ref);
  const kind = (
    <div className="ref-kind">
      <span className="chip" id="ref-kind">
        <Icon name="file-text" />
        <span>{kindLabel(metadata.workKind ?? "unknown")}</span>
      </span>
      {metadata.added !== undefined && !inReader && (
        <span className="meta" id="ref-added">
          {t`Added ${isoDay(metadata.added)}`}
        </span>
      )}
      {menu}
    </div>
  );
  return (
    <>
      <div id="ref-notice">{notice}</div>
      {!inReader && kind}
      <section className="ref-sec" aria-labelledby="ref-title">
        {inReader && kind}
        <h2 className="ref-title" id="ref-title">
          {metadata.title}
        </h2>
        <Authors metadata={metadata} />
        <p className="ref-line">
          {[
            metadata.venue,
            metadata.year,
            metadata.citedBy === undefined
              ? t`citations unknown`
              : t`cited by ${i18n.number(metadata.citedBy.count)}`,
          ]
            .filter((part) => part !== undefined)
            .join(" · ")}
        </p>
        <State detail={detail} actions={actions} />
        <div className="ref-actions">
          {inReader ? null : pdf !== undefined ? (
            <a
              className="btn btn-primary"
              href={readerHref({ ref, ...(pdfs > 1 ? { byteHash: pdf.byteHash } : {}) })}
            >
              <Icon name="book-open" />
              <Trans>Open PDF</Trans>
            </a>
          ) : (
            !readOnly && (
              <button
                className="btn btn-primary"
                type="button"
                title={t`Open copies, and what your network can already read`}
                aria-busy={actions.busy === "fulltext"}
                disabled={actions.busy !== undefined}
                onClick={() => actions.getFullText(ref)}
              >
                <Icon name="download" />
                {actions.busy === "fulltext" ? t`Looking…` : t`Get full text`}
              </button>
            )
          )}
          {actions.ask !== undefined && (
            <AgentButton
              className="btn"
              id="ref-ask"
              title={t`Starts with this reference as context`}
              onClick={() => actions.ask?.(detail)}
            >
              <Icon name="sparkle" className="ico-agent" />
              <Trans>Ask the agent</Trans>
            </AgentButton>
          )}
        </div>
      </section>
      <Reading key={`reading:${ref}`} reference={ref} />
      <Abstract key={ref} text={metadata.abstract} whole={roomy} />
      {!inReader && <Notes detail={detail} />}
      <Fold
        label={t`Keywords`}
        end={<span className="meta">{new Set(metadata.keywords).size}</span>}
      >
        {metadata.keywords.length === 0 ? (
          <p className="muted">
            <Trans>None known.</Trans>
          </p>
        ) : (
          <KeywordPicker
            key={ref}
            labels={metadata.keywords}
            libraryId={detail.libraryId}
            sourceId={detail.sourceId}
          />
        )}
      </Fold>
      {!inReader && (
        <Themes
          key={`themes:${ref}`}
          reference={ref}
          libraryId={detail.libraryId}
          readOnly={readOnly}
        />
      )}
      <UsedIn reference={ref} openClaim={actions.openClaim} />
      {!inReader && <HowCited key={`citing:${ref}`} reference={ref} />}
      <Facts
        detail={detail}
        actions={actions}
        readOnly={readOnly}
        inReader={inReader}
        opened={roomy}
      >
        {remove}
      </Facts>
    </>
  );
}

function Authors({ metadata }: { metadata: Metadata }) {
  const { t } = useLingui();
  if (metadata.authors.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup's author list is a div with role list
    <div className="authors" role="list" aria-label={t`Authors`}>
      {metadata.authors.map((author, index) => {
        const known = metadata.authorDetails?.[index];
        return (
          // biome-ignore lint/a11y/useSemanticElements: the mockup's author is a span with role listitem
          <span
            className="author"
            role="listitem"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the affiliation shows on focus
            tabIndex={0}
            aria-describedby={`tip-a${index}`}
            // biome-ignore lint/suspicious/noArrayIndexKey: the same author can appear twice
            key={`${author}:${index}`}
          >
            {author}
            {known?.orcid !== undefined && (
              <span role="img" aria-label={t`ORCID known`}>
                <Icon name="orcid" className="orcid" />
              </span>
            )}
            <span className="tip" role="tooltip" id={`tip-a${index}`}>
              <b>{author}</b>
              {known?.affiliations !== undefined && ` · ${known.affiliations.join("; ")}`}
              <span className="orcid-id">
                {known?.orcid !== undefined
                  ? `ORCID ${known.orcid}`
                  : known?.affiliations === undefined
                    ? t`Affiliation and ORCID are not known`
                    : t`No ORCID on record`}
              </span>
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** Said only when it is not the usual: a retraction somebody reports, or a reference no source has answered for. */
function State({ detail, actions }: { detail: Detail; actions: DetailActions }) {
  const { t } = useLingui();
  const { retraction, enrichment, doiMatch } = detail.metadata;
  const resting = useRequest(
    "library.source.uses",
    retraction?.mark === "retracted" ? { qualifiedRef: detail.qualifiedRef } : null,
  );
  if (retraction?.mark === "retracted") {
    const on = isoDay(retraction.decision?.at ?? "");
    const claims = resting.data?.claims.length ?? 0;
    return (
      <div className="lb-state is-bad">
        <p>
          <Icon name="x-circle" />
          <span>
            <b>
              <Trans>Retracted.</Trans>
            </b>{" "}
            {retraction.decision?.byYou === true
              ? t`Accepted by you on ${on}.`
              : t`Accepted on ${on}.`}
            {claims > 0 &&
              ` ${t`${plural(claims, { one: "# claim needs its checks again.", other: "# claims need their checks again." })}`}`}
          </span>
        </p>
      </div>
    );
  }
  if (retraction?.mark === "reported") {
    const who = retraction.by.map(providerName).join(", ");
    return (
      <div className="lb-state is-warn">
        <p>
          <Icon name="alert" />
          <span>
            <b>{t`${who} reports a retraction.`}</b> <Trans>You have not decided yet.</Trans>
          </span>
        </p>
        <button
          className="btn btn-sm"
          type="button"
          onClick={() => goReference(detail.qualifiedRef, true)}
        >
          <Trans>See what rests on it</Trans>
        </button>
      </div>
    );
  }
  if (retraction?.mark === "concern") {
    const notice = retraction.notices?.findLast(({ kind }) => kind !== "correction");
    const on = notice?.on;
    return (
      <div className="lb-state is-warn">
        <p>
          <Icon name="alert" />
          <span>
            <b>
              {notice?.kind === "partial_retraction"
                ? t`Its journal retracted a part of it.`
                : t`Its journal published an expression of concern.`}
            </b>
            {on !== undefined && ` ${on}.`}
          </span>
        </p>
        {notice?.doi !== undefined && (
          <a
            className="btn btn-sm"
            href={`https://doi.org/${notice.doi}`}
            target="_blank"
            rel="noreferrer"
          >
            <Trans>Read the notice</Trans>
          </a>
        )}
      </div>
    );
  }
  if (doiMatch !== undefined)
    return (
      <div className="lb-state">
        <p>
          <Icon name="help-circle" />
          <span>
            <b>
              <Trans>A DOI was found by its title.</Trans>
            </b>{" "}
            <Trans>You have not confirmed it yet.</Trans>
          </span>
        </p>
        <button
          className="btn btn-sm"
          type="button"
          onClick={() => goReference(detail.qualifiedRef, true)}
        >
          <Trans>See if it is this work</Trans>
        </button>
      </div>
    );
  if (enrichment.status === "enriched") return null;
  // A work found in Discover came with what the search said, and nobody has been asked for the rest yet.
  const fromSearch =
    enrichment.reason === undefined &&
    detail.metadata.importedFrom?.startsWith("discover:") === true;
  return (
    <div className="lb-state">
      <p>
        <Icon name="minus-circle" />
        <span>
          <b>
            <Trans>Details not completed.</Trans>
          </b>{" "}
          {enrichment.reason?.replace(/^./, (first) => first.toUpperCase()) ??
            (fromSearch
              ? t`Only what the search found is known: no source has been asked for the rest.`
              : t`Only what the file says is known: no source has answered yet.`)}
        </span>
      </p>
      {!actions.readOnly(detail.qualifiedRef) && (
        <button
          className="btn btn-sm"
          type="button"
          aria-busy={actions.busy === "complete"}
          disabled={actions.busy !== undefined}
          onClick={() => actions.complete(detail.qualifiedRef)}
        >
          <Icon name={enrichment.triedAt === undefined ? "download" : "refresh"} />
          {enrichment.triedAt === undefined ? (
            <Trans>Complete this reference</Trans>
          ) : (
            <Trans>Try again</Trans>
          )}
        </button>
      )}
    </div>
  );
}

function Abstract({ text, whole }: { text: string | undefined; whole: boolean }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  // A short abstract is whole already: there is nothing more to show.
  const [cut, setCut] = useState(false);
  const shown = useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another text is measured again
  useEffect(() => {
    const element = shown.current;
    if (element === null || open) return;
    const watch = new ResizeObserver(() => setCut(element.scrollHeight > element.clientHeight + 1));
    watch.observe(element);
    return () => watch.disconnect();
  }, [text, open]);
  return (
    <section className="ref-sec" aria-labelledby="abs-label">
      <h3 className="ref-label" id="abs-label">
        <Trans>Abstract</Trans>
      </h3>
      {text === undefined || text === "" ? (
        <p className="muted">
          <Trans>Not known yet.</Trans>
        </p>
      ) : (
        <>
          <p
            className={`abstract${open || whole ? "" : " is-clamped"}`}
            id="abstract-text"
            ref={shown}
          >
            {text}
          </p>
          {!whole && (cut || open) && (
            <button
              className="btn btn-ghost btn-sm abstract-more"
              type="button"
              aria-expanded={open}
              aria-controls="abstract-text"
              onClick={() => setOpen(!open)}
            >
              {open ? t`Show less` : t`Show more`}
              <Icon name="chevron-down" size="sm" />
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** The notes and highlights made on the files of the reference, whoever wrote them. */
export function useNotes({ files, qualifiedRef }: Detail): readonly Annotation[] {
  const key = JSON.stringify([qualifiedRef, files.map((file) => file.byteHash)]);
  const { data } = useReading(key, async (request) => {
    const lists = await Promise.all(
      files.map(({ byteHash }) =>
        request("annotations.list", { byteHash, qualifiedRef }).then(
          (result) => result.annotations,
          () => [],
        ),
      ),
    );
    const byId = new Map(lists.flat().map((note) => [note.id, note]));
    return { key, notes: [...byId.values()].sort((a, b) => a.anchor.page - b.anchor.page) };
  });
  return data?.key === key ? data.notes : NO_NOTES;
}
const NO_NOTES: readonly Annotation[] = [];

/** A person writes a note on the PDF itself; a work without one gets a note of its own in Notes. */
function Notes({ detail }: { detail: Detail }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const notes = useNotes(detail);
  const [error, setError] = useState<string>();
  const hasPdf = detail.files.some((file) => file.kind === "PDF");
  const several = detail.files.length > 1;
  const reader = readerHref({ ref: detail.qualifiedRef });
  /** The page a note is on, in its own file when the reference has several. */
  const place = (note: Annotation) =>
    `${several ? readerHref({ ref: detail.qualifiedRef, byteHash: note.anchor.asset }) : reader}&page=${note.anchor.page}`;
  const add = async () => {
    if (hasPdf) {
      window.location.hash = reader;
      return;
    }
    try {
      const { path } = await bridge.request("notes.create", { title: detail.metadata.title });
      goFile(path);
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const quote = (note: Annotation) =>
    note.anchor.selectors.find((selector) => selector.type === "TextQuoteSelector")?.exact ?? "";
  return (
    <Fold label={t`Notes`} end={<span className="meta">{notes.length}</span>}>
      {notes.length === 0 ? (
        <p className="muted">
          <Trans>No notes on this work.</Trans>
        </p>
      ) : (
        <ul className="note-list">
          {notes.map((note) => (
            <li className="note-row" key={note.id}>
              <span
                role="img"
                aria-label={note.author === "agent" ? t`Written by the agent` : t`Your note`}
              >
                {note.author === "agent" ? (
                  <Icon name="sparkle" className="ico-agent" />
                ) : (
                  <Icon name="pencil" />
                )}
              </span>
              <span className="loc">{pageLabel(note.anchor.page)}</span>
              <a className="text" href={place(note)}>
                {excerpt(note.text === "" ? quote(note) : note.text)}
              </a>
            </li>
          ))}
        </ul>
      )}
      <button className="btn btn-sm" type="button" onClick={() => void add()}>
        <Icon name="plus" />
        <Trans>New note</Trans>
      </button>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          {error}
        </p>
      )}
    </Fold>
  );
}

const baseName = (path: string) => path.split("/").at(-1) ?? path;

/** The claims, maps and manuscripts that use the reference; each opens. */
function UsedIn({
  reference,
  openClaim = goClaim,
}: {
  reference: string;
  openClaim?: ((id: string) => void) | undefined;
}) {
  const { t } = useLingui();
  const uses = useRequest("library.source.uses", { qualifiedRef: reference });
  useEvent("project.changed", uses.reload);
  useEvent("library.changed", uses.reload);
  const { claims, maps, manuscripts } = uses.data ?? { claims: [], maps: [], manuscripts: [] };
  const summary = [
    claims.length > 0 && t`${plural(claims.length, { one: "# claim", other: "# claims" })}`,
    maps.length > 0 && t`${plural(maps.length, { one: "# map", other: "# maps" })}`,
    manuscripts.length > 0 &&
      t`${plural(manuscripts.length, { one: "# manuscript", other: "# manuscripts" })}`,
  ].filter((part) => part !== false);
  const files = (paths: readonly string[], icon: "network" | "file-code") =>
    paths.map((path) => (
      <button className="chip" type="button" key={path} title={path} onClick={() => goFile(path)}>
        <Icon name={icon} />
        {icon === "network" ? baseName(path).replace(/\.canvas$/, "") : baseName(path)}
      </button>
    ));
  return (
    <Fold
      label={t`Used in`}
      end={
        <span className="meta">
          {uses.data === undefined
            ? (uses.error ?? "…")
            : summary.length === 0
              ? t`nothing yet`
              : summary.join(", ")}
        </span>
      }
    >
      {summary.length === 0 ? (
        uses.data !== undefined && (
          <p className="muted">
            <Trans>No claim, map or manuscript uses it.</Trans>
          </p>
        )
      ) : (
        <dl className="ref-dl is-wide" style={{ marginTop: 2 }}>
          {claims.length > 0 && (
            <>
              <dt>{t`Claims · ${claims.length}`}</dt>
              <dd style={{ gap: 6, flexWrap: "wrap" }}>
                {claims.map((claim) => (
                  <ClaimChip
                    key={claim.id}
                    id={claim.id}
                    states={claim.states}
                    onClick={() => openClaim(claim.id)}
                  />
                ))}
              </dd>
            </>
          )}
          {maps.length > 0 && (
            <>
              <dt>{t`Maps · ${maps.length}`}</dt>
              <dd style={{ flexWrap: "wrap" }}>{files(maps, "network")}</dd>
            </>
          )}
          {manuscripts.length > 0 && (
            <>
              <dt>{t`Manuscripts · ${manuscripts.length}`}</dt>
              <dd style={{ flexWrap: "wrap" }}>{files(manuscripts, "file-code")}</dd>
            </>
          )}
        </dl>
      )}
    </Fold>
  );
}

/** The identifiers, the file and the checks: what is looked up now and then, folded. */
function Facts({
  detail,
  actions,
  readOnly,
  inReader,
  opened,
  children,
}: {
  detail: Detail;
  actions: DetailActions;
  readOnly: boolean;
  /** The metadata are edited in this place, not in a dialog. */
  inReader: boolean;
  opened: boolean;
  /** After the buttons of the file. */
  children?: ReactNode;
}) {
  const { t, i18n } = useLingui();
  const { metadata, files } = detail;
  const pdfs = files.filter((file) => file.kind === "PDF");
  const doi = identifier(metadata, "doi");
  const openAlex = identifier(metadata, "openalex");
  const arxiv = identifier(metadata, "arxiv");
  const { retraction, enrichment, citedBy, typed, joined } = metadata;
  const corrections = (retraction?.notices ?? []).filter(({ kind }) => kind === "correction");
  const native = isDesktop();
  const copyButton = (label: string, value: string) => (
    <button
      className="btn btn-ghost btn-icon btn-sm"
      type="button"
      aria-label={label}
      title={label}
      onClick={() => actions.copy(detail.qualifiedRef, value)}
    >
      <Icon name="copy" />
    </button>
  );
  const volume = [
    metadata.volume,
    metadata.pages === undefined ? undefined : `pp. ${metadata.pages.replace("--", "–")}`,
  ].filter((part) => part !== undefined);
  const from = (sources: readonly string[], at: string) => (
    <span className="muted">
      · {sources.map(providerName).join(", ")}
      {at !== "" && `, ${isoDay(at)}`}
    </span>
  );
  return (
    <Fold
      id="ref-details"
      opened={opened}
      label={t`Details`}
      end={
        <span className="meta">
          <Trans>identifiers, file, checks</Trans>
        </span>
      }
    >
      <dl className="ref-dl">
        <dt>{t`Library`}</dt>
        <dd>
          <span className="trunc">{detail.libraryName}</span>
          {readOnly && <span className="muted">{t`· read-only`}</span>}
        </dd>
        {volume.length > 0 && (
          <>
            <dt>{t`Volume`}</dt>
            <dd className="tnum">{volume.join(" · ")}</dd>
          </>
        )}
        <dt>DOI</dt>
        <dd>
          {doi === undefined ? (
            t`None known`
          ) : (
            <>
              <span className="id" title={doi}>
                {doi}
              </span>
              {copyButton(t`Copy DOI`, doi)}
            </>
          )}
          {typed?.fields.includes("doi") === true && <TypedChip typed={typed} icon />}
        </dd>
        {openAlex !== undefined && (
          <>
            <dt>OpenAlex</dt>
            <dd>
              <span className="id">{openAlex}</span>
              {copyButton(t`Copy OpenAlex id`, openAlex)}
            </dd>
          </>
        )}
        {arxiv !== undefined && (
          <>
            <dt>arXiv</dt>
            <dd>
              <span className="id">{arxiv}</span>
              {copyButton(t`Copy arXiv id`, arxiv)}
            </dd>
          </>
        )}
        {metadata.year !== undefined && (
          <>
            <dt>{t`Year`}</dt>
            <dd>{metadata.year}</dd>
          </>
        )}
        <dt>{t`Cited by`}</dt>
        <dd className="tnum">
          {citedBy === undefined ? (
            t`Not known`
          ) : (
            <>
              {i18n.number(citedBy.count)} {from([citedBy.provider], citedBy.asOf)}
            </>
          )}
        </dd>
        <dt>{t`Retraction`}</dt>
        <dd>
          {retraction === undefined || retraction.asOf === "" ? (
            t`Not checked`
          ) : (
            <>
              {retraction.reported ? t`Reported` : t`None reported`}{" "}
              {from(retraction.by, retraction.asOf)}
            </>
          )}
        </dd>
        {corrections.length > 0 && (
          <>
            <dt>{t`Corrections`}</dt>
            <dd>
              {corrections.map(({ doi, on }, at) => (
                <Fragment key={doi ?? on ?? at}>
                  {at > 0 && ", "}
                  {doi === undefined ? (
                    (on ?? t`No date`)
                  ) : (
                    <a href={`https://doi.org/${doi}`} target="_blank" rel="noreferrer">
                      {on ?? doi}
                    </a>
                  )}
                </Fragment>
              ))}
            </dd>
          </>
        )}
        <dt>{t`Details completed`}</dt>
        <dd>
          <span id="ref-enriched">
            {enrichment.status === "enriched" ? (
              <>
                {isoDay(enrichment.at ?? "")}{" "}
                {enrichment.provider !== undefined && from([enrichment.provider], "")}
              </>
            ) : (
              t`No`
            )}
          </span>
        </dd>
        {joined !== undefined && (
          <>
            <dt>{t`Records`}</dt>
            <dd>
              {t`${joined.records} joined`}{" "}
              <span className="muted">{t`· by you, ${isoDay(joined.at)}`}</span>
            </dd>
          </>
        )}
        <dt>{t`File`}</dt>
        <dd>
          {files.length === 0 ? (
            t`No PDF attached`
          ) : (
            <>
              <span className="ft-chips" id="ft-chips">
                {files.map((file) =>
                  file.kind === "PDF" && pdfs.length > 1 ? (
                    <a
                      className="chip"
                      key={file.byteHash}
                      title={file.byteHash.replace(":", " ")}
                      href={readerHref({ ref: detail.qualifiedRef, byteHash: file.byteHash })}
                    >
                      <Icon name="paperclip" />
                      {t`PDF ${pdfs.indexOf(file) + 1}`}
                    </a>
                  ) : (
                    <span
                      className="chip"
                      key={file.byteHash}
                      title={file.byteHash.replace(":", " ")}
                    >
                      <Icon name="paperclip" />
                      {t`${file.kind} attached`}
                    </span>
                  ),
                )}
              </span>
              {detail.fullText?.pages !== undefined && (
                <span className="muted">
                  {t`${plural(detail.fullText.pages, { one: "# page", other: "# pages" })}`}
                </span>
              )}
            </>
          )}
        </dd>
      </dl>
      {typed !== undefined && <TypedCaption typed={typed} />}
      {!readOnly && (
        <div className="ref-block-actions">
          <button
            className="btn btn-sm"
            type="button"
            id="ref-edit"
            aria-haspopup={inReader ? undefined : "dialog"}
            onClick={() => actions.edit(detail.qualifiedRef)}
          >
            <Icon name="pencil" />
            {inReader ? <Trans>Edit metadata</Trans> : <Trans>Edit metadata…</Trans>}
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            {...(native
              ? {}
              : { "aria-disabled": true, title: t`Choosing a file needs the desktop app` })}
            onClick={() => native && actions.attach(detail.qualifiedRef)}
          >
            <Icon name="upload" />
            {files.length === 0 ? t`Attach a file…` : t`Replace file…`}
          </button>
          {children}
        </div>
      )}
    </Fold>
  );
}

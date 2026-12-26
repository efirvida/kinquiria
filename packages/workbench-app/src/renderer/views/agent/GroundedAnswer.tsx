import { Trans, useLingui } from "@lingui/react/macro";
import { useMemo } from "react";
import { CitationMark, UnresolvedCitation } from "../../ui/Citation";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import { RetractionMark } from "../../ui/RetractionMark";
import { useReferences } from "../../ui/useReferences";
import {
  type AnswerSelection,
  answerPlain,
  draftFromAnswer,
  draftFromSelection,
  type NoteDraft,
} from "./answer-notes";
import { readLabel, splitLabel } from "./citation-words";
import { passageHref } from "./passage-href";
import type { AnswerText, Citation, GroundedTurnItem } from "./types";
import "./grounded.css";

/** What the grounded turns can do: keep a part of an answer, copy it, and ask again in the sources. */
export interface GroundedContext {
  selection: AnswerSelection | undefined;
  /** Absent in a dock: notes from an answer are made in the session page only (ADR-0029 amendment 13). */
  onNote: ((draft: NoteDraft) => void) | undefined;
  /** Absent in a dock. */
  onCopy: ((text: string) => void) | undefined;
  onLook: (() => void) | undefined;
  /** The conversation is a part of the page under a heading of its own. */
  inDock?: boolean;
}

/** An answer's text as Markdown with each citation where the agent wrote it (`segments`, never parsed handles). */
function markdownOf(item: AnswerText): string {
  if (item.segments === undefined) return item.text;
  return item.segments
    .map((segment) =>
      segment.kind === "text"
        ? segment.text
        : segment.kind === "citation"
          ? `[c](#cite:${segment.n})`
          : "[c](#cite:?)",
    )
    .join("");
}

/** The text of one grounded answer: the statement and the numbered citations with their passage cards. */
export function GroundedText({
  item,
  citations,
}: {
  item: AnswerText;
  citations: readonly Citation[];
}) {
  const text = useMemo(() => markdownOf(item), [item]);
  return (
    <div className="msg-body" data-message={item.id}>
      <MarkdownText
        text={text}
        cite={(n) => {
          const found = n === undefined ? undefined : citations.find((c) => c.n === n);
          if (found === undefined) return <UnresolvedCitation />;
          return (
            <CitationMark
              citation={{
                n: found.n,
                label: readLabel(found.label),
                quote: found.quote,
                stale: found.stale,
                note: found.kind === "note",
                href: passageHref(found),
              }}
            />
          );
        }}
      />
    </div>
  );
}

/** What the sources do not hold, in the agent's words (agent.html `p.gap`). */
export function GapLines({ turn }: { turn: GroundedTurnItem }) {
  return (
    <>
      {turn.state === "ungrounded" && (
        <p className="gap">
          <Icon name="alert" />
          <span>
            <Trans>
              <b>Not from the selected sources:</b> the agent answered without looking in them, so
              nothing here rests on a passage.
            </Trans>
          </span>
        </p>
      )}
      {turn.gaps.map(({ text }) => (
        <p className="gap" key={text}>
          <Icon name="alert" />
          <span>
            <Trans>
              <b>Not found in the selected sources:</b> {text}
            </Trans>
          </span>
        </p>
      ))}
    </>
  );
}

/** "Cited in this answer": one row for each citation, which opens the source at the passage. */
export function CitedList({
  turn,
  grounded,
}: {
  turn: GroundedTurnItem;
  grounded: GroundedContext;
}) {
  const { t } = useLingui();
  // What was cited may have been retracted since: the mark is of now, not of when it was answered.
  const references = useReferences(
    turn.citations.flatMap(({ qualifiedRef }) =>
      qualifiedRef === undefined ? [] : [qualifiedRef],
    ),
  );
  if (turn.citations.length === 0) return null;
  const Heading = grounded.inDock === true ? "h3" : "h2";
  return (
    <section className="sources" aria-label={t`Sources cited in this answer`}>
      <Heading className="ag-h">
        <Trans>Cited in this answer</Trans>
      </Heading>
      <ol className="source-list">
        {turn.citations.map((citation) => {
          const { title, where } = splitLabel(citation.label);
          const { n } = citation;
          return (
            <li key={n}>
              <span className="n tnum">{n}</span>
              <span className="src-main">
                <a
                  className="src-title"
                  href={passageHref(citation)}
                  aria-label={t`Open source ${n} at the passage: ${title}`}
                >
                  {title}
                </a>
                <span className="src-loc">{where}</span>
              </span>
              <RetractionMark
                mark={references.get(citation.qualifiedRef ?? "")?.metadata.retraction?.mark}
              />
              {citation.stale && (
                <span className="st st-sm ag-lost">
                  <Icon name="alert" />
                  {citation.kind === "note" ? (
                    <Trans>Passage not found in the note now</Trans>
                  ) : (
                    <Trans>Passage not found in the new PDF</Trans>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Copy the answer, or make a note from it or from the text selected in it; look in the sources when it did not. */
export function AnswerActions({
  texts,
  turn,
  grounded,
}: {
  texts: readonly AnswerText[];
  turn: GroundedTurnItem;
  grounded: GroundedContext;
}) {
  const { t } = useLingui();
  const { selection, onNote, onCopy, onLook } = grounded;
  if (turn.state === "ungrounded" ? onLook === undefined : onCopy === undefined) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the actions as a div with role="group"
    <div className="msg-actions" role="group" aria-label={t`Answer actions`} data-keeps-selection>
      {turn.state === "ungrounded" ? (
        <button className="btn btn-sm" type="button" onClick={onLook}>
          <Icon name="book-open" />
          <Trans>Look in my sources</Trans>
        </button>
      ) : (
        <>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() =>
              onCopy?.(texts.map((text) => answerPlain(text, turn.citations)).join("\n\n"))
            }
          >
            <Icon name="copy" />
            <Trans>Copy</Trans>
          </button>
          {onNote !== undefined && (
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              title={t`Select text first to keep only that part`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                onNote(
                  selection !== undefined && texts.some((text) => text.id === selection.messageId)
                    ? draftFromSelection(selection, turn.citations)
                    : draftFromAnswer(texts, turn.citations),
                )
              }
            >
              <Icon name="pencil" />
              <Trans>Make a note</Trans>
            </button>
          )}
        </>
      )}
    </div>
  );
}

import { useMemo } from "react";
import { CitationMark, UnresolvedCitation } from "../../ui/Citation";
import { Icon } from "../../ui/Icon";
import { MarkdownText } from "../../ui/Markdown";
import {
  type AnswerSelection,
  answerPlain,
  draftFromCitation,
  draftFromSelection,
  type NoteDraft,
} from "./answer-notes";
import { counted, distinctSources, splitLabel } from "./citations";
import { passageHref } from "./passage-href";
import type { AnswerText, Citation, GroundedTurnItem } from "./types";
import "./grounded.css";

/** What the grounded turns draw and do: the selection in the answers, and the ways to leave a note. */
export interface GroundedContext {
  selection: AnswerSelection | undefined;
  /** Absent in a dock: notes from an answer are made in the session page only (ADR-0029 amendment 13). */
  onNote: ((draft: NoteDraft) => void) | undefined;
  onCopy(text: string): void;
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

/**
 * The text of one grounded answer: the statement, the numbered citations with their passage cards, and the
 * selection toolbar over a selection of it (agent.html `.sel-bar`).
 */
export function GroundedText({
  item,
  citations,
  grounded,
}: {
  item: AnswerText;
  citations: readonly Citation[];
  grounded: GroundedContext;
}) {
  const text = useMemo(() => markdownOf(item), [item]);
  const selection = grounded.selection?.messageId === item.id ? grounded.selection : undefined;
  const onNote = grounded.onNote;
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
                label: found.label,
                quote: found.quote,
                stale: found.stale,
                href: passageHref(found),
              }}
              notes={onNote !== undefined}
              onNote={() => onNote?.(draftFromCitation(item.id, found))}
            />
          );
        }}
      />
      {selection !== undefined && (
        <span
          className="sel-bar"
          role="toolbar"
          aria-label="Selected text"
          data-keeps-selection
          style={{ left: selection.left, top: selection.top, bottom: "auto" }}
        >
          <button
            className="btn btn-sm btn-primary"
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onNote?.(draftFromSelection(selection, citations))}
          >
            <Icon name="pencil" />
            Make a note
          </button>
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => grounded.onCopy(selection.text)}
          >
            <Icon name="copy" />
            Copy
          </button>
        </span>
      )}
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
            <b>Not from the selected sources:</b> the agent answered without searching them, so
            nothing here rests on a cited passage.
          </span>
        </p>
      )}
      {turn.gaps.map((gap) => (
        <p className="gap" key={gap.text}>
          <Icon name="alert" />
          <span>
            <b>Not found in the selected sources:</b> {gap.text}
          </span>
        </p>
      ))}
    </>
  );
}

/** "Cited in this answer": one row per citation, to open at the passage or to make a note from it. */
export function CitedList({
  turn,
  messageId,
  grounded,
}: {
  turn: GroundedTurnItem;
  messageId: string;
  grounded: GroundedContext;
}) {
  if (turn.citations.length === 0) return null;
  const onNote = grounded.onNote;
  return (
    <section className="sources" aria-label="Sources cited in this answer">
      <div className="trace-label">
        <Icon name="quote" />
        Cited in this answer
        <span className="rest tnum">
          {counted(distinctSources(turn.citations), "source", "sources")}
        </span>
      </div>
      <ol className="source-list">
        {turn.citations.map((citation) => {
          const { title, where } = splitLabel(citation.label);
          return (
            <li key={citation.n}>
              <span className="n tnum">{citation.n}</span>
              <span className="src-main">
                <span className="src-title">{title}</span>
                <span className="src-loc">{where}</span>
              </span>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={`Open source ${citation.n} at the passage`}
                title="Open at the passage"
                onClick={() => {
                  window.location.hash = passageHref(citation);
                }}
              >
                <Icon name="external" />
              </button>
              {onNote !== undefined && (
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-label={`Make a note from the passage of source ${citation.n}`}
                  title="Make a note from the passage"
                  {...(citation.stale ? { "aria-disabled": true } : {})}
                  onClick={() => {
                    if (!citation.stale) onNote(draftFromCitation(messageId, citation));
                  }}
                >
                  <Icon name="pencil" />
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Copy the answer; make a note from the text selected in it (unavailable while nothing is). */
export function AnswerActions({
  texts,
  turn,
  grounded,
}: {
  texts: readonly AnswerText[];
  turn: GroundedTurnItem;
  grounded: GroundedContext;
}) {
  const selection = grounded.selection;
  const onNote = grounded.onNote;
  const selected = selection !== undefined && texts.some((t) => t.id === selection.messageId);
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the actions as a div with role="group"
    <div className="msg-actions" role="group" aria-label="Answer actions" data-keeps-selection>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        onClick={() =>
          grounded.onCopy(texts.map((t) => answerPlain(t, turn.citations)).join("\n\n"))
        }
      >
        <Icon name="copy" />
        Copy
      </button>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        title="Select text in the answer, then make a note from it"
        {...(selected ? {} : { "aria-disabled": true })}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (selection !== undefined && selected)
            onNote?.(draftFromSelection(selection, turn.citations));
        }}
      >
        <Icon name="pencil" />
        Make a note from selection
      </button>
    </div>
  );
}

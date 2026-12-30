import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goNotebook, noteHref } from "../../route";
import { AgentButton } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { RetractionMark } from "../../ui/RetractionMark";
import { useReferences } from "../../ui/useReferences";
import { NoteBody } from "./NoteBody";
import { ByAgent, TagChips, UsedList } from "./NoteParts";
import { NoteTags } from "./NoteTags";
import { KIND, placeHref } from "./note-kind";
import { kindOfNote, type NoteEntry } from "./note-list";
import { standingOf, type TagSuggestions, tagsOf } from "./note-tags";
import { proseOf } from "./note-text";
import type { ClaimRow } from "./useClaims";
import { noteWhen } from "./when";

/** Past this many characters the text is a beginning, faded at its end; "Open note" shows the rest. */
const LONG = 400;

/** What became of a tag in the vocabulary, and the word the vocabulary has; only the person changes the note's. */
function TagWords({
  tags,
  suggestions,
  onUse,
}: {
  tags: readonly string[];
  suggestions: TagSuggestions;
  onUse(tag: string, word: string): void;
}) {
  const { t } = useLingui();
  return tags.map((tag) => {
    const standing = standingOf(tag, suggestions);
    if (standing.kind === "gone")
      return (
        <p className="note-caption" key={tag}>
          <Trans>“{tag}” is no longer in your vocabulary, so it is a plain tag now.</Trans>
        </p>
      );
    const renamed = standing.kind === "vocabulary";
    const word = renamed ? standing.now : standing.near;
    if (word === undefined) return null;
    return (
      <p className="note-caption np-word" key={tag}>
        {renamed
          ? t`“${tag}” is now called “${word}” in your vocabulary.`
          : t`Your vocabulary has “${word}”.`}{" "}
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => onUse(tag, word)}>
          <Trans>Use “{word}”</Trans>
        </button>
      </p>
    );
  });
}

/** A tag the agent suggests for the note: it is a tag only when the person accepts it. */
function SuggestedTag({
  suggested,
  onDecide,
}: {
  suggested: NonNullable<NoteEntry["suggested"]>[number];
  onDecide(decision: "accept" | "reject"): void;
}) {
  const { t } = useLingui();
  return (
    <section className="proposal np-proposal" aria-label={t`Suggested tag`}>
      <div className="proposal-head">
        <Icon name="sparkle" className="ico-agent" />
        <span className="label">
          <Trans>Suggested tag</Trans>
        </span>
      </div>
      <p className="np-sug">
        <span className="tag tag-proposed" title={suggested.reason}>
          {suggested.label}
        </span>
      </p>
      <div className="ref-actions">
        <button className="btn btn-sm btn-primary" type="button" onClick={() => onDecide("accept")}>
          <Trans>Accept</Trans>
        </button>
        <button className="btn btn-sm" type="button" onClick={() => onDecide("reject")}>
          <Trans>Reject</Trans>
        </button>
      </div>
    </section>
  );
}

/** The tags of a note, and the field that edits them: each change is kept as it is made. */
function Tags({
  note,
  suggestions,
  before,
}: {
  note: NoteEntry;
  suggestions: TagSuggestions;
  before(path: string): Promise<unknown>;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [editing, setEditing] = useState(false);
  const [held, setHeld] = useState<readonly string[]>();
  const [failure, setFailure] = useState<string>();
  const tags = held ?? note.tags;
  const saving = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: what the server says of the note takes over when it changes
  useEffect(() => {
    // What it says while a later change is on its way is of the one before.
    if (saving.current === 0) setHeld(undefined);
  }, [note.tags.join("\n")]);
  const act = async (run: () => Promise<unknown>) => {
    try {
      await before(note.path);
      await run();
      setFailure(undefined);
    } catch (error) {
      setHeld(undefined);
      setFailure(messageOf(error));
    }
  };
  const save = (next: string[]) => {
    setHeld(next);
    saving.current += 1;
    return act(() => bridge.request("notes.tag", { path: note.path, tags: next })).finally(() => {
      saving.current -= 1;
    });
  };
  return (
    <section className="ref-sec" aria-label={t`Tags`}>
      <div className="np-tagline">
        <h3 className="ref-label">
          <Trans>Tags</Trans>
        </h3>
        {!editing && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(true)}>
            <Trans>Edit</Trans>
          </button>
        )}
      </div>
      {editing ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: it only notices that the field was left
        <div
          className="notes-tags is-editing"
          ref={(box) => {
            if (box !== null && !box.contains(document.activeElement))
              box.querySelector("input")?.focus();
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next !== null && !event.currentTarget.contains(next)) setEditing(false);
          }}
        >
          <NoteTags
            id="np-tags"
            value={tagsOf(tags, suggestions)}
            suggestions={suggestions}
            onChange={(next) => void save(next.map(({ label }) => label))}
          />
        </div>
      ) : (
        <div className="notes-tags">
          {tags.length === 0 ? (
            <span className="meta">
              <Trans context="tags">None</Trans>
            </span>
          ) : (
            <TagChips tags={tags} suggestions={suggestions} />
          )}
        </div>
      )}
      {!editing && (
        <TagWords
          tags={tags}
          suggestions={suggestions}
          onUse={(tag, word) => void save(tags.map((one) => (one === tag ? word : one)))}
        />
      )}
      {note.suggested?.map((suggested) => (
        <SuggestedTag
          key={suggested.id}
          suggested={suggested}
          onDecide={(decision) =>
            void act(() =>
              bridge.request("notes.suggestion.decide", {
                path: note.path,
                id: suggested.id,
                decision,
              }),
            )
          }
        />
      ))}
      {failure !== undefined && <Failure>{failure}</Failure>}
    </section>
  );
}

/**
 * A note in the dock's Details (note-parts.js `details`): what it is and where it belongs, its text, its tags and what
 * uses it. The list, the graph, the note's own page and the map show the same.
 */
export function NoteDetails({
  note,
  suggestions,
  claims,
  rows,
  withText,
  foldUsed,
  first,
  extra,
  before,
  onAsk,
  onMake,
  onClaim,
}: {
  note: NoteEntry;
  suggestions: TagSuggestions;
  claims: ReadonlyMap<string, ClaimRow>;
  rows: readonly MenuRow[];
  /** The note's text and its actions: everywhere but on its own page, which is the text. */
  withText: boolean;
  foldUsed: boolean;
  /** The main action, when it is not to open the note (the map adds it). */
  first?: { readonly label: string; run(): void } | undefined;
  /** What the place knows of the note, before "Used in". */
  extra?: ReactNode;
  before(path: string): Promise<unknown>;
  onAsk(): void;
  onMake(title: string): void;
  onClaim(id: string): void;
}) {
  const { t, i18n } = useLingui();
  const read = useRequest("notes.read", { path: note.path });
  useEvent("ledger.changed", read.reload);
  // The agent may read this note while it is shown.
  useEvent("agent.state", read.reload);
  useEvent("agent.sessions.changed", read.reload);
  useEvent("files.changed", ({ paths }) => {
    if (paths.some((path) => /\.(?:md|canvas)$/i.test(path))) read.reload();
  });
  const kind = KIND[kindOfNote(note)];
  const { data } = read;
  const href = placeHref(note, data?.quote);
  const { place } = note;
  const mark = useReferences(place?.ref === undefined ? [] : [place.ref]).get(place?.ref ?? "")
    ?.metadata.retraction?.mark;
  const notebook = note.origin === "cell" ? place?.file : undefined;
  const body = data === undefined ? note.text : proseOf(data.text, note.title);
  const uses = data?.backlinks ?? [];
  const when = noteWhen(note.updated);
  return (
    <>
      <section className="ref-sec np-note" aria-labelledby="np-note-title">
        <div className="ref-kind">
          <span className="chip">
            <Icon name={kind.icon} />
            {i18n._(kind.name)}
          </span>
          <MenuButton
            commands={t`This note`}
            className="btn btn-ghost btn-icon btn-sm"
            label={t`Note`}
            name={t`Note actions`}
            title={t`Note actions`}
            rows={() => rows}
          >
            <Icon name="more" />
          </MenuButton>
        </div>
        <h2 className="ref-title" id="np-note-title">
          {note.title}
        </h2>
        <p className="ref-line">
          {note.by === "agent" ? (
            <ByAgent>{t`Written by the agent`}</ByAgent>
          ) : (
            <Trans>Written by you</Trans>
          )}{" "}
          · {when}
        </p>
        {place !== undefined && (
          <p className="np-on">
            {href === undefined ? (
              place.label
            ) : (
              <a
                href={href}
                {...(place.url === undefined ? {} : { target: "_blank", rel: "noreferrer" })}
                onClick={(event) => {
                  if (notebook === undefined) return;
                  event.preventDefault();
                  goNotebook(notebook);
                }}
              >
                {place.label}
              </a>
            )}
            {mark !== undefined && " "}
            <RetractionMark mark={mark} />
          </p>
        )}
        {data?.quote !== undefined && <blockquote className="quote">{data.quote}</blockquote>}
        {note.by === "agent" && data?.quote !== undefined && (
          <p className="np-unchecked">
            <span>
              <Icon name="circle-half" />
              <Trans>Passage found. Support not checked.</Trans>
            </span>
          </p>
        )}
        {withText && body.trim() !== "" && (
          <div className={`np-text${body.length > LONG ? " is-clamped" : ""}`}>
            <NoteBody
              path={note.path}
              text={body}
              links={data?.links ?? {}}
              claims={claims}
              onMake={onMake}
              onClaim={onClaim}
            />
          </div>
        )}
        {withText && (
          <div className="ref-actions">
            {first !== undefined && (
              <button className="btn btn-primary" type="button" onClick={first.run}>
                {first.label}
              </button>
            )}
            <a
              className={`btn${first === undefined ? " btn-primary" : ""}`}
              href={noteHref(note.path)}
            >
              <Trans>Open note</Trans>
            </a>
            <AgentButton className="btn" onClick={onAsk}>
              <Icon name="sparkle" className="ico-agent" />
              <Trans>Ask the agent</Trans>
            </AgentButton>
          </div>
        )}
      </section>
      <Tags key={note.path} note={note} suggestions={suggestions} before={before} />
      {extra}
      <Fold
        key={`${note.path} ${foldUsed}`}
        label={<Trans>Used in</Trans>}
        opened={!foldUsed}
        end={<span className="meta">{note.uses === 0 ? t`nothing yet` : note.uses}</span>}
      >
        {uses.length > 0 ? (
          <UsedList uses={uses} />
        ) : (
          <p className="note-caption">
            <Trans>No map, claim, note or conversation uses it.</Trans>
          </p>
        )}
      </Fold>
    </>
  );
}

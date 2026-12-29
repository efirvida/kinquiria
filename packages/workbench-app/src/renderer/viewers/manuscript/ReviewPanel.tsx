import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Ask } from "../../ui/Ask";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { languageName } from "../../ui/language";
import { Menu, MenuButton, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { useTrash } from "../../ui/useTrash";
import { CommentCard, type CommentCardHandle } from "./CommentCard";
import { type Commented, Compose } from "./Compose";
import { type CardActs, Failure } from "./ReviewCard";
import { Done, SuggestionCard } from "./SuggestionCard";
import { isStale, type Place } from "./suggestion";
import type { Comment } from "./types";
import type { CommentItem, Review, SuggestionItem } from "./useReview";

const FILTERS = ["all", "suggestions", "comments", "mine", "resolved"] as const;
type Filter = (typeof FILTERS)[number];
/** The agent among the people, by a name that nobody has. */
const AGENT = "";

export interface ReviewActs {
  /** Words chosen for a new comment; absent while none is being written. */
  readonly composing: Commented | undefined;
  /** Writes a comment on the words selected in the text. */
  comment(): void;
  suggest(on: boolean): void;
  post(text: string, kind: Comment["kind"] | "note"): Promise<void>;
  cancel(): void;
  go(at: Place): void;
  /** What was just done, for the status bar. */
  say(text: string): void;
  discuss(item: SuggestionItem, text: string): void;
  again(item: SuggestionItem): void;
  /** Somebody mentioned the agent in a comment. */
  ask(words: string, text: string): void;
  /** The person chooses the words of a comment that lost its place. */
  choosePlace(id: string): void;
}

/** The Review tab of the dock (files-manuscript.html #review): suggestions and comments on the open file, one list. */
export function ReviewPanel({
  review,
  suggesting,
  acts,
}: {
  review: Review;
  /** Whether what is typed becomes a suggestion; absent where it always does (a copy somebody sent). */
  suggesting: boolean | undefined;
  acts: ReviewActs;
}) {
  const { t } = useLingui();
  const list = useRef<HTMLDivElement>(null);
  const comments = useRef(new Map<string, CommentCardHandle>());
  const [filter, setFilter] = useState<Filter>("all");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ id: string; at: MenuPoint; opener: HTMLElement }>();
  const [deleting, setDeleting] = useState<{ item: CommentItem; answerId?: string }>();
  const trash = useTrash();

  // A card that was answered or taken away had the focus: the next one takes it, and the keyboard goes on from there.
  const inside = useRef(false);
  useEffect(() => {
    if (inside.current && document.activeElement === document.body)
      list.current?.querySelector<HTMLElement>(".rv, .rv-head button")?.focus();
  });

  // What was chosen in the text, or was just written, is brought into view.
  const { current } = review;
  useEffect(() => {
    if (!current) return;
    const card = list.current?.querySelector(`.rv[data-id="${CSS.escape(current)}"]`);
    const fold = card?.closest("details");
    if (fold) fold.open = true;
    card?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const cards = useMemo<CardActs>(
    () => ({
      select: review.select,
      menu: (id, at, opener) => setMenu({ id, at, opener }),
      move(from, step) {
        const all = [...(list.current?.querySelectorAll<HTMLElement>(".rv") ?? [])].filter((one) =>
          one.checkVisibility(),
        );
        all[all.indexOf(from) + step]?.focus();
      },
    }),
    [review.select],
  );

  const shows = (by: string, byYou: boolean) =>
    !hidden.has(by) && (filter !== "mine" || byYou) && filter !== "resolved";
  const suggested = ({ proposal: { by } }: SuggestionItem) =>
    filter !== "comments" && shows(by.kind === "agent" ? AGENT : by.name, by.byYou === true);
  const suggestions = review.suggestions.filter(suggested);
  const blocked = review.blocked.filter(suggested);
  const said =
    filter === "resolved"
      ? review.resolved.filter(({ comment }) => !hidden.has(comment.by))
      : review.comments.filter(
          ({ comment }) => filter !== "suggestions" && shows(comment.by, comment.byYou === true),
        );
  const nothing = suggestions.length + said.length === 0 && acts.composing === undefined;

  const names: Record<Filter, string> = {
    all: t`All`,
    suggestions: t`Suggestions`,
    comments: t`Comments`,
    mine: t`Only mine`,
    resolved: t`Resolved`,
  };
  const everyone = [
    ...review.people.names,
    ...([...review.suggestions, ...review.blocked].some(
      ({ proposal }) => proposal.by.kind === "agent",
    )
      ? [AGENT]
      : []),
  ];
  const showRows = (): readonly MenuRow[] => [
    ...FILTERS.map((one) => ({
      label: names[one],
      radio: true,
      checked: filter === one,
      run: () => setFilter(one),
    })),
    ...(everyone.length === 0
      ? []
      : [
          "-" as const,
          {
            label: t`By person`,
            sub: everyone.map((name) => ({
              label: name === AGENT ? t`The agent` : name,
              checked: !hidden.has(name),
              run: () =>
                setHidden((all) =>
                  all.has(name)
                    ? new Set([...all].filter((other) => other !== name))
                    : new Set([...all, name]),
                ),
            })),
          },
        ]),
  ];

  const goRow = (at: Place | undefined): MenuRow => ({
    label: t`Go to its place`,
    ...(at === undefined
      ? { reason: t`Its words are not in the text any more.` }
      : { run: () => acts.go(at) }),
  });
  const suggestionRows = ({ id, proposal, suggestion }: SuggestionItem): readonly MenuRow[] => [
    ...(isStale(proposal) || proposal.blocked || review.copy
      ? []
      : [{ label: t`Accept`, run: () => review.decide(id, "accept") }]),
    {
      label: review.copy ? t`Take back` : t`Reject`,
      run: () => review.decide(id, "reject"),
    },
    goRow(suggestion.at),
    { label: t`Copy the text`, run: () => void copyText(suggestion.added.trim()) },
  ];
  const commentRows = (item: CommentItem): readonly MenuRow[] => {
    const { id, comment, at } = item;
    const mine = comment.answers.findLast(({ byYou }) => byYou === true);
    const others = comment.answers.some(({ byYou }) => byYou !== true);
    if (comment.note !== undefined)
      return [
        goRow(at),
        { label: t`Copy the text`, run: () => void copyText(comment.text) },
        "-",
        { label: t`Delete note…`, danger: true, run: () => setDeleting({ item }) },
      ];
    return [
      ...(comment.resolved === undefined
        ? [
            { label: t`Reply`, keys: "R", run: () => comments.current.get(id)?.reply() },
            ...(review.copy
              ? []
              : [
                  {
                    label: t`Resolve`,
                    keys: "Ctrl+Enter",
                    run: () =>
                      void review
                        .resolve(id, true)
                        .then(
                          (done) => done && acts.say(t`Resolved. It is still in Show, Resolved.`),
                        ),
                  },
                ]),
          ]
        : [{ label: t`Open again`, run: () => void review.resolve(id, false) }]),
      goRow(at),
      { label: t`Copy the text`, run: () => void copyText(comment.text) },
      "-",
      ...(mine === undefined
        ? []
        : [
            {
              label: t`Delete your answer…`,
              danger: true,
              run: () => setDeleting({ item, answerId: mine.id }),
            },
          ]),
      {
        label: t`Delete comment…`,
        danger: true,
        ...(comment.byYou !== true
          ? { reason: t`Only who wrote it can delete it.` }
          : others
            ? { reason: t`Others answered it. You can resolve it.` }
            : { run: () => setDeleting({ item }) }),
      },
    ];
  };
  const chosen =
    menu === undefined
      ? undefined
      : (() => {
          const suggestion = [...review.suggestions, ...review.blocked].find(
            ({ id }) => id === menu.id,
          );
          if (suggestion) return suggestionRows(suggestion);
          const comment = [...review.comments, ...review.resolved].find(({ id }) => id === menu.id);
          return comment && commentRows(comment);
        })();
  const suggestionCard = (item: SuggestionItem): ReactNode =>
    item.decided === undefined ? (
      <SuggestionCard
        key={item.id}
        item={item}
        review={review}
        acts={cards}
        onDiscuss={acts.discuss}
        onAgain={acts.again}
      />
    ) : (
      <Done key={item.id} item={item} review={review} />
    );
  const commentCard = (item: CommentItem): ReactNode => (
    <CommentCard
      key={item.id}
      item={item}
      review={review}
      acts={cards}
      handle={(card) => {
        if (card) comments.current.set(item.id, card);
        else comments.current.delete(item.id);
      }}
      onSay={acts.say}
      onAsk={({ comment }, text) => acts.ask(comment.words, text)}
      onPlace={({ id }) => acts.choosePlace(id)}
    />
  );
  const blockedCount = blocked.length;
  const empty =
    review.waiting + review.comments.length + review.resolved.length + review.suggestions.length ===
      0 && acts.composing === undefined;
  // A review can come back when the text has gone on: what was said of words that are gone is kept apart.
  const goneSuggestion = ({ proposal, decided }: SuggestionItem) =>
    proposal.by.guest === true && decided === undefined && isStale(proposal);
  const goneComment = ({ comment, at }: CommentItem) =>
    comment.guest === true && at === undefined && comment.resolved === undefined;
  // A note of a PDF that never had a place in the text.
  const unplaced = (item: CommentItem) => goneComment(item) && item.comment.anchor.exact === "";
  const gone = [
    ...suggestions.filter(goneSuggestion).map(suggestionCard),
    ...said.filter((one) => goneComment(one) && !unplaced(one)).map(commentCard),
  ];
  const notes = said.filter(unplaced).map(commentCard);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notes that the focus was in the list.
    <div
      style={{ display: "contents" }}
      ref={list}
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={(event) => {
        // A card that goes away says nothing of where the focus went next.
        inside.current = event.relatedTarget === null && !event.target.isConnected;
      }}
    >
      <div className="rv-head">
        <button className="btn btn-sm" type="button" title="Ctrl+Alt+M" onClick={acts.comment}>
          <Icon name="comment" />
          <Trans context="to write one">Comment</Trans>
        </button>
        <span className="grow" />
        {suggesting !== undefined && (
          // biome-ignore lint/a11y/useSemanticElements: the mockup draws the two as a group of buttons.
          <div className="seg" role="group" aria-label={t`What you type`}>
            <button type="button" aria-pressed={!suggesting} onClick={() => acts.suggest(false)}>
              <Trans>Editing</Trans>
            </button>
            <button
              type="button"
              aria-pressed={suggesting}
              title={t`Your changes become suggestions.`}
              onClick={() => acts.suggest(true)}
            >
              <Trans>Suggesting</Trans>
            </button>
          </div>
        )}
      </div>
      {review.error !== undefined && <Failure text={review.error} />}
      {empty && (
        <p className="fx-empty">
          <Trans>
            Nothing to review yet. Put the cursor in a sentence, or select words, and press Comment.
            With Suggesting, your changes wait to be accepted.
          </Trans>
        </p>
      )}
      {acts.composing !== undefined && (
        <Compose
          key={`${acts.composing.anchor.start} ${acts.composing.anchor.exact}`}
          on={acts.composing}
          people={review.people}
          onPost={acts.post}
          onCancel={acts.cancel}
        />
      )}
      {suggestions.filter((one) => !goneSuggestion(one)).map(suggestionCard)}
      {said.filter((one) => !goneComment(one)).map(commentCard)}
      {gone.length > 0 && (
        <details className="rv-fold">
          <summary>
            <Icon name="chevron-right" size="sm" className="twisty" />
            <span className="grow">
              {plural(gone.length, {
                one: "# on words that are no longer in the text",
                other: "# on words that are no longer in the text",
              })}
            </span>
          </summary>
          <div className="stack">{gone}</div>
        </details>
      )}
      {notes.length > 0 && (
        <details className="rv-fold" open>
          <summary>
            <Icon name="chevron-right" size="sm" className="twisty" />
            <span className="grow">
              {plural(notes.length, {
                one: "# note without a place in the text",
                other: "# notes without a place in the text",
              })}
            </span>
          </summary>
          <div className="stack">{notes}</div>
        </details>
      )}
      {nothing && filter !== "all" && (
        <p className="fx-empty">
          <Trans>Nothing here.</Trans>
        </p>
      )}
      {blockedCount > 0 && (
        <details className="rv-fold">
          <summary>
            <Icon name="chevron-right" size="sm" className="twisty" />
            <span className="grow">
              {plural(blockedCount, {
                one: "# blocked suggestion",
                other: "# blocked suggestions",
              })}
            </span>
          </summary>
          <div className="stack">{blocked.map(suggestionCard)}</div>
        </details>
      )}
      <div className="rv-head" hidden={empty}>
        <MenuButton className="btn btn-sm btn-ghost" label={t`Show`} rows={showRows}>
          {filter === "all" ? t`Show all` : names[filter]}
          <Icon name="chevron-down" size="sm" />
        </MenuButton>
        <span className="meta">
          {review.resolved.length > 0 &&
            plural(review.resolved.length, { one: "# resolved", other: "# resolved" })}
        </span>
      </div>
      {menu && chosen && (
        <Menu
          label={t`Review`}
          at={menu.at}
          rows={chosen}
          onClose={(refocus) => {
            const { opener } = menu;
            setMenu(undefined);
            if (refocus) opener.focus();
          }}
        />
      )}
      {deleting && (
        <Ask
          title={
            deleting.answerId !== undefined
              ? t`Delete your last answer?`
              : deleting.item.comment.note !== undefined
                ? t`Delete this note?`
                : t`Delete this comment?`
          }
          note={
            deleting.item.comment.note !== undefined && trash.toTrash
              ? t`It goes to the trash of this computer.`
              : t`It is taken out of the project. This cannot be undone.`
          }
          onCancel={() => setDeleting(undefined)}
          actions={[
            { label: t`Cancel`, focus: true, run: () => setDeleting(undefined) },
            {
              label: t`Delete`,
              look: "danger",
              run: () => {
                setDeleting(undefined);
                void review.remove(deleting.item, deleting.answerId);
              },
            },
          ]}
        />
      )}
    </div>
  );
}

/**
 * A sentence the agent adds, or a paragraph of the person in another language, drawn between two lines of the text and in no
 * line of the file (files-manuscript.html `.ms-ghost`).
 */
export function Ghost({ item, review }: { item: SuggestionItem; review: Review }) {
  const { t, i18n } = useLingui();
  const { id } = item;
  const { language, change } = item.proposal;
  const into = language === undefined ? undefined : languageName(language, i18n.locale);
  const line = item.suggestion.at?.line ?? 0;
  const busy = review.busy === id;
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws the suggestion as a group.
    <div
      className="ms-ghost"
      role="group"
      aria-label={
        into === undefined
          ? t`The agent suggests a sentence after line ${line}`
          : t`The agent suggests this paragraph in ${into}`
      }
      // biome-ignore lint/a11y/noNoninteractiveTabindex: its buttons are drawn when it has the focus, so the keyboard reaches it first.
      tabIndex={0}
      onFocus={() => review.select(id)}
    >
      <p className="ms-ghost-head">
        <Icon name="sparkle" className="ico-agent" />
        <span>
          {into === undefined ? (
            <Trans>The agent suggests</Trans>
          ) : (
            <Trans>The agent suggests, in {into}</Trans>
          )}
        </span>
        <span className="card-actions">
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={busy}
            onClick={() => review.decide(id, "accept")}
          >
            <Trans>Accept</Trans>
          </button>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy}
            onClick={() => review.decide(id, "reject")}
          >
            <Trans>Reject</Trans>
          </button>
        </span>
      </p>
      <p className="ms-ghost-text" lang={language}>
        {into !== undefined && change.type === "replace"
          ? change.replacement.trim()
          : item.suggestion.added.trim()}
      </p>
    </div>
  );
}

import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { AgentButton, NeedsModel, Reason } from "../../ui/AgentModel";
import { isoDay } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import type { Modifiers } from "../../ui/selection";
import { askGroupings } from "./ask-variants";
import { keywordOptions } from "./keyword-group-list";
import {
  countsPhrase,
  joinsTerm,
  ofNotes,
  originOf,
  type PeopleView,
  pairEffect,
  pairReason,
  peopleEffect,
  peoplePhrase,
  peopleReason,
  QUEUE_KINDS,
  type QueueFilter,
  type QueueItem,
  type QueueKind,
  subjectOf,
  titleOf,
} from "./review-queue";
import { TermEditor } from "./TermEditor";
import { ThemeEditorModal } from "./ThemeEditorModal";
import { authorYear } from "./taxonomy-editor";
import { acceptTerm, inLibrary, leadingLabel, termDraft } from "./term-editor";
import { pathOf } from "./theme-tree";
import { isReadOnly, type Location, nameOf } from "./types";
import { libraryOf, type ReviewQueue } from "./useReviewQueue";
import { useVocabulary, type Vocabulary } from "./useVocabulary";
import { EmptyList, SuggestKeywords, useImportVocabulary, useSay } from "./vocabulary-ui";

const KIND_ICON: Record<QueueKind, IconName> = {
  same: "link",
  keyword: "tag",
  theme: "list-tree",
  import: "book-open",
  person: "user",
};

/** "A and B": the words of a pair. */
function Words({ words }: { words: readonly string[] }) {
  return words.map((word, at) => (
    <Fragment key={word}>
      {at > 0 && (
        <>
          {" "}
          <span className="rq-eq">
            <Trans>and</Trans>
          </span>{" "}
        </>
      )}
      {word}
    </Fragment>
  ));
}

function Title({ item }: { item: QueueItem }) {
  if (item.kind === "same") return <Words words={item.pair.labels} />;
  if (item.kind === "person") return <Words words={item.people.names.map(({ name }) => name)} />;
  return titleOf(item);
}

/** A reference named as "Okonkwo 2019"; its title when no author or year is recorded, its key while that loads. */
function SourceName({ qualifiedRef }: { qualifiedRef: string }) {
  const { data } = useRequest("library.source", { qualifiedRef });
  const metadata = data?.metadata;
  return (
    <>
      {(metadata && authorYear(metadata.authors[0], metadata.year)) ||
        metadata?.title ||
        qualifiedRef}
    </>
  );
}

function SourceNames({ item }: { item: QueueItem & { kind: "keyword" } }) {
  return [...new Set(item.keyword.grounds.map((ground) => ground.ref))].map((ref, at) => (
    <Fragment key={ref}>
      {at > 0 && ", "}
      <SourceName qualifiedRef={ref} />
    </Fragment>
  ));
}

function ThemePlace({ item }: { item: QueueItem & { kind: "theme" } }) {
  const { libraryId, parentThemeId } = item.theme;
  const taxonomy = useRequest("taxonomy.get", { libraryId });
  useEvent("taxonomy.changed", taxonomy.reload);
  if (parentThemeId === undefined) return <Trans>at the top level</Trans>;
  if (taxonomy.data === undefined) return null;
  const path = pathOf(taxonomy.data.themes, parentThemeId).map((theme) => theme.label);
  return path.length === 0 ? (
    <Trans>under a theme that no longer exists</Trans>
  ) : (
    <Trans>under {path.join(" › ")}</Trans>
  );
}

/** How much a suggestion touches: the references of each word, the references of a keyword, the place of a theme. */
function Facts({ item }: { item: QueueItem }) {
  if (item.kind === "same") return countsPhrase(item.pair) ?? null;
  if (item.kind === "theme") return <ThemePlace item={item} />;
  if (item.kind === "person") return peoplePhrase(item.people);
  if (item.kind === "import") {
    const { term } = subjectOf(item.pair);
    return term === undefined ? (
      <Trans>as a new preferred term</Trans>
    ) : (
      <Trans>as a variant of {term}</Trans>
    );
  }
  if (item.keyword.notes !== undefined) {
    const { notes } = item.keyword;
    return <Plural value={notes} one="on # note" other="on # notes" />;
  }
  return (
    <Trans>
      for <SourceNames item={item} />
    </Trans>
  );
}

function StateLine({ item }: { item: QueueItem }) {
  const { t } = useLingui();
  if (item.state === "waiting") return null;
  const day = item.decidedTs && isoDay(item.decidedTs);
  const who = item.decidedBy?.replace(/^human:/, "");
  return (
    <span
      className={`st st-sm ${item.state === "accepted" ? "is-on" : "is-off"}`}
      title={[who, day].filter((part) => part !== undefined).join(" · ") || undefined}
    >
      <Icon
        name={item.state === "accepted" ? "check-circle" : item.state === "apart" ? "split" : "x"}
      />
      {{ accepted: t`Accepted`, rejected: t`Rejected`, apart: t`Kept apart` }[item.state]}
    </span>
  );
}

const byAgent = (item: QueueItem) =>
  "pair" in item ? item.pair.origin === "agent" : item.kind !== "person" && !ofNotes(item);

/** The library an item belongs to, and why nothing can be decided there. */
function useLocked(queue: ReviewQueue, path: readonly Location[]) {
  const { t } = useLingui();
  return (item: QueueItem): string | undefined => {
    const id = libraryOf(item, queue);
    const location = path.find((entry) => entry.id === id);
    return location !== undefined && isReadOnly(location)
      ? t`${nameOf(location)} is read-only`
      : undefined;
  };
}

type Decision = "accepted" | "rejected" | "apart";

/** The decisions, each with its Undo; the list, the keys and the dock share them. */
export function useDecisions(queue: ReviewQueue) {
  const bridge = useBridge();
  const { t } = useLingui();
  const { say, fail } = useSay();
  const [busy, setBusy] = useState(false);

  const decidePeople = (
    { libraryId, authorIds }: PeopleView,
    decision: Methods["library.people.decide"]["params"]["decision"],
  ) => bridge.request("library.people.decide", { libraryId, authorIds: [...authorIds], decision });

  const takeBack = async (item: QueueItem) => {
    const id = libraryOf(item, queue);
    const inThis = id === undefined ? {} : { libraryId: id };
    if ("pair" in item)
      await bridge.request("vocabulary.proposal.reopen", { proposalId: item.id, ...inThis });
    else if (item.kind === "keyword" && ofNotes(item))
      await bridge.request("notes.tags.reopen", {
        id: item.id,
        libraryId: item.keyword.libraryId,
      });
    else if (item.kind === "keyword")
      await bridge.request("keywords.infer.reopen", {
        normalForm: item.keyword.normalForm,
        ...inThis,
      });
    else if (item.kind === "person") await decidePeople(item.people, "undecided");
    else {
      // A theme that accepting made goes with it.
      const { proposals } = await bridge.request("taxonomy.themes.list", inThis);
      const themeId = proposals.find((entry) => entry.id === item.id)?.themeId;
      const { themes } = await bridge.request("taxonomy.get", inThis);
      if (themeId !== undefined && themes.some((theme) => theme.id === themeId))
        await bridge.request("taxonomy.theme.delete", { themeId, ...inThis });
      await bridge.request("taxonomy.themes.reopen", { id: item.id, ...inThis });
    }
  };
  const undo = async (...items: QueueItem[]) => {
    try {
      for (const item of items) await takeBack(item);
    } finally {
      queue.reload();
      queue.select(items[0]?.id);
    }
  };

  /** `failure`: why it stopped before the rest. */
  const said = (items: readonly QueueItem[], state: Decision, failure?: unknown) => {
    const [item] = items;
    if (item === undefined) return;
    // The next one that waits, so that a person can go through the list with one key.
    const at = queue.shown.findIndex((entry) => entry.id === item.id);
    const next = [...queue.shown.slice(at + 1), ...queue.shown.slice(0, Math.max(at, 0))].find(
      (entry) => entry.state === "waiting" && !items.some(({ id }) => id === entry.id),
    );
    queue.select(next?.id);
    queue.reload();
    const word = { accepted: t`Accepted`, rejected: t`Rejected`, apart: t`Kept apart` }[state];
    say(
      <>
        {word}:{" "}
        {items.length === 1 ? (
          <Title item={item} />
        ) : (
          <Plural value={items.length} one="# suggestion" other="# suggestions" />
        )}
        {failure !== undefined && (
          <>
            {". "}
            <Trans>The rest were not:</Trans> <Reason text={messageOf(failure)} />
          </>
        )}
      </>,
      () => undo(...items),
    );
  };

  const write = async (item: QueueItem, state: Decision, preferredLabel?: string) => {
    const id = libraryOf(item, queue);
    const inThis = id === undefined ? {} : { libraryId: id };
    if ("pair" in item) {
      const params = { proposalId: item.id, ...inThis };
      if (state === "accepted")
        await bridge.request("vocabulary.proposal.accept", {
          ...params,
          ...(preferredLabel === undefined ? {} : { preferredLabel }),
        });
      else
        await bridge.request(
          state === "apart" ? "vocabulary.proposal.split" : "vocabulary.proposal.reject",
          params,
        );
    } else if (item.kind === "keyword" && ofNotes(item))
      await bridge.request("notes.tags.decide", {
        id: item.id,
        libraryId: item.keyword.libraryId,
        decision: state === "accepted" ? "accept" : "reject",
      });
    else if (item.kind === "keyword")
      await bridge.request("keywords.infer.decide", {
        normalForm: item.keyword.normalForm,
        decision: state === "accepted" ? "accept" : "reject",
        ...inThis,
      });
    else if (item.kind === "person")
      await decidePeople(item.people, state === "accepted" ? "same-person" : "different-people");
    else if (state === "accepted") {
      const { name, definition, includes, excludes, parentThemeId } = item.theme;
      await bridge.request("taxonomy.theme.save", {
        theme: {
          label: name,
          definition,
          includes: [...includes],
          excludes: [...(excludes ?? [])],
          ...(parentThemeId === undefined ? {} : { parentId: parentThemeId }),
        },
        proposalId: item.id,
        ...inThis,
      });
    } else await bridge.request("taxonomy.themes.reject", { id: item.id, ...inThis });
  };

  /** One decision for one suggestion or for several; those written before a failure stay, and can be undone. */
  const decide = async (
    items: readonly QueueItem[],
    state: Decision,
    labelOf: (item: QueueItem) => string | undefined = () => undefined,
  ) => {
    if (busy) return;
    const done: QueueItem[] = [];
    setBusy(true);
    try {
      for (const item of items) {
        if (item.state !== "waiting") continue;
        await write(item, state, labelOf(item));
        done.push(item);
      }
      said(done, state);
    } catch (error) {
      if (done.length > 0) said(done, state, error);
      else {
        fail(error);
        queue.reload();
      }
    } finally {
      setBusy(false);
    }
  };
  return { decide, undo, said, busy };
}
export type Decisions = ReturnType<typeof useDecisions>;

/** The word each pair would keep: the one more references print, until the person picks the other. */
export function useWordToKeep() {
  const [kept, setKept] = useState<ReadonlyMap<string, string>>(new Map());
  return {
    of: (item: QueueItem): string | undefined =>
      item.kind === "same" && !joinsTerm(item.pair)
        ? (kept.get(item.id) ?? leadingLabel(item.pair.labels, item.pair.sourceCounts))
        : undefined,
    keep: (id: string, word: string) => setKept(new Map(kept).set(id, word)),
  };
}
export type WordToKeep = ReturnType<typeof useWordToKeep>;

/** keyword-review.html: what waits for the person, in groups; Review in the dock explains and decides. */
export function ReviewQueueMain({
  queue,
  path,
  decisions,
  word,
  without,
  total,
}: {
  queue: ReviewQueue;
  path: readonly Location[];
  decisions: Decisions;
  word: WordToKeep;
  /** References without keywords, for *Suggest missing keywords*. */
  without: number;
  total: number;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { sayAsked, fail } = useSay();
  const [suggesting, setSuggesting] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const vocabulary = useImportVocabulary(path, queue.libraryId);
  const { shown, current, waiting, filters } = queue;
  const locked = useLocked(queue, path);
  const labels: Record<QueueKind, string> = {
    same: t`Words that mean the same`,
    keyword: t`New keywords`,
    theme: t`New themes`,
    import: t`From an imported vocabulary`,
    person: t`People`,
  };
  const filter = (key: QueueFilter, label: string): MenuRow => ({
    label,
    stays: true,
    checked: filters.has(key),
    run: () => queue.toggle(key),
  });
  // The row that is now selected is brought into view; after a key decides or moves, it takes the focus.
  const follow = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection moved
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>(".rq-row.is-selected");
    row?.scrollIntoView({ block: "nearest" });
    if (follow.current) row?.focus();
    follow.current = false;
  }, [current?.id]);
  const find = async () => {
    const outcome = await askGroupings(
      (method, params) => bridge.request(method, params),
      queue.libraryId ?? null,
    );
    if (outcome.state !== "started") return fail(new Error(outcome.reason));
    sayAsked(
      t`The agent is reading ${plural(outcome.keywordCount, { one: "# keyword", other: "# keywords" })}. The words it finds that mean the same will wait here.`,
      outcome.taskId,
    );
  };
  return (
    <>
      <h1 className="sr-only">
        <Trans>Suggestions</Trans>
      </h1>
      <div className="toolbar vt-toolbar" role="toolbar" aria-label={t`Queue filters`}>
        <MenuButton
          align="start"
          id="rq-filter"
          className={filters.size > 0 ? "btn btn-sm has-filters" : "btn btn-sm"}
          label={t`Filters`}
          rows={() => [
            { note: t`Show only` },
            ...QUEUE_KINDS.map((kind) => filter(kind, labels[kind])),
            "-",
            filter("unsure", t`The agent was not sure`),
            filter("blocked", t`Cannot be accepted`),
          ]}
        >
          <Icon name="filter" />
          <span>{filters.size > 0 ? t`Filters · ${filters.size}` : t`Filters`}</span>
        </MenuButton>
        <span className="grow" />
        <span className="meta tnum" id="rq-count" role="status">
          {waiting !== undefined && <Trans>{waiting} to review</Trans>}
        </span>
        <MenuButton
          commands={t`Vocabulary`}
          id="rq-more"
          label={t`More`}
          rows={() => [
            {
              label: t`Show decided ones`,
              checked: queue.showDecided,
              stays: true,
              run: () => queue.setShowDecided(!queue.showDecided),
            },
            "-",
            {
              label: t`Suggest missing keywords…`,
              icon: "sparkle",
              agent: true,
              run: () => setSuggesting(true),
            },
            {
              label: t`Ask the agent for words that mean the same`,
              icon: "sparkle",
              agent: true,
              run: () => void find(),
            },
            vocabulary.row,
          ]}
        />
      </div>
      {queue.error !== undefined && <Failure>{queue.error}</Failure>}
      {shown.length > 0 ? (
        <div className="rq-list" id="rq-list" ref={list}>
          {QUEUE_KINDS.map((kind) => {
            const rows = shown.filter((item) => item.kind === kind);
            if (rows.length === 0) return null;
            return (
              <details className="rq-group" data-kind={kind} open key={kind}>
                <summary>
                  <Icon name="chevron-right" size="sm" className="twisty" />
                  <h2>{labels[kind]}</h2>
                  <span className="meta tnum">
                    {rows.filter((item) => item.state === "waiting").length}
                  </span>
                </summary>
                {rows.map((item) => (
                  <Row
                    key={item.id}
                    item={item}
                    selected={queue.isSelected(item.id)}
                    current={item === current}
                    onSelect={(modifiers) => queue.pick(item.id, modifiers)}
                    onAll={queue.selectAll}
                    onMove={(delta, extend) => {
                      if (shown[shown.indexOf(item) + delta] === undefined) return;
                      follow.current = true;
                      queue.move(delta, extend);
                    }}
                    onDecide={(state) => {
                      const can = decidable(
                        queue.several.length > 0 ? queue.several : [item],
                        state,
                        locked,
                      );
                      if (can.length === 0) return;
                      follow.current = true;
                      void decisions.decide(can, state, word.of);
                    }}
                  />
                ))}
              </details>
            );
          })}
        </div>
      ) : queue.items === undefined ? (
        queue.error === undefined && (
          <p className="vt-empty" role="status">
            <Trans>Loading…</Trans>
          </p>
        )
      ) : waiting !== undefined && waiting > 0 ? (
        <EmptyList action={{ label: t`Clear filters`, run: queue.clear }}>
          <Trans>Nothing matches these filters.</Trans>
        </EmptyList>
      ) : (
        <div className="vt-empty" id="rq-empty">
          <p>
            <b>
              <Trans>Nothing to review.</Trans>
            </b>
          </p>
          <p>
            <Trans>
              What is suggested about your keywords and themes, and the names that may be one
              person, waits here until you accept or reject it.
            </Trans>
          </p>
          <NeedsModel>
            <Trans>What a vocabulary you import matches with your keywords waits here too.</Trans>
          </NeedsModel>
          <AgentButton className="btn" id="rq-ask" onClick={() => setSuggesting(true)}>
            <Icon name="sparkle" className="ico-agent" />
            <Trans>Suggest missing keywords…</Trans>
          </AgentButton>
        </div>
      )}
      {vocabulary.dialog}
      {suggesting && (
        <SuggestKeywords
          libraryId={queue.libraryId ?? null}
          without={without}
          total={total}
          onClose={() => setSuggesting(false)}
        />
      )}
    </>
  );
}

function Row({
  item,
  selected,
  current,
  onSelect,
  onAll,
  onMove,
  onDecide,
}: {
  item: QueueItem;
  selected: boolean;
  /** The one that Review explains, and that has the keys. */
  current: boolean;
  onSelect(modifiers: Modifiers): void;
  onAll(): void;
  onMove(delta: 1 | -1, extend: boolean): void;
  onDecide(state: "accepted" | "rejected"): void;
}) {
  return (
    <article
      className={`rq-row${selected ? " is-selected" : ""}${item.state === "waiting" ? "" : " is-decided"}`}
      data-id={item.id}
      tabIndex={current ? 0 : -1}
      aria-labelledby={`rq-${item.id}`}
      aria-current={current ? "true" : undefined}
      onClick={(event) => {
        event.currentTarget.focus();
        onSelect({ toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
      }}
      onMouseDown={(event) => event.shiftKey && event.preventDefault()}
      onKeyDown={(event) => {
        const key = event.key.toLowerCase();
        if ((event.ctrlKey || event.metaKey) && key === "a") {
          event.preventDefault();
          onAll();
        }
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (key === "arrowdown" || key === "arrowup") {
          event.preventDefault();
          onMove(key === "arrowdown" ? 1 : -1, event.shiftKey);
        } else if (key === "enter" || key === " ") {
          event.preventDefault();
          onSelect({ range: event.shiftKey });
        } else if (key === "a") onDecide("accepted");
        else if (key === "r") onDecide("rejected");
      }}
    >
      <h3 id={`rq-${item.id}`}>
        <Icon name={KIND_ICON[item.kind]} />
        <span>
          <Title item={item} />
        </span>
      </h3>
      <p className="rq-facts">
        {byAgent(item) ? (
          <span className="rq-by is-agent">
            <Icon name="sparkle" />
            <Trans>the agent</Trans>
          </span>
        ) : (
          <span>{originOf(item)}</span>
        )}
        <span>
          <Facts item={item} />
        </span>
        <Flag item={item} />
        <StateLine item={item} />
      </p>
    </article>
  );
}

/** That it needs a second look, or cannot be accepted. */
function Flag({ item: { flag } }: { item: QueueItem }) {
  if (flag === undefined) return null;
  return (
    <span className={`rq-flag ${flag === "blocked" ? "is-blocked" : "is-unsure"}`}>
      <Icon name={flag === "blocked" ? "lock" : "help-circle"} />
      {flag === "blocked" ? (
        <Trans>cannot be accepted</Trans>
      ) : flag === "cannot-tell" ? (
        <Trans>could not tell</Trans>
      ) : (
        <Trans>not sure</Trans>
      )}
    </span>
  );
}

/** Why a suggestion needs a second look, or cannot be accepted. */
function Note({ item }: { item: QueueItem }) {
  if (!("pair" in item) || item.flag === undefined) return null;
  const { blocked, rules } = item.pair;
  const word = rules.find((rule) => rule.form === blocked?.form)?.label ?? blocked?.form;
  return (
    <p className={`rq-note ${item.flag === "blocked" ? "is-blocked" : "is-warn"}`}>
      <Icon name={item.flag === "blocked" ? "lock" : "alert"} />
      <span>
        {item.flag === "blocked" ? (
          <Trans>
            Cannot be accepted: “{word}” is already a variant of {blocked?.conceptLabel}. A word
            belongs to one term only.
          </Trans>
        ) : item.flag === "cannot-tell" ? (
          <Trans>The agent could not tell. It needs you.</Trans>
        ) : (
          <Trans>
            Not sure: the answer changed when the two words were asked in the other order.
          </Trans>
        )}
      </span>
    </p>
  );
}

function Quote({ quote, sourceRef, field }: { quote: string; sourceRef: string; field: string }) {
  const { t } = useLingui();
  const name =
    { title: t`title`, abstract: t`abstract`, venue: t`venue`, subjects: t`subjects` }[field] ??
    field;
  return (
    <blockquote className="rq-quote">
      {quote}
      <cite>
        <SourceName qualifiedRef={sourceRef} />, {name}
      </cite>
    </blockquote>
  );
}

function Tags({ label, forms }: { label: string; forms: readonly string[] }) {
  if (forms.length === 0) return null;
  return (
    <div className="th-kws">
      <span className="meta">{label}</span>
      {forms.map((form) => (
        <span className="tag" key={form}>
          {form}
        </span>
      ))}
    </div>
  );
}

/**
 * Those that can be decided so: none of a library that is only read, and to accept, none that cannot be. Those that the agent
 * was not sure of are accepted one by one, looked at.
 */
const decidable = (
  items: readonly QueueItem[],
  state: Decision,
  locked: (item: QueueItem) => string | undefined,
): readonly QueueItem[] =>
  items.filter(
    (item) =>
      locked(item) === undefined &&
      !(
        state === "accepted" &&
        (item.flag === "blocked" || (items.length > 1 && item.flag !== undefined))
      ),
  );

/** Several suggestions selected together: one decision for all of them, and which they are. */
function SeveralSuggestions({
  queue,
  decisions,
  word,
  locked,
}: {
  queue: ReviewQueue;
  decisions: Decisions;
  word: WordToKeep;
  locked(item: QueueItem): string | undefined;
}) {
  const { t } = useLingui();
  const { several, current } = queue;
  const accepts = decidable(several, "accepted", locked);
  const rejects = decidable(several, "rejected", locked);
  const unsure = several.filter(
    (item) => locked(item) === undefined && item.flag !== undefined && item.flag !== "blocked",
  ).length;
  const left = several.length - accepts.length - unsure;
  return (
    <div className="dock-scroll ref-scroll">
      <section className="ref-sec" aria-labelledby="pd-title">
        <h2 className="ref-title" id="pd-title">
          {t`${plural(several.length, { one: "# suggestion selected", other: "# suggestions selected" })}`}
        </h2>
        {left > 0 && (
          <p className="rq-note is-blocked">
            <Icon name="lock" />
            <span>
              <Plural
                value={left}
                one="# of them cannot be accepted."
                other="# of them cannot be accepted."
              />
            </span>
          </p>
        )}
        {unsure > 0 && (
          <p className="rq-note is-warn">
            <Icon name="alert" />
            <span>
              <Plural
                value={unsure}
                one="The agent was not sure of # of them: accept it on its own."
                other="The agent was not sure of # of them: accept them one by one."
              />
            </span>
          </p>
        )}
        <div className="ref-actions">
          <button
            className="btn btn-primary"
            type="button"
            id="pd-accept"
            title={t`Key A in the list`}
            disabled={accepts.length === 0 || decisions.busy}
            onClick={() => void decisions.decide(accepts, "accepted", word.of)}
          >
            <Icon name="check" />
            {t`Accept ${accepts.length}`}
          </button>
          <button
            className="btn"
            type="button"
            id="pd-reject"
            title={t`Key R in the list`}
            disabled={rejects.length === 0 || decisions.busy}
            onClick={() => void decisions.decide(rejects, "rejected")}
          >
            <Icon name="x" />
            {t`Reject ${rejects.length}`}
          </button>
          <button
            className="btn btn-ghost"
            type="button"
            id="pd-clear"
            onClick={() => queue.select(current?.id)}
          >
            <Trans>Clear selection</Trans>
          </button>
        </div>
        <ul className="kt-list" id="pd-rows">
          {several.map((item) => (
            <li key={item.id}>
              <span className="kt-li-name">
                <Icon name={KIND_ICON[item.kind]} />
                <span>
                  <Title item={item} />
                </span>
              </span>
              <Flag item={item} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Review: why the suggestion was made, what accepting does, and the decision. */
export function ReviewQueueDetails({
  queue,
  path,
  decisions,
  word,
}: {
  queue: ReviewQueue;
  path: readonly Location[];
  decisions: Decisions;
  word: WordToKeep;
}) {
  const { t } = useLingui();
  const { fail } = useSay();
  const [editing, setEditing] = useState(false);
  const item = queue.current;
  const reason = useLocked(queue, path);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another suggestion closes the editor
  useEffect(() => setEditing(false), [item?.id]);
  if (item === undefined)
    return (
      <div className="vt-empty">
        <p>
          <Trans>Select a suggestion to see why it was made and to decide.</Trans>
        </p>
      </div>
    );
  if (queue.several.length > 1)
    return <SeveralSuggestions queue={queue} decisions={decisions} word={word} locked={reason} />;
  const locked = reason(item);
  const waits = item.state === "waiting";
  const kept = word.of(item);
  const agent = byAgent(item);
  const menu: readonly MenuRow[] = [
    {
      label: t`Edit before accepting…`,
      icon: "pencil",
      run: () => setEditing(true),
      ...(item.flag === "blocked"
        ? { reason: t`It cannot be accepted` }
        : locked === undefined
          ? {}
          : { reason: locked }),
    },
    ...(item.kind === "same"
      ? [
          {
            label: t`Keep apart, and do not ask again`,
            icon: "split" as const,
            run: () => void decisions.decide([item], "apart"),
            reason: locked,
          },
        ]
      : []),
  ];
  const why =
    "pair" in item
      ? pairReason(item.pair)
      : item.kind === "theme"
        ? item.theme.definition
        : item.kind === "person"
          ? peopleReason(item.people)
          : undefined;
  return (
    <div className="dock-scroll ref-scroll" key={item.id}>
      <section
        className={agent ? "proposal rq-card" : "proposal rq-card is-plain"}
        aria-labelledby="pd-title"
      >
        <div className="proposal-head">
          {agent ? (
            <>
              <Icon name="sparkle" className="ico-agent" />
              <span className="label">
                <Trans>The agent suggests</Trans>
              </span>
            </>
          ) : (
            <span className="what">
              <Trans>Suggested {originOf(item)}</Trans>
            </span>
          )}
          {(item.kind === "same" || item.kind === "theme") && waits && (
            <div className="menu-anchor kt-more-anchor">
              <MenuButton
                id="pd-more"
                label={t`More about this suggestion`}
                title={t`More`}
                rows={menu}
              />
            </div>
          )}
        </div>
        <h2 className="ref-title" id="pd-title">
          {item.kind === "same" ? (
            <Trans>
              <Words words={item.pair.labels} /> mean the same
            </Trans>
          ) : item.kind === "import" ? (
            titleOf(item)
          ) : item.kind === "keyword" ? (
            <Trans>Add “{item.keyword.label}”</Trans>
          ) : item.kind === "person" ? (
            item.people.names.length === 1 ? (
              <Trans>
                <Title item={item} /> is one person in all of them
              </Trans>
            ) : (
              <Trans>
                <Title item={item} /> are one person
              </Trans>
            )
          ) : (
            <Trans>New theme: {item.theme.name}</Trans>
          )}
        </h2>
        <p className="kt-line">
          <Facts item={item} />
        </p>
        <Note item={item} />
        {why !== undefined && <p className="rq-why">{why}</p>}
        {item.kind === "keyword" &&
          item.keyword.grounds.map((ground) => (
            <Quote
              key={ground.id}
              quote={ground.quote}
              sourceRef={ground.ref}
              field={ground.field}
            />
          ))}
        {item.kind === "theme" && (
          <>
            <Tags label={t`Includes`} forms={item.theme.includes} />
            <Tags label={t`Excludes`} forms={item.theme.excludes ?? []} />
          </>
        )}
        {item.kind === "same" && kept !== undefined && waits && item.flag !== "blocked" && (
          <fieldset className="rq-name">
            <legend className="field-label">
              <Trans>Word to keep in the list</Trans>
            </legend>
            {item.pair.labels.map((label) => (
              <label key={label}>
                <input
                  type="radio"
                  name="keep"
                  value={label}
                  checked={label === kept}
                  onChange={() => word.keep(item.id, label)}
                />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        <div className="ref-actions">
          {waits ? (
            <>
              <button
                className="btn btn-primary"
                type="button"
                id="pd-accept"
                title={locked ?? t`Key A in the list`}
                disabled={item.flag === "blocked" || locked !== undefined || decisions.busy}
                aria-describedby={item.flag === "blocked" ? "pd-title" : undefined}
                onClick={() => void decisions.decide([item], "accepted", word.of)}
              >
                <Icon name="check" />
                <Trans>Accept</Trans>
              </button>
              <button
                className="btn"
                type="button"
                id="pd-reject"
                title={locked ?? t`Key R in the list`}
                disabled={locked !== undefined || decisions.busy}
                onClick={() => void decisions.decide([item], "rejected")}
              >
                <Icon name="x" />
                <Trans>Reject</Trans>
              </button>
            </>
          ) : (
            <>
              <StateLine item={item} />
              <button
                className="btn btn-sm"
                type="button"
                id="pd-undo"
                disabled={locked !== undefined}
                title={locked}
                onClick={() => void decisions.undo(item).catch(fail)}
              >
                <Trans>Undo</Trans>
              </button>
            </>
          )}
        </div>
      </section>
      {waits && (queue.waiting ?? 0) > 1 && (
        <p className="meta" id="pd-hint">
          <Trans>
            Hold Ctrl or Shift and click to select several. In the list, A accepts and R rejects.
          </Trans>
        </p>
      )}
      <Fold label={t`What accepting does`}>
        <p className="ref-line">
          {"pair" in item ? (
            pairEffect(item.pair)
          ) : ofNotes(item) ? (
            <Trans>
              Adds the keyword to the library, with no references yet, and to your project. The
              notes with this tag follow it; what they say does not change.
            </Trans>
          ) : item.kind === "person" ? (
            peopleEffect(item.people)
          ) : item.kind === "keyword" ? (
            <Trans>
              Adds the keyword to <SourceNames item={item} />, marked as not printed by its authors.
            </Trans>
          ) : (
            <Trans>
              Creates the theme. References with its keywords are then suggested for it, for you to
              confirm.
            </Trans>
          )}
        </p>
      </Fold>
      {item.kind === "theme" && (
        <Fold
          label={t`Why, and from where`}
          end={
            <span className="meta tnum">
              {t`${plural(item.theme.evidence.length, { one: "# quote", other: "# quotes" })}`}
            </span>
          }
        >
          <p className="ref-line">{item.theme.rationale}</p>
          {item.theme.evidence.map((entry) => (
            <Quote
              key={`${entry.ref}\n${entry.field}\n${entry.quote}`}
              quote={entry.quote}
              sourceRef={entry.ref}
              field={entry.field}
            />
          ))}
        </Fold>
      )}
      {item.kind === "same" && item.pair.examples.length > 0 && (
        <Fold
          label={t`References`}
          end={
            item.pair.inBoth !== undefined && (
              <span className="meta tnum">
                {item.pair.inBoth === 0 ? t`none with both` : t`${item.pair.inBoth} with both`}
              </span>
            )
          }
        >
          <ul className="evid-list">
            {item.pair.examples.map((example) => (
              <li key={example.ref}>
                <span className="trunc">{example.title}</span>
                <span className="year">{example.year}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <HowChecked item={item} />
      {editing && item.kind === "same" && (
        <EditPair
          item={item}
          path={path}
          libraryId={queue.libraryId}
          name={kept}
          onClose={() => setEditing(false)}
          onSaved={() => decisions.said([item], "accepted")}
        />
      )}
      {editing && item.kind === "theme" && (
        <EditTheme
          item={item}
          path={path}
          onClose={() => setEditing(false)}
          onSaved={() => decisions.said([item], "accepted")}
        />
      )}
    </div>
  );
}

/** What the agent read and answered; for a pair, one answer for each order in which the words were asked. */
function HowChecked({ item }: { item: QueueItem }) {
  const { t } = useLingui();
  if (item.kind === "person" || !byAgent(item)) return null;
  const model =
    "pair" in item
      ? item.pair.model
      : item.kind === "keyword"
        ? item.keyword.model
        : item.theme.model;
  const decision = item.kind === "same" ? item.pair.decision : undefined;
  const answers = {
    same_concept: t`The same`,
    related_not_same: t`Related, not the same`,
    different: t`Different`,
    cannot_tell: t`Cannot tell`,
  };
  const packet = item.kind === "same" ? (decision?.packet ?? item.pair.packet) : undefined;
  const times = decision?.probes.length ?? 0;
  return (
    <Fold
      label={t`How the agent checked`}
      end={
        times > 0 && (
          <span className="meta">
            {times === 2
              ? t`asked twice`
              : t`${plural(times, { one: "asked once", other: "asked # times" })}`}
          </span>
        )
      }
    >
      {packet !== undefined && (
        <p className="ref-line">
          {/abstract/i.test(packet) ? (
            <Trans>It read the titles and the abstracts.</Trans>
          ) : (
            <Trans>It read the titles.</Trans>
          )}{" "}
          {times > 1 && <Trans>It was asked with the words in each order.</Trans>}
        </p>
      )}
      {decision !== undefined && (
        <table className="probe">
          <thead>
            <tr>
              <th scope="col">
                <Trans>First word</Trans>
              </th>
              <th scope="col">
                <Trans>Answer</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {decision.probes.map((probe) => (
              <tr key={probe.shownFirst}>
                <td>{probe.shownFirst}</td>
                <td>{answers[probe.outcome]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {model !== undefined && <p className="ref-line">{model}</p>}
    </Fold>
  );
}

/** The vocabulary of the library a suggestion belongs to, read when its editor opens. */
function useEditorVocabulary(
  path: readonly Location[],
  libraryId: string | undefined,
  onClose: () => void,
): Vocabulary {
  const { fail } = useSay();
  const vocabulary = useVocabulary(path, libraryId ?? null);
  const failure = vocabulary.error ?? vocabulary.conceptsError;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the failure closes the editor, once
  useEffect(() => {
    if (failure === undefined) return;
    fail(new Error(failure));
    onClose();
  }, [failure]);
  return vocabulary;
}

/** *Edit before accepting…* on a pair: the one editor of preferred terms, with the pair in it. */
function EditPair({
  item,
  path,
  libraryId,
  name,
  onClose,
  onSaved,
}: {
  item: QueueItem & { kind: "same" };
  path: readonly Location[];
  libraryId: string | undefined;
  name: string | undefined;
  onClose(): void;
  onSaved(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const vocabulary = useEditorVocabulary(path, libraryId, onClose);
  const { concepts, index, provenance } = vocabulary;
  const { pair } = item;
  const keywords = useMemo(() => {
    const known = keywordOptions(index?.groups ?? [], concepts ?? [], provenance);
    const held = new Set(known.map((option) => option.form));
    // A word of the pair that no reference of the library prints is still one to pick.
    const extra = pair.forms.flatMap((form, at) =>
      held.has(form)
        ? []
        : [{ form, label: pair.labels[at] ?? form, count: pair.sourceCounts[at] ?? 0 }],
    );
    return [...known, ...extra].sort((a, b) => b.count - a.count || (a.form < b.form ? -1 : 1));
  }, [index, concepts, provenance, pair]);
  if (vocabulary.loading || concepts === undefined) return null;
  const base = termDraft(pair.forms, concepts);
  const draft = {
    ...base,
    name: base.name || (name ?? leadingLabel(pair.labels, pair.sourceCounts)),
  };
  return (
    <TermEditor
      title={t`New preferred term`}
      submit={t`Accept`}
      draft={draft}
      keywords={keywords}
      concepts={concepts}
      scope={vocabulary.scope}
      onCancel={onClose}
      onSave={async ({ name, variants }) => {
        await acceptTerm(
          inLibrary(
            (method, params) =>
              bridge.request(method as "vocabulary.concept.bind", params as never),
            libraryId,
          ),
          { id: pair.id, forms: pair.forms },
          { ...draft, name, variants },
          concepts,
        );
        onClose();
        onSaved();
      }}
    />
  );
}

/** *Edit before accepting…* on a theme: the one theme editor; the theme exists once it is saved. */
function EditTheme({
  item,
  path,
  onClose,
  onSaved,
}: {
  item: QueueItem & { kind: "theme" };
  path: readonly Location[];
  onClose(): void;
  onSaved(): void;
}) {
  const { libraryId } = item.theme;
  const taxonomy = useRequest("taxonomy.get", { libraryId });
  const vocabulary = useEditorVocabulary(path, libraryId, onClose);
  if (taxonomy.data === undefined || vocabulary.loading) return null;
  return (
    <ThemeEditorModal
      view={taxonomy.data}
      theme={undefined}
      proposal={item.theme}
      vocabulary={vocabulary}
      onCancel={onClose}
      onSaved={() => {
        onClose();
        onSaved();
      }}
    />
  );
}

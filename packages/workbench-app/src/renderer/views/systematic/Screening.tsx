import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { readerHref } from "../../pdf/target";
import { HREF } from "../../route";
import { isoDay } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Icon, type IconName } from "../../ui/Icon";
import { Menu, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { RetractionMark } from "../../ui/RetractionMark";
import { useLeft } from "../../ui/useLeft";
import type { AgentContext } from "../library/LibraryAgent";
import { isWritable, type Location, nameOf } from "../library/types";
import { useSay } from "../library/vocabulary-ui";
import {
  exclusionOf,
  marked,
  nextKey,
  OUTCOMES,
  type Outcome,
  type Review,
  type Said,
  SHOWN,
  type Show,
  type Stage,
  type Standing,
  suggestionOf,
  type WorkRow,
} from "./systematic-model";

const ICON: Record<Outcome, IconName> = {
  include: "check-circle",
  exclude: "minus-circle",
  unclear: "help-circle",
};

/** The words of a decision: as a button says it, and inside a sentence. */
function useWords() {
  const { t } = useLingui();
  return {
    word: { include: t`Include`, exclude: t`Exclude`, unclear: t`Unclear` } as Record<
      Outcome,
      string
    >,
    said: { include: t`include`, exclude: t`exclude`, unclear: t`unclear` } as Record<
      Outcome,
      string
    >,
  };
}

/** Where a work stands, in the list: a disagreement, the person's decision, or what the agent suggests. */
function Verdict({ row }: { row: WorkRow }) {
  const { t } = useLingui();
  const { word, said } = useWords();
  const { person, agent, standing } = row;
  if (standing === "conflict" && person !== undefined && agent !== undefined) {
    const mine = said[person.outcome];
    const its = said[agent.outcome];
    return (
      <span className="rv-verdict is-conflict">
        <Icon name="split" />
        {t`You: ${mine}, agent: ${its}`}
      </span>
    );
  }
  if (standing !== "todo" && standing !== "conflict") {
    const criterion = exclusionOf(row)?.criterion;
    return (
      <>
        <span className={`rv-verdict is-${standing}`}>
          <Icon name={ICON[standing]} />
          {word[standing]}
          {criterion !== undefined && `, ${criterion}`}
        </span>
        <span className="cell-meta">{t`You`}</span>
      </>
    );
  }
  const suggested = suggestionOf(row);
  if (suggested === undefined) return null;
  const its = said[suggested.outcome];
  return (
    <span className="rv-verdict is-suggested">
      <Icon name="sparkle" />
      {suggested.outcome === "unclear" ? t`Cannot tell` : t`Suggests ${its}`}
      {suggested.criterion !== undefined && `, ${suggested.criterion}`}
    </span>
  );
}

/** Where the words of a decision are: on a page of the text, or in the abstract. */
function useWhere(stage: Stage) {
  const { t } = useLingui();
  return ({ page }: Said): string | undefined =>
    page !== undefined ? t`Page ${page}` : stage === "abstract" ? t`Abstract` : undefined;
}

/** The work selected, in the dock: what the agent suggests, a disagreement to settle, the decision and its reason. */
function WorkPanel({
  review,
  stage,
  row,
  reasoning,
  onReasoning,
  onDecide,
  onAct,
  onLeft,
}: {
  review: Review;
  stage: Stage;
  row: WorkRow;
  /** The form of an exclusion is open. */
  reasoning: boolean;
  onReasoning(open: boolean): void;
  onDecide(outcome: Outcome): void;
  /** Something that takes the work out of the list; a failure is told on the page. */
  onAct(request: () => Promise<unknown>, leaves: boolean): void;
  /** The work was decided here: the list goes on. */
  onLeft(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { word, said } = useWords();
  const where = useWhere(stage);
  const on = { id: review.id, stage, key: row.key };
  const excludes = review.protocol.criteria.filter(({ kind }) => kind === "exclude");
  const textOf = (id: string | undefined) =>
    review.protocol.criteria.find((one) => one.id === id)?.text;
  const named = (id: string | undefined) => {
    const text = textOf(id);
    return id === undefined ? undefined : text === undefined ? id : `${id} · ${text}`;
  };
  const { person, agent } = row;
  const conflict = row.standing === "conflict";
  const suggested = conflict ? undefined : suggestionOf(row);
  const excluded = exclusionOf(row);
  // The form opens with what the person said before, or empty: a suggestion is taken with Accept, never as their own words.
  const from = person?.outcome === "exclude" ? person : undefined;
  const [criterion, setCriterion] = useState(from?.criterion ?? "");
  const [text, setText] = useState((from?.criterion !== undefined && from.quote) || "");
  const [why, setWhy] = useState("");
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const select = useRef<HTMLSelectElement>(null);
  const sentence = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (reasoning) select.current?.focus();
  }, [reasoning]);
  // The words that are shown in the abstract: the agent's while they wait or are disputed, else the person's.
  const quote =
    stage === "abstract"
      ? ((suggested ?? (conflict ? agent : undefined))?.quote ?? person?.quote)
      : undefined;
  const [before, found, after] = marked(row.abstract ?? "", quote);
  const side = (who: string, one: Said, words: boolean) => (
    <div className="rv-side">
      <b>{who}</b>
      {one.outcome === "exclude" ? (
        <p className="meta">{named(one.criterion)}</p>
      ) : (
        !words && <p className="meta">{isoDay(one.ts)}</p>
      )}
      {words && one.quote !== undefined && (
        <blockquote className="rv-quote">{one.quote}</blockquote>
      )}
    </div>
  );
  const exclude = async () => {
    if (criterion === "") return select.current?.focus();
    if (text.trim() === "") return sentence.current?.focus();
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("systematic.decide", {
        ...on,
        outcome: "exclude",
        criterion,
        quote: text.trim(),
      });
      onReasoning(false);
      onLeft();
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
  };
  const suggestedReason = textOf(suggested?.criterion);
  const suggestedWhere = suggested === undefined ? undefined : where(suggested);
  const excludedWhere = excluded?.said === undefined ? undefined : where(excluded.said);
  const date = isoDay((row.settled ?? excluded?.said)?.ts ?? "");
  const version = excluded?.said?.version;
  return (
    <>
      <section className="ref-sec">
        <h2 className="ref-title">{row.title}</h2>
        <p className="ref-line">{row.meta}</p>
        {row.retraction !== undefined && (
          <p className="np-on">
            <RetractionMark mark={row.retraction} />
          </p>
        )}
        {suggested !== undefined && suggested.outcome !== "unclear" && (
          <article className="proposal" aria-label={t`Agent suggestion`}>
            <div className="proposal-head">
              <Icon name="sparkle" className="ico-agent" />
              <span className="label">
                {word[suggested.outcome]}
                {suggestedReason !== undefined && `: ${suggestedReason.toLowerCase()}`}
              </span>
            </div>
            {/* A suggestion with no sentence is the verdict alone: there is no place to name. */}
            {suggested.quote !== undefined && (
              <>
                <blockquote className="rv-quote">{suggested.quote}</blockquote>
                {suggestedWhere !== undefined && <p className="meta">{suggestedWhere}</p>}
              </>
            )}
            <div className="card-actions">
              <button
                className="btn btn-sm btn-primary"
                type="button"
                onClick={() => onAct(() => bridge.request("systematic.accept", on), true)}
              >
                <Icon name="check" />
                {t`Accept`}
              </button>
              <button
                className="btn btn-sm"
                type="button"
                onClick={() => onAct(() => bridge.request("systematic.reject", on), false)}
              >
                {t`Reject`}
              </button>
            </div>
          </article>
        )}
        {conflict && person !== undefined && agent !== undefined && (
          <div className="rv-form">
            {side(t`You: ${said[person.outcome]}`, person, false)}
            {side(t`Agent: ${said[agent.outcome]}`, agent, true)}
            <label className="field-label" htmlFor="rv-why">{t`Why`}</label>
            <input
              className="input"
              id="rv-why"
              placeholder={t`The reason stays with both decisions`}
              value={why}
              onChange={(event) => setWhy(event.target.value)}
            />
            <div className="card-actions">
              {(["include", "exclude"] as const).map((outcome) => (
                <button
                  key={outcome}
                  className="btn btn-sm"
                  type="button"
                  disabled={why.trim() === ""}
                  onClick={() =>
                    onAct(
                      () => bridge.request("systematic.settle", { ...on, outcome, reason: why }),
                      true,
                    )
                  }
                >
                  {word[outcome]}
                </button>
              ))}
            </div>
          </div>
        )}
        {stage === "full" && row.ref !== undefined && (
          <div className="ref-actions">
            <a className="btn btn-ghost" href={readerHref({ ref: row.ref })}>
              <Icon name="book-open" />
              {t`Open the text`}
            </a>
          </div>
        )}
        {!conflict && (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the three decisions as a div group (reviews.js) */}
            <div className="rv-decide" role="group" aria-label={t`Your decision`}>
              {OUTCOMES.map((outcome) => (
                <button
                  key={outcome}
                  className="btn"
                  type="button"
                  aria-pressed={row.standing === outcome}
                  title={`${word[outcome]} (${outcome.charAt(0).toUpperCase()})`}
                  onClick={() => onDecide(outcome)}
                >
                  {word[outcome]}
                </button>
              ))}
            </div>
            <form
              className="rv-form"
              id="rv-reason"
              hidden={!reasoning}
              onSubmit={(event) => {
                event.preventDefault();
                void exclude();
              }}
            >
              <label className="field-label" htmlFor="rv-criterion">{t`Why is it excluded?`}</label>
              <select
                className="select"
                id="rv-criterion"
                ref={select}
                value={criterion}
                onChange={(event) => setCriterion(event.target.value)}
              >
                {criterion === "" && (
                  <option value="" disabled>
                    {t`Choose…`}
                  </option>
                )}
                {excludes.map(({ id }) => (
                  <option key={id} value={id}>
                    {named(id)}
                  </option>
                ))}
              </select>
              <label className="field-label" htmlFor="rv-text">{t`Sentence that shows it`}</label>
              <textarea
                className="textarea"
                id="rv-text"
                rows={2}
                ref={sentence}
                placeholder={t`Select it in the abstract, or paste it`}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              {failure !== undefined && <Failure>{failure}</Failure>}
              <div className="card-actions">
                <button className="btn btn-sm btn-primary" type="submit" disabled={busy}>
                  {t`Exclude`}
                </button>
                <button className="btn btn-sm" type="button" onClick={() => onReasoning(false)}>
                  {t`Cancel`}
                </button>
              </div>
            </form>
          </>
        )}
      </section>
      <section className="ref-sec">
        <h3 className="ref-label">{t`Abstract`}</h3>
        <p
          className="abstract"
          onMouseUp={() => {
            const picked = window.getSelection()?.toString().trim() ?? "";
            if (reasoning && picked !== "") setText(picked);
          }}
        >
          {before}
          {found !== "" && <mark>{found}</mark>}
          {after}
        </p>
        {before + found + after === "" && (
          <p className="meta">{t`The sources give no abstract of this work.`}</p>
        )}
      </section>
      {excluded !== undefined && (
        <section className="ref-sec">
          <h3 className="ref-label">{t`Excluded because`}</h3>
          <p>{named(excluded.criterion)}</p>
          {excluded.said?.quote !== undefined && (
            <blockquote className="rv-quote">{excluded.said.quote}</blockquote>
          )}
          <p className="meta">
            {excludedWhere !== undefined && `${excludedWhere}. `}
            {version === undefined
              ? t`You, ${date}`
              : t`You, ${date}, with version ${version} of the protocol`}
          </p>
        </section>
      )}
    </>
  );
}

/**
 * Screening (reviews.html, the start): the works of a stage that stand where the list shows, decided with I, E and U,
 * and the work selected in the dock.
 */
export function useScreening({
  active,
  page,
  review,
  path,
  onDetails,
  onAsk,
  onFullTexts,
}: {
  active: boolean;
  /** The id of the review in the address, before the review is read. */
  page: string | undefined;
  review: Review | undefined;
  path: readonly Location[];
  onDetails(): void;
  onAsk(about: AgentContext): void;
  onFullTexts(): void;
}): { stage: Stage; main: ReactNode; details: ReactNode } {
  const { t } = useLingui();
  const bridge = useBridge();
  const { say, fail } = useSay();
  const { word } = useWords();
  // A text is read in the reader and decided here: on the way back the list is where it was.
  const kept = page === undefined ? undefined : `review:${page}`;
  const [stage, setStage] = useLeft<Stage>(kept && `${kept}:stage`, "abstract");
  const [show, setShow] = useLeft<Show>(kept && `${kept}:show`, "todo");
  const [selected, setSelected] = useLeft<string | undefined>(kept && `${kept}:work`, undefined);
  const [reasoning, setReasoning] = useState<string>();
  const [menu, setMenu] = useState<MenuPoint>();
  const [focus, setFocus] = useState(0);
  const body = useRef<HTMLTableSectionElement>(null);
  const id = review?.id;
  const works = useRequest(
    "systematic.works",
    active && id !== undefined ? { id, stage, show } : null,
  );
  useEvent("systematic.changed", (changed) => {
    if (changed.id === id) works.reload();
  });
  useEvent("library.changed", () => works.reload());
  const rows = works.data?.rows ?? [];
  const total = works.data?.total ?? 0;
  const current = rows.find(({ key }) => key === selected) ?? rows[0];
  useEffect(() => {
    if (focus > 0) body.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [focus]);

  const pick = (key: string) => {
    setSelected(key);
    setReasoning(undefined);
    setFocus((count) => count + 1);
    onDetails();
  };
  const leave = (key: string) => {
    setSelected(nextKey(rows, key));
    setReasoning(undefined);
    setFocus((count) => count + 1);
  };
  const act = (key: string, request: () => Promise<unknown>, leaves: boolean) =>
    void request().then(() => {
      if (leaves) leave(key);
    }, fail);
  const decide = (row: WorkRow | undefined, outcome: Outcome) => {
    if (row === undefined || id === undefined || row.standing === "conflict") return;
    onDetails();
    if (outcome === "exclude") return setReasoning(row.key);
    act(
      row.key,
      () => bridge.request("systematic.decide", { id, stage, key: row.key, outcome }),
      true,
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, at: number) => {
    const to = { ArrowDown: rows[at + 1], ArrowUp: rows[at - 1] }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      pick(to.key);
    }
    const outcome = ({ i: "include", e: "exclude", u: "unclear" } as const)[
      event.key.toLowerCase()
    ];
    if (outcome !== undefined && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      decide(rows[at], outcome);
    }
  };
  const target = path.find(isWritable);
  const missing = review?.missing ?? [];
  const add = async () => {
    if (target === undefined) return;
    try {
      const result = await bridge.request("discover.import", {
        keys: [...missing],
        libraryId: target.id,
      });
      const added = result.imported.length;
      const name = nameOf(target);
      if (result.problems.length > 0) {
        const all = missing.length;
        const reasons = result.problems.join(" · ");
        fail(new Error(t`${added} of ${all} added to ${name}. ${reasons}`));
      } else
        say(t`${plural(added, { one: "# work added to", other: "# works added to" })} ${name}.`);
      works.reload();
    } catch (failure) {
      fail(failure);
    }
  };
  const menuRows = (row: WorkRow): readonly MenuRow[] => [
    ...(row.standing === "conflict"
      ? []
      : ([
          ...OUTCOMES.map((outcome) => ({
            label: outcome === "exclude" ? t`Exclude…` : word[outcome],
            icon: ICON[outcome],
            keys: outcome.charAt(0).toUpperCase(),
            run: () => decide(row, outcome),
          })),
          "-",
        ] as const)),
    {
      label: t`Open the text`,
      icon: "book-open",
      ...(row.ref === undefined
        ? { reason: t`This work is not in your library.` }
        : { href: readerHref({ ref: row.ref }) }),
    },
    {
      label: t`Ask the agent`,
      icon: "sparkle",
      agent: true,
      run: () =>
        onAsk({
          shown: row.title,
          // What the agent is told is for it, not for the person: it is not translated.
          told: `About the work "${row.title}" (${row.meta}) of the systematic review ${id} ("${review?.name}"):`,
        }),
    },
  ];
  const labels: Record<Standing, string> = {
    todo: t`To decide`,
    conflict: t`Disagreements`,
    unclear: t`Unclear`,
    include: t`Included`,
    exclude: t`Excluded`,
  };
  const counts = review?.[stage];
  const earlier = review?.earlier[stage] ?? 0;
  const included = review?.abstract.include ?? 0;
  // A work is added to the library first: only then can its text be looked for.
  const withoutText = (review?.noText ?? 0) - missing.length;
  const shown = rows.length;

  const main = (
    <section className="rv-part" id="part-screening" aria-label={t`Screening`} hidden={!active}>
      <div className="toolbar" role="toolbar" aria-label={t`Works to screen`}>
        <label className="sr-only" htmlFor="rv-stage">{t`Stage`}</label>
        <select
          className="select"
          id="rv-stage"
          value={stage}
          onChange={(event) => {
            setStage(event.target.value as Stage);
            setShow("todo");
            setSelected(undefined);
            setReasoning(undefined);
          }}
        >
          <option value="abstract">{t`Title and abstract`}</option>
          <option value="full">{t`Full text`}</option>
        </select>
        <label className="sr-only" htmlFor="rv-show">{t`Show`}</label>
        <select
          className="select"
          id="rv-show"
          value={show}
          onChange={(event) => {
            setShow(event.target.value as Show);
            setReasoning(undefined);
          }}
        >
          {SHOWN.map((standing) => (
            <option key={standing} value={standing}>
              {labels[standing]}
              {counts !== undefined && ` · ${counts[standing]}`}
            </option>
          ))}
          {/* It stays while it is what the list shows: the last one may have been decided just now. */}
          {(earlier > 0 || show === "earlier") && (
            <option value="earlier">
              {t`Decided with an earlier version`} · {earlier}
            </option>
          )}
        </select>
        <span className="grow" />
        <span className="meta" id="rv-keys">
          <kbd>I</kbd> {t`include`} <kbd>E</kbd> {t`exclude`} <kbd>U</kbd> {t`unclear`}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
      <div
        className="table-scroll"
        role="region"
        aria-label={t`Works`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        <table
          className="table is-two-line"
          id="rv-works"
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws the list of works as a table with role=grid (reviews.html)
          role="grid"
          aria-label={t`Works to screen`}
        >
          <colgroup>
            <col />
            <col style={{ width: 210 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{t`Work`}</th>
              <th scope="col">{t`Decision`}</th>
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row, at) => (
              <tr
                key={row.key}
                aria-selected={row === current}
                tabIndex={row === current ? 0 : -1}
                onClick={() => pick(row.key)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  pick(row.key);
                  setMenu({ x: event.clientX, y: event.clientY });
                }}
                onKeyDown={(event) => onKeyDown(event, at)}
              >
                <td>
                  <div className="cell-lead">
                    <span className="cell-title" title={row.title}>
                      {row.title}
                    </span>
                    <RetractionMark mark={row.retraction} />
                  </div>
                  <span className="cell-meta">{row.meta}</span>
                </td>
                <td>
                  <Verdict row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="lb-pad meta" id="rv-shown">
          {works.data === undefined
            ? works.error
            : shown === 0
              ? t`None here.`
              : shown < total && t`${shown} of ${total} works.`}
          {stage === "full" && missing.length > 0 && (
            <>
              {" "}
              {plural(missing.length, {
                one: "# is not in your library.",
                other: "# are not in your library.",
              })}{" "}
              {target === undefined ? (
                // A link without an address is not followed; its role says what it is.
                // biome-ignore lint/a11y/useValidAnchor: an anchor with no address has no role of its own
                <a
                  role="link"
                  aria-disabled
                  tabIndex={0}
                  title={t`No library of this project can be added to: add or create one in Libraries`}
                >
                  {plural(missing.length, { one: "Add it", other: "Add them" })}
                </a>
              ) : (
                <a
                  href={HREF.library}
                  onClick={(event) => {
                    event.preventDefault();
                    void add();
                  }}
                >
                  {plural(missing.length, { one: "Add it", other: "Add them" })}
                </a>
              )}
            </>
          )}
          {stage === "full" && withoutText > 0 && (
            <>
              {missing.length > 0 ? <br /> : " "}
              {included === 1
                ? t`The work has no full text yet.`
                : plural(withoutText, {
                    one: `# of the ${included} works has no full text yet.`,
                    other: `# of the ${included} works have no full text yet.`,
                  })}{" "}
              <a
                href={HREF.library}
                onClick={(event) => {
                  event.preventDefault();
                  onFullTexts();
                }}
              >
                {t`Get full texts`}
              </a>
            </>
          )}
        </p>
      </div>
      {menu !== undefined && current !== undefined && (
        <Menu
          label={t`This work`}
          at={menu}
          rows={menuRows(current)}
          onClose={(restore) => {
            setMenu(undefined);
            if (restore) setFocus((count) => count + 1);
          }}
        />
      )}
    </section>
  );
  const details =
    review !== undefined && current !== undefined ? (
      <WorkPanel
        key={`${stage} ${current.key}`}
        review={review}
        stage={stage}
        row={current}
        reasoning={reasoning === current.key}
        onReasoning={(open) => setReasoning(open ? current.key : undefined)}
        onDecide={(outcome) => decide(current, outcome)}
        onAct={(request, leaves) => act(current.key, request, leaves)}
        onLeft={() => leave(current.key)}
      />
    ) : undefined;
  return { stage, main, details };
}

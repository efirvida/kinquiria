import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { Fragment, type KeyboardEvent, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { passageHref } from "../../pdf/target";
import { goCiting, goQuestion, HREF } from "../../route";
import { AgentButton, Reason } from "../../ui/AgentModel";
import { copyText } from "../../ui/clipboard";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { onRowKey } from "../../ui/roving";
import { type DockTab, LedgerDock } from "./LedgerDock";
import type { ProblemsShown } from "./LedgerSidePanel";
import { LookForProblems, MergeProblem, useReadable } from "./ProblemDialogs";
import {
  LATER,
  leftOpen,
  libraryOf,
  mergeable,
  type Problem,
  type ProblemList,
  problemsShown,
  statedBy,
  themesIn,
  type Work,
  worksThat,
} from "./problems-model";

function ProposedTag() {
  const { t } = useLingui();
  return <span className="tag tag-agent">{t`Proposed by the agent`}</span>;
}

/** What later works did, counted and never as a state of the problem (ADR-0017 decision 4). */
function LaterWork({ problem }: { problem: Problem }) {
  const { t } = useLingui();
  const solved = worksThat(problem, "resolves").length;
  const disputed = worksThat(problem, "disputes").length;
  const tried = worksThat(problem, "addresses").length;
  const said =
    solved > 0
      ? plural(solved, { one: "# work says it solves it", other: "# works say they solve it" })
      : tried > 0
        ? plural(tried, { one: "# work tries", other: "# works try" })
        : disputed > 0
          ? undefined
          : t`None found in your library`;
  const more =
    disputed > 0
      ? plural(disputed, { one: "# work disputes it", other: "# works dispute it" })
      : solved === 0 && tried > 0
        ? t`none says it solves it`
        : undefined;
  return (
    <>
      {said}
      {more !== undefined && <span className="lg-prog">{more}</span>}
    </>
  );
}

function ProblemsTable({
  rows,
  selected,
  onSelect,
}: {
  rows: readonly Problem[];
  selected: string | undefined;
  onSelect(id: string): void;
}) {
  const { t } = useLingui();
  const stop = rows.some(({ id }) => id === selected) ? selected : rows[0]?.id;
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, at: number) =>
    onRowKey(event, at, rows.length, (to) => onSelect((rows[to] as (typeof rows)[number]).id));
  return (
    <table className="table is-wrap" aria-label={t`Open problems`}>
      <colgroup>
        <col />
        <col style={{ width: 128 }} />
        <col style={{ width: 200 }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t`Problem`}</th>
          <th scope="col">{t`Stated by`}</th>
          <th scope="col">{t`Later work`}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, at) => {
          const stated = statedBy(row);
          return (
            <tr
              key={row.id}
              aria-selected={row.id === selected}
              tabIndex={row.id === stop ? 0 : -1}
              onClick={() => onSelect(row.id)}
              onKeyDown={(event) => onKeyDown(event, at)}
            >
              <td>
                <span className="lg-text">{row.text}</span>
                <span className="lg-meta">
                  <span className="mono">{row.id}</span>
                  <span>{row.scope}</span>
                  {row.merged.map(({ id, text }) => (
                    <span key={id} title={text}>{t`Also ${id}`}</span>
                  ))}
                  {row.proposed && <ProposedTag />}
                  {row.same.map(({ id }) => (
                    <span className="tag tag-agent" key={id}>{t`Same as ${id}?`}</span>
                  ))}
                </span>
              </td>
              <td>
                {plural(stated.length, { one: "# work", other: "# works" })}
                <span className="lg-prog">{stated.join(", ")}</span>
              </td>
              <td>
                <LaterWork problem={row} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What a second reader said of the words, which saw the page and not who proposed it (ADR-0017 decision 5). */
function Reading({ reading }: { reading: NonNullable<Work["reading"]> }) {
  const { t } = useLingui();
  const { outcome, reason } = reading;
  const said = {
    pass: t`A second reading agrees`,
    fail: t`A second reading disagrees`,
    inconclusive: t`A second reading cannot tell`,
  }[outcome];
  return (
    <p className="meta">
      <span className={outcome === "fail" ? "st st-sm lg-bad" : "st st-sm"}>
        <Icon name={outcome === "pass" ? "check" : "alert"} />
        {said}
      </span>{" "}
      {outcome !== "pass" && reason}
    </p>
  );
}

function WorkItem({
  work,
  waiting,
  leaves = [],
  busy,
  onOpen,
  onDecide,
}: {
  work: Work;
  /** The problems this solution leaves open. */
  leaves?: readonly Problem[];
  onOpen(id: string): void;
  /** The agent proposes it for a problem that is kept: the person decides it alone. */
  waiting: boolean;
  busy: boolean;
  onDecide(keep: boolean): void;
}) {
  const { t } = useLingui();
  const { ref, name, page, quote, found, retracted } = work;
  return (
    <div className="lg-ev">
      {quote !== undefined && <blockquote className="quote">“{quote}”</blockquote>}
      <a href={passageHref(ref, page ?? Number.NaN, quote ?? "")}>{name}</a>
      {page !== undefined && <span className="meta">, {t`page ${page}`}</span>}
      {retracted && (
        <span className="st st-sm lg-bad">
          <Icon name="minus-circle" />
          {t`Retracted`}
        </span>
      )}
      {!found && (
        <span className="st st-sm lg-bad">
          <Icon name="alert" />
          {t`Not found`}
        </span>
      )}
      {work.reading !== undefined && <Reading reading={work.reading} />}
      {leaves.length > 0 && (
        <p className="meta">
          {t`Leaves open`}{" "}
          {leaves.map(({ id, text }, at) => (
            <Fragment key={id}>
              {at > 0 && ", "}
              <a
                href={HREF.ledger}
                title={text}
                onClick={(event) => {
                  event.preventDefault();
                  onOpen(id);
                }}
              >
                {id}
              </a>
            </Fragment>
          ))}
        </p>
      )}
      {waiting && (
        <>
          <ProposedTag />
          <div className="card-actions">
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() => onDecide(true)}
            >
              {t`Keep`}
            </button>
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              disabled={busy}
              onClick={() => onDecide(false)}
            >
              {t`Discard`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The other sentences of a problem that was said twice (ADR-0017 decision 8): each can be a problem of its own again. */
function AlsoSaid({
  merged,
  busy,
  onSplit,
}: {
  merged: Problem["merged"];
  busy: boolean;
  onSplit(id: string): void;
}) {
  const { t } = useLingui();
  return (
    <section aria-label={t`Also said as`}>
      <h2 className="ref-label">{t`Also said as`}</h2>
      {merged.map(({ id, text, scope }) => (
        <div className="lg-ev" key={id}>
          <p>{text}</p>
          <span className="meta">
            <span className="mono">{id}</span> {scope}
          </span>
          <div className="card-actions">
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() => onSplit(id)}
            >
              {t`Separate`}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

/** The agent says that another problem is this one, and why; the person decides. */
function SameProposal({
  other,
  why,
  busy,
  onDecide,
}: {
  other: Problem;
  why: string;
  busy: boolean;
  onDecide(merge: boolean): void;
}) {
  const { t } = useLingui();
  return (
    <section className="proposal" aria-label={t`Same problem`}>
      <div className="proposal-head">
        <Icon name="sparkle" className="ico-agent" />
        <span className="label">{t`Agent proposes`}</span>
        <span className="what">{t`that this is the same as ${other.id}`}</span>
      </div>
      <p className="lg-other-text">{other.text}</p>
      <p className="lg-scope">
        <b>{t`Applies to`}</b> {other.scope}
      </p>
      <p className="lg-draft-note">{why}</p>
      <div className="card-actions">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={busy}
          onClick={() => onDecide(true)}
        >
          {t`Merge`}
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          disabled={busy}
          onClick={() => onDecide(false)}
        >
          {t`Discard`}
        </button>
      </div>
    </section>
  );
}

function ProblemPanel({
  problem,
  problems,
  looking,
  onOpen,
  onEdit,
}: {
  problem: Problem;
  problems: readonly Problem[];
  onOpen(id: string): void;
  looking: boolean;
  onEdit(adding: boolean): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const readable = useReadable();
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { id, text, scope, proposed, works, merged, same } = problem;
  const from = libraryOf(problem);
  const act = async (request: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(undefined);
    try {
      await request();
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
  };
  const decide = (keep: boolean, work?: string) =>
    void act(() =>
      bridge.request(keep ? "problems.keep" : "problems.discard", {
        id,
        ...(work === undefined ? {} : { work }),
      }),
    );
  const list = (shown: readonly Work[]) =>
    shown.map((work) => (
      <WorkItem
        key={work.id}
        work={work}
        waiting={work.proposed && !proposed}
        leaves={work.relation === "resolves" ? leftOpen(problems, problem, work) : []}
        onOpen={onOpen}
        busy={busy}
        onDecide={(keep) => decide(keep, work.id)}
      />
    ));
  const did = {
    resolves: t`Say they solve it`,
    disputes: t`Dispute a solution`,
    addresses: t`Work on it`,
    reaffirms: t`Say it is still not known`,
  };
  const later = works.filter(({ relation }) => relation !== "poses");
  return (
    <>
      <section aria-label={t`Statement`}>
        <div className="lg-top">
          <span className="mono">{id}</span>
          <span className="grow" />
          {!proposed && (
            <MenuButton
              label={t`Problem options`}
              rows={[
                { label: t`Edit…`, icon: "pencil", run: () => onEdit(false) },
                { label: t`Copy the text`, icon: "copy", run: () => void copyText(text) },
                {
                  label: t`Same problem as…`,
                  icon: "merge",
                  ...(mergeable(problems, problem).length === 0
                    ? { reason: t`This library has no other problem.` }
                    : { run: () => setMerging(true) }),
                },
                "-",
                {
                  label: t`Remove`,
                  icon: "trash",
                  run: () => void act(() => bridge.request("problems.remove", { id })),
                },
              ]}
            />
          )}
        </div>
        <h2 className="claim-statement">{text.replace(/\.$/, "")}.</h2>
        <p className="lg-scope">
          <b>{t`Applies to`}</b> {scope}
        </p>
      </section>
      {failure !== undefined && (
        <Failure>
          <Reason text={failure} />
        </Failure>
      )}
      {merged.length > 0 && (
        <AlsoSaid
          merged={merged}
          busy={busy}
          onSplit={(one) => void act(() => bridge.request("problems.split", { id: one }))}
        />
      )}
      {same.map(({ id: one, why }) => {
        const other = problems.find((other) => other.id === one);
        return (
          other !== undefined && (
            <SameProposal
              key={one}
              other={other}
              why={why}
              busy={busy}
              onDecide={(merge) =>
                void act(() =>
                  merge
                    ? bridge.request("problems.merge", { id, other: one })
                    : bridge.request("problems.discard", { id, same: one }),
                )
              }
            />
          )
        );
      })}
      {merging && (
        <MergeProblem problem={problem} problems={problems} onDone={() => setMerging(false)} />
      )}
      {proposed && (
        <section className="proposal" aria-label={t`Proposal`}>
          <div className="proposal-head">
            <Icon name="sparkle" className="ico-agent" />
            <span className="label">{t`Agent proposes`}</span>
            <span className="what">{t`this problem`}</span>
          </div>
          <p className="lg-draft-note">{t`Read the words of the work first.`}</p>
          <div className="card-actions">
            <button
              className="btn btn-sm btn-primary"
              type="button"
              disabled={busy}
              onClick={() => decide(true)}
            >
              {t`Keep`}
            </button>
            <button className="btn btn-sm" type="button" onClick={() => onEdit(false)}>
              {t`Edit…`}
            </button>
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              disabled={busy}
              onClick={() => decide(false)}
            >
              {t`Discard`}
            </button>
          </div>
        </section>
      )}
      <section aria-label={t`Stated by`}>
        <h2 className="ref-label">{t`Stated by`}</h2>
        {list(works.filter(({ relation }) => relation === "poses"))}
      </section>
      <section aria-label={t`Later work`}>
        <div className="lg-sec">
          <h2 className="ref-label">{t`Later work`}</h2>
          <MenuButton
            label={t`Look for more`}
            className="btn btn-sm"
            rows={[
              // Without a model that page says how a search is made by hand.
              { label: t`Search the literature…`, icon: "search", run: () => goQuestion(text) },
              ...(from === undefined
                ? []
                : [
                    {
                      label: t`Works that cite it…`,
                      icon: "link" as const,
                      run: () => goCiting({ id, text, libraryId: from }),
                    },
                  ]),
              { label: t`Add a passage…`, icon: "quote", run: () => onEdit(true) },
              {
                label: t`Look in my library`,
                icon: "sparkle",
                agent: true,
                ...(looking
                  ? { reason: t`The agent is already reading your library.` }
                  : proposed
                    ? { reason: t`Keep the problem first.` }
                    : {
                        run: () => void act(() => bridge.request("problems.look", { problem: id })),
                      }),
              },
            ]}
          >
            {t`Look for more`}
            <Icon name="chevron-down" size="sm" />
          </MenuButton>
        </div>
        {LATER.map((relation) => {
          const shown = later.filter((work) => work.relation === relation);
          const kept = worksThat(problem, relation).length;
          return (
            shown.length > 0 && (
              <div key={relation}>
                <h3 className="lg-rel">
                  {did[relation]}
                  {kept > 0 && <span className="meta tnum">{kept}</span>}
                </h3>
                {list(shown)}
              </div>
            )
          );
        })}
        {later.length === 0 && <p className="meta">{t`None found in your library.`}</p>}
        {readable !== undefined && (
          <p className="meta lg-read">
            {t`${readable.read} of ${readable.total} works could be read. Works outside your library were not looked at.`}
          </p>
        )}
      </section>
    </>
  );
}

/** What the works of the library say is not known, and what later works did about it (problems.html, ADR-0017). */
export function Problems({
  part,
  list,
  failure,
  selected,
  onSelect,
  theme,
  onTheme: setTheme,
  onNew,
  onEdit,
}: {
  part: ProblemsShown;
  list: ProblemList | undefined;
  failure: string | undefined;
  selected: string | undefined;
  onSelect(id: string): void;
  /** The theme whose problems are shown, as `themeKey` names it; empty for all. */
  theme: string;
  onTheme(key: string): void;
  onNew(): void;
  onEdit(problem: Problem, adding: boolean): void;
}) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const [dock, setDock] = useState<DockTab>("claim");
  const [asking, setAsking] = useState(false);
  const problems = list?.problems ?? [];
  const looking = list?.looking === true;
  const themes = themesIn(problems);
  // A theme that no problem has any more is no filter.
  const about = themes.some(({ key }) => key === theme) ? theme : "";
  const rows = problemsShown(problems, part, text, about);
  const none = problemsShown(problems, part, "").length === 0;
  const problem = rows.find(({ id }) => id === selected);
  return (
    <>
      <main className="main lg-main" aria-label={t`Open problems`}>
        <h1 className="sr-only">{t`Open problems`}</h1>
        <div className="toolbar" role="toolbar" aria-label={t`Open problems filters`}>
          <div className="field">
            <Icon name="search" />
            <input
              className="input"
              type="search"
              placeholder={t`Filter problems`}
              aria-label={t`Filter problems`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          {themes.length > 0 && (
            <select
              className="select"
              aria-label={t`Theme`}
              value={about}
              onChange={(event) => setTheme(event.target.value)}
            >
              <option value="">{t`All themes`}</option>
              {themes.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <span className="grow" />
          <span className="meta tnum" role="status">
            {!none && plural(rows.length, { one: "# problem", other: "# problems" })}
          </span>
          {!looking && (
            <AgentButton className="btn btn-sm" onClick={() => setAsking(true)}>
              <Icon name="sparkle" className="ico-agent" />
              {t`Look in my library…`}
            </AgentButton>
          )}
        </div>
        {failure !== undefined && <Failure>{failure}</Failure>}
        {looking && (
          <p className="saved-line lg-fixed" role="status">
            <Icon name="search" />
            <span>
              {t`The agent is reading your library. What it finds appears here.`}{" "}
              <a href={HREF.agent}>{t`See its work`}</a>
            </span>
          </p>
        )}
        <section
          className="table-scroll lg-table"
          aria-label={t`Open problems`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
          tabIndex={0}
        >
          {list === undefined ? (
            failure === undefined && <p className="empty">{t`Loading…`}</p>
          ) : none ? (
            part === "proposed" ? (
              <div className="lg-empty">
                <p>{t`The agent proposes nothing now.`}</p>
              </div>
            ) : (
              <div className="lg-empty">
                <h2>{t`No open problems yet`}</h2>
                <p>
                  {t`An open problem is something a work says is not known, with its words. Later works that try to solve it are kept beside it.`}
                </p>
                <p className="lg-empty-acts">
                  {!looking && (
                    <AgentButton className="btn btn-primary" onClick={() => setAsking(true)}>
                      <Icon name="sparkle" />
                      {t`Look in my library…`}
                    </AgentButton>
                  )}
                  <button className="btn" type="button" onClick={onNew}>
                    {t`New open problem`}
                  </button>
                </p>
              </div>
            )
          ) : (
            <>
              <ProblemsTable
                rows={rows}
                selected={selected}
                onSelect={(id) => {
                  onSelect(id);
                  setDock("claim");
                }}
              />
              {rows.length === 0 && (
                <div className="lg-empty">
                  <p>{t`No problem matches this filter.`}</p>
                  <button
                    className="btn btn-sm"
                    type="button"
                    onClick={() => {
                      setText("");
                      setTheme("");
                    }}
                  >
                    {t`Clear the filter`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>
      <LedgerDock
        name={t`Open problem`}
        about={problem?.id ?? t`your open problems`}
        context={
          problem === undefined
            ? undefined
            : `About the open problem ${problem.id}: "${problem.text}". It applies to: ${problem.scope}`
        }
        hint={t`Ask me about this problem: who worked on it, under which conditions, or what is still missing.`}
        shown={dock}
        onShow={setDock}
      >
        {problem === undefined ? (
          <p className="lg-nothing">
            {t`Select a problem to see who states it and what later works did.`}
          </p>
        ) : (
          <ProblemPanel
            key={problem.id}
            problem={problem}
            problems={problems}
            looking={looking}
            onOpen={(id) => {
              // It may not be in what the filters show.
              setText("");
              setTheme("");
              onSelect(id);
            }}
            onEdit={(adding) => onEdit(problem, adding)}
          />
        )}
      </LedgerDock>
      {asking && (
        <LookForProblems onCancel={() => setAsking(false)} onDone={() => setAsking(false)} />
      )}
    </>
  );
}

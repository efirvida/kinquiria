import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { type TabSpec, Tabs } from "../../ui/Tabs";
import { Unavailable } from "../../ui/Unavailable";
import {
  applyFilter,
  filterCounts,
  originTag,
  PAGE,
  type ProposalView,
  pendingOf,
  type QueueCounts,
  type QueueFilter,
  reconcileSelection,
  ruleLines,
  sourcesPhrase,
  stability,
  summaryParts,
} from "./review-queue";

const FILTERS: readonly (readonly [
  QueueFilter,
  string,
  "filter" | "link" | "tag" | "book-open" | "alert" | "help-circle",
  string?,
])[] = [
  ["all", "All", "filter"],
  ["same-concept", "Same concept", "link"],
  ["inferred", "Inferred keywords", "tag"],
  ["imports", "Vocabulary imports", "book-open"],
  ["unstable", "Unstable", "alert", "Flipped when the label order was swapped"],
  ["cannot-tell", "Cannot tell", "help-circle", "The model abstained"],
];

type DockTab = "agent" | "proposal" | "review" | "claim";
const DOCK_TABS: readonly TabSpec<DockTab>[] = [
  { id: "agent", label: "Agent", icon: "sparkle" },
  { id: "proposal", label: "Proposal", icon: "inbox" },
  { id: "review", label: "Review", icon: "comment" },
  { id: "claim", label: "Claim", icon: "target" },
];

export interface ReviewQueueState {
  readonly proposals: readonly ProposalView[] | undefined;
  readonly counts: QueueCounts | undefined;
  readonly error: string | undefined;
  /** Keyword groups the last generation looked at. */
  readonly groups: number | undefined;
  readonly selected: string | undefined;
  readonly busy: boolean;
  select(id: string): void;
  generate(): void;
  decide(kind: "accept" | "reject" | "split", proposal: ProposalView): void;
}

/**
 * The project's proposal queue. The Library shell owns it: the side panel and the status bar show
 * its count, and the main view and the dock share the selection. Only a person's click decides.
 */
export function useReviewQueue(): ReviewQueueState {
  const bridge = useBridge();
  const list = useRequest("vocabulary.proposals.list", {});
  useEvent("vocabulary.proposals.changed", list.reload);
  const [selection, setSelection] = useState<string>();
  const [groups, setGroups] = useState<number>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const pending = pendingOf(list.data?.proposals ?? []);
  const selected = reconcileSelection(selection, pending);

  const generate = useCallback(() => {
    if (running.current) return;
    running.current = true;
    bridge
      .request("vocabulary.proposals.generate", {})
      .then(
        (result) => {
          setGroups(result.groups);
          setFailure(undefined);
        },
        (error: unknown) => setFailure(messageOf(error)),
      )
      .finally(() => {
        running.current = false;
      });
  }, [bridge]);

  const decide = useCallback(
    (kind: "accept" | "reject" | "split", proposal: ProposalView) => {
      setBusy(true);
      setFailure(undefined);
      const done =
        kind === "accept"
          ? bridge.request("vocabulary.proposal.accept", { proposalId: proposal.id })
          : bridge.request(
              kind === "reject" ? "vocabulary.proposal.reject" : "vocabulary.proposal.split",
              { proposalId: proposal.id },
            );
      done
        .then(
          () => list.reload(),
          (error: unknown) => setFailure(messageOf(error)),
        )
        .finally(() => setBusy(false));
    },
    [bridge, list.reload],
  );

  return {
    proposals: list.data?.proposals,
    counts: list.data?.counts,
    error: failure ?? list.error,
    groups,
    selected,
    busy,
    select: setSelection,
    generate,
    decide,
  };
}

const quote = (label: string) => `‘${label}’`;

function Pair({ proposal }: { proposal: ProposalView }) {
  const [first, ...rest] = proposal.labels;
  return (
    <>
      <span className="lb">{first}</span>
      {rest.map((label, at) => (
        <Fragment key={proposal.forms[at + 1] ?? label}>
          {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup names the ≡ sign this way, and the parity gate compares the accessible name. */}
          <span className="rq-eq" aria-label="same concept as">
            ≡
          </span>
          <span className="lb">{label}</span>
        </Fragment>
      ))}
    </>
  );
}

function Blocked({ proposal }: { proposal: ProposalView }) {
  if (proposal.blocked === undefined) return null;
  const label =
    proposal.rules.find((rule) => rule.form === proposal.blocked?.form)?.label ??
    proposal.blocked.form;
  return (
    <p className="rq-note is-blocked">
      <Icon name="lock" />
      <span>
        <b>Blocked by rule:</b> label {quote(label)} is already bound to concept{" "}
        <a className="wikilink-text" href={HREF.keywords}>
          {proposal.blocked.conceptLabel}
        </a>
        . A label belongs to at most one concept.
      </span>
    </p>
  );
}

function VerdictNote({ proposal }: { proposal: ProposalView }) {
  const read = stability(proposal);
  if (proposal.verdict === "unstable")
    return (
      <p className="rq-note is-warn">
        <Icon name="alert" />
        <span>
          <b>Unstable:</b> flipped when the label order was swapped
          {read === undefined ? (
            ""
          ) : (
            <>
              {" "}
              (
              {read.outcomes.flatMap((outcome, at) => [
                at > 0 ? " → " : "",
                <code key={outcome}>{outcome}</code>,
              ])}
              )
            </>
          )}
          . Treat as inconclusive: a person decides.
        </span>
      </p>
    );
  if (proposal.verdict === "cannot-tell")
    return (
      <p className="rq-note ">
        <Icon name="help-circle" />
        <span>
          <b>Model could not tell: needs a person.</b> “Cannot tell” is a valid outcome, not an
          error. Nothing is proposed.
        </span>
      </p>
    );
  return null;
}

function Row({
  proposal,
  selected,
  queue,
}: {
  proposal: ProposalView;
  selected: boolean;
  queue: ReviewQueueState;
}) {
  const tag = originTag(proposal);
  const sources = sourcesPhrase(proposal);
  const read = stability(proposal);
  const blocked = proposal.blocked !== undefined;
  const disabled = queue.busy;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a click selects the row for the dock; keyboard users reach the same selection by focusing a button inside it (onFocusCapture).
    <article
      className={`rq${tag.agent ? " is-agent-item" : ""}${blocked ? " is-blocked" : ""}${selected ? " is-selected" : ""}`}
      aria-current={selected ? "true" : undefined}
      aria-labelledby={`rq-${proposal.id}`}
      onClick={() => queue.select(proposal.id)}
      onFocusCapture={() => {
        if (!selected) queue.select(proposal.id);
      }}
    >
      <div className="rq-main">
        <h3 className="rq-title" id={`rq-${proposal.id}`}>
          <Icon name="link" />
          <Pair proposal={proposal} />
        </h3>
        <p className="rq-meta">
          <span className={`tag${tag.agent ? " tag-agent" : ""}`}>
            {tag.agent && <Icon name="sparkle" />}
            {tag.text}
          </span>
          {sources !== undefined && <span>{sources}</span>}
          {proposal.decision !== undefined ? (
            <span>packet: {proposal.decision.packet}</span>
          ) : tag.agent ? null : (
            <span>{proposal.evidence} · no model involved</span>
          )}
        </p>
        {proposal.decision === undefined && tag.agent && (
          <p className="rq-why">{proposal.evidence}</p>
        )}
        {read?.stable === true && proposal.decision !== undefined && (
          <p className="rq-meta">
            <Icon name="shuffle" size="sm" />
            <span>
              Outcome <code>{proposal.decision.outcome}</code>
            </span>
            <span>
              stable across {read.orders} {read.orders === 1 ? "order" : "orders"}
            </span>
          </p>
        )}
        <VerdictNote proposal={proposal} />
        <Blocked proposal={proposal} />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div; a fieldset would add its own box and legend. */}
      <div className="rq-actions" role="group" aria-label="Decide (a person only)">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={blocked || disabled}
          title={
            blocked
              ? "Blocked by a rule; it cannot be accepted"
              : "Accept: records the binding with your name and the date"
          }
          onClick={() => queue.decide("accept", proposal)}
        >
          <Icon name="check" />
          Accept
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={disabled}
          title="Reject: the proposal is kept in history as rejected"
          onClick={() => queue.decide("reject", proposal)}
        >
          <Icon name="x" />
          Reject
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={blocked || disabled}
          title={blocked ? "Nothing to split" : "Split: keep the labels apart and record why"}
          onClick={() => queue.decide("split", proposal)}
        >
          <Icon name="split" />
          Split
        </button>
      </div>
    </article>
  );
}

export function ReviewQueueMain({ queue }: { queue: ReviewQueueState }) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [shown, setShown] = useState(PAGE);
  const { generate } = queue;
  // The mockup has no "generate" control: looking for proposals happens when the view opens.
  useEffect(() => generate(), [generate]);
  const pending = pendingOf(queue.proposals ?? []);
  const counts = filterCounts(pending);
  const rows = applyFilter(pending, filter);
  const visible = rows.slice(0, shown);
  const hidden = rows.slice(shown);
  const pairs = filter !== "inferred" && filter !== "imports";
  const dash = (value: number | string) => (queue.proposals === undefined ? "—" : value);
  const hiddenUnstable = hidden.filter((p) => p.verdict === "unstable").length;
  const hiddenCannotTell = hidden.filter((p) => p.verdict === "cannot-tell").length;
  const showGroup = (name: "pairs" | "inferred" | "imports") =>
    filter === "all" || (name === "pairs" ? pairs : filter === name);
  const shownTotal = showGroup("pairs") ? visible.length : 0;
  return (
    <div className="review-queue">
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div; a fieldset would add its own box and legend. */}
      <div className="subbar" role="group" aria-label="Queue summary">
        <span className="note">
          {queue.counts === undefined ? (
            <b className="tnum">—</b>
          ) : (
            summaryParts(queue.counts).map(([count, word], at) => (
              <Fragment key={word}>
                {at > 0 && (
                  <span className="sep" aria-hidden="true">
                    ·
                  </span>
                )}
                {at === 0 ? (
                  <b className="tnum">
                    {count} {word}
                  </b>
                ) : (
                  <span className="tnum">
                    <b>{count}</b> {word}
                  </span>
                )}
              </Fragment>
            ))
          )}
        </span>
        <span className="grow" />
        <span className="note">
          <Icon name="user" />
          Only a person accepts, rejects or splits.
        </span>
      </div>
      <div className="toolbar is-chips" role="toolbar" aria-label="Queue filters">
        {FILTERS.map(([id, label, icon, title], at) => (
          <Fragment key={id}>
            {at === 4 && <span className="vsep" aria-hidden="true" />}
            <button
              className={`chip${filter === id ? " chip-selected" : ""}`}
              type="button"
              aria-pressed={filter === id}
              {...(title === undefined ? {} : { title })}
              onClick={() => {
                setFilter(id);
                setShown(PAGE);
              }}
            >
              {id !== "all" && <Icon name={icon} />}
              {label} <span className="num">{dash(counts[id])}</span>
            </button>
          </Fragment>
        ))}
      </div>
      {queue.error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {queue.error}
        </p>
      )}
      <div className="rq-list">
        {showGroup("pairs") && (
          <>
            <div className="rq-group-head">
              <h2>Same concept (pairs)</h2>
              <span className="count">{dash(rows.length)}</span>
              <span className="meta">
                Showing {visible.length} of {rows.length}
              </span>
            </div>
            {visible.map((proposal) => (
              <Row
                key={proposal.id}
                proposal={proposal}
                selected={queue.selected === proposal.id}
                queue={queue}
              />
            ))}
            {queue.proposals !== undefined && rows.length === 0 && (
              <p className="rq-empty">No pair waits for a person.</p>
            )}
            {hidden.length > 0 && (
              <div className="rq-more">
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  onClick={() => setShown((value) => value + PAGE)}
                >
                  <Icon name="chevron-down" />
                  Show {Math.min(PAGE, hidden.length)} more
                </button>
                {hiddenUnstable + hiddenCannotTell > 0 && (
                  <span className="tnum">
                    {hiddenUnstable} unstable · {hiddenCannotTell} cannot tell, all from the
                    decision model
                  </span>
                )}
              </div>
            )}
          </>
        )}
        {showGroup("inferred") && (
          <>
            <div className="rq-group-head">
              <h2>Inferred keywords</h2>
              <span className="count">{dash(0)}</span>
              <span className="meta">
                Phrase checked against the source text: addressed · not_stated · other
              </span>
            </div>
            <Unavailable title="Inferred keyword proposals">
              No procedure or agent task proposes keywords for a source yet, so none can wait here.
            </Unavailable>
          </>
        )}
        {showGroup("imports") && (
          <>
            <div className="rq-group-head">
              <h2>Vocabulary imports</h2>
              <span className="count">{dash(0)}</span>
              <span className="meta">Stay pending until a person approves</span>
            </div>
            <Unavailable title="Vocabulary import proposals">
              Controlled vocabularies (MSC2020, OpenAlex topics) cannot be imported yet, so none can
              wait here.
            </Unavailable>
          </>
        )}
      </div>
      <div className="foot-denom">
        <span className="grow">
          Showing <b>{queue.proposals === undefined ? "—" : shownTotal}</b> of{" "}
          <b>{dash(pending.length)}</b> pending · decisions are recorded with who and when ·
          rejected proposals stay in history
        </span>
      </div>
    </div>
  );
}

export function ReviewQueueDock({ queue }: { queue: ReviewQueueState }) {
  const [dockTab, setDockTab] = useState<DockTab>("proposal");
  const proposal = pendingOf(queue.proposals ?? []).find((p) => p.id === queue.selected);
  return (
    <aside className="dock review-queue-dock" aria-label="Dock">
      <Tabs<DockTab>
        prefix="review-queue-dock"
        label="Dock panels"
        tabs={DOCK_TABS}
        selected={dockTab}
        onSelect={setDockTab}
      />
      {DOCK_TABS.map((tab) => (
        <div
          key={tab.id}
          className="dock-body"
          role="tabpanel"
          id={`panel-review-queue-dock-${tab.id}`}
          aria-labelledby={`tab-review-queue-dock-${tab.id}`}
          hidden={dockTab !== tab.id}
        >
          {tab.id === "proposal" ? (
            <ProposalPanel proposal={proposal} queue={queue} />
          ) : tab.id === "agent" ? (
            <AgentUnavailable />
          ) : (
            <Unavailable title={tab.label}>
              {tab.label === "Review"
                ? "Review comments and threads have no sidecar service."
                : "Claim bindings have no server method."}
            </Unavailable>
          )}
        </div>
      ))}
    </aside>
  );
}

function ProposalPanel({
  proposal,
  queue,
}: {
  proposal: ProposalView | undefined;
  queue: ReviewQueueState;
}) {
  const tag = proposal === undefined ? undefined : originTag(proposal);
  const blocked = proposal?.blocked !== undefined;
  const lines = proposal === undefined ? [] : ruleLines(proposal);
  return (
    <>
      <div className="dock-head">
        <h2>Proposal</h2>
        {tag !== undefined && (
          <span className={`chip${tag.agent ? " chip-agent" : ""}`}>
            {tag.agent && <Icon name="sparkle" />}
            {tag.agent ? "Model selection" : tag.text}
          </span>
        )}
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          aria-disabled="true"
          disabled
          title="More actions: not yet available"
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll ref-scroll">
        {proposal === undefined ? (
          <Unavailable title="Proposal details">
            {queue.proposals === undefined
              ? "The proposals are loading."
              : "No proposal is waiting, so none is selected."}
          </Unavailable>
        ) : (
          <>
            <section className="ref-sec" aria-labelledby="pd-title">
              <h3 className="ref-label" id="pd-title">
                Same concept?
              </h3>
              <p className="rq-title">
                <Pair proposal={proposal} />
              </p>
              {proposal.verdict === "unstable" && (
                <p className="rq-note is-warn" style={{ marginTop: 8 }}>
                  <Icon name="alert" />
                  <span>
                    <b>Unstable.</b> The outcome changed when the order of the two labels was
                    swapped. Treat it as inconclusive.
                  </span>
                </p>
              )}
              {proposal.verdict === "cannot-tell" && (
                <p className="rq-note " style={{ marginTop: 8 }}>
                  <Icon name="help-circle" />
                  <span>
                    <b>Model could not tell: needs a person.</b> “Cannot tell” is a valid outcome,
                    not an error. Nothing is proposed.
                  </span>
                </p>
              )}
              {blocked && (
                <div style={{ marginTop: 8 }}>
                  <Blocked proposal={proposal} />
                </div>
              )}
            </section>

            <section className="ref-sec" aria-labelledby="pd-probes">
              {proposal.decision === undefined ? (
                <>
                  <h3 className="ref-label" id="pd-probes">
                    Probes
                  </h3>
                  <Unavailable title="Decision probes">
                    Probes are recorded for decision-model proposals only. This one came from{" "}
                    {proposal.origin === "agent" ? "an agent that left none" : "a procedure"}.
                  </Unavailable>
                </>
              ) : (
                <>
                  <h3 className="ref-label" id="pd-probes">
                    Probes{" "}
                    <span className="count">
                      {proposal.decision.probes.length}{" "}
                      {proposal.decision.probes.length === 1 ? "order" : "orders"} ·{" "}
                      {proposal.decision.packet}
                    </span>
                  </h3>
                  <table className="probe">
                    <thead>
                      <tr>
                        <th scope="col">Order</th>
                        <th scope="col">Shown first</th>
                        <th scope="col">Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {proposal.decision.probes.map((probe, at) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: the probes are a fixed, ordered record (order 1, 2, ...) and the same label can repeat.
                        <tr key={`${at}-${probe.shownFirst}`}>
                          <td>{at + 1}</td>
                          <td>{probe.shownFirst}</td>
                          <td>
                            <code>{probe.outcome}</code>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="meta" style={{ marginTop: 6 }}>
                    Possible outcomes: <code>same_concept</code> · <code>related_not_same</code> ·{" "}
                    <code>different</code> · <code>cannot_tell</code>. The decision model has not
                    been validated yet; every selection is a proposal.
                  </p>
                </>
              )}
            </section>

            <section className="ref-sec" aria-labelledby="pd-evid">
              <h3 className="ref-label" id="pd-evid">
                Evidence
                {proposal.inBoth !== undefined && (
                  <>
                    {" "}
                    <span className="count">
                      {proposal.inBoth === 0
                        ? "no source uses"
                        : `${proposal.inBoth} ${proposal.inBoth === 1 ? "source uses" : "sources use"}`}{" "}
                      both
                    </span>
                  </>
                )}
              </h3>
              {proposal.examples.length > 0 && (
                <ul className="evid-list">
                  {proposal.examples.map((example) => (
                    <li key={example.ref}>
                      <span className="trunc">{example.title}</span>
                      {example.year !== undefined && <span className="year">{example.year}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="meta" style={{ marginTop: 6 }}>
                {proposal.decision?.packet === "titles only" ? (
                  "The packet held titles only. With the abstracts the model may decide differently."
                ) : (
                  <>
                    {proposal.evidence}
                    {proposal.procedure !== undefined && <> · {proposal.procedure}</>}. Proposed by{" "}
                    {proposal.proposedBy}.
                  </>
                )}
              </p>
            </section>

            <section className="ref-sec" aria-labelledby="pd-rules">
              <h3 className="ref-label" id="pd-rules">
                Rules
              </h3>
              <ul className="th-list">
                {lines.map((line) => (
                  <li key={line.text + (line.concept?.id ?? "")}>
                    <Icon
                      name={
                        line.concept !== undefined && line.after?.startsWith(";") ? "lock" : "check"
                      }
                    />
                    <span>
                      {line.text}
                      {line.concept !== undefined && (
                        <a className="wikilink-text" href={HREF.keywords}>
                          {line.concept.label}
                        </a>
                      )}
                      {line.after}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
      <div className="dock-foot">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={proposal === undefined || blocked || queue.busy}
          {...(proposal === undefined ? {} : { onClick: () => queue.decide("accept", proposal) })}
        >
          <Icon name="check" />
          Accept
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={proposal === undefined || queue.busy}
          {...(proposal === undefined ? {} : { onClick: () => queue.decide("reject", proposal) })}
        >
          <Icon name="x" />
          Reject
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={proposal === undefined || blocked || queue.busy}
          {...(proposal === undefined ? {} : { onClick: () => queue.decide("split", proposal) })}
        >
          <Icon name="split" />
          Split
        </button>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-sm btn-ask"
          type="button"
          aria-disabled="true"
          disabled
          title="Starts an agent task: not yet available"
        >
          <Icon name="sparkle" />
          Ask the agent
        </button>
      </div>
    </>
  );
}

function AgentUnavailable() {
  return (
    <>
      <div className="dock-head">
        <h2>Vocabulary</h2>
        <span className="chip">Unavailable</span>
      </div>
      <div className="dock-scroll">
        <Unavailable title="Vocabulary agent">
          Agent sessions and proposal generation have no service.
        </Unavailable>
      </div>
      <div className="composer">
        <div className="composer-box">
          <label className="sr-only" htmlFor="review-queue-prompt">
            Message the agent
          </label>
          <textarea
            className="textarea"
            id="review-queue-prompt"
            rows={2}
            placeholder="Message the agent. Type @ to mention a keyword, concept or reference."
            disabled
          />
          <div className="composer-bar">
            <label className="sr-only" htmlFor="review-queue-model">
              Model
            </label>
            <select className="select" id="review-queue-model" disabled>
              <option>Model unavailable</option>
            </select>
            <button
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              aria-disabled="true"
              disabled
              title="Send message: not yet available"
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        <p className="composer-hint">Agent messaging is not yet available.</p>
      </div>
    </>
  );
}

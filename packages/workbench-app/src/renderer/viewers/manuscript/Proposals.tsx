import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import type { Decision, Proposal } from "./types";

/** The change as the file would read: the quote struck through and the replacement after it. */
function Change({ proposal }: { proposal: Proposal }) {
  const { change } = proposal;
  if (change.type === "create")
    return (
      <div className="diff">
        <span className="gutter">+</span>
        <ins className="tc by-agent">{change.content}</ins>
      </div>
    );
  return (
    <div className="diff">
      <span className="ctx">…{change.prefix}</span>
      <del className="tc by-agent">{change.quote}</del>{" "}
      <ins className="tc by-agent">{change.replacement}</ins>
      <span className="ctx">{change.suffix}…</span>
    </div>
  );
}

/** `inputsChanged` is the file having moved on since the proposal read it; the status turns stale once a decision finds out. */
const staleRank = (proposal: Proposal): 0 | 1 =>
  proposal.status === "stale" || proposal.inputsChanged ? 1 : 0;

/** What a proposal changes, so that two made at the same moment keep one order from load to load. */
const changeKey = ({ change }: Proposal): string =>
  change.type === "create" ? change.content : `${change.quote}\u0000${change.replacement}`;

const WHAT = { replace: "replace text", create: "create file" } as const;

/**
 * An agent proposal, the identity's indigo card. It is not in the file until a person accepts it,
 * and a stale one (the file changed since it was proposed) can only be rejected.
 */
function ProposalCard({
  proposal,
  onDecide,
}: {
  proposal: Proposal;
  onDecide(proposal: Proposal, decision: Decision): void;
}) {
  const stale = staleRank(proposal) === 1;
  return (
    <article className="proposal" aria-label="Agent proposal">
      <div className="proposal-head">
        <Icon name="sparkle" className="ico-agent" />
        <span className="label">Agent proposes</span>
        <span className="what">{WHAT[proposal.change.type]}</span>
        <span className="when">{proposal.ts.slice(0, 10)}</span>
      </div>
      <div className="proposal-where">
        <Icon name="file-code" size="sm" />
        {proposal.path} · not in the file until accepted
      </div>
      <Change proposal={proposal} />
      {proposal.rationale !== undefined && <p className="meta rationale">{proposal.rationale}</p>}
      <div className="evidence">
        <span>Evidence </span>
        {/* The server binds no claim or run to a proposal yet: the row is drawn, and says so. */}
        <span className="meta" title="Evidence: not yet available">
          Claims and runs: not yet available
        </span>
      </div>
      {stale && (
        <p className="notice is-warn" role="status">
          <Icon name="alert" />
          Stale: the file changed since it was proposed
        </p>
      )}
      <div className="card-actions">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={stale}
          onClick={() => onDecide(proposal, "accept")}
        >
          <Icon name="check" />
          Accept
        </button>
        <button className="btn btn-sm" type="button" onClick={() => onDecide(proposal, "reject")}>
          Reject
        </button>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          {...unavailable("Discussing a proposal with the agent")}
        >
          <Icon name="comment" />
          Discuss
        </button>
      </div>
    </article>
  );
}

/** The proposals that still wait for a person: the ones that can be accepted first, then the stale; ties by when they were made, then by what they change. */
export function waitingOf(proposals: readonly Proposal[] | undefined): Proposal[] {
  return (proposals ?? [])
    .filter((proposal) => proposal.status === "pending" || proposal.status === "stale")
    .sort(
      (a, b) =>
        staleRank(a) - staleRank(b) ||
        a.ts.localeCompare(b.ts) ||
        changeKey(a).localeCompare(changeKey(b)),
    );
}

/** The Proposals dock tab: the open file's proposals that still wait for a person (files-manuscript.html). */
export function Proposals({
  proposals,
  error,
  notice,
  onDecide,
}: {
  proposals: readonly Proposal[] | undefined;
  error: string | undefined;
  notice: string | undefined;
  onDecide(proposal: Proposal, decision: Decision): void;
}) {
  const waiting = waitingOf(proposals);
  return (
    <>
      <div className="dock-head">
        <h2>Proposals</h2>
        <span className="meta tnum">{waiting.length} open</span>
      </div>
      <div className="dock-scroll">
        {error !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {error}
          </p>
        )}
        {notice !== undefined && (
          <p className="notice" role="status">
            <Icon name="info" />
            {notice}
          </p>
        )}
        {proposals !== undefined && waiting.length === 0 && (
          <p className="empty">No agent proposals wait for you in this file.</p>
        )}
        {waiting.map((proposal) => (
          <ProposalCard key={proposal.id} proposal={proposal} onDecide={onDecide} />
        ))}
      </div>
    </>
  );
}

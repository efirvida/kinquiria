// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the promotion as a section with the group role, and the parity gate pins that markup
import { useEvent, useRequest } from "../../bridge/bridge";
import { ClaimChip } from "../../ui/ClaimChip";
import { Icon } from "../../ui/Icon";
import { relativeTime } from "../../ui/relativeTime";
import { unavailable, unavailableBecause } from "../../ui/Unavailable";
import { authorColour, type ClaimDetail, initials } from "./ledger-model";

type Finding = ClaimDetail["findingList"][number];

const STATE_ICON = {
  open: "circle-dot",
  addressed: "circle-half",
  confirmed: "check-circle",
} as const;

/** The three steps a finding is drawn through, with the revision each happened on when the ledger's history says it. */
function Trail({ finding }: { finding: Finding }) {
  const raised = finding.raisedOn === undefined ? "raised" : `raised on r${finding.raisedOn}`;
  const confirmed =
    finding.confirmedOn === undefined ? "confirmed" : `confirmed on r${finding.confirmedOn}`;
  const reached = finding.status === "open" ? 0 : finding.status === "addressed" ? 1 : 2;
  return (
    <ol className="lg-trail" aria-label={`Lifecycle of ${finding.id}`}>
      <li className="is-done">
        <Icon name="check" />
        {raised}
      </li>
      <li className={reached >= 1 ? "is-done" : undefined}>
        {reached >= 1 && <Icon name="check" />}
        addressed
      </li>
      <li className={reached >= 2 ? "is-done" : undefined}>
        {reached >= 2 && <Icon name="check" />}
        {reached >= 2 ? confirmed : "confirmed"}
      </li>
    </ol>
  );
}

function FindingCard({ finding, onReview }: { finding: Finding; onReview(): void }) {
  return (
    <article
      className={`lg-finding${finding.byAgent ? "" : ` by-${authorColour(finding.by)}`} is-${finding.status}`}
      aria-label={`Finding ${finding.id}, ${finding.status}`}
    >
      <div className="lg-f-top">
        {finding.byAgent ? (
          <span className="avatar avatar-sm avatar-agent" aria-hidden="true">
            <Icon name="sparkle" size="sm" />
          </span>
        ) : (
          <span className="avatar avatar-sm" aria-hidden="true">
            {initials(finding.by)}
          </span>
        )}
        <span className={`lg-who${finding.byAgent ? " is-agent" : ""}`}>{finding.by}</span>
        <span className="mono meta">{finding.id}</span>
        <span className={`lg-state is-${finding.status}`}>
          <Icon name={STATE_ICON[finding.status]} />
          {finding.status}
        </span>
      </div>
      <p className="lg-f-text">{finding.reason}</p>
      <Trail finding={finding} />
      {finding.status === "open" && (
        <div className="card-actions lg-f-actions">
          <button className="btn btn-sm" type="button" onClick={onReview}>
            Open in Review
            <Icon name="arrow-right" />
          </button>
        </div>
      )}
    </article>
  );
}

/** The promotion a draft waits for. Promoting is a write the server does not offer yet, so both buttons say so. */
function Promote({ claim }: { claim: ClaimDetail }) {
  const why = "promoting a draft has no server method";
  return (
    <section className="dialog" role="group" aria-labelledby="promote-title">
      <div className="dialog-head">
        <Icon name="check-circle" size="lg" />
        <div>
          <h3 className="dialog-title" id="promote-title">
            Promote draft {claim.id}?
          </h3>
          <p className="dialog-note">
            Needs a person. The agent cannot promote its own draft. Your confirmation is recorded
            with your name, the time and the revision.
          </p>
        </div>
      </div>
      <ul className="dialog-list lg-record">
        <li>
          <span className="muted">Confirmed by</span>
          <span className="lg-rec-val">you, when you press Confirm</span>
        </li>
        <li>
          <span className="muted">Revision</span>
          <span className="lg-rec-val mono">r{claim.revision}</span>
        </li>
        <li>
          <span className="muted">Effect</span>
          <span className="lg-rec-val">can be cited in manuscripts; no check changes</span>
        </li>
      </ul>
      <div className="dialog-actions">
        <button
          className="btn"
          type="button"
          {...unavailable("Cancel")}
          title={unavailableBecause(why)}
        >
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          {...unavailable("Confirm")}
          title={unavailableBecause(why)}
        >
          <Icon name="check" />
          Confirm
        </button>
      </div>
    </section>
  );
}

/**
 * One claim in a dock (ledger.html, the Claim tab): its statement and scope, what a draft waits for, and the findings
 * reviewers raised on it with each one's lifecycle. A claim is read by its id, so any view can show this panel.
 */
export function ClaimPanel({ id, onReview }: { id: string | undefined; onReview(): void }) {
  const claim = useRequest("ledger.claim", id === undefined ? null : { id });
  useEvent("ledger.changed", claim.reload);
  const detail = claim.data;
  if (id === undefined || detail === undefined)
    return (
      <div
        className="dock-body"
        role="tabpanel"
        id="panel-dock-claim"
        aria-labelledby="tab-dock-claim"
        aria-label="Claim"
      >
        <p className="empty">
          {claim.error ?? (id === undefined ? "No claim is selected." : "Loading…")}
        </p>
      </div>
    );
  const open = detail.findingList.filter((finding) => finding.status === "open").length;
  const count = (status: Finding["status"]) =>
    detail.findingList.filter((finding) => finding.status === status).length;
  const draft = detail.status === "draft";
  const drafted = draft && detail.drafter !== undefined;
  return (
    <div
      className="dock-body"
      role="tabpanel"
      id="panel-dock-claim"
      aria-labelledby="tab-dock-claim"
      aria-label="Claim"
    >
      <div className="dock-head">
        <ClaimChip id={detail.id} states={detail.states} />
        {draft && (
          <span className={drafted ? "chip chip-agent" : "tag lg-status is-draft"}>
            {drafted && <Icon name="sparkle" />}
            {drafted ? "draft · agent" : "draft"}
          </span>
        )}
        <span className="grow" />
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Claim options"
          {...unavailable("Claim options")}
          title={unavailableBecause("a claim has no actions yet")}
        >
          <Icon name="more" />
        </button>
      </div>

      <div className="dock-scroll">
        <section aria-label="Statement and scope">
          <p className="claim-statement">{detail.text}</p>
          {detail.scope !== undefined && (
            <p className="claim-scope">
              <Icon name="target" />
              <span>
                <b>Scope</b> {detail.scope}
              </span>
            </p>
          )}
          {drafted && detail.stagedAt !== undefined && (
            <p className="claim-scope lg-prov">
              <Icon name="sparkle" />
              <span>
                Drafted by the agent · {relativeTime(detail.stagedAt)} · {detail.evidence.length}{" "}
                evidence {detail.evidence.length === 1 ? "link" : "links"}
              </span>
            </p>
          )}
        </section>

        {draft && <Promote claim={detail} />}

        <section aria-labelledby="find-h">
          <div className="dock-sec-head">
            <h3 id="find-h">Review findings</h3>
            <span className="meta tnum">
              {detail.findingList.length} · {open} open
            </span>
          </div>
          <ol
            className="lg-life"
            aria-label="Finding lifecycle, open then addressed then confirmed"
          >
            <li className="lg-step is-open">
              <Icon name="circle-dot" />
              Open <b className="tnum">{count("open")}</b>
            </li>
            <li className="lg-arrow" aria-hidden="true">
              <Icon name="arrow-right" />
            </li>
            <li className="lg-step is-addressed">
              <Icon name="circle-half" />
              Addressed <b className="tnum">{count("addressed")}</b>
            </li>
            <li className="lg-arrow" aria-hidden="true">
              <Icon name="arrow-right" />
            </li>
            <li className="lg-step is-confirmed">
              <Icon name="check-circle" />
              Confirmed <b className="tnum">{count("confirmed")}</b>
            </li>
          </ol>
          <p className="meta lg-life-note">
            A finding is addressed when a newer revision changes what it points at, and confirmed
            when its reviewer re-checks that revision.
          </p>
          <div className="stack lg-findings">
            {detail.findingList.map((finding) => (
              <FindingCard key={finding.id} finding={finding} onReview={onReview} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

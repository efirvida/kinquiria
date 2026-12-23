import { Fragment } from "react";
import { DIMENSIONS, OUTCOME_DOT, OUTCOME_WORDS, type Outcome } from "../../ui/ClaimChip";
import type { Claims } from "./ledger-model";

const SEGMENT: Record<Outcome, string> = {
  pass: "seg-p",
  inconclusive: "seg-i",
  fail: "seg-f",
  not_run: "seg-n",
};
const ORDER: readonly Outcome[] = ["pass", "inconclusive", "fail", "not_run"];

/**
 * The check states of the ledger, one row per dimension and never one number (ADR-0001): a bar of the four outcomes and
 * their counts over all the claims of the project.
 */
export function LedgerSummary({ counts }: { counts: Claims["counts"] }) {
  return (
    <section className="lg-summary" aria-labelledby="sum-h">
      <div className="lg-sum-head">
        <h3 id="sum-h">Check states</h3>
        <span className="meta">
          Per dimension, across all {counts.claims} claims in the project. There is no overall
          score.
        </span>
      </div>
      <ul className="lg-sum">
        {DIMENSIONS.map(({ id, name }) => (
          <li key={id} className="lg-sum-row">
            <span className="lg-sum-name">{name}</span>
            <span className="lg-bar" aria-hidden="true">
              {ORDER.filter((outcome) => counts.byDimension[id][outcome] > 0).map((outcome) => (
                <span
                  key={outcome}
                  className={SEGMENT[outcome]}
                  style={{ flex: counts.byDimension[id][outcome] }}
                />
              ))}
            </span>
            <span className="lg-sum-counts">
              {ORDER.map((outcome, index) => (
                <Fragment key={outcome}>
                  {index > 0 && " · "}
                  <span
                    className={`lg-n${counts.byDimension[id][outcome] === 0 ? " is-zero" : ""}`}
                  >
                    <span className={`dot ${OUTCOME_DOT[outcome]}`} />
                    <b>{counts.byDimension[id][outcome]}</b> {OUTCOME_WORDS[outcome]}
                  </span>
                </Fragment>
              ))}{" "}
              <span className="lg-of">(of {counts.claims} claims)</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

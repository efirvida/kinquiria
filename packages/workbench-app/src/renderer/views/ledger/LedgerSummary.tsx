import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { DIMENSIONS, OUTCOME_DOT, OUTCOME_NAME, OUTCOMES } from "../../ui/claim-words";
import { Fold } from "../../ui/Fold";
import type { Claims } from "./ledger-model";

/** Every check of the project, one row per kind of check and never one number (ADR-0001). */
export function LedgerSummary({ counts }: { counts: Claims["counts"] }) {
  const { t, i18n } = useLingui();
  return (
    <Fold
      className="lg-summary is-folded"
      label={t`All checks of this project`}
      end={
        <span className="meta">
          {plural(counts.claims, {
            one: "# claim, by kind of check",
            other: "# claims, by kind of check",
          })}
        </span>
      }
    >
      <table className="table lg-sum" aria-label={t`Checks of all claims, by kind`}>
        <thead>
          <tr>
            <th scope="col">{t`Check`}</th>
            {OUTCOMES.map((outcome) => (
              <th scope="col" key={outcome}>
                {i18n._(OUTCOME_NAME[outcome])}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DIMENSIONS.map(({ id, name }) => (
            <tr key={id}>
              <td>{i18n._(name)}</td>
              {OUTCOMES.map((outcome) => (
                <td className="tnum" key={outcome}>
                  <span className="lg-n">
                    <span className={`dot ${OUTCOME_DOT[outcome]}`} />
                    {counts.byDimension[id][outcome]}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Fold>
  );
}

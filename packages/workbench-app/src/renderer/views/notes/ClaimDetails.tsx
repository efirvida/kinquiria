import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEvent, useRequest } from "../../bridge/bridge";
import { goClaim, HREF } from "../../route";
import { DIMENSIONS, type Dimension, OUTCOME_DOT, type Outcome } from "../../ui/ClaimChip";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";

/**
 * A claim in a Details tab (note-parts.js `claim`), read only: what it says, the passages for it and against it, and its
 * checks one by one. The reader, the notes and the map show the same.
 */
export function ClaimDetails({
  id,
  back,
}: {
  id: string;
  /** The way back to what it took the place of. */
  back?: { readonly label: string; go(): void } | undefined;
}) {
  const { t } = useLingui();
  const claim = useRequest("ledger.claim", { id });
  useEvent("ledger.changed", claim.reload);
  const names: Record<Dimension, string> = {
    "locator-validity": t`Passage found`,
    "semantic-support": t`Source supports it`,
    "execution-reproduction": t`Result repeated`,
    "methodological-assessment": t`Method is sound`,
  };
  const words: Record<Outcome, string> = {
    pass: t`Passed`,
    fail: t`Failed`,
    inconclusive: t`Inconclusive`,
    not_run: t`Not checked`,
  };
  const data = claim.data?.id === id ? claim.data : undefined;
  const outcomes = data === undefined ? [] : DIMENSIONS.map(({ id: key }) => data.states[key]);
  const done = outcomes.filter((outcome) => outcome !== "not_run").length;
  const unsure = outcomes.filter((outcome) => outcome === "inconclusive").length;
  const failed = outcomes.filter((outcome) => outcome === "fail").length;
  const summary = [
    t`${done} of ${outcomes.length} done`,
    failed > 0 && t`${plural(failed, { one: "# failed", other: "# failed" })}`,
    unsure > 0 && t`${plural(unsure, { one: "# inconclusive", other: "# inconclusive" })}`,
  ].filter((part) => part !== false);
  const evidence = (relation: "supports" | "refutes") =>
    data?.evidence.filter((line) => line.relation === relation) ?? [];
  const list = (relation: "supports" | "refutes") => (
    <ul className="rd-evs">
      {evidence(relation).map((line) => (
        <li className="rd-ev" key={line.id}>
          <div className="rd-ev-top">
            <span className="rd-ev-src">{line.target.title ?? line.target.id}</span>
            {line.page !== undefined && <span className="meta">{t`p. ${line.page}`}</span>}
          </div>
          {line.quote !== undefined && line.quote !== "" && <p className="quote">{line.quote}</p>}
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {back !== undefined && (
        <button className="btn btn-ghost btn-sm np-back" type="button" onClick={back.go}>
          <Icon name="arrow-left" />
          {back.label}
        </button>
      )}
      {claim.error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {claim.error}
        </p>
      )}
      {data !== undefined && (
        <>
          <section className="ref-sec" aria-label={t`Claim ${id}`}>
            <div className="ref-kind">
              <span className="chip">
                <Icon name="target" />
                {t`Claim ${id}`}
              </span>
            </div>
            <p className="claim-statement">{data.text}</p>
            {data.scope !== undefined && <p className="ref-line">{data.scope}</p>}
            <div className="ref-actions">
              <a
                className="btn"
                href={HREF.ledger}
                onClick={(event) => {
                  event.preventDefault();
                  goClaim(id);
                }}
              >
                <Trans>Open in Claims</Trans>
              </a>
            </div>
          </section>
          <section className="ref-sec" aria-labelledby="np-for">
            <h3 className="ref-label" id="np-for">
              <Trans>Evidence for</Trans>{" "}
              <span className="count">{evidence("supports").length}</span>
            </h3>
            {list("supports")}
            <h3 className="ref-label np-against">
              <Trans>Evidence against</Trans>{" "}
              <span className="count">{evidence("refutes").length}</span>
            </h3>
            {list("refutes")}
          </section>
          <Fold label={t`Checks`} end={<span className="meta">{summary.join(", ")}</span>} opened>
            <ul className="np-checks">
              {DIMENSIONS.map(({ id: key }) => (
                <li key={key}>
                  <span className={`dot ${OUTCOME_DOT[data.states[key]]}`} aria-hidden="true" />
                  <span>
                    <b>{names[key]}</b>
                    <span className="meta">
                      {data.checks.find((check) => check.dimension === key && check.current)
                        ?.reason ?? ""}
                    </span>
                  </span>
                  <span className="np-state">{words[data.states[key]]}</span>
                </li>
              ))}
            </ul>
          </Fold>
        </>
      )}
    </>
  );
}

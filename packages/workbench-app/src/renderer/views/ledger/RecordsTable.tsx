import { useLingui } from "@lingui/react/macro";
import { Fragment } from "react";
import { readerHref } from "../../pdf/target";
import { HREF } from "../../route";
import type { Outcome } from "../../ui/claim-words";
import { Icon } from "../../ui/Icon";
import type { RecordKind, Records, SourceRecord } from "./ledger-model";

/** The claims that rest on it, and what one says. */
interface Opening {
  /** Opens one beside the list, which stays. */
  onOpen(claim: string): void;
  statementOf(claim: string): string | undefined;
}

/** The claims, each of which opens. */
function ClaimsCell({ claims, onOpen, statementOf }: Opening & { claims: readonly string[] }) {
  return (
    <td className="is-wrap">
      {claims.map((claim, at) => (
        <Fragment key={claim}>
          {at > 0 && ", "}
          <a
            href={HREF.ledger}
            title={statementOf(claim)}
            onClick={(event) => {
              event.preventDefault();
              onOpen(claim);
            }}
          >
            {claim}
          </a>
        </Fragment>
      ))}
    </td>
  );
}

/** The sources, the runs or the results that claims rest on, each with its claims. */
export function RecordsTable({
  kind,
  records,
  onRetract,
  ...opening
}: Opening & {
  kind: RecordKind;
  records: Records;
  onRetract(source: SourceRecord): void;
}) {
  const { t } = useLingui();
  const words = {
    sources: { label: t`Sources claims rest on`, first: t`Source`, last: "" },
    runs: { label: t`Runs claims rest on`, first: t`Run`, last: t`Repeated` },
    results: { label: t`Results claims rest on`, first: t`Result`, last: t`Made by` },
  }[kind];
  const repeated: Record<Outcome, string> = {
    pass: t`Yes, same result`,
    fail: t`Yes, different result`,
    inconclusive: t`Yes, inconclusive`,
    not_run: t`Not yet`,
  };
  return (
    <table className="table lg-other" aria-label={words.label}>
      <thead>
        <tr>
          <th scope="col">{words.first}</th>
          <th scope="col">{t`Claims that rest on it`}</th>
          <th scope="col">{words.last}</th>
        </tr>
      </thead>
      <tbody>
        {kind === "sources" &&
          records.sources.map((source) => (
            <tr key={source.ref}>
              <td>
                <a href={readerHref({ ref: source.ref })}>{source.name}</a>
              </td>
              <ClaimsCell claims={source.claims} {...opening} />
              <td>
                {source.retracted === undefined ? (
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    onClick={() => onRetract(source)}
                  >
                    {t`Mark as retracted…`}
                  </button>
                ) : (
                  <span className="st st-sm lg-bad" title={source.retracted.reason}>
                    <Icon name="minus-circle" />
                    {source.retracted.byYou === true ? t`Marked as retracted by you` : t`Retracted`}
                  </span>
                )}
              </td>
            </tr>
          ))}
        {kind === "runs" &&
          records.runs.map((run) => (
            <tr key={run.id}>
              <td>{run.name}</td>
              <ClaimsCell claims={run.claims} {...opening} />
              <td>{repeated[run.repeated ?? "not_run"]}</td>
            </tr>
          ))}
        {kind === "results" &&
          records.results.map((result) => (
            <tr key={result.id}>
              <td>{result.name}</td>
              <ClaimsCell claims={result.claims} {...opening} />
              <td>{result.madeBy}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

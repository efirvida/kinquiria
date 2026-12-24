import { useLingui } from "@lingui/react/macro";
import type { Outcome } from "../../ui/claim-words";
import { Icon } from "../../ui/Icon";
import { readerHref } from "../reader/target";
import type { RecordKind, Records, SourceRecord } from "./ledger-model";

/** The sources, the runs or the results that claims rest on, each with its claims. */
export function RecordsTable({
  kind,
  records,
  onRetract,
}: {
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
              <td title={source.claims.join(", ")}>{source.claims.join(", ")}</td>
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
              <td title={run.claims.join(", ")}>{run.claims.join(", ")}</td>
              <td>{repeated[run.repeated ?? "not_run"]}</td>
            </tr>
          ))}
        {kind === "results" &&
          records.results.map((result) => (
            <tr key={result.id}>
              <td>{result.name}</td>
              <td title={result.claims.join(", ")}>{result.claims.join(", ")}</td>
              <td>{result.madeBy}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

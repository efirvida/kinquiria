import { Icon } from "../../ui/Icon";
import type { CsvContent, ColumnSummary as Summary } from "./types";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3, useGrouping: false });

function Counts({ summary }: { summary: Summary }) {
  return (
    <p className="meta">
      <span className="ty">{summary.type}</span> · n = {summary.count},{" "}
      {summary.missing > 0 ? (
        <span className="miss">
          <Icon name="alert" size="sm" />
          missing = {summary.missing}
        </span>
      ) : (
        <span>missing = {summary.missing}</span>
      )}
    </p>
  );
}

/** The dock's Column summary: one entry per column, each with the n and the missing behind it. */
export function ColumnSummary({ content }: { content: CsvContent }) {
  return (
    <ul className="colsum" aria-label="Column summary">
      {content.summary.map((summary, index) => {
        const name = content.columns[index] ?? `column ${index + 1}`;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a column name may repeat
          <li className="colsum-item" key={index}>
            <h3 className="colsum-name">{name}</h3>
            <Counts summary={summary} />
            {summary.type === "number" ? (
              <dl className="facts">
                {(["min", "max", "mean", "median"] as const).map((stat) => (
                  <div className="fact" key={stat}>
                    <dt>
                      {stat[0]?.toUpperCase()}
                      {stat.slice(1)}
                    </dt>
                    <dd>{number.format(summary[stat])}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <>
                <p className="meta">{summary.distinct} distinct</p>
                <ul className="top-values" aria-label={`Top values of ${name}`}>
                  {summary.top.map(([value, count]) => (
                    <li key={value}>
                      {value === "" ? "(empty)" : value} ({count})
                    </li>
                  ))}
                </ul>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

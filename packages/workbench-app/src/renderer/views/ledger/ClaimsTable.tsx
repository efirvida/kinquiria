import { ClaimChip, DIMENSIONS } from "../../ui/ClaimChip";
import { Icon } from "../../ui/Icon";
import { shortAge } from "../../ui/relativeTime";
import { type ClaimRow, PAGE_SIZE } from "./ledger-model";

const dimensionOf = (id: string) => DIMENSIONS.find((dimension) => dimension.id === id);

function Evidence({ row }: { row: ClaimRow }) {
  return (
    <span
      className="lg-ev"
      role="img"
      aria-label={`${row.supporting} supporting, ${row.refuting} refuting`}
    >
      <span className={row.supporting > 0 ? "is-supported" : "faint"}>
        <Icon name="check" size="sm" />
        {row.supporting}
      </span>
      <span className={row.refuting > 0 ? "is-refuted" : "faint"}>
        <Icon name="x" size="sm" />
        {row.refuting}
      </span>
    </span>
  );
}

/** A claim's standing in words: promoted by a person, or a draft (staged by the agent when the record says so). */
function Status({ row }: { row: ClaimRow }) {
  if (row.status === "promoted")
    return (
      <span className="tag lg-status">
        <Icon name="check" size="sm" /> promoted
      </span>
    );
  return row.drafter === undefined ? (
    <span className="tag lg-status is-draft">draft</span>
  ) : (
    <span className="chip chip-agent">
      <Icon name="sparkle" /> draft · agent
    </span>
  );
}

/** The claims of the page: one row each, a page of ten at a time, with the pager under it (ledger.html). */
export function ClaimsTable({
  rows,
  page,
  selected,
  onSelect,
  onPage,
}: {
  /** Every claim that passes the filters, sorted. */
  rows: readonly ClaimRow[];
  page: number;
  selected: string | undefined;
  onSelect(id: string): void;
  onPage(page: number): void;
}) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const first = rows.length === 0 ? 0 : page * PAGE_SIZE + 1;
  return (
    <>
      <div className="table-scroll lg-table">
        <table className="table" aria-label="Claims">
          <colgroup>
            <col style={{ width: 108 }} />
            <col />
            <col style={{ width: 84 }} />
            <col style={{ width: 66 }} />
            <col style={{ width: 104 }} />
            <col style={{ width: 32 }} />
            <col style={{ width: 120 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Claim</th>
              <th scope="col">Statement</th>
              <th scope="col">Scope</th>
              <th scope="col">Evidence</th>
              <th scope="col">Last check</th>
              <th scope="col">Rev</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr
                key={row.id}
                aria-selected={row.id === selected ? true : undefined}
                onClick={() => onSelect(row.id)}
              >
                <td>
                  <ClaimChip id={row.id} states={row.states} onClick={() => onSelect(row.id)} />
                </td>
                <td className="lg-stmt" title={row.text}>
                  {row.text}
                </td>
                <td title={row.scope}>{row.scope}</td>
                <td>
                  <Evidence row={row} />
                </td>
                {row.last === undefined ? (
                  <td className="lg-last faint">no check yet</td>
                ) : (
                  <td
                    className="lg-last"
                    title={`${dimensionOf(row.last.dimension)?.name}, ${row.last.by}`}
                  >
                    <span>{dimensionOf(row.last.dimension)?.short}</span> · {shortAge(row.last.at)}
                  </td>
                )}
                <td className="r mono">r{row.revision}</td>
                <td>
                  <Status row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="lg-pager">
        <span className="meta tnum">
          Rows {first}–{Math.min(rows.length, (page + 1) * PAGE_SIZE)} of {rows.length} · evidence
          counts are supporting and refuting links
        </span>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Previous page"
          title="Previous page"
          aria-disabled={page === 0 ? true : undefined}
          onClick={() => page > 0 && onPage(page - 1)}
        >
          <Icon name="chevron-left" />
        </button>
        <span className="meta tnum">
          Page {page + 1} of {pages}
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Next page"
          title="Next page"
          aria-disabled={page >= pages - 1 ? true : undefined}
          onClick={() => page < pages - 1 && onPage(page + 1)}
        >
          <Icon name="chevron-right" />
        </button>
      </div>
    </>
  );
}

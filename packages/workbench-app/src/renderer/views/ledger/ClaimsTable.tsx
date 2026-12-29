import { useLingui } from "@lingui/react/macro";
import type { KeyboardEvent } from "react";
import { CheckDots } from "../../ui/ClaimChip";
import { DIMENSIONS, OUTCOME_NAME, progressOf, type States } from "../../ui/claim-words";
import { Icon } from "../../ui/Icon";
import { age } from "../../ui/relativeTime";
import { rowTo } from "../../ui/roving";
import type { Columns } from "./ClaimsToolbar";
import type { ClaimRow } from "./ledger-model";

/** A draft waits for a person; the agent's own are told apart. An accepted claim has no mark. */
export function DraftTag({ claim }: { claim: Pick<ClaimRow, "status" | "drafter"> }) {
  const { t } = useLingui();
  if (claim.status !== "draft") return null;
  return claim.drafter === undefined ? (
    <span className="tag lg-draft">{t`Draft`}</span>
  ) : (
    <span className="tag tag-agent">{t`Draft by the agent`}</span>
  );
}

function Checks({ states }: { states: States }) {
  const { t, i18n } = useLingui();
  const { done, failed, inconclusive } = progressOf(states);
  const spoken = DIMENSIONS.map(
    ({ id, name }) => `${i18n._(name)}: ${i18n._(OUTCOME_NAME[states[id]]).toLowerCase()}.`,
  ).join(" ");
  return (
    <>
      <span role="img" aria-label={spoken} title={spoken}>
        <CheckDots states={states} />
      </span>
      <span className="lg-prog">
        {[
          t`${done} of 4 done`,
          ...(failed > 0 ? [t`${failed} failed`] : []),
          ...(inconclusive > 0 ? [t`${inconclusive} inconclusive`] : []),
        ].join(" · ")}
      </span>
    </>
  );
}

/** The claims, one row each (ledger.html). Arrow Up and Arrow Down go to the claim before and after, and show it. */
export function ClaimsTable({
  rows,
  selected,
  columns,
  onSelect,
}: {
  /** Every claim that passes the filters, in order. */
  rows: readonly ClaimRow[];
  selected: string | undefined;
  columns: Columns;
  onSelect(id: string): void;
}) {
  const { t, i18n } = useLingui();
  const stop = rows.some((row) => row.id === selected) ? selected : rows[0]?.id;
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, at: number) => {
    const pressed = event.key === "Enter" || event.key === " ";
    const to = pressed ? at : rowTo(event.key, at, rows.length);
    const next = to === undefined ? undefined : rows[to];
    if (to === undefined || next === undefined) return;
    event.preventDefault();
    onSelect(next.id);
    event.currentTarget.parentElement?.querySelectorAll("tr")[to]?.focus();
  };
  return (
    <table className="table is-wrap" aria-label={t`Claims`}>
      <colgroup>
        <col />
        <col style={{ width: 128 }} />
        <col style={{ width: 176 }} />
        {columns.last && <col style={{ width: 120 }} />}
        {columns.version && <col style={{ width: 76 }} />}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">{t`Claim`}</th>
          <th scope="col">{t`Evidence`}</th>
          <th scope="col">{t`Checks`}</th>
          {columns.last && <th scope="col">{t`Last check`}</th>}
          {columns.version && <th scope="col">{t`Version`}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, at) => {
          const short = DIMENSIONS.find(({ id }) => id === row.last?.dimension)?.short;
          return (
            <tr
              key={row.id}
              aria-selected={row.id === selected}
              tabIndex={row.id === stop ? 0 : -1}
              onClick={() => onSelect(row.id)}
              onKeyDown={(event) => onKeyDown(event, at)}
            >
              <td>
                <span className="lg-text">{row.text}</span>
                <span className="lg-meta">
                  <span className="mono">{row.id}</span>
                  {row.scope !== undefined && <span>{row.scope}</span>}
                  <DraftTag claim={row} />
                  {row.plan !== undefined && (
                    <span>{row.plan === "planned" ? t`Planned` : t`Found on the way`}</span>
                  )}
                  {row.retracted && (
                    <span className="st st-sm lg-bad">
                      <Icon name="minus-circle" />
                      {t`Rests on a retracted source`}
                    </span>
                  )}
                  {row.estimated && (
                    <span className="st st-sm">
                      <Icon name="info" />
                      {t`Rests on estimated data`}
                    </span>
                  )}
                </span>
              </td>
              <td>
                <span>{t`${row.supporting} for`}</span>
                <br />
                <span className={row.refuting > 0 ? "lg-against" : "muted"}>
                  {t`${row.refuting} against`}
                </span>
              </td>
              <td>
                <Checks states={row.states} />
              </td>
              {columns.last && (
                <td>
                  {row.last === undefined || short === undefined
                    ? t`None yet`
                    : `${i18n._(short)}, ${age(row.last.at)}`}
                </td>
              )}
              {columns.version && <td className="tnum">{row.revision}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

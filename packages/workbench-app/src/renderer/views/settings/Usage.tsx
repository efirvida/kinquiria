// biome-ignore-all lint/a11y: the mockup draws the table with ARIA roles on generic elements, and the parity gate pins that markup
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useRequest } from "../../bridge/bridge";
import { dollars, tokens } from "../../ui/amounts";
import { Icon } from "../../ui/Icon";
import { KINDS } from "./models";
import { Block } from "./page";

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
/** A day of the person's clock, `2026-12-23`. */
const day = (text: string) => new Date(`${text}T12:00:00`);

/** What the models used this month, by kind of work (settings-models.html). Nothing used: nothing to draw. */
export function Usage() {
  const { t, i18n } = useLingui();
  const { data } = useRequest("usage.month", {});
  if (data === undefined || data.rows.length === 0) return null;
  const { rows } = data;
  const { locale } = i18n;
  const priced = rows.flatMap(({ cost }) => cost ?? []);
  const unpriced = sum(rows.map((row) => row.unpriced));
  const all = tokens(sum(rows.map((row) => row.tokens)), locale);
  const cost = dollars(sum(priced), locale);
  const unknown = tokens(unpriced, locale);
  const most = Math.max(...rows.map((row) => row.tokens));
  const days = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).formatRange(
    day(data.from),
    day(data.to),
  );
  return (
    <Block id="usage" title={t`Usage this month`}>
      <div className="card rows">
        <details className="row-fold is-folded" id="usage-rows">
          <summary>
            <Icon name="chevron-right" className="twisty" />
            <span className="label">
              {priced.length === 0 ? (
                <Trans>{all} tokens · cost unknown</Trans>
              ) : (
                <Trans>
                  {all} tokens · about {cost}
                </Trans>
              )}
            </span>
            <span className="meta">
              <Trans>by kind of work</Trans>
            </span>
          </summary>
          <div className="usage" role="table" aria-label={t`Tokens and cost for each kind of work`}>
            <div className="usage-row usage-head" role="row">
              <span role="columnheader">
                <Trans context="settings">Kind of work</Trans>
              </span>
              <span className="bar" role="columnheader">
                <span className="sr-only">
                  <Trans>Share of tokens</Trans>
                </span>
              </span>
              <span className="n" role="columnheader">
                <Trans>Tokens</Trans>
              </span>
              <span className="c" role="columnheader">
                <Trans>Cost</Trans>
              </span>
            </div>
            {rows.map((row) => (
              <div className="usage-row" role="row" key={row.work}>
                <span role="cell">
                  {t(row.work === "conversation" ? msg`Conversation` : KINDS[row.work][0])}
                </span>
                <span className="bar" role="cell">
                  <span style={{ width: `${Math.round((100 * row.tokens) / most)}%` }} />
                </span>
                <span className="n" role="cell">
                  {tokens(row.tokens, locale)}
                </span>
                <span className="c" role="cell">
                  {row.cost === undefined ? (
                    <Trans context="cost">unknown</Trans>
                  ) : (
                    dollars(row.cost, locale)
                  )}
                </span>
              </div>
            ))}
          </div>
          <p className="meta usage-foot">
            {priced.length === 0 ? (
              <Trans>{days}, all projects. The providers give no price for these models.</Trans>
            ) : (
              <Trans>
                {days}, all projects. The cost is an estimate from list prices; a subscription is
                paid apart.
              </Trans>
            )}
            {priced.length > 0 && unpriced > 0 && (
              <>
                {" "}
                <Trans>{unknown} tokens have no known price and are not in it.</Trans>
              </>
            )}
          </p>
        </details>
      </div>
    </Block>
  );
}

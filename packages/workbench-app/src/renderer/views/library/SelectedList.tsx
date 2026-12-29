import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";

/** More names than these are a list that nobody reads. */
const SHOWN = 100;

/** Which ones are selected, by their title and a line about each: references, or documents to review. */
export function SelectedList({
  rows,
}: {
  rows: readonly { readonly id: string; readonly title: string; readonly line: string }[];
}) {
  const { t } = useLingui();
  const rest = rows.length - SHOWN;
  return (
    <section className="ref-sec" aria-labelledby="many-list-label">
      <h3 className="ref-label" id="many-list-label">
        <Trans context="the references that are selected">Selected</Trans>
      </h3>
      <ul className="ref-many">
        {rows.slice(0, SHOWN).map(({ id, title, line }) => (
          <li key={id}>
            <span className="cell-title" title={title}>
              {title}
            </span>
            <span className="meta">{line}</span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <p className="meta">{t`${plural(rest, { one: "and # more", other: "and # more" })}`}</p>
      )}
    </section>
  );
}

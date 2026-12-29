import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import type { SourceRow } from "./types";
import type { ManyActions } from "./useManyReferences";

/** More names than these are a list that nobody reads. */
const SHOWN = 100;

/** Several references selected (library.html `#ref-many`): what can be done with them, and which they are. */
export function ManyReferences({
  many,
  actions,
}: {
  many: readonly SourceRow[];
  actions: ManyActions;
}) {
  const { t } = useLingui();
  const rest = many.length - SHOWN;
  return (
    <>
      <section className="ref-sec" aria-labelledby="many-title">
        <h2 className="ref-title" id="many-title">
          {t`${plural(many.length, { one: "# reference selected", other: "# references selected" })}`}
        </h2>
        <p className="ref-line">
          <Trans>Hold Ctrl or Shift and click a reference to add it or take it out.</Trans>
        </p>
        <div className="ref-actions ref-many-acts">
          {actions.rows().map((row) => {
            if (row === "-" || "note" in row) return null;
            const face = (
              <>
                {row.icon !== undefined && <Icon name={row.icon} />}
                {row.label}
              </>
            );
            return row.sub === undefined ? (
              <button
                key={row.label}
                className="btn"
                type="button"
                disabled={row.reason !== undefined}
                title={row.reason}
                onClick={row.run}
              >
                {face}
              </button>
            ) : (
              <MenuButton
                key={row.label}
                className="btn"
                label={row.label}
                rows={row.sub}
                disabled={row.reason}
              >
                {face}
                <Icon name="chevron-down" size="sm" />
              </MenuButton>
            );
          })}
        </div>
      </section>
      <section className="ref-sec" aria-labelledby="many-list-label">
        <h3 className="ref-label" id="many-list-label">
          <Trans context="the references that are selected">Selected</Trans>
        </h3>
        <ul className="ref-many">
          {many.slice(0, SHOWN).map((row) => (
            <li key={row.qualifiedRef}>
              <span className="cell-title" title={row.title}>
                {row.title}
              </span>
              <span className="meta">
                {[
                  (row.authorCount ?? 1) > 1 && row.firstAuthor !== undefined
                    ? t`${row.firstAuthor} et al.`
                    : row.firstAuthor,
                  row.year,
                ]
                  .filter((part) => part !== undefined)
                  .join(" · ")}
              </span>
            </li>
          ))}
        </ul>
        {rest > 0 && (
          <p className="meta">{t`${plural(rest, { one: "and # more", other: "and # more" })}`}</p>
        )}
      </section>
    </>
  );
}

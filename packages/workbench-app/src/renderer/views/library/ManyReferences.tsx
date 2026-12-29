import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { SelectedList } from "./SelectedList";
import type { SourceRow } from "./types";
import type { ManyActions } from "./useManyReferences";

/** Several references selected (library.html `#ref-many`): what can be done with them, and which they are. */
export function ManyReferences({
  many,
  actions,
}: {
  many: readonly SourceRow[];
  actions: ManyActions;
}) {
  const { t } = useLingui();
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
      <SelectedList
        rows={many.map((row) => ({
          id: row.qualifiedRef,
          title: row.title,
          line: [
            (row.authorCount ?? 1) > 1 && row.firstAuthor !== undefined
              ? t`${row.firstAuthor} et al.`
              : row.firstAuthor,
            row.year,
          ]
            .filter((part) => part !== undefined)
            .join(" · "),
        }))}
      />
    </>
  );
}

import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import type { Plot } from "./plots";

/** The figures of the notebook, in the dock, folded: each one goes to its cell. */
export function PlotList({
  plots,
  onPlot,
}: {
  plots: readonly Plot[];
  /** Shows the cell of a plot. */
  onPlot(plot: Plot): void;
}) {
  const { t } = useLingui();
  if (plots.length === 0) return null;
  return (
    <details className="ref-fold" id="nb-plots">
      <summary>
        <Icon name="chevron-right" size="sm" className="twisty" />
        <span className="label">
          <Trans>Plots</Trans>
        </span>
        <span className="meta">{plots.length}</span>
      </summary>
      <ul className="tree" aria-label={t`Plots`}>
        {plots.map((plot) => {
          const { cell } = plot;
          return (
            <li key={`${plot.key}-${plot.output}`}>
              {/* biome-ignore lint/a11y/useValidAnchor: the mockup draws a link; it goes to another state of this page */}
              <a
                className="tree-row"
                href="#/notebook"
                onClick={(event) => {
                  event.preventDefault();
                  onPlot(plot);
                }}
              >
                <Icon name="bar-chart" />
                <span className="label">{plot.title ?? t`Figure`}</span>
                <span className="trail meta">{t`cell ${cell}`}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

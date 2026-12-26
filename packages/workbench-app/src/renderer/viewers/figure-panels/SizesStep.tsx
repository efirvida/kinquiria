import {
  FIGURE_SIZES,
  type FigureFile,
  type FigureLayout,
  type MeasuredPanel,
} from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { sizeName } from "../../ui/figure-sizes";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { Line, Pick } from "../shared/parts";
import { factsOf, shortNumber } from "./facts";
import { Group, NumberField } from "./fields";
import type { Journal } from "./useJournalSizes";

/** How large the figure is, beside what a journal asks for (figure-panels.html #sizes). */
export function SizesStep({
  figure,
  layout,
  measured,
  missing,
  journal,
  onJournal,
  change,
}: {
  figure: FigureFile;
  layout: FigureLayout;
  /** Nothing while the pictures are being read. */
  measured: readonly MeasuredPanel[] | undefined;
  missing: readonly string[];
  journal: Journal | undefined;
  /** Opens the check before submitting, where the journal of a manuscript is chosen. */
  onJournal(manuscript: string): void;
  change(figure: FigureFile, field?: string): void;
}) {
  const { t } = useLingui();
  const sizes = figure.sizes ?? journal?.sizes ?? {};
  const file = journal?.manuscript && baseName(journal.manuscript);
  const { sizes: typed, ...rest } = figure;
  const column = (mm: number | undefined, name: string) =>
    mm !== undefined && (
      <button
        className="btn btn-sm"
        type="button"
        disabled={mm < 10 || mm > 1000}
        onClick={() => change({ ...figure, width: mm })}
      >
        {name}
      </button>
    );
  const columns = [
    [sizes.one, t`One column, ${{ mm: shortNumber(sizes.one ?? 0) }} mm`],
    [sizes.oneHalf, t`One and a half, ${{ mm: shortNumber(sizes.oneHalf ?? 0) }} mm`],
    [sizes.two, t`Two columns, ${{ mm: shortNumber(sizes.two ?? 0) }} mm`],
  ] as const;
  return (
    <>
      <Group title={t`Width`}>
        <div className="cd-two">
          <NumberField
            label={t`Width, mm`}
            value={figure.width}
            low={10}
            high={1000}
            onChange={(width) => width !== undefined && change({ ...figure, width }, "width")}
          />
        </div>
        {columns.some(([mm]) => mm !== undefined) && (
          <div className="cd-actions">
            {column(...columns[0])}
            {column(...columns[1])}
            {column(...columns[2])}
          </div>
        )}
      </Group>
      <Group title={t`Compare with`}>
        <Pick
          label={t`Sizes of the figure`}
          value={typed === undefined ? "journal" : "typed"}
          options={[
            ["journal", t`The journal of the manuscript`],
            ["typed", t`Sizes I type`],
          ]}
          onPick={(from) =>
            change(from === "journal" ? rest : { ...figure, sizes: journal?.sizes ?? {} })
          }
        />
        {typed !== undefined ? (
          <div className="cd-two">
            {FIGURE_SIZES.map((size) => (
              <NumberField
                key={size}
                label={sizeName(size)}
                value={typed[size]}
                low={0.1}
                high={10_000}
                onChange={(value) => {
                  const { [size]: _, ...others } = typed;
                  change(
                    {
                      ...figure,
                      sizes: value === undefined ? others : { ...others, [size]: value },
                    },
                    size,
                  );
                }}
              />
            ))}
          </div>
        ) : journal === undefined ? null : journal.manuscript === undefined ? (
          <Line icon="info">
            <Trans>This project has no manuscript yet.</Trans>
          </Line>
        ) : journal.sizes === undefined ? (
          <>
            <Line icon="info">
              <Trans>No journal with sizes for figures is chosen for {file}.</Trans>
            </Line>
            <div className="cd-actions">
              <button
                className="btn btn-sm"
                type="button"
                onClick={() => onJournal(journal.manuscript as string)}
              >
                <Icon name="list-checks" />
                <Trans>Choose a journal…</Trans>
              </button>
            </div>
          </>
        ) : (
          <p className="meta">
            <Trans>
              {journal.name}, for {file}
            </Trans>
          </p>
        )}
      </Group>
      {measured && (
        <Group title={t`What is measured`}>
          <div className="fp-measured">
            {factsOf(figure, layout, measured, sizes, missing).map(({ icon, off, text }) => (
              <Line key={text} icon={icon} {...(off && { look: "warn" as const })}>
                {text}
              </Line>
            ))}
          </div>
        </Group>
      )}
    </>
  );
}

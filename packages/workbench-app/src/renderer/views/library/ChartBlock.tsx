import { useLingui } from "@lingui/react/macro";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { NumbersTable, useChartExport } from "../../ui/ChartExport";
import type { ChartData } from "../../ui/chart-export";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { useExpanded } from "../../ui/useExpanded";

/** Which block is over the whole page, and how it gets there. */
const FullContext = createContext<{
  readonly full: string | undefined;
  setFull(id: string | undefined): void;
}>({ full: undefined, setFull: () => undefined });
export const FullChart = FullContext.Provider;

/** One chart: its name, its "…" with Expand, Export and Show the numbers, the drawing, and the works it counts. */
export function ChartBlock({
  id,
  title,
  head,
  headClass = "",
  moreLabel,
  restoreLabel,
  note,
  after,
  data,
  drawn = data,
  numbers = true,
  vosviewer,
  extra = [],
  children,
}: {
  /** The start of the ids of the block: `production` gives `production-panel`. */
  id: string;
  title: string;
  /** In place of the visible title: the network's selects and buttons. */
  head?: ReactNode;
  headClass?: string;
  moreLabel?: string;
  restoreLabel?: string;
  note: string;
  /** Under the note: the folds of the network. */
  after?: ReactNode;
  /** Every number of the chart, for the table and the CSV file. */
  data: ChartData;
  /** The rows on screen, for the picture of a ranking. */
  drawn?: ChartData;
  /** The chart has a table of its numbers under it ("Show the numbers"). */
  numbers?: boolean;
  /** Saves the network for VOSviewer. */
  vosviewer?: () => void;
  extra?: readonly MenuRow[];
  children: ReactNode;
}) {
  const { t } = useLingui();
  const { full, setFull } = useContext(FullContext);
  const isFull = full === id;
  const block = useRef<HTMLElement>(null);
  const page = useRef<HTMLElement>(null);
  const restore = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    page.current = block.current?.closest<HTMLElement>(".dashboard-scroll") ?? null;
  }, []);
  // library.css `.lb-full-chart` hides the panels and the other blocks.
  useExpanded(page, isFull, "lb-full-chart", () => setFull(undefined), restore, more);
  const [showNumbers, setShowNumbers] = useState(false);
  const { row: exporting, failed } = useChartExport({
    title,
    caption: `${title}. ${note}`,
    data,
    drawn,
    drawing: () => block.current?.querySelector<SVGSVGElement>("svg:not(.i)") ?? null,
    note: t`The caption and the number of works are always written in the file.`,
    more: vosviewer === undefined ? [] : [{ label: "VOSviewer", icon: "share", run: vosviewer }],
  });
  const items = (): MenuRow[] => [
    isFull
      ? { label: t`Back to all`, icon: "minimize", hint: "Esc", run: () => setFull(undefined) }
      : { label: t`Expand`, icon: "maximize", run: () => setFull(id) },
    exporting,
    ...(numbers
      ? [
          {
            label: t`Show the numbers`,
            checked: showNumbers,
            stays: true,
            run: () => setShowNumbers(!showNumbers),
          },
        ]
      : []),
    ...extra,
  ];
  const back = restoreLabel ?? t`Back to all charts`;
  return (
    <article
      ref={block}
      className={`analysis-block${isFull ? " is-full" : ""}`}
      id={`${id}-panel`}
      aria-labelledby={`${id}-title`}
    >
      <header className={`analysis-head${headClass}`}>
        <h3 id={`${id}-title`} className={head === undefined ? undefined : "sr-only"}>
          {title}
        </h3>
        {head}
        <span className="lb-block-acts">
          <button
            ref={restore}
            className="btn btn-ghost btn-icon btn-sm lb-restore"
            type="button"
            aria-label={back}
            title={`${back} (Esc)`}
            hidden={!isFull}
            onClick={() => setFull(undefined)}
          >
            <Icon name="minimize" />
          </button>
          <MenuButton
            buttonRef={more}
            name={moreLabel ?? t`More for ${title}`}
            label={title}
            title={t`More`}
            rows={items}
          />
        </span>
      </header>
      {children}
      {failed}
      <p className="denominator meta" id={`${id}-note`}>
        {note}
      </p>
      {after}
      {numbers && (
        <div className="lb-numbers" id={`${id}-numbers`} hidden={!showNumbers}>
          <NumbersTable {...data} />
        </div>
      )}
    </article>
  );
}

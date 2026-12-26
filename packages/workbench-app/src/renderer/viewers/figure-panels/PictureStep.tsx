import { FIGURE_DPI, type FigureFile, type FigureLayout, pixelsOf } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { Line, Pick } from "../shared/parts";
import { Group } from "./fields";

export interface Made {
  readonly svg: string;
  readonly png: string;
}

/** The pictures that are written from the figure, and what is done with them (figure-panels.html #picture, #saved). */
export function PictureStep({
  figure,
  layout,
  saved,
  byHand,
  onOpen,
  onManuscript,
  change,
}: {
  figure: FigureFile;
  layout: FigureLayout;
  /** The pictures of the figure as it is now. */
  saved: Made | undefined;
  /** A picture that somebody changed, and so was not written over. */
  byHand: string | undefined;
  onOpen(path: string): void;
  onManuscript(): void;
  change(figure: FigureFile): void;
}) {
  const { t } = useLingui();
  const [width, height] = pixelsOf(layout, figure.dpi);
  const { svg, png } = saved ?? { svg: "", png: "" };
  const choices = [...new Set([...FIGURE_DPI, figure.dpi])].sort((a, b) => a - b);
  return (
    <Group title={t`Picture`}>
      <div className="cd-two">
        <Pick
          label={t`Resolution`}
          value={String(figure.dpi)}
          options={choices.map((dpi) => [String(dpi), `${dpi} dpi`])}
          onPick={(dpi) => change({ ...figure, dpi: Number(dpi) })}
        />
      </div>
      <p className="meta">
        <Trans>
          {width} × {height} pixels
        </Trans>
      </p>
      {byHand !== undefined && (
        <Line icon="alert" look="warn">
          <Trans>
            {byHand} was changed by somebody after it was written, so it was left as it is.
          </Trans>
        </Line>
      )}
      {saved && (
        <div className="cd-group">
          <Line icon="check" look="ok">
            <Trans>
              Saved as <b>{svg}</b> and <b>{png}</b>.
            </Trans>
          </Line>
          <div className="cd-actions">
            <button className="btn btn-sm" type="button" onClick={() => onOpen(svg)}>
              <Icon name="image" />
              <Trans>Open the picture</Trans>
            </button>
            <button className="btn btn-sm" type="button" onClick={onManuscript}>
              <Icon name="file-text" />
              <Trans>Put in the manuscript…</Trans>
            </button>
          </div>
        </div>
      )}
    </Group>
  );
}

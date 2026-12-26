import {
  type FigureFile,
  LETTER_STYLES,
  type LetterStyle,
  type PlacedPanel,
  panelsOf,
} from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { Icon, type IconName } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { Line, Pick } from "../shared/parts";
import { shortNumber } from "./facts";
import { Group, NumberField } from "./fields";
import { canMove, changePanel, movePanel, removePanel } from "./figure-edit";
import type { Loaded } from "./useFigurePictures";

/** Whether a picture is not the one that was put in the figure, or is not there to be printed. */
export function wrongOf(hash: string, picture: Loaded | undefined): "changed" | "none" | undefined {
  if (picture === undefined) return undefined;
  if ("failure" in picture) return "none";
  return picture.hash === hash ? undefined : "changed";
}

/** Which pictures, in which rows, and their letters (figure-panels.html #panels). */
export function PanelsStep({
  figure,
  placed,
  pictures,
  current,
  onSelect,
  onAdd,
  onReplace,
  change,
}: {
  figure: FigureFile;
  placed: readonly PlacedPanel[];
  pictures: ReadonlyMap<string, Loaded>;
  current: number;
  onSelect(at: number): void;
  /** Chooses a picture for the end of a row, or for a new one. */
  onAdd(row?: number): void;
  /** Chooses another picture for the panel that is selected. */
  onReplace(): void;
  /** `field`: what is being typed, so that all of it is undone at once. */
  change(figure: FigureFile, field?: string): void;
}) {
  const { t } = useLingui();
  const panels = panelsOf(figure);
  const panel = panels[current];
  const picture = panel && pictures.get(panel.path);
  const wrong = panel && wrongOf(panel.hash, picture);
  const styles: readonly (readonly [LetterStyle, string])[] = LETTER_STYLES.map((style) => [
    style,
    { a: "a, b, c", "(a)": "(a), (b), (c)", A: "A, B, C", none: t`None` }[style],
  ]);
  const small = (label: string, icon: IconName, run: (() => void) | undefined) => (
    <button
      className="btn btn-sm btn-ghost btn-icon"
      type="button"
      aria-label={label}
      title={label}
      disabled={run === undefined}
      onClick={run}
    >
      <Icon name={icon} />
    </button>
  );
  const move = (by: -1 | 1) =>
    canMove(figure, current, by)
      ? () => {
          const next = movePanel(figure, current, by);
          change(next.figure);
          onSelect(next.at);
        }
      : undefined;
  return (
    <>
      {figure.rows.map(({ panels: own }, row) => {
        const all = own.reduce((sum, { share }) => sum + share, 0);
        const number = row + 1;
        return (
          <Group
            // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place
            key={row}
            title={t`Row ${number}`}
            beside={
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                aria-label={t`Add a panel to row ${number}`}
                onClick={() => onAdd(row)}
              >
                <Icon name="plus" />
                <Trans>Add</Trans>
              </button>
            }
          >
            <div className="cd-series">
              {placed.map((one, at) => {
                const shown = panels[at];
                if (one.row !== row || shown === undefined) return null;
                const off = wrongOf(shown.hash, pictures.get(one.path));
                const mark = off && { changed: t`Changed`, none: t`No picture` }[off];
                return (
                  <button
                    // biome-ignore lint/suspicious/noArrayIndexKey: a panel is its place in the order of the letters
                    key={at}
                    className="cd-row"
                    type="button"
                    aria-pressed={at === current}
                    onClick={() => onSelect(at)}
                  >
                    <span className="fp-row-letter">{one.letter || one.name}</span>
                    <span className="trunc">{baseName(one.path)}</span>
                    {mark && (
                      <span className="fp-row-mark" role="img" aria-label={mark} title={mark}>
                        <Icon name="alert" />
                      </span>
                    )}
                    <span className="meta">{shortNumber((100 * shown.share) / all, 0)} %</span>
                  </button>
                );
              })}
            </div>
          </Group>
        );
      })}
      {panels.length > 0 && (
        <div className="cd-actions">
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => onAdd()}>
            <Icon name="plus" />
            <Trans>Add a row</Trans>
          </button>
        </div>
      )}
      {panel && (
        <Group key={current} title={t`Panel ${{ name: placed[current]?.name ?? "" }}`}>
          <p className="meta">{panel.path}</p>
          {wrong === "changed" && picture && !("failure" in picture) && (
            <>
              <Line icon="alert" look="warn">
                <Trans>This picture changed after you put it here.</Trans>
              </Line>
              <div className="cd-actions">
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() => change(changePanel(figure, current, { hash: picture.hash }))}
                >
                  <Icon name="refresh" />
                  <Trans>Take the new one</Trans>
                </button>
              </div>
            </>
          )}
          {picture && "failure" in picture && (
            <>
              <Line icon="alert" look="warn">
                {picture.failure}
              </Line>
              <div className="cd-actions">
                <button className="btn btn-sm" type="button" onClick={onReplace}>
                  <Trans>Choose another…</Trans>
                </button>
              </div>
            </>
          )}
          {picture && !("failure" in picture) && picture.leftOut && (
            <Line icon="alert" look="warn">
              <Trans>Some of this drawing cannot be printed, and is left out.</Trans>
            </Line>
          )}
          <div className="cd-two">
            <NumberField
              label={t`Share of the row`}
              value={panel.share}
              low={0.01}
              high={100}
              onChange={(share) =>
                share !== undefined &&
                change(changePanel(figure, current, { share }), `share ${current}`)
              }
            />
          </div>
          <div className="cd-actions">
            {small(t`Earlier`, "arrow-left", move(-1))}
            {small(t`Later`, "arrow-right", move(1))}
            {small(t`Remove`, "trash", () => {
              change(removePanel(figure, current));
              onSelect(Math.max(0, Math.min(current, panels.length - 2)));
            })}
          </div>
        </Group>
      )}
      <Group title={t`Letters and gap`}>
        <div className="cd-two">
          <Pick<LetterStyle>
            label={t`Letters`}
            value={figure.letters.style}
            options={styles}
            onPick={(style) => change({ ...figure, letters: { ...figure.letters, style } })}
          />
          <NumberField
            label={t`Letter size, pt`}
            value={figure.letters.size}
            low={1}
            high={100}
            onChange={(size) =>
              size !== undefined &&
              change({ ...figure, letters: { ...figure.letters, size } }, "letter")
            }
          />
        </div>
        <div className="cd-two">
          <NumberField
            label={t`Gap between panels, mm`}
            value={figure.gap}
            low={0}
            high={100}
            onChange={(gap) => gap !== undefined && change({ ...figure, gap }, "gap")}
          />
        </div>
      </Group>
    </>
  );
}

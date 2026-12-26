import type { FigureFile, FigureLayout } from "@kinquiria/formats";
import { mmOfPoints } from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { RefObject } from "react";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import type { Loaded } from "./useFigurePictures";

/** How the colours are looked at. Nothing is said of them: the person sees whether the figure is still read. */
export type Look = "" | "is-grey" | "is-red-green";

const part = (one: number, whole: number) => `${((100 * one) / whole).toFixed(3)}%`;

/** The figure as it is printed, each panel a button that selects it. */
export function FigurePage({
  figure,
  layout,
  pictures,
  current,
  look,
  width,
  page,
  onSelect,
}: {
  figure: FigureFile;
  layout: FigureLayout;
  pictures: ReadonlyMap<string, Loaded>;
  current: number;
  look: Look;
  /** In pixels of the screen; without it, what fits. */
  width: number | undefined;
  page: RefObject<HTMLDivElement | null>;
  onSelect(at: number): void;
}) {
  const { t } = useLingui();
  const { width: wide, height: high, panels } = layout;
  const count = panels.length;
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a figure is no group of fields */}
      <div
        ref={page}
        className={`fp-page ${look}`}
        role="group"
        aria-label={t`Figure of ${plural(count, { one: "# panel", other: "# panels" })}`}
        style={{ aspectRatio: `${wide} / ${high}`, ...(width !== undefined && { width }) }}
      >
        {panels.map((panel, at) => {
          const { path, letter, name, x, y } = panel;
          const picture = pictures.get(path);
          const file = baseName(path);
          const gone = picture !== undefined && "failure" in picture;
          return [
            letter !== "" && (
              <span
                key={`letter ${name}`}
                className="fp-letter"
                aria-hidden="true"
                style={{
                  left: part(x, wide),
                  top: part(panel.letterY, high),
                  fontSize: `${((100 * mmOfPoints(figure.letters.size)) / wide).toFixed(3)}cqw`,
                }}
              >
                {letter}
              </span>
            ),
            <button
              key={name}
              className={`fp-panel${gone ? " is-missing" : ""}`}
              type="button"
              aria-pressed={at === current}
              aria-label={t`Panel ${name}, ${file}`}
              style={{
                left: part(x, wide),
                top: part(y, high),
                width: part(panel.width, wide),
                height: part(panel.height, high),
              }}
              onClick={() => onSelect(at)}
            >
              {gone ? <Icon name="image" /> : picture && <img src={picture.url} alt="" />}
            </button>,
          ];
        })}
      </div>
      {/* How a person who does not tell red from green sees them (Machado and others, 2009: deuteranopia). */}
      <svg className="fp-filter" aria-hidden="true">
        <filter id="fp-red-green" colorInterpolationFilters="linearRGB">
          <feColorMatrix values="0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0 0 0 0 1 0" />
        </filter>
      </svg>
    </>
  );
}

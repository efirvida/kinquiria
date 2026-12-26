import type { Area } from "@kinquiria/formats";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId } from "react";
import { Line } from "../shared/parts";

export const isPart = (one: Area, other: Area): boolean => {
  const [x, y] = [(other.left + other.right) / 2, (other.top + other.bottom) / 2];
  return x > one.left && x < one.right && y > one.top && y < one.bottom;
};

/** Which chart of a figure with several is read (chart-data.html #panels). */
export function PartStep({
  parts,
  read,
  chosen,
  failure,
  onChoose,
}: {
  /** Those the drawing has, or those that were read before. */
  parts: readonly Area[];
  read: readonly Area[];
  chosen: Area | undefined;
  failure: string | undefined;
  onChoose(part: Area): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const own = chosen !== undefined && !parts.includes(chosen);
  return (
    <section className="cd-group" aria-labelledby={id}>
      <h2 id={id}>
        <Trans>Which chart of the figure?</Trans>
      </h2>
      <Line icon="info">
        <Trans>
          Drag over one chart of the picture. The others can be read later, each with its own CSV.
        </Trans>
      </Line>
      {(parts.length > 0 || own) && (
        <div className="cd-series">
          {[...parts, ...(own ? [chosen] : [])].map((part, i) => (
            <button
              key={`${part.left} ${part.top}`}
              className={`cd-row cd-s${[1, 3, 2][i % 3]}`}
              type="button"
              aria-pressed={part === chosen}
              onClick={() => onChoose(part)}
            >
              <span className="cd-swatch" />
              <span className="trunc">
                {i < parts.length ? t`Chart ${i + 1}` : t`The part you drew`}
              </span>
              <span className="meta">
                {part === chosen
                  ? t`this one`
                  : read.some((one) => isPart(part, one))
                    ? t`read`
                    : t`not read`}
              </span>
            </button>
          ))}
        </div>
      )}
      {failure !== undefined && (
        <Line icon="alert" look="warn">
          {failure}
        </Line>
      )}
    </section>
  );
}
